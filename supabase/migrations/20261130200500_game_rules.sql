-- W8-05: game rules in the database (Felipe, Nov 25).
--   1. A game can start at most 14 days from now.
--   2. A game has 2 to 30 players.
--   3. A game is "confirmed" once at least half its spots are filled (rounded up, minimum 2),
--      and goes back to "open" if people leave and it drops below that.
--   4. Hosts can no longer edit their game's row directly; only the database functions change games.
-- The app checks 1 and 2 too (app/src/features/create-game/), with the same wording, but the
-- database is what really enforces them.

-- ---------------------------------------------------------------------------------------------
-- 4. NO DIRECT EDITS TO GAMES
-- ---------------------------------------------------------------------------------------------

-- Since W3-04 a host could update any column of their own game straight from the app's API:
-- move it 60 days out, set 50 players, or mark it confirmed by hand, skipping every rule here.
-- The app never does this (it only reads games and calls the RPCs), so we close it: no update
-- policy means RLS refuses every update, and revoking the right says the same at the grant level.
-- The RPCs and triggers below run with the owner's rights, so they still work. If an "edit game"
-- screen comes later, it gets its own RPC that checks these same rules.
drop policy "Hosts can update their own games" on public.games;
revoke insert, update, delete on public.games from anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 1 + 2. CREATE_GAME CHECKS THE DATE AND THE PLAYER COUNT
-- ---------------------------------------------------------------------------------------------

-- The table itself only allowed max_players > 0. Tighten it to 2-30, so no game breaks the rule,
-- however it got in.
alter table public.games drop constraint games_max_players_check;
alter table public.games add constraint games_max_players_check check (max_players between 2 and 30);

-- Same as W3-05, plus the two checks marked NEW. They come before the insert so the app gets a
-- clear message instead of the table's constraint error.
create or replace function public.create_game(
    p_sport text,
    p_location_id uuid,
    p_starts_at timestamptz,
    p_duration_minutes int,
    p_max_players int,
    p_skill_level public.skill_level,
    p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_user uuid := auth.uid();
    v_game_id uuid;
begin
    if v_user is null then
        raise exception 'Not signed in';
    end if;
    if p_starts_at <= now() then
        raise exception 'Start time must be in the future';
    end if;
    if p_starts_at > now() + interval '14 days' then  -- NEW
        raise exception 'Games can be up to 14 days ahead';
    end if;
    if p_duration_minutes not in (60, 90, 120) then
        raise exception 'Duration must be 60, 90 or 120 minutes';
    end if;
    if p_max_players is null or p_max_players not between 2 and 30 then  -- NEW
        raise exception 'Players must be between 2 and 30';
    end if;

    insert into public.games (host_id, sport, location_id, starts_at, duration_minutes, skill_level, max_players, notes)
    values (v_user, p_sport, p_location_id, p_starts_at, p_duration_minutes, p_skill_level, p_max_players,
            nullif(trim(p_notes), ''))  -- the app sends '' for no notes; store null
    returning id into v_game_id;

    insert into public.game_players (game_id, user_id, status)
    values (v_game_id, v_user, 'joined');

    return v_game_id;
end;
$$;
comment on function public.create_game is 'Posts a game with the signed-in user as host and first joined player. Starts within 14 days, 2-30 players. Returns the game id.';

-- ---------------------------------------------------------------------------------------------
-- 3. CONFIRMED STATUS
-- ---------------------------------------------------------------------------------------------

-- How many joined players a game needs to be confirmed: half its spots, rounded up, at least 2.
-- 10 players -> 5, 3 players -> 2, 2 players -> 2.
create function private.confirm_threshold(p_max_players int)
returns int
language sql
immutable
set search_path = ''
as $$
    select greatest(2, ceil(p_max_players / 2.0)::int);
$$;
comment on function private.confirm_threshold is 'Joined players a game needs to be confirmed: half its spots rounded up, at least 2.';
revoke execute on function private.confirm_threshold from public, anon, authenticated;

-- Sets a game to confirmed or open from how many players are joined right now.
-- Only switches between those two: a cancelled, full or completed game is left as it is.
create function private.refresh_game_status(p_game_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
    v_joined int;
begin
    select count(*) into v_joined
    from public.game_players
    where game_id = p_game_id and status = 'joined';

    update public.games
    set status = case when v_joined >= private.confirm_threshold(max_players)
                      then 'confirmed'::public.game_status
                      else 'open'::public.game_status end
    where id = p_game_id
      and status in ('open', 'confirmed');
end;
$$;
comment on function private.refresh_game_status is 'Sets a game to confirmed or open from its joined count. Leaves cancelled, full and completed games alone.';
revoke execute on function private.refresh_game_status from public, anon, authenticated;

-- THE TRIGGER: runs after any change to a game's players, whoever made it. That's why this is a
-- trigger and not a line in each RPC: players join and leave through join_game, leave_game, the
-- waitlist promotion and the block trigger (leave_games_on_block), and this covers all of them,
-- plus any new way added later.
-- `security definer`: the player who joined has no right to update the game, so this runs with
-- the owner's rights. It only ever changes the status of the game whose players changed.
create function public.sync_game_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    -- On delete there is no `new` row, so use `old` to know which game it was.
    perform private.refresh_game_status(coalesce(new.game_id, old.game_id));
    return null;  -- an "after" trigger's return value is ignored
end;
$$;
comment on function public.sync_game_status is 'Keeps games.status confirmed or open as players join and leave.';
revoke execute on function public.sync_game_status from public, anon, authenticated;

create trigger sync_game_status
    after insert or update of status or delete on public.game_players
    for each row execute function public.sync_game_status();

-- Games that already exist: set their status once, with the same rule.
select private.refresh_game_status(id) from public.games where status in ('open', 'confirmed');
