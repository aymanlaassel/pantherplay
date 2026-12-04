-- W8-66 (#199): demo seed. Fills the database with believable fake players, games and game chats,
-- so Discover, Map, Game detail and Chat look alive during the demo.
--
-- HOW TO RUN: paste this whole file into the hosted dashboard's SQL editor (Run as the database
-- owner) on demo morning: times are relative to now(). Order: cleanup.sql (only if old demo data is
-- there), then this file, then team.sql. See supabase/demo/README.md.
--
-- It is one `do` block, so it runs as a single transaction: if anything fails, nothing is saved.
-- This is data, not schema: it never goes in supabase/migrations/ and never runs on `db reset`.
--
-- THE SHARED DEMO CONTRACT (W8-66, W8-67, W8-68):
--   - Demo players: auth.users.id de000000-0000-0000-0000-0000000000NN (NN = 01-08), email
--     demoNN@demo.pantherplay.invalid. No password and no Google or Apple identity, so nobody can
--     sign in as them. The email domain is what marks a demo player (cleanup.sql finds them by it).
--   - Demo games: id de100000-0000-0000-0000-0000000000NN (NN = 01-12), always hosted by a demo
--     player. team.sql uses 01 (open, with room), 02 (the Team game, room for 8 more) and
--     03 (1 spot left).
--   - Game chats are made by the create_game_chat trigger, never inserted by hand.
--
-- Side effects: adding players fires the normal triggers, so the demo hosts and players get
-- in-app notifications (joined, confirmed, cancelled). Only demo players are involved, and they
-- have no push tokens, so no real phone gets a push.

do $$
declare
    -- Game times are set in Miami time, so "6 PM tomorrow" is 6 PM on campus.
    tz constant text := 'America/New_York';
    today constant timestamp := date_trunc('day', now() at time zone tz);
    problem record;
    v_messages int;
begin
    -- 1. REFUSE TO RUN TWICE --------------------------------------------------------------------
    if exists (select 1 from auth.users where email like '%@demo.pantherplay.invalid')
       or exists (select 1 from auth.users where id::text like 'de000000-0000-0000-0000-0000000000__')
       or exists (select 1 from public.games where id::text like 'de100000-0000-0000-0000-0000000000__') then
        raise exception 'Demo data already exists: run cleanup.sql first';
    end if;

    -- 2. THE 8 DEMO PLAYERS ---------------------------------------------------------------------
    -- (n, full name, campus, username). Player 05 has the very long name, to test layouts.
    create temp table demo_player_plan (n int, full_name text, campus public.campus, username text) on commit drop;
    insert into demo_player_plan values
        (1, 'Maria Gonzalez',                               'MMC', 'maria_gonzalez'),
        (2, 'Jordan Ellis',                                 'MMC', 'jordan_ellis'),
        (3, 'Priya Raman',                                  'BBC', 'priya_raman'),
        (4, 'Diego Hernandez',                              'MMC', 'diego_hernandez'),
        (5, 'Alexandria Montgomery-Fitzgerald Washington',  'BBC', 'alexandria_mw'),
        (6, 'Kevin Tran',                                   'MMC', 'kevin_tran'),
        (7, 'Sofia Castillo',                               'BBC', 'sofia_castillo'),
        (8, 'Marcus Johnson',                               'MMC', 'marcus_johnson');

    -- The sign-in accounts. The token columns are '' rather than null because Supabase Auth
    -- (and the dashboard's user list) can't read null there. No password, no identity.
    insert into auth.users (
        id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data,
        confirmation_token, recovery_token, email_change_token_new, email_change,
        created_at, updated_at
    )
    select
        format('de000000-0000-0000-0000-0000000000%s', lpad(p.n::text, 2, '0'))::uuid,
        '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        format('demo%s@demo.pantherplay.invalid', lpad(p.n::text, 2, '0')),
        jsonb_build_object('full_name', p.full_name),
        '{}'::jsonb,
        '', '', '', '',
        now(), now()
    from demo_player_plan p;

    -- The sign-up trigger already made each profile with the name; fill in the rest. No avatar,
    -- so the app shows initials. Username first: the database won't finish onboarding without it.
    update public.profiles pr
    set campus = p.campus,
        username = p.username,
        adult_confirmed_at = now(),
        onboarding_completed_at = now()
    from demo_player_plan p
    where pr.id = format('de000000-0000-0000-0000-0000000000%s', lpad(p.n::text, 2, '0'))::uuid;

    insert into public.profile_sports (user_id, sport, level)
    select format('de000000-0000-0000-0000-0000000000%s', lpad(s.n::text, 2, '0'))::uuid, s.sport, s.level::public.skill_level
    from (values
        (1, 'basketball', 'intermediate'), (1, 'soccer', 'beginner'),
        (2, 'basketball', 'advanced'),     (2, 'volleyball', 'intermediate'),
        (3, 'volleyball', 'advanced'),     (3, 'tennis', 'intermediate'),
        (4, 'soccer', 'advanced'),         (4, 'flag_football', 'intermediate'),
        (5, 'pickleball', 'intermediate'), (5, 'tennis', 'beginner'),
        (6, 'basketball', 'beginner'),     (6, 'pickleball', 'beginner'),
        (7, 'soccer', 'intermediate'),     (7, 'volleyball', 'beginner'),
        (8, 'flag_football', 'advanced'),  (8, 'basketball', 'intermediate')
    ) as s(n, sport, level);

    -- 3. THE 12 DEMO GAMES ----------------------------------------------------------------------
    -- (n, host, sport, campus, spot, start, minutes, level, max players, notes, cancelled)
    create temp table demo_game_plan (
        n int, host int, sport text, campus public.campus, spot text, starts_at timestamptz,
        minutes int, level public.skill_level, max_players int, notes text, cancelled boolean,
        location_id uuid
    ) on commit drop;
    insert into demo_game_plan (n, host, sport, campus, spot, starts_at, minutes, level, max_players, notes, cancelled) values
        -- 01: open, with room (team.sql adds the team here too)
        (1, 1, 'basketball', 'MMC', 'Basketball Court 2', (today + interval '1 day 18 hours') at time zone tz,
            90, 'intermediate', 10, null, false),
        -- 02: the Team game, room for the whole team (2 of 12)
        (2, 4, 'soccer', 'MMC', 'Soccer & Flag Football Field', (today + interval '2 days 19 hours') at time zone tz,
            120, 'beginner', 12, 'Friendly game, all levels welcome. We''ll split teams when everyone''s there.', false),
        -- 03: 1 spot left (5 of 6)
        (3, 3, 'volleyball', 'BBC', 'Volleyball Court', (today + interval '1 day 17 hours') at time zone tz,
            90, 'intermediate', 6, null, false),
        -- 04: full (4 of 4) with 2 on the waitlist
        (4, 2, 'basketball', 'MMC', 'Basketball Court 3', (today + interval '3 days 18 hours 30 minutes') at time zone tz,
            60, 'advanced', 4, null, false),
        -- 05: confirmed (4 of 6: half the spots are filled)
        (5, 6, 'pickleball', 'MMC', 'Tennis & Pickleball Courts', (today + interval '2 days 8 hours') at time zone tz,
            60, 'beginner', 6, null, false),
        -- 06: starting in about an hour (the next quarter hour after 60 minutes from now)
        (6, 8, 'basketball', 'MMC', 'Basketball Court 4',
            to_timestamp(ceil(extract(epoch from now() + interval '1 hour') / 900) * 900),
            60, 'beginner', 8, null, false),
        -- 07: cancelled by its host
        (7, 5, 'tennis', 'BBC', 'Tennis & Pickleball Courts', (today + interval '4 days 10 hours') at time zone tz,
            60, 'intermediate', 4, null, true),
        -- 08: with notes
        (8, 4, 'soccer', 'MMC', 'Soccer Field 2', (today + interval '5 days 17 hours 30 minutes') at time zone tz,
            90, 'intermediate', 14, 'Bring a light and a dark shirt. Cleats recommended: the grass gets slippery after rain.', false),
        (9, 8, 'flag_football', 'BBC', 'Soccer & Flag Football Field', (today + interval '3 days 19 hours') at time zone tz,
            90, 'intermediate', 10, null, false),
        (10, 7, 'basketball', 'BBC', 'Basketball Court', (today + interval '4 days 18 hours') at time zone tz,
            120, 'advanced', 10, null, false),
        (11, 2, 'volleyball', 'MMC', 'Volleyball Court', (today + interval '6 days 16 hours') at time zone tz,
            90, 'beginner', 12, null, false),
        (12, 5, 'pickleball', 'BBC', 'Tennis & Pickleball Courts', (today + interval '6 days 9 hours') at time zone tz,
            60, 'beginner', 4, 'Paddles and balls provided.', false);

    -- Every game must follow the same rules the app's create_game enforces.
    update demo_game_plan g set location_id = l.id
    from public.locations l where l.campus = g.campus and l.name = g.spot;

    for problem in select * from demo_game_plan where location_id is null loop
        raise exception 'Demo game % is at "%" (%), which is not a spot', problem.n, problem.spot, problem.campus;
    end loop;
    for problem in
        select * from demo_game_plan g
        where not exists (select 1 from public.location_sports ls where ls.location_id = g.location_id and ls.sport = g.sport)
    loop
        raise exception 'Demo game %: % is not played at % (%)', problem.n, problem.sport, problem.spot, problem.campus;
    end loop;
    for problem in
        select * from demo_game_plan
        where starts_at <= now() or starts_at > now() + interval '14 days'
           or minutes not in (60, 90, 120) or max_players not between 2 and 30
    loop
        raise exception 'Demo game % breaks a game rule (start within 14 days, 60/90/120 minutes, 2-30 players)', problem.n;
    end loop;

    -- No two games at the same spot at the same time, counting the games already in the database.
    for problem in
        select g.n, g.spot, g.campus, g.starts_at, other.starts_at as other_starts_at
        from demo_game_plan g
        join public.games other
          on other.location_id = g.location_id
         and other.status <> 'cancelled'
         and other.starts_at < g.starts_at + make_interval(mins => g.minutes)
         and g.starts_at < other.starts_at + make_interval(mins => other.duration_minutes)
        where not g.cancelled
        order by g.n
        limit 1
    loop
        raise exception 'Demo game % at % (%) on % overlaps a game already there at %. Move one of them, then run seed.sql again.',
            problem.n, problem.spot, problem.campus,
            to_char(problem.starts_at at time zone tz, 'Dy Mon DD, HH12:MI AM'),
            to_char(problem.other_starts_at at time zone tz, 'Dy Mon DD, HH12:MI AM');
    end loop;
    for problem in
        select a.n, b.n as other_n, a.spot, a.campus, a.starts_at
        from demo_game_plan a
        join demo_game_plan b
          on b.location_id = a.location_id and b.n > a.n and not a.cancelled and not b.cancelled
         and b.starts_at < a.starts_at + make_interval(mins => a.minutes)
         and a.starts_at < b.starts_at + make_interval(mins => b.minutes)
        limit 1
    loop
        raise exception 'Demo games % and % overlap at % (%) on %', problem.n, problem.other_n,
            problem.spot, problem.campus, to_char(problem.starts_at at time zone tz, 'Dy Mon DD, HH12:MI AM');
    end loop;

    -- The games themselves. Each one gets its group chat from the create_game_chat trigger.
    insert into public.games (id, host_id, sport, location_id, starts_at, duration_minutes, skill_level, max_players, notes)
    select format('de100000-0000-0000-0000-0000000000%s', lpad(g.n::text, 2, '0'))::uuid,
           format('de000000-0000-0000-0000-0000000000%s', lpad(g.host::text, 2, '0'))::uuid,
           g.sport, g.location_id, g.starts_at, g.minutes, g.level, g.max_players, g.notes
    from demo_game_plan g
    order by g.n;

    -- 4. WHO IS IN EACH GAME ----------------------------------------------------------------------
    -- (game, player, status, hours ago they joined). The host is always first. Joined rows go in
    -- before waitlisted ones; sync_game_status sets open or confirmed from the joined count, and
    -- sync_game_chat_member puts joined players in the game chat.
    insert into public.game_players (game_id, user_id, status, joined_at)
    select format('de100000-0000-0000-0000-0000000000%s', lpad(gp.game::text, 2, '0'))::uuid,
           format('de000000-0000-0000-0000-0000000000%s', lpad(gp.player::text, 2, '0'))::uuid,
           gp.status::public.player_status,
           now() - make_interval(hours => gp.hours_ago)
    from (values
        -- 01: 3 of 10, open
        (1, 1, 'joined', 30), (1, 2, 'joined', 26), (1, 6, 'joined', 20),
        -- 02: the Team game, 2 of 12, open
        (2, 4, 'joined', 40), (2, 7, 'joined', 33),
        -- 03: 5 of 6, 1 spot left
        (3, 3, 'joined', 50), (3, 7, 'joined', 44), (3, 5, 'joined', 37), (3, 2, 'joined', 29), (3, 8, 'joined', 21),
        -- 04: 4 of 4, full, then 2 waitlisted (Diego is first in line)
        (4, 2, 'joined', 60), (4, 8, 'joined', 52), (4, 6, 'joined', 45), (4, 1, 'joined', 38),
        (4, 4, 'waitlisted', 12), (4, 5, 'waitlisted', 6),
        -- 05: 4 of 6, confirmed
        (5, 6, 'joined', 48), (5, 5, 'joined', 40), (5, 1, 'joined', 31), (5, 3, 'joined', 24),
        -- 06: 3 of 8, starting in about an hour
        (6, 8, 'joined', 20), (6, 6, 'joined', 9), (6, 1, 'joined', 3),
        -- 07: 2 players, then cancelled below
        (7, 5, 'joined', 70), (7, 3, 'joined', 58),
        -- 08: 5 of 14, open, with notes
        (8, 4, 'joined', 36), (8, 1, 'joined', 30), (8, 7, 'joined', 25), (8, 8, 'joined', 18), (8, 6, 'joined', 10),
        -- 09: 3 of 10
        (9, 8, 'joined', 28), (9, 4, 'joined', 22), (9, 7, 'joined', 15),
        -- 10: 5 of 10, confirmed
        (10, 7, 'joined', 55), (10, 2, 'joined', 47), (10, 3, 'joined', 39), (10, 5, 'joined', 30), (10, 8, 'joined', 19),
        -- 11: 2 of 12
        (11, 2, 'joined', 16), (11, 3, 'joined', 8),
        -- 12: 2 of 4, confirmed
        (12, 5, 'joined', 26), (12, 6, 'joined', 14)
    ) as gp(game, player, status, hours_ago)
    order by gp.game, gp.status = 'waitlisted', gp.hours_ago desc;

    -- 07: the host called it off. (A real cancel tells its players; here they're all demo players.)
    update public.games set status = 'cancelled' where id = 'de100000-0000-0000-0000-000000000007';

    -- 5. GAME CHATS -----------------------------------------------------------------------------
    -- A few messages in 5 game chats, from players in each game, minutes apart and in the past,
    -- so the chat screen shows sender names and photos (initials here).
    insert into public.messages (conversation_id, sender_id, body, created_at)
    select c.id,
           format('de000000-0000-0000-0000-0000000000%s', lpad(m.player::text, 2, '0'))::uuid,
           m.body,
           now() - make_interval(mins => m.minutes_ago)
    from (values
        (1, 1, 'Anyone down to run full court tomorrow?', 240),
        (1, 2, 'I''m in. Court 2 still free at 6?', 233),
        (1, 6, 'Count me in, bringing a ball', 225),
        (3, 3, 'Net is up at the BBC court, see you all at 5', 300),
        (3, 7, 'Perfect, I''ll be a few minutes early', 290),
        (3, 5, 'Is anyone bringing a ball?', 282),
        (3, 3, 'I have two', 279),
        (3, 8, 'Great, one spot left if anyone wants to bring a friend', 260),
        (4, 2, 'We''re full, 2 on the waitlist. Let me know if you can''t make it', 180),
        (4, 8, 'I''ll be there', 172),
        (4, 6, 'Same. Shirts vs skins?', 165),
        (4, 1, 'Let''s do light vs dark shirts instead', 160),
        (4, 2, 'Works for me', 158),
        (4, 6, 'Light it is then', 150),
        (8, 4, 'Field 2 is booked for us. Bring both shirts!', 120),
        (8, 7, 'Will do. How many are we so far?', 112),
        (8, 4, '5 of 14, still room', 110),
        (8, 1, 'Bringing my roommate if that''s ok', 95),
        (10, 7, 'Full court, game to 21', 400),
        (10, 2, 'Let''s go', 390),
        (10, 5, 'Running a few minutes late but I''ll be there', 360)
    ) as m(game, player, body, minutes_ago)
    join public.conversations c
      on c.game_id = format('de100000-0000-0000-0000-0000000000%s', lpad(m.game::text, 2, '0'))::uuid;
    get diagnostics v_messages = row_count;

    drop table demo_game_plan;
    drop table demo_player_plan;

    raise notice 'Demo seed done: 8 players, 12 games (1 cancelled), % chat messages in 5 game chats.', v_messages;
end;
$$;
