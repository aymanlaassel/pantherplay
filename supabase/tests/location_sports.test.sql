-- W8-34 tests: which sports each spot is for, and create_game refusing a sport the spot isn't for.
-- Run with `supabase test db`. Everything is rolled back, so your local data never changes.

begin;
create extension if not exists pgtap with schema extensions;

select plan(12);

-- SETUP (as the database owner): Ana.
insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at) values
  ('66666666-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ana@test.local', now(), now());
insert into public.profiles (id, display_name) values ('66666666-0000-0000-0000-000000000001', 'Ana')
  on conflict (id) do update set display_name = excluded.display_name;

-- A spot by campus and name.
create function pg_temp.spot(campus text, name text) returns uuid language sql as $$
  select id from public.locations where campus::text = $1 and name = $2
$$;
-- The sports a spot is for, sorted, like {pickleball,tennis}.
create function pg_temp.sports_at(campus text, name text) returns text[] language sql as $$
  select array_agg(sport order by sport) from public.location_sports where location_id = pg_temp.spot(campus, name)
$$;

-- 1. EVERY SPOT HAS A SPORT, AND EVERY SPORT HAS A SPOT
select is(
  (select count(*)::int from public.locations l
   where not exists (select 1 from public.location_sports ls where ls.location_id = l.id)),
  0, 'Every spot is for at least one sport');
select is(
  (select count(*)::int from public.sports s
   where not exists (select 1 from public.location_sports ls where ls.sport = s.code)),
  0, 'Every sport has at least one spot');

-- 2. THE SPOTS GOT THE RIGHT SPORTS (a few by name, both campuses)
select is(pg_temp.sports_at('MMC', 'Tennis & Pickleball Courts'), '{pickleball,tennis}', 'MMC tennis courts: tennis and pickleball');
select is(pg_temp.sports_at('BBC', 'Soccer & Flag Football Field'), '{flag_football,soccer}', 'BBC field: soccer and flag football');
select is(pg_temp.sports_at('MMC', 'Basketball Court 1'), '{basketball}', 'MMC Basketball Court 1: basketball only');
select is(pg_temp.sports_at('BBC', 'Volleyball Court'), '{volleyball}', 'BBC volleyball court: volleyball only');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"66666666-0000-0000-0000-000000000001","role":"authenticated"}', true);

-- 3. CREATE_GAME CHECKS THE SPORT
select throws_ok(
  $$ select public.create_game('tennis', pg_temp.spot('MMC', 'Basketball Court 1'), now() + interval '6 days', 60, 4, 'beginner') $$,
  'P0001', 'That spot isn''t for that sport',
  'Tennis on a basketball court is refused');
select throws_ok(
  $$ select public.create_game('basketball', pg_temp.spot('BBC', 'Soccer & Flag Football Field'), now() + interval '6 days', 60, 4, 'beginner') $$,
  'P0001', 'That spot isn''t for that sport',
  'Basketball on a soccer field is refused');
select lives_ok(
  $$ select public.create_game('pickleball', pg_temp.spot('BBC', 'Tennis & Pickleball Courts'), now() + interval '6 days', 60, 4, 'beginner') $$,
  'Pickleball at the tennis and pickleball courts is allowed');

-- 4. THE APP CAN READ THE LIST BUT NOT CHANGE IT
select ok(
  (select count(*) from public.location_sports) > 0,
  'A signed-in user can read which sports each spot is for');
select throws_ok(
  format($$ insert into public.location_sports (location_id, sport) values (%L, 'tennis') $$,
         pg_temp.spot('MMC', 'Basketball Court 1')),
  '42501', null,
  'A signed-in user cannot add a sport to a spot');

reset role;
set local role anon;
select throws_ok(
  $$ select count(*) from public.location_sports $$,
  '42501', null,
  'A logged-out user cannot read the list');

select * from finish();
rollback;
