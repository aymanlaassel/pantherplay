-- W8-35: hosts can edit their game (Felipe, Dec 1). The edit screen itself is W8-36.
--   1. update_game: host only. Changes the time, spot, duration, skill level, max players and notes,
--      with the same rules as create_game (14 days, 2-30 players, sport fits the spot, spot free).
--      Max players can't go below the players already joined. Cancelled or started games can't
--      be edited. The sport can't be changed: the players joined for that sport.
--   2. A trigger tells every joined and waitlisted player (not the host) when the time or the spot
--      changes, with a game-changed notification, the same way game-cancelled works (W8-04).

-- ---------------------------------------------------------------------------------------------
-- 1. UPDATE_GAME
-- ---------------------------------------------------------------------------------------------

-- The app sends every field, like the Create game form does; unchanged ones just stay the same.
create function public.update_game(
    p_game_id uuid,
    p_location_id uuid,
    p_starts_at timestamptz,
    p_duration_minutes int,
    p_max_players int,
    p_skill_level public.skill_level,
    p_notes text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_user uuid := auth.uid();
    v_game public.games;
    v_joined int;
begin
    if v_user is null then
        raise exception 'Not signed in';
    end if;

    -- Lock the game, like join_game and leave_game: nobody can join or leave while it's being
    -- edited, so the joined count below stays true until the edit is saved.
    select * into v_game from public.games where id = p_game_id for update;
    if not found then
        raise exception 'Game not found';
    end if;
    -- `is distinct from`, not `<>`: if a game has no host, `<>` gives null and would let anyone through.
    if v_game.host_id is distinct from v_user then
        raise exception 'Only the host can edit this game';
    end if;
    if v_game.status = 'cancelled' then
        raise exception 'Game is cancelled';
    end if;
    if v_game.starts_at <= now() or v_game.status = 'completed' then
        raise exception 'Game has already started';
    end if;

    -- The same checks as create_game, with the same messages.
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

    -- Nobody already in loses their spot because of an edit.
    select count(*) into v_joined
    from public.game_players
    where game_id = p_game_id and status = 'joined';
    if p_max_players < v_joined then
        raise exception 'Max players can''t be below the % players already joined', v_joined;
    end if;

    -- The game keeps its sport, so the new spot must be for it. p_game_id is passed so the game
    -- doesn't count as clashing with itself (moving it by 30 minutes is fine).
    perform private.check_sport_fits_spot(p_location_id, v_game.sport);
    perform private.check_spot_free(p_location_id, p_starts_at, p_duration_minutes, p_game_id);

    update public.games
    set location_id = p_location_id,
        starts_at = p_starts_at,
        duration_minutes = p_duration_minutes,
        max_players = p_max_players,
        skill_level = p_skill_level,
        notes = nullif(trim(p_notes), '')  -- the app sends '' for no notes; store null
    where id = p_game_id;

    -- More spots than before: the waitlist moves up, earliest first, one per new spot (the same
    -- helper leave_game uses). Each promotion notifies like any other (W8-04).
    for i in 1 .. greatest(p_max_players - v_game.max_players, 0) loop
        perform private.promote_from_waitlist(p_game_id);
    end loop;

    -- Max players sets how many are needed to confirm, so check the status again (W8-05).
    perform private.refresh_game_status(p_game_id);
end;
$$;
comment on function public.update_game is 'Host only: changes a game''s time, spot, duration, skill level, max players and notes, with create_game''s rules. Not below the joined count; not for cancelled or started games.';

revoke execute on function public.update_game from public, anon;
grant execute on function public.update_game to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 2. GAME-CHANGED NOTIFICATIONS
-- ---------------------------------------------------------------------------------------------
-- A trigger, like notify_game_status: it fires on the row change itself, whatever made it.
-- Only the time and the spot matter to players; a new note or skill level doesn't notify anyone.
-- Like every notification, the text has no time in it (the database doesn't know the reader's
-- timezone); the app shows the new time when the row is opened.
create function public.notify_game_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_time boolean := new.starts_at is distinct from old.starts_at;
    v_spot boolean := new.location_id is distinct from old.location_id;
    v_place text;
    v_body text;
begin
    if not (v_time or v_spot) or new.status = 'cancelled' then
        return null;
    end if;

    select name into v_place from public.locations where id = new.location_id;
    v_body := case
        when v_time and v_spot then format('The host changed the time and moved it to %s.', v_place)
        when v_spot then format('The host moved it to %s.', v_place)
        else 'The host changed the time. Open the game to see it.'
    end;

    insert into public.notifications (user_id, type, game_id, actor_id, title, body)
    select p.user_id, 'game-changed', new.id, new.host_id,
           format('%s was changed', private.game_label(new.id)),
           v_body
    from public.game_players p
    where p.game_id = new.id
      and p.status in ('joined', 'waitlisted')
      and p.user_id is distinct from new.host_id;

    return null;  -- an "after" trigger's return value is ignored
end;
$$;
comment on function public.notify_game_changed is 'Notifies joined and waitlisted players (not the host) when their game''s time or spot changes.';
revoke execute on function public.notify_game_changed from public, anon, authenticated;

create trigger notify_game_changed
    after update of starts_at, location_id on public.games
    for each row execute function public.notify_game_changed();
