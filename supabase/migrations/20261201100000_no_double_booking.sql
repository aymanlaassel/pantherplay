-- W8-33: no two games at the same spot at the same time (QA, Ricky, Nov 30).
-- Two games overlap when one starts before the other ends. Back-to-back is fine: a game that starts
-- exactly when another ends doesn't overlap it. Cancelled games don't count, so cancelling frees the slot.
--
-- Why a check inside create_game and not a table constraint: since W8-05 the app can't write to
-- games directly, so the RPCs are the only way in. The check lives in its own helper so the
-- coming update_game (W8-35) can run the same one.

-- ---------------------------------------------------------------------------------------------
-- THE CHECK
-- ---------------------------------------------------------------------------------------------

-- Raises 'That spot is already booked then' if a game that isn't cancelled overlaps this time
-- at this spot. p_ignore_game is the game being edited (W8-35), so it doesn't clash with itself.
--
-- It first locks the spot's row (`for update`): if two people post at the same spot at the same
-- moment, the second waits here until the first is saved, then sees it. Without the lock both
-- could check, both find the slot free, and both get in. It's the same idea as join_game's lock.
create function private.check_spot_free(
    p_location_id uuid,
    p_starts_at timestamptz,
    p_duration_minutes int,
    p_ignore_game uuid default null
)
returns void
language plpgsql
set search_path = ''
as $$
begin
    perform 1 from public.locations where id = p_location_id for update;
    if not found then
        raise exception 'Location not found';
    end if;

    if exists (
        select 1 from public.games g
        where g.location_id = p_location_id
          and g.status <> 'cancelled'
          and g.id is distinct from p_ignore_game
          -- Overlap: each one starts before the other ends. `<` (not `<=`) lets back-to-back through.
          and g.starts_at < p_starts_at + make_interval(mins => p_duration_minutes)
          and p_starts_at < g.starts_at + make_interval(mins => g.duration_minutes)
    ) then
        raise exception 'That spot is already booked then';
    end if;
end;
$$;
comment on function private.check_spot_free is 'Raises "That spot is already booked then" if a game that isn''t cancelled overlaps this time at this spot. Locks the spot first.';
revoke execute on function private.check_spot_free from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- CREATE_GAME RUNS IT
-- ---------------------------------------------------------------------------------------------

-- Same as W8-05, plus the line marked NEW. It runs after the other checks, so a bad time or
-- player count still gets its own message.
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
    if p_starts_at > now() + interval '14 days' then
        raise exception 'Games can be up to 14 days ahead';
    end if;
    if p_duration_minutes not in (60, 90, 120) then
        raise exception 'Duration must be 60, 90 or 120 minutes';
    end if;
    if p_max_players is null or p_max_players not between 2 and 30 then
        raise exception 'Players must be between 2 and 30';
    end if;
    perform private.check_spot_free(p_location_id, p_starts_at, p_duration_minutes);  -- NEW

    insert into public.games (host_id, sport, location_id, starts_at, duration_minutes, skill_level, max_players, notes)
    values (v_user, p_sport, p_location_id, p_starts_at, p_duration_minutes, p_skill_level, p_max_players,
            nullif(trim(p_notes), ''))  -- the app sends '' for no notes; store null
    returning id into v_game_id;

    insert into public.game_players (game_id, user_id, status)
    values (v_game_id, v_user, 'joined');

    return v_game_id;
end;
$$;
comment on function public.create_game is 'Posts a game with the signed-in user as host and first joined player. Starts within 14 days, 2-30 players, at a spot that is free then. Returns the game id.';
