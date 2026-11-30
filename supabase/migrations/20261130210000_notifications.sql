-- W8-04: the notifications list and each phone's push token, plus the triggers that fill the list.
-- Needs W8-05 (it sets the `confirmed` status that one of these notifications is about).
-- Sending the push itself is W8-18 (supabase/functions/send-push/), which reads both tables.
--
-- Only the database writes notifications: the app can read its own and mark them read, nothing more.
-- Texts never include a time, because the database can't know the reader's timezone (times are
-- shown in the device timezone); the app can show the game's time when the row is opened.

-- ---------------------------------------------------------------------------------------------
-- TABLES
-- ---------------------------------------------------------------------------------------------

create table public.notifications (
    id uuid primary key default gen_random_uuid(),
    -- Who it's for. Deleting an account deletes its notifications.
    user_id uuid not null references public.profiles (id) on delete cascade,
    -- The app's NotificationType names (app/src/components/notification-row.tsx).
    type text not null constraint notifications_type check (type in (
        'game-cancelled', 'game-changed', 'waitlist-opened', 'player-joined', 'player-left-late',
        'starting-soon', 'game-confirmed', 'friend-playing', 'rate-host')),
    -- The game it's about; tapping the row opens it.
    game_id uuid references public.games (id) on delete cascade,
    -- The person it's about (who joined or left, the host who cancelled). Kept as empty if they
    -- delete their account, so the notification stays.
    actor_id uuid references public.profiles (id) on delete set null,
    title text not null,
    body text not null,
    read_at timestamptz,  -- empty means unread
    created_at timestamptz not null default now()
);
comment on table public.notifications is 'Each student''s in-app notification list. Written only by database triggers.';
-- The list is always "my notifications, newest first".
create index on public.notifications (user_id, created_at desc);

-- One row per phone (or reinstall) a student allowed notifications on. user_id fills itself in.
create table public.push_tokens (
    user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
    token text not null,
    platform text not null constraint push_tokens_platform check (platform in ('ios', 'android')),
    updated_at timestamptz not null default now(),
    primary key (user_id, token)
);
comment on table public.push_tokens is 'Expo push tokens: where send-push (W8-18) delivers a student''s notifications.';
-- send-push deletes dead tokens by token alone.
create index on public.push_tokens (token);

-- ---------------------------------------------------------------------------------------------
-- WHO MAY DO WHAT
-- ---------------------------------------------------------------------------------------------
-- Logged-out users get nothing. Notifications: read your own, and change only read_at (mark read).
-- Nobody signed in can add or delete one. Push tokens: read, add, refresh and remove your own.
alter table public.notifications enable row level security;
alter table public.push_tokens enable row level security;
revoke all on public.notifications, public.push_tokens from anon, authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant select, delete on public.push_tokens to authenticated;
-- The app saves with an upsert, which rewrites every column it sends, so token is in both lists.
-- updated_at isn't: the trigger below stamps it.
grant insert (token, platform), update (token, platform) on public.push_tokens to authenticated;

create policy "Users can read their own notifications"
    on public.notifications for select to authenticated
    using (auth.uid() = user_id);
comment on policy "Users can read their own notifications" on public.notifications is
    'Nobody can see anyone else''s notifications.';

create policy "Users can mark their own notifications read"
    on public.notifications for update to authenticated
    using (auth.uid() = user_id) with check (auth.uid() = user_id);
comment on policy "Users can mark their own notifications read" on public.notifications is
    'Only read_at can change (column grant above), and only on your own rows.';

create policy "Users can read their own push tokens"
    on public.push_tokens for select to authenticated
    using (auth.uid() = user_id);
create policy "Users can save their own push tokens"
    on public.push_tokens for insert to authenticated
    with check (auth.uid() = user_id);
create policy "Users can refresh their own push tokens"
    on public.push_tokens for update to authenticated
    using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users can remove their own push tokens"
    on public.push_tokens for delete to authenticated
    using (auth.uid() = user_id);

-- EVERY TIME A TOKEN IS SAVED:
--   * updated_at is stamped by the database, not sent by the phone.
--   * One phone, one account: if a new account saves a token another account already has
--     (someone signed out and a friend signed in on the same phone), the old account's row is
--     removed. Otherwise the phone would keep showing the first person's notifications.
-- `security definer`: the new account can't see or delete the old account's rows itself.
create function public.save_push_token()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    new.updated_at := now();
    delete from public.push_tokens where token = new.token and user_id <> new.user_id;
    return new;
end;
$$;
comment on function public.save_push_token is 'Stamps updated_at, and removes other accounts'' rows for the same push token.';
revoke execute on function public.save_push_token from public, anon, authenticated;

create trigger save_push_token
    before insert or update on public.push_tokens
    for each row execute function public.save_push_token();

-- ---------------------------------------------------------------------------------------------
-- HELPERS (in `private`, so nobody signed in can call them)
-- ---------------------------------------------------------------------------------------------

-- How a game is named in a notification: its sport, like "Soccer".
create function private.game_label(p_game_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
    select s.name from public.games g join public.sports s on s.code = g.sport where g.id = p_game_id;
$$;
revoke execute on function private.game_label from public, anon, authenticated;

-- "3 of 10 spots filled": the game's joined count right now.
create function private.spots_text(p_game_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
    select format('%s of %s spots filled',
                  (select count(*) from public.game_players p where p.game_id = g.id and p.status = 'joined'),
                  g.max_players)
    from public.games g where g.id = p_game_id;
$$;
revoke execute on function private.spots_text from public, anon, authenticated;

-- True if the two people blocked each other, either way. (private.is_blocked_with only compares
-- with the signed-in user; inside a trigger we need any two people.)
create function private.blocked_between(a uuid, b uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
    select exists (
        select 1 from public.blocks
        where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a)
    );
$$;
revoke execute on function private.blocked_between from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- TRIGGER 1: PLAYERS JOIN, LEAVE, OR GET A SPOT FROM THE WAITLIST
-- ---------------------------------------------------------------------------------------------
-- Runs after every change to game_players, so it covers join_game, leave_game, the waitlist
-- promotion and the block trigger alike (the same reason W8-05's status trigger is on this table).
--   * someone becomes joined (new, or promoted)   -> the host gets player-joined
--   * a waitlisted player is promoted             -> that player gets waitlist-opened
--   * a joined player leaves                      -> the host gets player-left-late
-- The host's own changes (creating the game adds them as joined) never notify anyone.
-- No player-left-late when the two blocked each other: that "leave" is the block trigger, and
-- telling the host would hint that a block happened (blocks are invisible, ADR 0009).
create function public.notify_player_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_game public.games;
    v_name text;
    v_label text;
    v_old public.player_status := case when tg_op = 'UPDATE' then old.status end;
begin
    if new.status is not distinct from v_old then
        return null;  -- nothing really changed
    end if;

    select * into v_game from public.games where id = new.game_id;
    if v_game.host_id is null or v_game.host_id = new.user_id or v_game.status = 'cancelled' then
        return null;  -- no host to tell, the host's own row, or the game is off
    end if;

    select display_name into v_name from public.profiles where id = new.user_id;
    v_label := private.game_label(new.game_id);

    if new.status = 'joined' then
        insert into public.notifications (user_id, type, game_id, actor_id, title, body)
        values (v_game.host_id, 'player-joined', new.game_id, new.user_id,
                format('%s joined your game', v_name),
                format('%s in %s.', private.spots_text(new.game_id), v_label));

        if v_old = 'waitlisted' then
            insert into public.notifications (user_id, type, game_id, title, body)
            values (new.user_id, 'waitlist-opened', new.game_id,
                    format('A spot opened in %s', v_label),
                    'You''re off the waitlist and in the game.');
        end if;

    elsif v_old = 'joined' and not private.blocked_between(v_game.host_id, new.user_id) then
        insert into public.notifications (user_id, type, game_id, actor_id, title, body)
        values (v_game.host_id, 'player-left-late', new.game_id, new.user_id,
                format('%s left your game', v_name),
                format('%s is down to %s.', v_label, private.spots_text(new.game_id)));
    end if;

    return null;  -- an "after" trigger's return value is ignored
end;
$$;
comment on function public.notify_player_change is 'Notifies the host when someone joins or leaves, and a waitlisted player when they get a spot.';
revoke execute on function public.notify_player_change from public, anon, authenticated;

create trigger notify_player_change
    after insert or update of status on public.game_players
    for each row execute function public.notify_player_change();

-- ---------------------------------------------------------------------------------------------
-- TRIGGER 2: A GAME IS CANCELLED OR CONFIRMED
-- ---------------------------------------------------------------------------------------------
--   * cancelled -> every joined and waitlisted player except the host gets game-cancelled
--   * open -> confirmed -> every joined player gets game-confirmed, once per game: if it drops
--     back to open and confirms again, people who were already told aren't told twice.
create function public.notify_game_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_label text := private.game_label(new.id);
begin
    if new.status = 'cancelled' and old.status <> 'cancelled' then
        insert into public.notifications (user_id, type, game_id, actor_id, title, body)
        select p.user_id, 'game-cancelled', new.id, new.host_id,
               format('%s was cancelled', v_label),
               'The host cancelled this game.'
        from public.game_players p
        where p.game_id = new.id
          and p.status in ('joined', 'waitlisted')
          and p.user_id is distinct from new.host_id;

    elsif new.status = 'confirmed' and old.status = 'open' then
        insert into public.notifications (user_id, type, game_id, title, body)
        select p.user_id, 'game-confirmed', new.id,
               format('%s is confirmed', v_label),
               format('%s. It''s happening.', private.spots_text(new.id))
        from public.game_players p
        where p.game_id = new.id
          and p.status = 'joined'
          and not exists (
              select 1 from public.notifications n
              where n.user_id = p.user_id and n.game_id = new.id and n.type = 'game-confirmed'
          );
    end if;

    return null;
end;
$$;
comment on function public.notify_game_status is 'Notifies players when their game is cancelled or confirmed.';
revoke execute on function public.notify_game_status from public, anon, authenticated;

create trigger notify_game_status
    after update of status on public.games
    for each row execute function public.notify_game_status();
