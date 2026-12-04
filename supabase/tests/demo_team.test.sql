-- W8-67 tests: the demo team script (supabase/demo/team.sql).
-- Run with `supabase test db`. Everything is rolled back, so your local data never changes.
--
-- `supabase test db` only gives the test runner this tests folder, so the script is read from a
-- byte-for-byte copy, tests/demo/team.sql.copy. app/__tests__/demo-team-copy.test.ts fails if
-- the copy and supabase/demo/team.sql ever differ: after editing the script, copy it again with
--   cp supabase/demo/team.sql supabase/tests/demo/team.sql.copy
-- The test fills in team_usernames the same way you would, by replacing the empty list.

begin;
create extension if not exists pgtap with schema extensions;

select plan(22);

\set team `cat demo/team.sql.copy`
\set empty_list 'team_usernames text[] := array[]::text[];'
-- Two real players, one name nobody has, and a demo player's name (never a teammate).
\set filled_list 'team_usernames text[] := array[''ana_real'', ''@Ben_Real '', ''nobody_here'', ''demo_two''];'

-- FIXTURE, following the shared demo contract: 2 demo players, demo games 01 and 02 (hosted by
-- demo player 01), and 2 real players, Ana and Ben.
insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at) values
  ('de000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'demo01@demo.pantherplay.invalid', now(), now()),
  ('de000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'demo02@demo.pantherplay.invalid', now(), now()),
  ('88888888-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ana@test.local', now(), now()),
  ('88888888-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ben@test.local', now(), now());
update public.profiles p set display_name = v.name, username = v.username
from (values
  ('de000000-0000-0000-0000-000000000001'::uuid, 'Demo One', 'demo_one'),
  ('de000000-0000-0000-0000-000000000002'::uuid, 'Demo Two', 'demo_two'),
  ('88888888-0000-0000-0000-000000000001'::uuid, 'Ana', 'ana_real'),
  ('88888888-0000-0000-0000-000000000002'::uuid, 'Ben', 'ben_real')
) as v(id, name, username)
where p.id = v.id;
insert into public.games (id, host_id, sport, location_id, starts_at, duration_minutes, skill_level, max_players) values
  ('de100000-0000-0000-0000-000000000001', 'de000000-0000-0000-0000-000000000001', 'basketball',
   (select id from public.locations where campus = 'MMC' and name = 'Basketball Court 2'), now() + interval '2 days', 60, 'beginner', 10),
  ('de100000-0000-0000-0000-000000000002', 'de000000-0000-0000-0000-000000000001', 'soccer',
   (select id from public.locations where campus = 'MMC' and name = 'Soccer Field 2'), now() + interval '3 days', 90, 'beginner', 12);
insert into public.game_players (game_id, user_id, status) values
  ('de100000-0000-0000-0000-000000000001', 'de000000-0000-0000-0000-000000000001', 'joined'),
  ('de100000-0000-0000-0000-000000000002', 'de000000-0000-0000-0000-000000000001', 'joined');

create function pg_temp.status_in(game int, person uuid) returns text language sql as $$
  select status::text from public.game_players
  where game_id = format('de100000-0000-0000-0000-0000000000%s', lpad(game::text, 2, '0'))::uuid and user_id = person
$$;
create function pg_temp.in_chat(game int, person uuid) returns boolean language sql as $$
  select exists (select 1 from public.conversation_members m join public.conversations c on c.id = m.conversation_id
                 where c.game_id = format('de100000-0000-0000-0000-0000000000%s', lpad(game::text, 2, '0'))::uuid
                   and m.user_id = person)
$$;
create function pg_temp.friends(a uuid, b uuid) returns boolean language sql as $$
  select exists (select 1 from public.friendships
                 where least(requester_id, addressee_id) = least(a, b) and greatest(requester_id, addressee_id) = greatest(a, b)
                   and status = 'accepted')
$$;
-- Everything the script can add, as one fingerprint, to compare a second run with the first.
create function pg_temp.fingerprint() returns text language sql as $$
  select md5(concat_ws('|',
    (select string_agg(concat(game_id, user_id, status), ',' order by game_id, user_id) from public.game_players),
    (select string_agg(concat(requester_id, addressee_id, status), ',' order by requester_id, addressee_id) from public.friendships),
    (select count(*) from public.conversations),
    (select string_agg(concat(conversation_id, user_id), ',' order by conversation_id, user_id) from public.conversation_members),
    (select string_agg(concat(conversation_id, sender_id, body), ',' order by conversation_id, created_at) from public.messages)))
$$;

-- 1. THE LIST MUST BE FILLED IN -------------------------------------------------------------------
select throws_ok(:'team', 'P0001', 'Fill in team_usernames at the top of team.sql first',
  'Left empty, it stops and asks for the team''s usernames');

-- 2. CAPACITY: a full game waitlists, never over the limit ------------------------------------------
savepoint before_capacity;
update public.games set max_players = 2 where id = 'de100000-0000-0000-0000-000000000001';  -- the host + 1 more
select lives_ok(replace(:'team', :'empty_list', :'filled_list'), 'Runs with game 01 nearly full');
select is(pg_temp.status_in(1, '88888888-0000-0000-0000-000000000001'), 'joined', 'Ana takes the last spot in game 01');
select is(pg_temp.status_in(1, '88888888-0000-0000-0000-000000000002'), 'waitlisted', 'Ben is waitlisted, not added past the limit');
select is((select count(*)::int from public.game_players
           where game_id = 'de100000-0000-0000-0000-000000000001' and status = 'joined'), 2, 'Game 01 still has 2 joined of 2');
rollback to savepoint before_capacity;

-- 3. THE FIRST RUN ---------------------------------------------------------------------------------
-- Ben already sent Ana a request: the script accepts it rather than adding a second row.
insert into public.friendships (requester_id, addressee_id) values
  ('88888888-0000-0000-0000-000000000002', '88888888-0000-0000-0000-000000000001');

select lives_ok(replace(:'team', :'empty_list', :'filled_list'),
  'Runs with 2 real usernames, 1 unknown one (skipped with a notice) and a demo player''s name');

select is(array[pg_temp.status_in(1, '88888888-0000-0000-0000-000000000001'), pg_temp.status_in(2, '88888888-0000-0000-0000-000000000001'),
                pg_temp.status_in(1, '88888888-0000-0000-0000-000000000002'), pg_temp.status_in(2, '88888888-0000-0000-0000-000000000002')],
  array['joined', 'joined', 'joined', 'joined'], 'Ana and Ben joined games 01 and 02');
select ok(pg_temp.in_chat(1, '88888888-0000-0000-0000-000000000001') and pg_temp.in_chat(2, '88888888-0000-0000-0000-000000000001')
      and pg_temp.in_chat(1, '88888888-0000-0000-0000-000000000002') and pg_temp.in_chat(2, '88888888-0000-0000-0000-000000000002'),
  '...so they are in both game chats');
select is(pg_temp.status_in(1, 'de000000-0000-0000-0000-000000000002'), null, 'The demo player named in the list was not treated as a teammate');

select ok(pg_temp.friends('88888888-0000-0000-0000-000000000001', '88888888-0000-0000-0000-000000000002'),
  'Ana and Ben are friends');
select is((select count(*)::int from public.friendships
           where least(requester_id, addressee_id) = '88888888-0000-0000-0000-000000000001'
             and greatest(requester_id, addressee_id) = '88888888-0000-0000-0000-000000000002'), 1,
  '...using Ben''s pending request, accepted, not a second row');
select ok(pg_temp.friends('88888888-0000-0000-0000-000000000001', 'de000000-0000-0000-0000-000000000001')
      and pg_temp.friends('88888888-0000-0000-0000-000000000001', 'de000000-0000-0000-0000-000000000002'),
  'Ana is friends with 2 demo players');
select ok(pg_temp.friends('88888888-0000-0000-0000-000000000002', 'de000000-0000-0000-0000-000000000001')
      and pg_temp.friends('88888888-0000-0000-0000-000000000002', 'de000000-0000-0000-0000-000000000002'),
  'Ben is friends with 2 demo players');

-- Each has one direct chat, with a demo player, holding 2-3 past messages.
create temp view team_dms as
  select me.user_id as teammate, other.user_id as partner, c.id as chat,
         (select count(*) from public.messages m where m.conversation_id = c.id and m.created_at < now()) as past_messages,
         (select count(distinct m.sender_id) from public.messages m where m.conversation_id = c.id) as senders,
         (select count(*) from public.conversation_members m where m.conversation_id = c.id) as members
  from public.conversations c
  join public.conversation_members me on me.conversation_id = c.id and me.user_id::text like '88888888-%'
  join public.conversation_members other on other.conversation_id = c.id and other.user_id <> me.user_id
  where c.kind = 'direct';
select is((select count(*)::int from team_dms), 2, 'Ana and Ben each have one direct chat');
select is((select count(*)::int from team_dms where partner::text like 'de000000-%'), 2, '...each with a demo player');
select is((select count(*)::int from team_dms where past_messages between 2 and 3 and senders = 2 and members = 2), 2,
  '...holding 2-3 past messages from both people');

select is((select count(*)::int from public.games g
           where g.id::text like 'de100000-%'
             and (select count(*) from public.game_players p where p.game_id = g.id and p.status = 'joined') > g.max_players),
  0, 'No game has more joined players than spots');

-- 4. RUNNING IT AGAIN ADDS NOTHING -----------------------------------------------------------------
select set_config('test.first_run', pg_temp.fingerprint(), true);
select lives_ok(replace(:'team', :'empty_list', :'filled_list'), 'A second run works');
select is(pg_temp.fingerprint(), current_setting('test.first_run'),
  '...and leaves the same rows as one run (games, friends, chats, members, messages)');

-- 5. WITHOUT THE DEMO DATA ------------------------------------------------------------------------
savepoint before_missing;
delete from public.games where id::text like 'de100000-%';
select throws_ok(replace(:'team', :'empty_list', :'filled_list'), 'P0001',
  'Demo games 01 and 02 are missing: run seed.sql first', 'Without the demo games, it says to run seed.sql first');
rollback to savepoint before_missing;

-- 6. NOBODY FOUND -----------------------------------------------------------------------------------
select lives_ok(replace(:'team', :'empty_list', 'team_usernames text[] := array[''nobody_here''];'),
  'A list with no real usernames finishes without an error');
select is(pg_temp.fingerprint(), current_setting('test.first_run'), '...and adds nothing');

select * from finish();
rollback;
