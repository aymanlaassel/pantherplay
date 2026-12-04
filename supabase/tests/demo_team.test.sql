-- W8-67 tests: supabase/demo/team.sql puts real players into the demo games, friends and chats.
-- Run with `supabase test db`. Everything is rolled back, so your local data never changes.
-- It runs a copy of the script (see run_team_script below). The script's team list is replaced
-- by the demo.team_usernames setting, so the copy needs no edits.

begin;
create extension if not exists pgtap with schema extensions;

select plan(20);

-- SETUP (as the database owner), following the shared demo contract (W8-66):
-- demo players 01 and 02 (marked by their email domain), and real players Ana, Ben and Cam.
insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at) values
  ('de000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'demo01@demo.pantherplay.invalid', now(), now()),
  ('de000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'demo02@demo.pantherplay.invalid', now(), now()),
  ('dddddddd-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ana@test.local', now(), now()),
  ('dddddddd-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ben@test.local', now(), now()),
  ('dddddddd-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cam@test.local', now(), now());
insert into public.profiles (id, display_name, username) values
  ('de000000-0000-0000-0000-000000000001', 'Demo One', 'demo_one'),
  ('de000000-0000-0000-0000-000000000002', 'Demo Two', 'demo_two'),
  ('dddddddd-0000-0000-0000-000000000001', 'Ana', 'team_ana'),
  ('dddddddd-0000-0000-0000-000000000002', 'Ben', 'team_ben'),
  ('dddddddd-0000-0000-0000-000000000003', 'Cam', 'team_cam')
  on conflict (id) do update set display_name = excluded.display_name, username = excluded.username;  -- sign-up already made the profiles (W5-04)

-- Game ...01 has 3 spots (the host + 2), so a third teammate must be waitlisted.
-- Game ...02 (the Team game) has room for everyone. The create_game_chat trigger makes their chats.
insert into public.games (id, host_id, sport, location_id, starts_at, duration_minutes, skill_level, max_players) values
  ('de100000-0000-0000-0000-000000000001', 'de000000-0000-0000-0000-000000000001', 'soccer',
   (select id from public.locations order by name limit 1), now() + interval '2 days', 60, 'beginner', 3),
  ('de100000-0000-0000-0000-000000000002', 'de000000-0000-0000-0000-000000000002', 'soccer',
   (select id from public.locations order by name limit 1), now() + interval '3 days', 60, 'beginner', 10);
insert into public.game_players (game_id, user_id, status) values
  ('de100000-0000-0000-0000-000000000001', 'de000000-0000-0000-0000-000000000001', 'joined'),
  ('de100000-0000-0000-0000-000000000002', 'de000000-0000-0000-0000-000000000002', 'joined');

-- Ben already sent Ana a real friend request that she hasn't accepted yet.
insert into public.friendships (requester_id, addressee_id) values
  ('dddddddd-0000-0000-0000-000000000002', 'dddddddd-0000-0000-0000-000000000001');

-- HELPERS
-- A player's status in a game ('01' or '02'), or null.
create function pg_temp.status_in(game text, player uuid) returns text language sql as $$
  select status::text from public.game_players
  where game_id = ('de100000-0000-0000-0000-0000000000' || game)::uuid and user_id = player
$$;
-- True if the player is in the game's chat.
create function pg_temp.in_game_chat(game text, player uuid) returns boolean language sql as $$
  select exists (select 1 from public.conversation_members m join public.conversations c on c.id = m.conversation_id
                 where c.game_id = ('de100000-0000-0000-0000-0000000000' || game)::uuid and m.user_id = player)
$$;
-- The player's accepted friends, sorted.
create function pg_temp.friends_of(player uuid) returns uuid[] language sql as $$
  select coalesce(array_agg(case when requester_id = player then addressee_id else requester_id end order by 1), '{}')
  from public.friendships where status = 'accepted' and player in (requester_id, addressee_id)
$$;
-- Messages in the player's direct chats with demo player 01.
create function pg_temp.dm_messages(player uuid) returns int language sql as $$
  select count(*)::int from public.messages msg join public.conversations c on c.id = msg.conversation_id
  where c.kind = 'direct'
    and exists (select 1 from public.conversation_members where conversation_id = c.id and user_id = player)
    and exists (select 1 from public.conversation_members where conversation_id = c.id and user_id = 'de000000-0000-0000-0000-000000000001')
$$;
-- Every row the script can add, as one text, to compare one run with two.
create function pg_temp.snapshot() returns text language sql as $$
  select concat_ws(' | ',
    (select string_agg(format('%s %s %s', game_id, user_id, status), ',' order by game_id, user_id) from public.game_players),
    (select string_agg(format('%s %s %s', requester_id, addressee_id, status), ',' order by requester_id, addressee_id) from public.friendships),
    (select string_agg(format('%s %s', conversation_id, user_id), ',' order by conversation_id, user_id) from public.conversation_members),
    (select count(*)::text from public.conversations),
    (select count(*)::text from public.messages))
$$;

-- A copy of the body of supabase/demo/team.sql's DO block, byte for byte, as a function so it
-- can run 3 times. Why a copy: `supabase test db` only mounts supabase/tests into its container,
-- so `\ir ../demo/team.sql` can't find the file. After editing team.sql, copy its body here again.
-- app/__tests__/demo-scripts.test.ts fails in CI if the two differ.
create function pg_temp.run_team_script() returns void language plpgsql as $team$
declare
    -- FILL IN BEFORE RUNNING: the team's usernames, like array['felipe', 'ana_r'].
    -- (Tests pass their own list in the demo.team_usernames setting, which wins if it's set.)
    team_usernames text[] := coalesce(
        string_to_array(nullif(current_setting('demo.team_usernames', true), ''), ','),
        array['your_username', 'teammate_username']
    );

    demo_friends uuid[] := array['de000000-0000-0000-0000-000000000001', 'de000000-0000-0000-0000-000000000002'];
    demo_chat_with uuid := 'de000000-0000-0000-0000-000000000001';
    demo_games uuid[] := array['de100000-0000-0000-0000-000000000001', 'de100000-0000-0000-0000-000000000002'];

    v_name text;
    v_id uuid;
    team uuid[] := '{}';
    v_mate uuid;
    v_other uuid;
    v_game_id uuid;
    v_game public.games;
    v_current public.player_status;
    v_joined int;
    v_conversation uuid;
begin
    -- 1. FIND THE TEAM
    foreach v_name in array team_usernames loop
        select p.id into v_id
        from public.profiles p
        join auth.users u on u.id = p.id
        where p.username = lower(btrim(v_name))
          and u.email not like '%@demo.pantherplay.invalid';
        if v_id is null then
            raise notice 'Skipping "%": no real player has that username', v_name;
        elsif not v_id = any(team) then
            team := team || v_id;
        end if;
    end loop;

    -- 2. GAMES: the same steps as join_game, but for each teammate (this runs as the owner, so
    -- there's no auth.uid() and join_game itself can't be used).
    foreach v_game_id in array demo_games loop
        -- Lock the game row while counting, so nobody can join between the count and the insert.
        select * into v_game from public.games where id = v_game_id for update;
        if not found or v_game.status = 'cancelled' then
            raise notice 'Skipping game %: not found or cancelled (run seed.sql first)', v_game_id;
            continue;
        end if;

        foreach v_mate in array team loop
            select status into v_current from public.game_players where game_id = v_game_id and user_id = v_mate;
            continue when v_current in ('joined', 'waitlisted');  -- already in: leave as is

            select count(*) into v_joined from public.game_players where game_id = v_game_id and status = 'joined';
            insert into public.game_players (game_id, user_id, status)
            values (v_game_id, v_mate, case when v_joined < v_game.max_players then 'joined' else 'waitlisted' end::public.player_status)
            on conflict (game_id, user_id) do update  -- someone who left earlier: back in, back of the line
                set status = excluded.status, joined_at = now();
        end loop;
    end loop;

    foreach v_mate in array team loop
        -- 3. FRIENDS: every other teammate and the demo friends. One row per pair, either way
        -- round (friendships_one_per_pair), so `on conflict do nothing` skips pairs already there.
        foreach v_other in array team || demo_friends loop
            continue when v_other = v_mate
                       or not exists (select 1 from public.profiles where id = v_other);
            insert into public.friendships (requester_id, addressee_id, status, responded_at)
            values (v_mate, v_other, 'accepted', now())
            on conflict do nothing;
            -- A real pending request between the two: accept it (the trigger stamps responded_at).
            update public.friendships set status = 'accepted'
            where status = 'pending'
              and least(requester_id, addressee_id) = least(v_mate, v_other)
              and greatest(requester_id, addressee_id) = greatest(v_mate, v_other);
        end loop;

        -- 4. DIRECT CHAT with a demo player: reuse the chat if the two already have one.
        continue when not exists (select 1 from public.profiles where id = demo_chat_with);
        select c.id into v_conversation
        from public.conversations c
        where c.kind = 'direct'
          and exists (select 1 from public.conversation_members where conversation_id = c.id and user_id = v_mate)
          and exists (select 1 from public.conversation_members where conversation_id = c.id and user_id = demo_chat_with);
        if v_conversation is null then
            insert into public.conversations (kind) values ('direct') returning id into v_conversation;
            insert into public.conversation_members (conversation_id, user_id)
            values (v_conversation, v_mate), (v_conversation, demo_chat_with);
        end if;

        -- Only an empty chat gets the past messages, so running again doesn't repeat them.
        -- sender_id must be set: its default is auth.uid(), which is empty here.
        if not exists (select 1 from public.messages where conversation_id = v_conversation) then
            insert into public.messages (conversation_id, sender_id, body, created_at) values
                (v_conversation, demo_chat_with, 'Hey! You coming to the Team game?', now() - interval '2 hours'),
                (v_conversation, v_mate, 'For sure, I''ll be there early', now() - interval '110 minutes'),
                (v_conversation, demo_chat_with, 'Nice, bring a ball if you can', now() - interval '100 minutes');
        end if;
    end loop;

    raise notice 'Demo team ready: % player(s)', cardinality(team);
end;
$team$;

-- RUN 1: Ana and Ben (in mixed case), one unknown name, and a demo player's username.
select set_config('demo.team_usernames', 'team_ana,TEAM_BEN,nobody_here,demo_two', true);
select pg_temp.run_team_script();

-- Both real players are in both games and their chats
select is(pg_temp.status_in('01', 'dddddddd-0000-0000-0000-000000000001'), 'joined', 'Ana joined game 01');
select is(pg_temp.status_in('01', 'dddddddd-0000-0000-0000-000000000002'), 'joined', 'Ben joined game 01');
select is(pg_temp.status_in('02', 'dddddddd-0000-0000-0000-000000000001'), 'joined', 'Ana joined the Team game 02');
select is(pg_temp.status_in('02', 'dddddddd-0000-0000-0000-000000000002'), 'joined', 'Ben joined the Team game 02');
select ok(pg_temp.in_game_chat('01', 'dddddddd-0000-0000-0000-000000000001') and pg_temp.in_game_chat('01', 'dddddddd-0000-0000-0000-000000000002'),
  'Both are in game 01''s chat');
select ok(pg_temp.in_game_chat('02', 'dddddddd-0000-0000-0000-000000000001') and pg_temp.in_game_chat('02', 'dddddddd-0000-0000-0000-000000000002'),
  'Both are in the Team game''s chat');

-- Friends with each other and with 2 demo players
select is(pg_temp.friends_of('dddddddd-0000-0000-0000-000000000001'),
  array['dddddddd-0000-0000-0000-000000000002', 'de000000-0000-0000-0000-000000000001', 'de000000-0000-0000-0000-000000000002']::uuid[],
  'Ana is friends with Ben and demo players 01 and 02');
select is(pg_temp.friends_of('dddddddd-0000-0000-0000-000000000002'),
  array['dddddddd-0000-0000-0000-000000000001', 'de000000-0000-0000-0000-000000000001', 'de000000-0000-0000-0000-000000000002']::uuid[],
  'Ben is friends with Ana and demo players 01 and 02');
select is((select count(*)::int from public.friendships
           where 'dddddddd-0000-0000-0000-000000000001' in (requester_id, addressee_id)
             and 'dddddddd-0000-0000-0000-000000000002' in (requester_id, addressee_id)), 1,
  'Ben''s pending request was accepted, not duplicated');

-- A direct chat with messages
select is(pg_temp.dm_messages('dddddddd-0000-0000-0000-000000000001'), 3, 'Ana has a direct chat with demo player 01, with 3 messages');
select is(pg_temp.dm_messages('dddddddd-0000-0000-0000-000000000002'), 3, 'Ben has a direct chat with demo player 01, with 3 messages');
select is((select count(*)::int from public.conversation_members m join public.conversations c on c.id = m.conversation_id
           where c.kind = 'direct'), 4, 'Each direct chat has exactly the teammate and the demo player as members');

-- The unknown name and the demo player's username were skipped
select is((select count(*)::int from public.game_players where game_id = 'de100000-0000-0000-0000-000000000001'), 3,
  'Nobody else joined game 01 (the unknown name was skipped)');
select is(pg_temp.status_in('01', 'de000000-0000-0000-0000-000000000002'), null, 'A demo player''s username isn''t treated as a teammate');
select is((select count(*)::int from public.conversation_members m join public.conversations c on c.id = m.conversation_id
           where c.kind = 'direct' and m.user_id = 'de000000-0000-0000-0000-000000000002'), 0,
  'The demo player whose username was listed got no teammate chat');

-- RUN 2: the same list again adds nothing
select set_config('test.after_one_run', pg_temp.snapshot(), true);
select pg_temp.run_team_script();
select is(pg_temp.snapshot(), current_setting('test.after_one_run'), 'Running it twice gives the same rows as once');

-- RUN 3: Cam joins the team. Game 01 is now full (host + Ana + Ben = 3), so Cam is waitlisted.
select set_config('demo.team_usernames', 'team_ana,team_ben,team_cam', true);
select pg_temp.run_team_script();
select is(pg_temp.status_in('01', 'dddddddd-0000-0000-0000-000000000003'), 'waitlisted', 'A full game waitlists the teammate');
select is((select count(*)::int from public.game_players where game_id = 'de100000-0000-0000-0000-000000000001' and status = 'joined'), 3,
  'The full game never goes over its 3 spots');
select ok(not pg_temp.in_game_chat('01', 'dddddddd-0000-0000-0000-000000000003'), 'The waitlisted teammate isn''t in the game chat yet');
select is(pg_temp.status_in('02', 'dddddddd-0000-0000-0000-000000000003'), 'joined', 'The Team game still had room for Cam');

select * from finish();
rollback;
