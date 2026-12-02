-- W8-05 tests: the 14-day limit, 2-30 players and the confirmed status.
-- Run with `supabase test db`. Everything is rolled back, so your local data never changes.
-- We "sign in" by setting request.jwt.claims (auth.uid() reads it) and the `authenticated` role.

begin;
create extension if not exists pgtap with schema extensions;

select plan(21);

-- SETUP (as the database owner): Ana (1, hosts every game), Ben (2), Cam (3), Dee (4) and Eve (5).
insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at) values
  ('88888888-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ana@test.local', now(), now()),
  ('88888888-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ben@test.local', now(), now()),
  ('88888888-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cam@test.local', now(), now()),
  ('88888888-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'dee@test.local', now(), now()),
  ('88888888-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'eve@test.local', now(), now());
insert into public.profiles (id, display_name) values
  ('88888888-0000-0000-0000-000000000001', 'Ana'),
  ('88888888-0000-0000-0000-000000000002', 'Ben'),
  ('88888888-0000-0000-0000-000000000003', 'Cam'),
  ('88888888-0000-0000-0000-000000000004', 'Dee'),
  ('88888888-0000-0000-0000-000000000005', 'Eve')
  on conflict (id) do update set display_name = excluded.display_name;  -- still works if sign-up creates profiles (W5-04)

-- Signs in as person 1-5.
create function pg_temp.sign_in(n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    format('{"sub":"88888888-0000-0000-0000-00000000000%s","role":"authenticated"}', n), true);
$$;
-- Person n's id.
create function pg_temp.id(n int) returns uuid language sql as $$
  select format('88888888-0000-0000-0000-00000000000%s', n)::uuid
$$;
-- The test game saved under this name (see set_config below).
create function pg_temp.game(name text) returns uuid language sql as $$
  select current_setting('test.' || name)::uuid
$$;
-- A game's status. Runs as the owner, so it always sees the real row, whoever is signed in.
create function pg_temp.status_of(name text) returns text language sql security definer as $$
  select status::text from public.games where id = pg_temp.game(name)
$$;
-- Posts a game as whoever is signed in, starting in `ahead`, with `players` spots.
-- At Soccer Field 2, where the seed has no games; each test game gets its own time, since a
-- spot can't be double-booked (W8-33).
create function pg_temp.post(ahead interval, players int) returns uuid language sql as $$
  select public.create_game('soccer', (select id from public.locations where name = 'Soccer Field 2'), now() + ahead, 60, players, 'beginner')
$$;

set local role authenticated;
select pg_temp.sign_in(1);

-- 1. THE 14-DAY LIMIT
select throws_ok(
  $$ select pg_temp.post(interval '15 days', 10) $$,
  'P0001', 'Games can be up to 14 days ahead',
  'A game 15 days out is rejected');
select lives_ok(
  $$ select pg_temp.post(interval '14 days', 10) $$,
  'A game exactly 14 days out is accepted');

-- 2. 2-30 PLAYERS
select throws_ok(
  $$ select pg_temp.post(interval '1 day', 1) $$,
  'P0001', 'Players must be between 2 and 30',
  'A game with 1 player is rejected');
select throws_ok(
  $$ select pg_temp.post(interval '1 day', 31) $$,
  'P0001', 'Players must be between 2 and 30',
  'A game with 31 players is rejected');
select lives_ok($$ select pg_temp.post(interval '1 day', 2) $$, 'A game with 2 players is accepted');
select lives_ok($$ select pg_temp.post(interval '1 day 2 hours', 30) $$, 'A game with 30 players is accepted');

-- The table refuses it too, even without create_game (here as the owner, past RLS).
reset role;
select throws_ok(
  $$ insert into public.games (host_id, sport, location_id, starts_at, duration_minutes, skill_level, max_players)
     values (pg_temp.id(1), 'soccer', (select id from public.locations limit 1), now() + interval '1 day', 60, 'beginner', 31) $$,
  '23514', null,
  'The games table refuses 31 players even when written to directly');
set local role authenticated;

-- 3. CONFIRMED: a 10-player game needs 5 joined (Ana the host plus 4).
select pg_temp.sign_in(1);
select set_config('test.ten', pg_temp.post(interval '2 days', 10)::text, true);
select is(pg_temp.status_of('ten'), 'open', 'A new 10-player game is open (1 of 10)');

-- 4. NO DIRECT EDITS: Ana hosts this game, but still can't change it outside the RPCs.
select throws_ok(
  format($$ update public.games set status = 'confirmed' where id = %L $$, pg_temp.game('ten')),
  '42501', null,
  'A host cannot set their game to confirmed directly');
select throws_ok(
  format($$ update public.games set starts_at = now() + interval '60 days' where id = %L $$, pg_temp.game('ten')),
  '42501', null,
  'A host cannot move their game past 14 days directly');
select throws_ok(
  format($$ delete from public.games where id = %L $$, pg_temp.game('ten')),
  '42501', null,
  'A host cannot delete their game directly');
select is(pg_temp.status_of('ten'), 'open', 'The game is unchanged after those attempts');

select pg_temp.sign_in(2); select public.join_game(pg_temp.game('ten'));
select pg_temp.sign_in(3); select public.join_game(pg_temp.game('ten'));
select pg_temp.sign_in(4); select public.join_game(pg_temp.game('ten'));
select is(pg_temp.status_of('ten'), 'open', 'Still open with 4 of 10');

select pg_temp.sign_in(5); select public.join_game(pg_temp.game('ten'));
select is(pg_temp.status_of('ten'), 'confirmed', 'The 5th joined player confirms a 10-player game');

-- Eve leaves: back to 4, below the threshold.
select public.leave_game(pg_temp.game('ten'));
select is(pg_temp.status_of('ten'), 'open', 'Leaving below the threshold turns it back to open');

-- Eve rejoins: confirmed again.
select public.join_game(pg_temp.game('ten'));
select is(pg_temp.status_of('ten'), 'confirmed', 'Rejoining above the threshold confirms it again');

-- A 3-player game needs 2 (half of 3 rounded up).
select pg_temp.sign_in(1);
select set_config('test.three', pg_temp.post(interval '2 days 2 hours', 3)::text, true);
select is(pg_temp.status_of('three'), 'open', 'A new 3-player game is open (1 of 3)');
select pg_temp.sign_in(2); select public.join_game(pg_temp.game('three'));
select is(pg_temp.status_of('three'), 'confirmed', 'A 3-player game is confirmed at 2');

-- A cancelled game stays cancelled when someone leaves.
select pg_temp.sign_in(1);
select public.cancel_game(pg_temp.game('three'));
select pg_temp.sign_in(2);
select public.leave_game(pg_temp.game('three'));
select is(pg_temp.status_of('three'), 'cancelled', 'Leaving a cancelled game leaves it cancelled');

-- A game marked full is left alone too (nothing sets full today, but the rule says keep it).
reset role;
insert into public.games (id, host_id, sport, location_id, starts_at, duration_minutes, skill_level, max_players, status) values
  ('88888888-1111-0000-0000-000000000001', pg_temp.id(1), 'soccer', (select id from public.locations limit 1),
   now() + interval '1 day', 60, 'beginner', 2, 'full');
insert into public.game_players (game_id, user_id, status) values
  ('88888888-1111-0000-0000-000000000001', pg_temp.id(1), 'joined');
select set_config('test.full', '88888888-1111-0000-0000-000000000001', true);
select is(pg_temp.status_of('full'), 'full', 'A full game is not switched to open or confirmed');

-- Games that existed before this migration got the same rule once (checked on the seed data
-- when there is some; here, every open or confirmed game must match its joined count).
select is(
  (select count(*)::int from public.games g
   where g.status in ('open', 'confirmed')
     and (g.status = 'confirmed') <> (
       (select count(*) from public.game_players p where p.game_id = g.id and p.status = 'joined')
       >= greatest(2, ceil(g.max_players / 2.0)))),
  0,
  'Every open or confirmed game matches the rule');

select * from finish();
rollback;
