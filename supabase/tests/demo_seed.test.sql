-- W8-66 tests: the demo seed (supabase/demo/seed.sql).
-- Run with `supabase test db`. Everything is rolled back, so your local data never changes.
--
-- `supabase test db` only gives the test runner this tests folder, so the script is read from a
-- byte-for-byte copy, tests/demo/seed.sql.copy. app/__tests__/demo-seed-copy.test.ts fails if
-- the copy and supabase/demo/seed.sql ever differ: after editing the seed, copy it again with
--   cp supabase/demo/seed.sql supabase/tests/demo/seed.sql.copy
-- now() is fixed for the whole test (the start of the transaction), so times line up exactly.

begin;
create extension if not exists pgtap with schema extensions;

select plan(31);

\set seed `cat demo/seed.sql.copy`

-- Demo games and players, by their number in the shared contract.
create function pg_temp.game(n int) returns uuid language sql as $$
  select format('de100000-0000-0000-0000-0000000000%s', lpad(n::text, 2, '0'))::uuid
$$;
create function pg_temp.joined(g uuid) returns int language sql as $$
  select count(*)::int from public.game_players where game_id = g and status = 'joined'
$$;
create function pg_temp.waitlisted(g uuid) returns int language sql as $$
  select count(*)::int from public.game_players where game_id = g and status = 'waitlisted'
$$;
create temp view demo_games as
  select g.*, pg_temp.joined(g.id) as joined, pg_temp.waitlisted(g.id) as waitlisted
  from public.games g where g.id::text like 'de100000-0000-0000-0000-0000000000__';

-- 1. A CLASH WITH A REAL GAME STOPS IT, AND SAVES NOTHING ----------------------------------------
-- A real game (hosted by the local seed's Alex) at demo game 01's spot and time.
insert into public.games (id, host_id, sport, location_id, starts_at, duration_minutes, skill_level, max_players)
values ('99999999-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'basketball',
        (select id from public.locations where campus = 'MMC' and name = 'Basketball Court 2'),
        (date_trunc('day', now() at time zone 'America/New_York') + interval '1 day 18 hours 30 minutes') at time zone 'America/New_York',
        60, 'beginner', 10);
select throws_like(:'seed', 'Demo game 1 at Basketball Court 2 (MMC) on % overlaps a game already there at %',
  'A real game at the same spot and time stops the seed, naming the spot and time');
select is((select count(*)::int from auth.users where email like '%@demo.pantherplay.invalid'), 0,
  '...and nothing was saved');
delete from public.games where id = '99999999-0000-0000-0000-000000000001';

-- 2. THE FIRST RUN ------------------------------------------------------------------------------
select lives_ok(:'seed', 'The seed runs on a fresh database');

-- Players
select is((select count(*)::int from auth.users where email like '%@demo.pantherplay.invalid'), 8,
  '8 demo players, marked by the email domain');
select set_eq(
  $$ select id from auth.users where email like '%@demo.pantherplay.invalid' $$,
  $$ select format('de000000-0000-0000-0000-0000000000%s', lpad(n::text, 2, '0'))::uuid from generate_series(1, 8) n $$,
  'Their ids follow the contract (de000000-...-01 to 08)');
select is((select count(*)::int from auth.users where email like '%@demo.pantherplay.invalid'
             and (encrypted_password is not null or exists (select 1 from auth.identities i where i.user_id = auth.users.id))),
  0, 'None of them has a password or a Google or Apple identity, so nobody can sign in as them');
select is((select count(*)::int from public.profiles p join auth.users u on u.id = p.id
           where u.email like '%@demo.pantherplay.invalid'
             and p.username ~ '^[a-z0-9_]{3,20}$' and p.adult_confirmed_at is not null
             and p.onboarding_completed_at is not null and p.avatar_url is null
             and exists (select 1 from public.profile_sports s where s.user_id = p.id)),
  8, 'Each has a valid username, is 18+ and onboarded, has sports with levels, and no photo');
select set_eq($$ select distinct campus from public.profiles where id::text like 'de000000-%' $$,
  array['MMC', 'BBC']::public.campus[], 'They are on both campuses');
select ok(exists (select 1 from public.profiles where id::text like 'de000000-%' and char_length(display_name) > 30),
  'One of them has a very long name');

-- Games and the real game rules
select is((select count(*)::int from demo_games), 12, '12 demo games');
select is((select count(*)::int from demo_games g join public.profiles p on p.id = g.host_id
           where p.id::text like 'de000000-%'), 12, 'Every demo game is hosted by a demo player');
select is((select count(*)::int from demo_games g
           where exists (select 1 from public.location_sports ls where ls.location_id = g.location_id and ls.sport = g.sport)),
  12, 'Every sport is allowed at its spot');
select is((select count(*)::int from demo_games
           where starts_at > now() and starts_at <= now() + interval '7 days'
             and duration_minutes in (60, 90, 120) and max_players between 2 and 30),
  12, 'All within the next 7 days, 60/90/120 minutes, 2-30 players');
select is((select count(*)::int from demo_games g join public.games other
             on other.location_id = g.location_id and other.id <> g.id
            and other.status <> 'cancelled' and g.status <> 'cancelled'
            and other.starts_at < g.starts_at + make_interval(mins => g.duration_minutes)
            and g.starts_at < other.starts_at + make_interval(mins => other.duration_minutes)),
  0, 'No demo game overlaps another game at the same spot');
select set_eq($$ select distinct l.campus from demo_games g join public.locations l on l.id = g.location_id $$,
  array['MMC', 'BBC']::public.campus[], 'Games on both campuses');

-- Statuses follow the players, as sync_game_status sets them
select is((select count(*)::int from demo_games
           where status <> 'cancelled'
             and status <> case when joined >= private.confirm_threshold(max_players)
                                then 'confirmed'::public.game_status else 'open'::public.game_status end),
  0, 'Every game''s status matches its joined players (open or confirmed)');
select is((select count(*)::int from demo_games where joined > max_players), 0, 'No game has more joined players than spots');
select is((select count(*)::int from demo_games where waitlisted > 0 and joined < max_players), 0,
  'Only a full game has a waitlist');

-- The games team.sql and the demo rely on
select ok((select status = 'open' and joined < max_players from demo_games where id = pg_temp.game(1)),
  '01 is open, with room');
select ok((select status = 'open' and max_players - joined >= 8 from demo_games where id = pg_temp.game(2)),
  '02, the Team game, is open with room for 8 more');
select is((select max_players - joined from demo_games where id = pg_temp.game(3)), 1, '03 has 1 spot left');
select ok(exists (select 1 from demo_games where joined = max_players and waitlisted = 2), 'A full game has 2 waitlisted');
select ok(exists (select 1 from demo_games where status = 'confirmed'), 'A game is confirmed');
select ok(exists (select 1 from demo_games where starts_at between now() + interval '45 minutes' and now() + interval '90 minutes'),
  'A game starts in about an hour');
select is((select count(*)::int from demo_games where status = 'cancelled'), 1, 'One game is cancelled');
select ok(exists (select 1 from demo_games where notes is not null), 'A game has notes');

-- Game chats
select is((select count(*)::int from demo_games g join public.conversations c on c.game_id = g.id and c.kind = 'game'),
  12, 'Every game has its chat, made by the create_game_chat trigger');
select ok((select count(*) >= 4 from (
             select c.id from public.conversations c join demo_games g on g.id = c.game_id
             join public.messages m on m.conversation_id = c.id
             group by c.id
             having count(*) between 3 and 8 and count(distinct m.sender_id) >= 2) chats),
  'At least 4 game chats have 3-8 messages from at least 2 demo players');
select is((select count(*)::int from public.messages m join public.conversations c on c.id = m.conversation_id
           join demo_games g on g.id = c.game_id
           where m.created_at >= now()
              or not exists (select 1 from public.game_players p
                             where p.game_id = g.id and p.user_id = m.sender_id and p.status = 'joined')),
  0, 'Every message is in the past, from a player who joined that game');

-- 3. THE SECOND RUN -----------------------------------------------------------------------------
select set_config('test.counts', (select format('%s/%s/%s',
  (select count(*) from auth.users), (select count(*) from public.games), (select count(*) from public.messages))), true);
select throws_ok(:'seed', 'P0001', 'Demo data already exists: run cleanup.sql first',
  'A second run refuses: run cleanup.sql first');
select is((select format('%s/%s/%s',
  (select count(*) from auth.users), (select count(*) from public.games), (select count(*) from public.messages))),
  current_setting('test.counts'), '...and changes nothing');

select * from finish();
rollback;
