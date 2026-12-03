-- W8-33 tests: no two games at the same spot at the same time.
-- Run with `supabase test db`. Everything is rolled back, so your local data never changes.
-- now() is fixed for the whole test (it's the start of the transaction), so the times below
-- line up exactly.

begin;
create extension if not exists pgtap with schema extensions;

select plan(11);

-- SETUP (as the database owner): Ana (1) and Ben (2).
insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at) values
  ('77777777-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ana@test.local', now(), now()),
  ('77777777-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ben@test.local', now(), now());
insert into public.profiles (id, display_name) values
  ('77777777-0000-0000-0000-000000000001', 'Ana'),
  ('77777777-0000-0000-0000-000000000002', 'Ben')
  on conflict (id) do update set display_name = excluded.display_name;

-- Signs in as person 1 or 2.
create function pg_temp.sign_in(n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    format('{"sub":"77777777-0000-0000-0000-00000000000%s","role":"authenticated"}', n), true);
$$;
-- A spot by name, on the Modesto Maidique campus. The seed has no games at either of these.
create function pg_temp.spot(name text) returns uuid language sql as $$
  select id from public.locations where campus = 'MMC' and name = $1
$$;
-- Posts a soccer game as whoever is signed in: at `spot`, starting `ahead` from now, for `minutes`.
create function pg_temp.post(spot text, ahead interval, minutes int) returns uuid language sql as $$
  select public.create_game('soccer', pg_temp.spot(spot), now() + ahead, minutes, 10, 'beginner')
$$;

set local role authenticated;

-- THE FIRST GAME: Ana, Soccer Field 2, 5 days out at the hour, 90 minutes (so 0:00 to 1:30).
select pg_temp.sign_in(1);
select set_config('test.first', pg_temp.post('Soccer Field 2', interval '5 days', 90)::text, true);
select isnt(current_setting('test.first'), null, 'Ana posts a game at Soccer Field 2');

-- 1. OVERLAPS ARE REFUSED, whoever posts them.
select pg_temp.sign_in(2);
select throws_ok(
  $$ select pg_temp.post('Soccer Field 2', interval '5 days', 60) $$,
  'P0001', 'That spot is already booked then',
  'The same start time at the same spot is refused');
select throws_ok(
  $$ select pg_temp.post('Soccer Field 2', interval '5 days 30 minutes', 60) $$,
  'P0001', 'That spot is already booked then',
  'A game starting while the first is on is refused');
select throws_ok(
  $$ select pg_temp.post('Soccer Field 2', interval '5 days' - interval '30 minutes', 60) $$,
  'P0001', 'That spot is already booked then',
  'A game that starts before the first and runs into it is refused');
select throws_ok(
  $$ select pg_temp.post('Soccer Field 2', interval '5 days' - interval '30 minutes', 120) $$,
  'P0001', 'That spot is already booked then',
  'A longer game that covers the whole first one is refused');

-- 2. BACK-TO-BACK IS FINE: one ends exactly when the next starts.
select lives_ok(
  $$ select pg_temp.post('Soccer Field 2', interval '5 days 90 minutes', 60) $$,
  'A game starting exactly when the first ends is allowed');
select lives_ok(
  $$ select pg_temp.post('Soccer Field 2', interval '5 days' - interval '60 minutes', 60) $$,
  'A game ending exactly when the first starts is allowed');

-- 3. IT'S PER SPOT: the same time somewhere else is fine.
select lives_ok(
  $$ select pg_temp.post('Soccer & Flag Football Field', interval '5 days', 90) $$,
  'The same time at a different spot is allowed');

-- 4. CANCELLING FREES THE SLOT.
select pg_temp.sign_in(1);
select public.cancel_game(current_setting('test.first')::uuid);
select pg_temp.sign_in(2);
select lives_ok(
  $$ select pg_temp.post('Soccer Field 2', interval '5 days', 90) $$,
  'After the first game is cancelled, its slot can be booked');

-- 5. THE OTHER CHECKS STILL COME FIRST: a booked slot doesn't hide a bad time.
select throws_ok(
  $$ select pg_temp.post('Soccer Field 2', interval '5 days', 45) $$,
  'P0001', 'Duration must be 60, 90 or 120 minutes',
  'A bad duration still gets its own message');

-- 6. A SPOT THAT DOESN'T EXIST gets a clear message.
select throws_ok(
  $$ select public.create_game('soccer', gen_random_uuid(), now() + interval '6 days', 60, 10, 'beginner') $$,
  'P0001', 'Location not found',
  'An unknown spot is refused');

select * from finish();
rollback;
