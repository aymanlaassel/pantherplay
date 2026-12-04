-- W8-66 tests: the demo seed (supabase/demo/seed.sql) makes 8 players and 12 games that follow the
-- game rules, refuses a second run, and fills at least 4 game chats.
-- Run with `supabase test db`. Everything is rolled back, so your local data never changes.
--
-- WHY A COPY: `supabase test db` only mounts supabase/tests/ into its test container, so this file
-- can't `\ir ../demo/seed.sql`. Instead pg_temp.run_seed() below holds the seed's DO block body,
-- copied exactly. If you change seed.sql, paste its body here too. app/__tests__/demo-scripts.test.ts fails in CI if they differ.

begin;
create extension if not exists pgtap with schema extensions;

select plan(36);

-- The seed, as a function so it can run three times (see WHY A COPY at the top).
create function pg_temp.run_seed() returns void language plpgsql as $seed$
declare
    -- Midnight today on campus (Miami), so games start at round local times like 6:00 PM.
    v_today timestamp := date_trunc('day', now() at time zone 'America/New_York');
    g record;
    v_game uuid;
    v_location uuid;
    v_clash record;
begin
    -- 1. ONLY ONCE: a second run would clash on every id. The email domain marks a demo player.
    if exists (select 1 from auth.users where email like '%@demo.pantherplay.invalid') then
        raise exception 'Demo data already exists: run cleanup.sql first';
    end if;

    -- 2. PLAYERS. No password and no identity (no Google or Apple row), so nobody can sign in as them.
    -- The token columns are '' rather than null because GoTrue can't read nulls there (the
    -- dashboard's Users list would break). The sign-up trigger makes each profile from full_name.
    insert into auth.users (
        id, instance_id, aud, role, email, encrypted_password,
        confirmation_token, recovery_token, email_change_token_new, email_change,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    select
        format('de000000-0000-0000-0000-0000000000%s', p.n)::uuid,
        '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        format('demo%s@demo.pantherplay.invalid', p.n), '',
        '', '', '', '',
        '{}', jsonb_build_object('full_name', p.name), now(), now()
    from (values
        ('01', 'Daniela Rodríguez'),
        ('02', 'Marcus Johnson'),
        ('03', 'Priya Patel'),
        ('04', 'Kevin Nguyen'),
        ('05', 'Sofía Herrera'),
        ('06', 'Jordan Williams'),
        ('07', 'Alejandro Montenegro-Villalobos de la Fuente'),  -- the very long name
        ('08', 'Hannah Lee')
    ) as p (n, name);

    -- Finish onboarding: campus, username, 18+ confirmed. No avatar_url, so initials show.
    update public.profiles p
    set campus = v.campus::public.campus,
        username = v.username,
        adult_confirmed_at = now(),
        onboarding_completed_at = now()
    from (values
        ('01', 'MMC', 'dani_rodriguez'),
        ('02', 'MMC', 'marcus_j'),
        ('03', 'BBC', 'priya_p'),
        ('04', 'MMC', 'kev_nguyen'),
        ('05', 'BBC', 'sofia_herrera'),
        ('06', 'MMC', 'jwill23'),
        ('07', 'BBC', 'ale_montenegro'),
        ('08', 'MMC', 'hannah_lee')
    ) as v (n, campus, username)
    where p.id = format('de000000-0000-0000-0000-0000000000%s', v.n)::uuid;

    insert into public.profile_sports (user_id, sport, level)
    select format('de000000-0000-0000-0000-0000000000%s', v.n)::uuid, v.sport, v.level::public.skill_level
    from (values
        ('01', 'soccer', 'intermediate'), ('01', 'pickleball', 'beginner'),
        ('02', 'basketball', 'advanced'), ('02', 'flag_football', 'intermediate'),
        ('03', 'volleyball', 'advanced'), ('03', 'basketball', 'intermediate'),
        ('04', 'soccer', 'beginner'), ('04', 'pickleball', 'intermediate'),
        ('05', 'volleyball', 'intermediate'), ('05', 'flag_football', 'beginner'),
        ('06', 'basketball', 'intermediate'), ('06', 'soccer', 'advanced'),
        ('07', 'tennis', 'advanced'), ('07', 'volleyball', 'beginner'),
        ('08', 'basketball', 'beginner'), ('08', 'pickleball', 'intermediate')
    ) as v (n, sport, level);

    -- 3. GAMES. `players` lists who's in, in the order they joined; the first is the host. Anyone past
    -- max_players is waitlisted, like join_game does. Statuses (open/confirmed) are left to the
    -- sync_game_status trigger; only the cancelled game is set by hand.
    for g in
        select * from (values
            -- 01 open with room: 3 of 10
            ('01', 'MMC', 'Soccer & Flag Football Field', 'soccer', (v_today + interval '1 day 18:00') at time zone 'America/New_York',
             90, 'intermediate', 10, null, false, array[1, 2, 3]),
            -- 02 the Team game: 4 of 14, room for the whole team (8+)
            ('02', 'MMC', 'Soccer Field 2', 'soccer', (v_today + interval '2 days 17:30') at time zone 'America/New_York',
             120, 'beginner', 14, 'Team game: everyone welcome, all levels', false, array[4, 1, 5, 6]),
            -- 03 one spot left: 5 of 6
            ('03', 'BBC', 'Basketball Court', 'basketball', (v_today + interval '1 day 19:00') at time zone 'America/New_York',
             60, 'intermediate', 6, null, false, array[3, 5, 7, 2, 8]),
            -- 04 full, with 2 on the waitlist: 4 of 4 (+2)
            ('04', 'MMC', 'Volleyball Court', 'volleyball', (v_today + interval '3 days 18:00') at time zone 'America/New_York',
             90, 'intermediate', 4, '2v2, sand court', false, array[2, 4, 6, 8, 1, 3]),
            -- 05 confirmed: 5 of 8 (needs 4)
            ('05', 'BBC', 'Soccer & Flag Football Field', 'flag_football', (v_today + interval '4 days 17:00') at time zone 'America/New_York',
             90, 'beginner', 8, null, false, array[5, 3, 7, 1, 6]),
            -- 06 starts in about an hour
            ('06', 'MMC', 'Basketball Court 2', 'basketball', date_trunc('minute', now()) + interval '1 hour',
             60, 'intermediate', 6, null, false, array[6, 2, 8]),
            -- 07 cancelled
            ('07', 'MMC', 'Tennis & Pickleball Courts', 'pickleball', (v_today + interval '2 days 10:00') at time zone 'America/New_York',
             60, 'beginner', 4, null, true, array[1, 4]),
            -- 08 with notes
            ('08', 'BBC', 'Tennis & Pickleball Courts', 'tennis', (v_today + interval '5 days 09:00') at time zone 'America/New_York',
             60, 'advanced', 2, 'Singles. Bring your own racket, I have balls.', false, array[7]),
            ('09', 'BBC', 'Volleyball Court', 'volleyball', (v_today + interval '6 days 18:30') at time zone 'America/New_York',
             120, 'beginner', 12, null, false, array[3, 5, 7, 1, 2, 4]),
            ('10', 'MMC', 'Basketball Court 4', 'basketball', (v_today + interval '5 days 20:00') at time zone 'America/New_York',
             90, 'advanced', 10, 'Full court, winners stay on', false, array[8, 6]),
            ('11', 'MMC', 'Tennis & Pickleball Courts', 'pickleball', (v_today + interval '6 days 16:00') at time zone 'America/New_York',
             60, 'intermediate', 4, null, false, array[4, 8]),
            ('12', 'MMC', 'Soccer & Flag Football Field', 'flag_football', (v_today + interval '3 days 19:30') at time zone 'America/New_York',
             120, 'intermediate', 14, null, false, array[2, 6, 4])
        ) as v (n, campus, spot, sport, starts_at, duration_minutes, skill_level, max_players, notes, cancelled, players)
    loop
        -- Spots are looked up by campus + name: their ids differ between local and hosted.
        select id into v_location from public.locations
        where campus = g.campus::public.campus and name = g.spot;
        if v_location is null then
            raise exception 'Demo game %: no spot "%" at %', g.n, g.spot, g.campus;
        end if;

        -- The same rules create_game enforces. This script inserts directly, so it checks them itself.
        if not exists (select 1 from public.location_sports where location_id = v_location and sport = g.sport) then
            raise exception 'Demo game %: % isn''t played at % %', g.n, g.sport, g.campus, g.spot;
        end if;
        if g.starts_at <= now() or g.starts_at > now() + interval '14 days' then
            raise exception 'Demo game %: must start in the next 14 days', g.n;
        end if;
        if g.duration_minutes not in (60, 90, 120) then
            raise exception 'Demo game %: duration must be 60, 90 or 120 minutes', g.n;
        end if;
        if g.max_players not between 2 and 30 then
            raise exception 'Demo game %: players must be between 2 and 30', g.n;
        end if;
        -- No double booking (W8-33): any game that isn't cancelled, real or demo, overlapping at
        -- this spot. A cancelled game doesn't hold its slot, so it's not checked either.
        if not g.cancelled then
            select starts_at into v_clash from public.games
            where location_id = v_location
              and status <> 'cancelled'
              and starts_at < g.starts_at + make_interval(mins => g.duration_minutes)
              and g.starts_at < starts_at + make_interval(mins => duration_minutes)
            limit 1;
            if found then
                raise exception 'Demo game %: % % is already booked at % (campus time)', g.n, g.campus, g.spot,
                    to_char(v_clash.starts_at at time zone 'America/New_York', 'Dy Mon DD HH12:MI AM');
            end if;
        end if;

        v_game := format('de100000-0000-0000-0000-0000000000%s', g.n)::uuid;
        -- The create_game_chat trigger makes this game's chat.
        insert into public.games (id, host_id, sport, location_id, starts_at, duration_minutes, skill_level, max_players, notes, status)
        values (v_game, format('de000000-0000-0000-0000-0000000000%s', lpad(g.players[1]::text, 2, '0'))::uuid,
                g.sport, v_location, g.starts_at, g.duration_minutes, g.skill_level::public.skill_level,
                g.max_players, g.notes, case when g.cancelled then 'cancelled' else 'open' end::public.game_status);

        -- joined_at a few minutes apart (host first), so the waitlist order is the list order.
        -- The triggers set the status and add joined players to the game's chat.
        insert into public.game_players (game_id, user_id, status, joined_at)
        select v_game,
               format('de000000-0000-0000-0000-0000000000%s', lpad(p.who::text, 2, '0'))::uuid,
               case when p.pos <= g.max_players then 'joined' else 'waitlisted' end::public.player_status,
               now() - interval '1 day' + make_interval(mins => 7 * p.pos::int)
        from unnest(g.players) with ordinality as p (who, pos);
    end loop;

    -- 4. GAME CHATS: a few messages, a few minutes apart and in the past, from players in the chat.
    insert into public.messages (conversation_id, sender_id, body, created_at)
    select c.id,
           format('de000000-0000-0000-0000-0000000000%s', m.sender)::uuid,
           m.body,
           now() - make_interval(mins => m.mins_ago)
    from (values
        ('01', '01', 'Who''s bringing a ball?', 95),
        ('01', '02', 'I got one. Also bringing cones', 91),
        ('01', '03', 'Nice. I''ll be a few minutes late, save me a spot', 84),
        ('01', '01', 'No worries, we''ll warm up first', 80),
        ('02', '04', 'Team game! Invite whoever, all levels', 240),
        ('02', '05', 'Is there parking near Soccer Field 2?', 233),
        ('02', '04', 'Lot 5 is the closest, then a short walk', 229),
        ('02', '06', 'I''ll bring pinnies', 210),
        ('02', '01', 'Let''s goooo', 204),
        ('03', '03', 'One spot left, grab it', 60),
        ('03', '07', 'Running 5 min behind, start without me', 52),
        ('03', '05', 'All good, we''ll shoot around', 49),
        ('04', '02', 'Courts were packed last week, let''s get there early', 130),
        ('04', '06', 'Down. I''ll be there 15 min before', 126),
        ('04', '08', 'Same', 125),
        ('05', '05', 'Flags provided, just bring cleats', 300),
        ('05', '07', 'Can I bring a friend?', 296),
        ('05', '05', 'Tell them to join in the app so they get a spot', 293)
    ) as m (game, sender, body, mins_ago)
    join public.conversations c on c.game_id = format('de100000-0000-0000-0000-0000000000%s', m.game)::uuid;
end;
$seed$;

-- Ids from the shared demo contract.
create function pg_temp.player(n int) returns uuid language sql as $$
  select format('de000000-0000-0000-0000-0000000000%s', lpad(n::text, 2, '0'))::uuid
$$;
create function pg_temp.game(n int) returns uuid language sql as $$
  select format('de100000-0000-0000-0000-0000000000%s', lpad(n::text, 2, '0'))::uuid
$$;
-- Joined / waitlisted count of a game.
create function pg_temp.count_of(g uuid, s text) returns int language sql as $$
  select count(*)::int from public.game_players where game_id = g and status::text = s
$$;
-- Everything the seed writes, as one row of counts, to prove a refused run changes nothing.
create function pg_temp.demo_counts() returns text language sql as $$
  select concat_ws(',',
    (select count(*) from auth.users where email like '%@demo.pantherplay.invalid'),
    (select count(*) from public.profile_sports where user_id::text like 'de000000-%'),
    (select count(*) from public.games where id::text like 'de100000-%'),
    (select count(*) from public.game_players where game_id::text like 'de100000-%'),
    (select count(*) from public.messages m join public.conversations c on c.id = m.conversation_id
      where c.game_id::text like 'de100000-%'))
$$;

-- 0. A REAL GAME IN THE WAY: the seed stops, names the spot and time, and saves nothing
insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at) values
  ('dddddddd-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'real@test.local', now(), now());
-- At game 06's spot, overlapping its time (Basketball Court 2, in about an hour).
insert into public.games (id, host_id, sport, location_id, starts_at, duration_minutes, skill_level, max_players)
values ('dddddddd-1000-0000-0000-000000000001', 'dddddddd-0000-0000-0000-000000000001', 'basketball',
        (select id from public.locations where campus = 'MMC' and name = 'Basketball Court 2'),
        date_trunc('minute', now()) + interval '1 hour 30 minutes', 60, 'beginner', 4);
select throws_like($$ select pg_temp.run_seed() $$, 'Demo game 06: MMC Basketball Court 2 is already booked at %',
  'A clashing real game stops the seed with the spot and time');
select is(pg_temp.demo_counts(), '0,0,0,0,0', 'A run stopped by a clash saves nothing');
delete from public.games where id = 'dddddddd-1000-0000-0000-000000000001';

-- 1. FIRST RUN on a database with no demo data
select lives_ok($$ select pg_temp.run_seed() $$, 'The first run succeeds');
select set_config('test.counts', pg_temp.demo_counts(), true);

-- AC1: 8 DEMO PLAYERS, following the contract
select is((select count(*)::int from auth.users where email like '%@demo.pantherplay.invalid'), 8, '8 demo players');
select set_eq(
  $$ select id, email::text from auth.users where email like '%@demo.pantherplay.invalid' $$,
  $$ select pg_temp.player(n), format('demo%s@demo.pantherplay.invalid', lpad(n::text, 2, '0')) from generate_series(1, 8) n $$,
  'Ids and emails follow the contract');
select is((select count(*)::int from auth.identities where user_id in (select pg_temp.player(n) from generate_series(1, 8) n)), 0,
  'No demo player has a Google or Apple identity');
select is((select count(*)::int from auth.users where email like '%@demo.pantherplay.invalid'
             and coalesce(encrypted_password, '') = '' and email_confirmed_at is null), 8,
  'No demo player has a password');
select is((select count(*)::int from auth.users where email like '%@demo.pantherplay.invalid'
             and confirmation_token = '' and recovery_token = '' and email_change_token_new = '' and email_change = ''), 8,
  'Token columns are empty strings, not null, so GoTrue can read the rows');
select is((select count(*)::int from public.profiles where id in (select pg_temp.player(n) from generate_series(1, 8) n)
             and username ~ '^[a-z0-9_]{3,20}$' and adult_confirmed_at is not null
             and onboarding_completed_at is not null and avatar_url is null and campus is not null), 8,
  'Every demo profile has a valid username, 18+ confirmed, onboarding done, a campus and no avatar');
select is((select count(distinct campus)::int from public.profiles where id::text like 'de000000-%'), 2,
  'Demo players are on both campuses');
select ok((select max(char_length(display_name)) from public.profiles where id::text like 'de000000-%') > 30,
  'One demo player has a very long name');
select is((select count(distinct user_id)::int from public.profile_sports where user_id::text like 'de000000-%'), 8,
  'Every demo player has sports with levels');

-- AC1: 12 DEMO GAMES that pass every game rule
select is((select count(*)::int from public.games where id::text like 'de100000-%'), 12, '12 demo games');
select set_eq($$ select id from public.games where id::text like 'de100000-%' $$,
  $$ select pg_temp.game(n) from generate_series(1, 12) n $$, 'Game ids follow the contract');
select is((select count(*)::int from public.games g where id::text like 'de100000-%'
             and host_id::text like 'de000000-%'
             and exists (select 1 from public.game_players p where p.game_id = g.id and p.user_id = g.host_id and p.status = 'joined')), 12,
  'Every game is hosted by a demo player who is joined');
select is((select count(*)::int from public.games g where id::text like 'de100000-%'
             and exists (select 1 from public.location_sports ls where ls.location_id = g.location_id and ls.sport = g.sport)), 12,
  'Every game''s sport is played at its spot');
select is((select count(*)::int from public.games where id::text like 'de100000-%'
             and starts_at > now() and starts_at <= now() + interval '7 days'), 12,
  'Every game starts in the next 7 days (so within 14)');
select is((select count(*)::int from public.games where id::text like 'de100000-%'
             and duration_minutes in (60, 90, 120) and max_players between 2 and 30), 12,
  'Every game lasts 60/90/120 minutes and has 2-30 players');
select is((select count(*)::int from public.games a join public.games b
             on a.location_id = b.location_id and a.id <> b.id
            and a.status <> 'cancelled' and b.status <> 'cancelled'
            and a.starts_at < b.starts_at + make_interval(mins => b.duration_minutes)
            and b.starts_at < a.starts_at + make_interval(mins => a.duration_minutes)
           where a.id::text like 'de100000-%'), 0,
  'No demo game overlaps another game at the same spot');
select is((select count(distinct l.campus)::int from public.games g join public.locations l on l.id = g.location_id
           where g.id::text like 'de100000-%'), 2, 'Games are on both campuses');

-- AC3: STATUSES MATCH THE PLAYERS (the sync_game_status rule), and the special games exist
select is((select count(*)::int from public.games g where id::text like 'de100000-%'
             and status <> 'cancelled'
             and status::text <> case when pg_temp.count_of(id, 'joined') >= private.confirm_threshold(max_players)
                                      then 'confirmed' else 'open' end), 0,
  'Every game that isn''t cancelled is open or confirmed by its joined count');
select is((select count(*)::int from public.games g where id::text like 'de100000-%'
             and pg_temp.count_of(id, 'joined') > max_players), 0, 'No game has more joined players than spots');
select is((select status::text from public.games where id = pg_temp.game(1)), 'open', 'Game 01 is open');
select ok((select max_players - pg_temp.count_of(id, 'joined') from public.games where id = pg_temp.game(1)) > 0,
  'Game 01 has room');
select is((select status::text from public.games where id = pg_temp.game(2)), 'open', 'Game 02 (Team game) is open');
select ok((select max_players - pg_temp.count_of(id, 'joined') from public.games where id = pg_temp.game(2)) >= 8,
  'Game 02 has room for 8 more');
select is((select max_players - pg_temp.count_of(id, 'joined') from public.games where id = pg_temp.game(3)), 1,
  'Game 03 has exactly 1 spot left');
select is((select count(*)::int from public.games where id::text like 'de100000-%' and status <> 'cancelled'
             and pg_temp.count_of(id, 'joined') = max_players and pg_temp.count_of(id, 'waitlisted') = 2), 1,
  'One game is full with 2 waitlisted');
select ok((select count(*) from public.games where id::text like 'de100000-%' and status = 'confirmed') >= 1,
  'At least one game is confirmed');
select is((select count(*)::int from public.games where id::text like 'de100000-%' and status = 'cancelled'), 1,
  'One game is cancelled');
select is((select count(*)::int from public.games where id::text like 'de100000-%' and status <> 'cancelled'
             and starts_at between now() + interval '45 minutes' and now() + interval '75 minutes'), 1,
  'One game starts in about an hour');
select ok((select count(*) from public.games where id::text like 'de100000-%' and notes is not null) >= 1,
  'At least one game has notes');

-- AC4: GAME CHATS
select ok((select count(*) from (
             select c.game_id from public.messages m join public.conversations c on c.id = m.conversation_id
             where c.game_id::text like 'de100000-%' and m.sender_id::text like 'de000000-%'
             group by c.game_id
             having count(distinct m.sender_id) >= 2 and count(*) between 3 and 8) x) >= 4,
  'At least 4 game chats have 3-8 messages from at least 2 demo players');
select is((select count(*)::int from public.messages m join public.conversations c on c.id = m.conversation_id
           where c.game_id::text like 'de100000-%'
             and (m.created_at >= now()
                  or not exists (select 1 from public.conversation_members cm
                                 where cm.conversation_id = m.conversation_id and cm.user_id = m.sender_id))), 0,
  'Every message is in the past, from a member of that chat');

-- AC2: A SECOND RUN is refused and changes nothing
select throws_ok($$ select pg_temp.run_seed() $$, 'P0001', 'Demo data already exists: run cleanup.sql first',
  'A second run is refused');
select is(pg_temp.demo_counts(), current_setting('test.counts'), 'A refused second run changes nothing');

select * from finish();
rollback;
