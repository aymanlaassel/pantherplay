-- Block and chat rules (decided Nov 30, see docs/adr/0009-invisible-blocks-and-dm-privacy.md).
-- Builds on W8-01 (blocks), W8-02 (friendships) and W8-03 (chat). In short:
--   1. Blocking someone takes them out of your upcoming games, and you out of theirs.
--   2. Blocks are invisible: the two people see each other as "not found", and a friend request
--      between them looks like it was sent, so nobody can tell they were blocked.
--   3. Each student picks who can start a direct chat with them: friends only (default) or everyone.
--   4. In a game's group chat, messages between blocked people still show, but without the
--      sender's name or photo. In a direct chat they stay hidden (unchanged from W8-03).

-- ---------------------------------------------------------------------------------------------
-- 1. BLOCKING REMOVES FROM GAMES
-- ---------------------------------------------------------------------------------------------

-- THE SHARED STEP: give the open spot of a game to the first waitlisted player.
-- leave_game used to do this itself; now leave_game and the block trigger below both call this,
-- so the rule lives in one place. The caller must already hold the game's lock (`for update`).
-- It sits in `private` and nobody signed in may call it: only the database's own functions do.
create function private.promote_from_waitlist(p_game_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
    v_game public.games;
    v_joined int;
begin
    select * into v_game from public.games where id = p_game_id;
    if not found or v_game.status = 'cancelled' then
        return;  -- no game, or it's off: nobody to promote
    end if;

    select count(*) into v_joined
    from public.game_players
    where game_id = p_game_id and status = 'joined';

    if v_joined < v_game.max_players then
        update public.game_players
        set status = 'joined'
        where game_id = p_game_id
          and user_id = (
              select user_id from public.game_players
              where game_id = p_game_id and status = 'waitlisted'
              order by joined_at, user_id  -- earliest first
              limit 1
          );
    end if;
end;
$$;
comment on function private.promote_from_waitlist is 'Gives an open spot in a game to its earliest waitlisted player. The caller holds the game''s lock.';
revoke execute on function private.promote_from_waitlist from public, anon, authenticated;

-- LEAVE: same as W3-05, but the promotion step is the shared function above.
create or replace function public.leave_game(p_game_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_user uuid := auth.uid();
    v_current public.player_status;
begin
    if v_user is null then
        raise exception 'Not signed in';
    end if;

    -- Same lock as join_game, so a leave and a join can't count spots at the same time.
    perform 1 from public.games where id = p_game_id for update;
    if not found then
        raise exception 'Game not found';
    end if;

    select status into v_current
    from public.game_players
    where game_id = p_game_id and user_id = v_user;
    if v_current is null or v_current = 'left' then
        return;  -- not in the game: nothing to do
    end if;

    update public.game_players
    set status = 'left'
    where game_id = p_game_id and user_id = v_user;

    -- Promote only if a spot really opened.
    if v_current = 'joined' then
        perform private.promote_from_waitlist(p_game_id);
    end if;
end;
$$;
comment on function public.leave_game is 'Marks the signed-in user as left and promotes the earliest waitlisted player into the open spot.';

-- THE TRIGGER: when someone blocks someone, whichever of the two is a player (joined or
-- waitlisted) in an upcoming game hosted by the other is marked as left, exactly like leave_game.
-- Games that already started, or were cancelled, are left alone. Leaving the game also takes them
-- out of its group chat, through W8-03's sync_game_chat_member trigger on game_players.
-- `security definer`: the blocker has no rights to change game_players, so this runs with the
-- owner's rights. It only ever touches rows of the two people in the new block.
create function public.leave_games_on_block()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_row record;
    v_current public.player_status;
begin
    for v_row in
        select p.game_id, p.user_id
        from public.game_players p
        join public.games g on g.id = p.game_id
        where p.status in ('joined', 'waitlisted')
          and g.status <> 'cancelled'
          and g.starts_at > now()
          and ((g.host_id = new.blocker_id and p.user_id = new.blocked_id)
            or (g.host_id = new.blocked_id and p.user_id = new.blocker_id))
        order by p.game_id  -- always lock games in the same order, so two blocks can't wait on each other
    loop
        -- Same lock as join_game and leave_game, then read the status again: it may have
        -- changed while we waited for the lock.
        perform 1 from public.games where id = v_row.game_id for update;
        select status into v_current
        from public.game_players
        where game_id = v_row.game_id and user_id = v_row.user_id;

        if v_current in ('joined', 'waitlisted') then
            update public.game_players
            set status = 'left'
            where game_id = v_row.game_id and user_id = v_row.user_id;

            if v_current = 'joined' then
                perform private.promote_from_waitlist(v_row.game_id);
            end if;
        end if;
    end loop;
    return new;
end;
$$;
comment on function public.leave_games_on_block is 'When one person blocks another, removes each of them from the other''s upcoming games and fills the spot from the waitlist.';
revoke execute on function public.leave_games_on_block from public, anon, authenticated;

create trigger leave_games_on_block
    after insert on public.blocks
    for each row execute function public.leave_games_on_block();

-- ---------------------------------------------------------------------------------------------
-- 2. BLOCKS ARE INVISIBLE
-- ---------------------------------------------------------------------------------------------

-- PROFILES: two people who blocked each other (either way) can't read each other's profile, so
-- the player page says "not found", the same as for a deleted account. In lists that show other
-- people (a game's players, a chat's senders) their profile comes back empty and the app shows
-- "Hidden player". Your own profile is always visible to you (you can't block yourself).
drop policy "Signed-in users can read profiles" on public.profiles;
create policy "Signed-in users can read profiles, except between blocked users"
    on public.profiles for select to authenticated
    using (not private.is_blocked_with(id));
comment on policy "Signed-in users can read profiles, except between blocked users" on public.profiles is
    'Lets players see each other. Someone you blocked, or who blocked you, looks like they don''t exist.';

-- THE BLOCKED LIST: Settings > Blocked players shows who you blocked, with name and photo. The
-- policy above now hides those profiles, so this function reads them with the owner's rights.
-- It only returns people the signed-in user blocked themselves, who they already know about.
create function public.get_blocked_players()
returns table (id uuid, display_name text, avatar_url text, campus public.campus)
language sql
stable
security definer
set search_path = ''
as $$
    select p.id, p.display_name, p.avatar_url, p.campus
    from public.blocks b
    join public.profiles p on p.id = b.blocked_id
    where b.blocker_id = auth.uid()
    order by b.created_at desc;  -- most recent first
$$;
comment on function public.get_blocked_players is 'The players the signed-in user blocked, most recent first, for the Blocked players screen.';
revoke execute on function public.get_blocked_players from public, anon;
grant execute on function public.get_blocked_players to authenticated;

-- FRIEND REQUESTS: sent only through this function from now on.
-- With a direct insert, a request to someone who blocked you fails with a permission error,
-- which tells you that you were blocked. This function answers exactly the same way whether
-- the request was saved, was already there, or was quietly dropped because of a block (or
-- because the player doesn't exist): it returns nothing and raises nothing.
create function public.send_friend_request(p_addressee_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_user uuid := auth.uid();
begin
    if v_user is null then
        raise exception 'Not signed in';
    end if;

    -- Blocked either way, or no such player: do nothing, and say nothing.
    if not exists (select 1 from public.profiles where id = p_addressee_id)
       or private.is_blocked_with(p_addressee_id) then
        return;
    end if;

    -- Always starts pending. `on conflict do nothing`: if there's already a request or
    -- friendship between the two (either way round), keep it as it is.
    -- Asking yourself still fails, on the table's friendships_not_yourself check.
    insert into public.friendships (requester_id, addressee_id)
    values (v_user, p_addressee_id)
    on conflict do nothing;
end;
$$;
comment on function public.send_friend_request is 'Sends a friend request from the signed-in user. Looks the same whether it was saved, already existed, or was dropped because of a block.';
revoke execute on function public.send_friend_request from public, anon;
grant execute on function public.send_friend_request to authenticated;

-- No more direct inserts: the function above is the only way in, so there's one place that
-- checks blocks and nothing that can fail differently. Accepting, declining and removing are unchanged.
revoke insert on public.friendships from authenticated;
drop policy "Users can send requests, except to or from someone blocked" on public.friendships;

-- ---------------------------------------------------------------------------------------------
-- 3. WHO CAN MESSAGE ME
-- ---------------------------------------------------------------------------------------------

-- Friends only by default. Students change it on their own row through the existing
-- "Users can update their own profile" policy (profiles has no column limits, so it covers this one).
create type public.dm_privacy as enum ('friends', 'everyone');
alter table public.profiles add column dm_privacy public.dm_privacy not null default 'friends';
comment on column public.profiles.dm_privacy is 'Who can start a direct chat with this student: accepted friends only, or everyone.';

-- DIRECT CHATS: same as W8-03, plus the setting. Chats that already exist keep working; the
-- setting only decides whether a new one can be started. Being refused looks the same as a
-- missing player ("Player not found"), like a block does, so it doesn't say why.
create or replace function public.open_direct_conversation(p_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_user uuid := auth.uid();
    v_conversation uuid;
    v_privacy public.dm_privacy;
begin
    if v_user is null then
        raise exception 'Not signed in';
    end if;
    if p_user_id = v_user then
        raise exception 'You can''t message yourself';
    end if;
    -- Blocked either way looks the same as a missing player, so nobody learns they were blocked.
    select dm_privacy into v_privacy from public.profiles where id = p_user_id;
    if not found or private.is_blocked_with(p_user_id) then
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

    if v_conversation is not null then
        return v_conversation;  -- an existing chat always opens
    end if;

    -- A new chat: if they take messages from friends only, you must be an accepted friend.
    if v_privacy = 'friends' and not exists (
        select 1 from public.friendships
        where status = 'accepted'
          and ((requester_id = v_user and addressee_id = p_user_id)
            or (requester_id = p_user_id and addressee_id = v_user))
    ) then
        raise exception 'Player not found';
    end if;

    insert into public.conversations (kind) values ('direct') returning id into v_conversation;
    insert into public.conversation_members (conversation_id, user_id)
    values (v_conversation, v_user), (v_conversation, p_user_id);

    return v_conversation;
end;
$$;
comment on function public.open_direct_conversation is 'Returns the direct chat between the signed-in user and this player, creating it the first time if their "who can message me" setting allows it.';

-- ---------------------------------------------------------------------------------------------
-- 4. GROUP CHATS SHOW BLOCKED MESSAGES, WITHOUT THE SENDER
-- ---------------------------------------------------------------------------------------------

-- In a game chat everyone needs to follow the plan ("moved to court 2"), so messages from
-- someone you blocked (or who blocked you) still show there. Their profile is hidden by the
-- profiles policy above, so the app shows them as "Hidden player". In a direct chat they stay
-- hidden, as before. Realtime uses this policy too.
-- Note: the row still carries sender_id (a random id, not a name). See the ADR for why that's OK.
drop policy "Members can read messages, except between blocked users" on public.messages;
create policy "Members can read messages; direct chats hide blocked users"
    on public.messages for select to authenticated
    using (
        private.is_member(conversation_id)
        and (
            not private.is_blocked_with(sender_id)
            or exists (select 1 from public.conversations c where c.id = conversation_id and c.kind = 'game')
        )
    );
comment on policy "Members can read messages; direct chats hide blocked users" on public.messages is
    'Only a chat''s members read its messages. In a direct chat, messages from someone you blocked, or who blocked you, are hidden; in a game chat they show without the sender''s profile.';
