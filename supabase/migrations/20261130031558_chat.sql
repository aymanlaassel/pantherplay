-- W8-03: chat. One-on-one chats and one group chat per game, with live messages.
-- Clients only send messages and mark chats read; conversations and members are made by the
-- database (game triggers below and open_direct_conversation). Needs W8-01's blocks helper.

create type public.conversation_kind as enum ('direct', 'game');

-- A game chat points to its game; a direct chat has no game.
create table public.conversations (
    id uuid primary key default gen_random_uuid(),
    kind public.conversation_kind not null,
    game_id uuid unique references public.games (id) on delete cascade,
    created_at timestamptz not null default now(),
    constraint conversations_game_chat_has_game check ((kind = 'game') = (game_id is not null))
);
comment on table public.conversations is 'One row per chat: a direct chat between two people, or the group chat of one game.';

-- Who is in each chat. Messages after last_read_at are unread.
create table public.conversation_members (
    conversation_id uuid not null references public.conversations (id) on delete cascade,
    user_id uuid not null references public.profiles (id) on delete cascade,
    last_read_at timestamptz not null default now(),
    primary key (conversation_id, user_id)
);
comment on table public.conversation_members is 'Who is in each chat, and when they last read it.';
-- The primary key finds a chat's members; this finds my chats.
create index on public.conversation_members (user_id);

-- sender_id fills itself in with the signed-in user.
create table public.messages (
    id uuid primary key default gen_random_uuid(),
    conversation_id uuid not null references public.conversations (id) on delete cascade,
    sender_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
    body text not null constraint messages_body_length check (char_length(body) <= 1000 and btrim(body) <> ''),
    created_at timestamptz not null default now()
);
comment on table public.messages is 'Chat messages, 1 to 1000 characters. Nobody can edit or delete them in the app.';
-- A chat's messages in order, and its latest message for the Chats list.
create index on public.messages (conversation_id, created_at);

-- THE HELPER: true if the signed-in user is in this chat. The members policy below needs to read
-- conversation_members to decide who may read conversation_members; a policy can't do that
-- itself (it would check itself forever), so this runs with the owner's rights. It sits in
-- `private`, next to W8-01's helper, so the app can't call it.
create function private.is_member(p_conversation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1 from public.conversation_members
        where conversation_id = p_conversation_id and user_id = auth.uid()
    );
$$;
comment on function private.is_member is 'True if the signed-in user is a member of this conversation.';
revoke execute on function private.is_member from public, anon;
grant execute on function private.is_member to authenticated;

-- WHO MAY DO WHAT: logged-out users get nothing. Signed-in users read the chats they're in,
-- send messages (only the chat and the text: the sender is filled in), and mark chats read.
-- Nobody inserts conversations or members, and nobody edits or deletes messages.
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;
revoke all on public.conversations, public.conversation_members, public.messages from anon, authenticated;
grant select on public.conversations, public.conversation_members, public.messages to authenticated;
grant update (last_read_at) on public.conversation_members to authenticated;
grant insert (conversation_id, body) on public.messages to authenticated;

create policy "Members can see their chats"
    on public.conversations for select to authenticated
    using (private.is_member(id));
comment on policy "Members can see their chats" on public.conversations is 'Nobody can see a chat they''re not in.';

create policy "Members can see who else is in their chats"
    on public.conversation_members for select to authenticated
    using (private.is_member(conversation_id));
comment on policy "Members can see who else is in their chats" on public.conversation_members is 'Shows the other people in a chat, for its name and photos.';

create policy "Members can mark their own chats read"
    on public.conversation_members for update to authenticated
    using (auth.uid() = user_id) with check (auth.uid() = user_id);
comment on policy "Members can mark their own chats read" on public.conversation_members is 'Blocks changing anyone else''s read time.';

-- is_blocked_with is W8-01's helper: hides messages between people who blocked each other, both ways.
create policy "Members can read messages, except between blocked users"
    on public.messages for select to authenticated
    using (private.is_member(conversation_id) and not private.is_blocked_with(sender_id));
comment on policy "Members can read messages, except between blocked users" on public.messages is
    'Only a chat''s members read its messages; messages from someone you blocked, or who blocked you, are hidden.';

create policy "Members can send messages as themselves"
    on public.messages for insert to authenticated
    with check (auth.uid() = sender_id and private.is_member(conversation_id));
comment on policy "Members can send messages as themselves" on public.messages is 'Blocks posting in a chat you''re not in, or as someone else.';

-- REALTIME: new messages arrive live. Realtime applies the read policy above, so a phone only
-- hears messages from chats it's in, and not from blocked people.
alter publication supabase_realtime add table public.messages;

-- GAME CHATS: a game gets its chat when it's posted. The host joins it through the trigger after
-- this one, because create_game adds the host as a joined player.
create function public.create_game_chat()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    insert into public.conversations (kind, game_id) values ('game', new.id);
    return new;
end;
$$;
comment on function public.create_game_chat is 'Creates the group chat of a new game.';
revoke execute on function public.create_game_chat from public, anon, authenticated;

create trigger create_game_chat
    after insert on public.games
    for each row execute function public.create_game_chat();

-- Joined players are in the game's chat. Joining or being promoted from the waitlist adds you;
-- leaving (or going back to the waitlist) removes you. Waitlisted players aren't in it yet.
create function public.sync_game_chat_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_conversation uuid;
begin
    if tg_op = 'DELETE' then
        delete from public.conversation_members m
        using public.conversations c
        where c.id = m.conversation_id and c.game_id = old.game_id and m.user_id = old.user_id;
        return old;
    end if;

    select id into v_conversation from public.conversations where game_id = new.game_id;
    if new.status = 'joined' then
        insert into public.conversation_members (conversation_id, user_id)
        values (v_conversation, new.user_id)
        on conflict do nothing;
    else
        delete from public.conversation_members
        where conversation_id = v_conversation and user_id = new.user_id;
    end if;
    return new;
end;
$$;
comment on function public.sync_game_chat_member is 'Keeps a game''s chat members the same as its joined players.';
revoke execute on function public.sync_game_chat_member from public, anon, authenticated;

create trigger sync_game_chat_member
    after insert or update of status or delete on public.game_players
    for each row execute function public.sync_game_chat_member();

-- DIRECT CHATS: returns your chat with this player, creating it the first time.
create function public.open_direct_conversation(p_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_user uuid := auth.uid();
    v_conversation uuid;
begin
    if v_user is null then
        raise exception 'Not signed in';
    end if;
    if p_user_id = v_user then
        raise exception 'You can''t message yourself';
    end if;
    -- Blocked either way looks the same as a missing player, so nobody learns they were blocked.
    if not exists (select 1 from public.profiles where id = p_user_id) or private.is_blocked_with(p_user_id) then
        raise exception 'Player not found';
    end if;

    -- Two taps at once (or both people at once) would each find no chat and create one.
    -- This lock makes the second wait for the first, then find its chat.
    perform pg_advisory_xact_lock(hashtext(least(v_user, p_user_id)::text || greatest(v_user, p_user_id)::text));

    select c.id into v_conversation
    from public.conversations c
    where c.kind = 'direct'
      and exists (select 1 from public.conversation_members where conversation_id = c.id and user_id = v_user)
      and exists (select 1 from public.conversation_members where conversation_id = c.id and user_id = p_user_id);

    if v_conversation is null then
        insert into public.conversations (kind) values ('direct') returning id into v_conversation;
        insert into public.conversation_members (conversation_id, user_id)
        values (v_conversation, v_user), (v_conversation, p_user_id);
    end if;

    return v_conversation;
end;
$$;
comment on function public.open_direct_conversation is 'Returns the direct chat between the signed-in user and this player, creating it the first time.';
revoke execute on function public.open_direct_conversation from public, anon;
grant execute on function public.open_direct_conversation to authenticated;

-- BACKFILL: games posted before this migration get their chat, with their joined players in it.
insert into public.conversations (kind, game_id)
select 'game', id from public.games;

insert into public.conversation_members (conversation_id, user_id)
select c.id, p.user_id
from public.game_players p
join public.conversations c on c.game_id = p.game_id
where p.status = 'joined';
