-- W8-34: which sports each spot is for, so nobody hosts tennis on a basketball court (QA, Ricky, Nov 30).
--   1. A new table, location_sports: one row per (spot, sport) pair. Read-only to the app.
--   2. Filled for the 12 campus spots from their names.
--   3. create_game refuses a sport the spot isn't for. Create game only lists spots for the
--      chosen sport (app/src/features/create-game/), so normally nobody sees this message.
-- Like W8-33's check, this one is a helper so the coming update_game (W8-35) can run it too.

-- ---------------------------------------------------------------------------------------------
-- 1. THE TABLE
-- ---------------------------------------------------------------------------------------------

-- A "join table": a spot can host several sports, and a sport is played at several spots.
-- Deleting a spot or a sport removes its rows here.
create table public.location_sports (
    location_id uuid not null references public.locations (id) on delete cascade,
    sport text not null references public.sports (code) on delete cascade,
    primary key (location_id, sport)
);
comment on table public.location_sports is 'Which sports each spot is for. Create game lists only the spots for the chosen sport.';
-- Create game asks "which spots are for soccer?", so look up by sport too.
create index on public.location_sports (sport);

-- Same rules as locations and sports: signed-in users can read it, nobody in the app can change it.
-- New rows come from migrations, like the spots themselves.
alter table public.location_sports enable row level security;
revoke all on public.location_sports from anon, authenticated;
grant select on public.location_sports to authenticated;

create policy "Signed-in users can read location sports"
    on public.location_sports for select to authenticated using (true);
comment on policy "Signed-in users can read location sports" on public.location_sports is 'Read-only list.';

-- ---------------------------------------------------------------------------------------------
-- 2. THE 12 SPOTS (same names on both campuses, so each line below can match two spots)
-- ---------------------------------------------------------------------------------------------
insert into public.location_sports (location_id, sport)
select l.id, s.sport
from public.locations l
join (values
    ('Basketball Court',             'basketball'),  -- BBC
    ('Basketball Court 1',           'basketball'),  -- MMC
    ('Basketball Court 2',           'basketball'),
    ('Basketball Court 3',           'basketball'),
    ('Basketball Court 4',           'basketball'),
    ('Soccer & Flag Football Field', 'soccer'),      -- both campuses
    ('Soccer & Flag Football Field', 'flag_football'),
    ('Soccer Field 2',               'soccer'),
    ('Volleyball Court',             'volleyball'),  -- both campuses
    ('Tennis & Pickleball Courts',   'tennis'),      -- both campuses
    ('Tennis & Pickleball Courts',   'pickleball')
) as s (location_name, sport) on s.location_name = l.name;

-- ---------------------------------------------------------------------------------------------
-- 3. THE CHECK, AND CREATE_GAME RUNS IT
-- ---------------------------------------------------------------------------------------------

-- Raises 'That spot isn't for that sport' unless location_sports lists this pair.
-- A spot that doesn't exist gets 'Location not found', the same message as check_spot_free.
create function private.check_sport_fits_spot(p_location_id uuid, p_sport text)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
    if not exists (select 1 from public.locations where id = p_location_id) then
        raise exception 'Location not found';
    end if;
    if not exists (
        select 1 from public.location_sports
        where location_id = p_location_id and sport = p_sport
    ) then
        raise exception 'That spot isn''t for that sport';
    end if;
end;
$$;
comment on function private.check_sport_fits_spot is 'Raises "That spot isn''t for that sport" unless location_sports lists the pair.';
revoke execute on function private.check_sport_fits_spot from public, anon, authenticated;

-- Same as W8-33, plus the line marked NEW. It runs before the "already booked" check: if the
-- sport is wrong, that's the thing to fix first.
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
    perform private.check_sport_fits_spot(p_location_id, p_sport);  -- NEW
    perform private.check_spot_free(p_location_id, p_starts_at, p_duration_minutes);

    insert into public.games (host_id, sport, location_id, starts_at, duration_minutes, skill_level, max_players, notes)
    values (v_user, p_sport, p_location_id, p_starts_at, p_duration_minutes, p_skill_level, p_max_players,
            nullif(trim(p_notes), ''))  -- the app sends '' for no notes; store null
    returning id into v_game_id;

    insert into public.game_players (game_id, user_id, status)
    values (v_game_id, v_user, 'joined');

    return v_game_id;
end;
$$;
comment on function public.create_game is 'Posts a game with the signed-in user as host and first joined player. Starts within 14 days, 2-30 players, at a spot that is for that sport and free then. Returns the game id.';
