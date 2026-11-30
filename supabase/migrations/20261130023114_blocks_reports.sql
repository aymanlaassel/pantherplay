-- W8-01: block and report players, and hide games between people who blocked each other.
-- Required by the App Store. The app's calls are in app/src/api/safety.ts.

-- BLOCKS: one row per "I blocked you". blocker_id fills itself in with the signed-in user.
create table public.blocks (
    blocker_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
    blocked_id uuid not null references public.profiles (id) on delete cascade,
    created_at timestamptz not null default now(),
    primary key (blocker_id, blocked_id),
    constraint blocks_not_yourself check (blocker_id <> blocked_id)
);
comment on table public.blocks is 'Who blocked whom. Games between the two are hidden both ways.';
-- The primary key finds who I blocked; this finds who blocked me.
create index on public.blocks (blocked_id);

-- REPORTS: written by the app, read only by the team in the Supabase dashboard.
create type public.report_target as enum ('user', 'game', 'message');
create type public.report_reason as enum ('spam', 'harassment', 'unsafe', 'inappropriate', 'other');

create table public.reports (
    id uuid primary key default gen_random_uuid(),
    -- Kept (as null) if the reporter deletes their account, so the team can still review it.
    reporter_id uuid default auth.uid() references public.profiles (id) on delete set null,
    target_type public.report_target not null,
    -- A user, game or message id. No foreign key: it points to a different table for each type,
    -- and the report should stay even if what it's about gets deleted.
    target_id uuid not null,
    reason public.report_reason not null,
    details text constraint reports_details_length check (char_length(details) <= 500),
    created_at timestamptz not null default now()
);
comment on table public.reports is 'Reports of players, games and messages, for the team to review in the dashboard.';

-- WHO MAY DO WHAT: logged-out users get nothing. Signed-in users can read, add and remove blocks
-- (RLS below limits that to their own), and can only add reports: nobody reads them in the app.
alter table public.blocks enable row level security;
alter table public.reports enable row level security;
revoke all on public.blocks, public.reports from anon, authenticated;
grant select, insert, delete on public.blocks to authenticated;
grant insert on public.reports to authenticated;

create policy "Users can see who they blocked"
    on public.blocks for select to authenticated
    using (auth.uid() = blocker_id);
comment on policy "Users can see who they blocked" on public.blocks is 'Nobody can see who blocked them.';

create policy "Users can block for themselves"
    on public.blocks for insert to authenticated
    with check (auth.uid() = blocker_id);
comment on policy "Users can block for themselves" on public.blocks is 'Blocks adding a block as someone else.';

create policy "Users can unblock their own blocks"
    on public.blocks for delete to authenticated
    using (auth.uid() = blocker_id);
comment on policy "Users can unblock their own blocks" on public.blocks is 'Blocks removing anyone else''s block.';

create policy "Users can report as themselves"
    on public.reports for insert to authenticated
    with check (auth.uid() = reporter_id);
comment on policy "Users can report as themselves" on public.reports is 'Blocks reporting as someone else.';

-- THE HELPER: true if the signed-in user and `other` blocked each other, either way.
-- A policy runs as the user, who can't read blocks made against them, so this runs with the
-- owner's rights (`security definer`). It lives in `private`, a schema the API doesn't expose,
-- so the app can't call it to find out who blocked them; only the policies and RPCs use it.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create function private.is_blocked_with(other uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1 from public.blocks
        where (blocker_id = auth.uid() and blocked_id = other)
           or (blocker_id = other and blocked_id = auth.uid())
    );
$$;
comment on function private.is_blocked_with is 'True if the signed-in user blocked `other` or was blocked by them.';
revoke execute on function private.is_blocked_with from public, anon;
grant execute on function private.is_blocked_with to authenticated;

-- GAMES: hide games hosted by someone you blocked, or who blocked you. Realtime uses this
-- policy too, so hidden games don't arrive live either.
drop policy "Signed-in users can read games" on public.games;
create policy "Signed-in users can read games, except between blocked users"
    on public.games for select to authenticated
    using (not private.is_blocked_with(host_id));
comment on policy "Signed-in users can read games, except between blocked users" on public.games is
    'Powers Discover and Map. Games whose host blocked you, or whom you blocked, are hidden.';

-- JOIN: same as W3-05, plus one check. join_game runs with the owner's rights, so the policy
-- above doesn't apply inside it. It answers "Game not found", as if the game didn't exist,
-- so nobody learns that they were blocked.
create or replace function public.join_game(p_game_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_user uuid := auth.uid();
    v_game public.games;
    v_current public.player_status;
    v_joined int;
    v_status public.player_status;
begin
    if v_user is null then
        raise exception 'Not signed in';
    end if;

    -- Lock the game row: if two people join at the same moment, the second waits here
    -- until the first is done, then counts again. This is what stops overbooking.
    select * into v_game from public.games where id = p_game_id for update;
    if not found or private.is_blocked_with(v_game.host_id) then
        raise exception 'Game not found';
    end if;
    if v_game.status = 'cancelled' then
        raise exception 'Game is cancelled';
    end if;
    if v_game.starts_at <= now() then
        raise exception 'Game has already started';
    end if;

    -- Already in: answer with their current place, don't add a second row.
    select status into v_current
    from public.game_players
    where game_id = p_game_id and user_id = v_user;
    if v_current in ('joined', 'waitlisted') then
        return v_current;
    end if;

    select count(*) into v_joined
    from public.game_players
    where game_id = p_game_id and status = 'joined';

    v_status := case when v_joined < v_game.max_players then 'joined' else 'waitlisted' end;

    -- New player: insert. Someone who left earlier: reuse their row, back of the line.
    insert into public.game_players (game_id, user_id, status)
    values (p_game_id, v_user, v_status)
    on conflict (game_id, user_id) do update
        set status = excluded.status, joined_at = now();

    return v_status;
end;
$$;
comment on function public.join_game is 'Joins the signed-in user to a game. Returns joined, or waitlisted if the game is full. Games between blocked users are "not found".';
