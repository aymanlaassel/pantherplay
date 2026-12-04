-- W8-66: demo seed. 8 fake players, 12 games over the next 7 days on both campuses, and game chats,
-- so Discover, Map, Game detail and Chat look alive on demo day.
--
-- Run it once, as the database owner (the hosted dashboard's SQL editor), on demo morning:
-- times are relative to now(). Order: cleanup.sql (only if old demo data is there), this, team.sql.
-- This is data, not schema: it never goes in migrations/ and never runs on `db reset`.
--
-- The whole script is one DO block, so it's one transaction: if any check fails, nothing is saved.
-- (No begin/commit on purpose: the pgTAP test runs this file inside its own transaction.)
--
-- Shared demo contract (W8-66, W8-67, W8-68):
--   players  auth.users.id de000000-0000-0000-0000-0000000000NN (01-08), email demoNN@demo.pantherplay.invalid
--   games    id de100000-0000-0000-0000-0000000000NN (01-12), always hosted by a demo player
--            01 open with room · 02 the Team game, room for 8+ more · 03 one spot left

do $$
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
$$;
