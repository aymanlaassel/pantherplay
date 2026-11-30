-- W8-01 tests: blocking hides games both ways, blocked users can't join, and nobody reads reports.
-- Run with `supabase test db`. Everything is rolled back, so your local data never changes.
-- We "sign in" by setting request.jwt.claims (auth.uid() reads it) and the `authenticated` role.

begin;
create extension if not exists pgtap with schema extensions;

select plan(27);

-- SETUP (as the database owner): Ana hosts game 1, Ben hosts game 2, Cam is a bystander.
insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at) values
  ('cccccccc-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ana@test.local', now(), now()),
  ('cccccccc-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ben@test.local', now(), now()),
  ('cccccccc-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cam@test.local', now(), now());
insert into public.profiles (id, display_name) values
  ('cccccccc-0000-0000-0000-000000000001', 'Ana'),
  ('cccccccc-0000-0000-0000-000000000002', 'Ben'),
  ('cccccccc-0000-0000-0000-000000000003', 'Cam')
  on conflict (id) do update set display_name = excluded.display_name;  -- still works if sign-up creates profiles (W5-04)
insert into public.games (id, host_id, sport, location_id, starts_at, duration_minutes, skill_level, max_players) values
  ('dddddddd-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-000000000001', 'soccer',
   (select id from public.locations limit 1), now() + interval '1 day', 60, 'beginner', 10),
  ('dddddddd-0000-0000-0000-000000000002', 'cccccccc-0000-0000-0000-000000000002', 'soccer',
   (select id from public.locations limit 1), now() + interval '1 day', 60, 'beginner', 10);

-- How many of the two test games the signed-in user can see.
create function pg_temp.games_seen() returns int language sql as $$
  select count(*)::int from public.games where id::text like 'dddddddd-%'
$$;
grant execute on function pg_temp.games_seen() to authenticated;
-- Signs in as Ana (1), Ben (2) or Cam (3).
create function pg_temp.sign_in(n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    format('{"sub":"cccccccc-0000-0000-0000-00000000000%s","role":"authenticated"}', n), true);
$$;
grant execute on function pg_temp.sign_in(int) to authenticated;

-- LOGGED OUT: no access at all
set local role anon;
select throws_ok($$ select * from public.blocks $$, '42501', null, 'Logged-out users can''t read blocks');
select throws_ok($$ insert into public.reports (target_type, target_id, reason)
  values ('game', 'dddddddd-0000-0000-0000-000000000001', 'spam') $$,
  '42501', null, 'Logged-out users can''t report');
select throws_ok($$ select private.is_blocked_with('cccccccc-0000-0000-0000-000000000001') $$,
  '42501', null, 'Logged-out users can''t use the block helper');

set local role authenticated;

-- BEFORE ANY BLOCK: everyone sees both games
select pg_temp.sign_in(2);
select is(pg_temp.games_seen(), 2, 'Before blocking, Ben sees both games');

-- BEN BLOCKS ANA
select lives_ok($$ insert into public.blocks (blocked_id) values ('cccccccc-0000-0000-0000-000000000001') $$,
  'Ben can block Ana');
select is((select blocker_id from public.blocks), 'cccccccc-0000-0000-0000-000000000002'::uuid,
  'The blocker is filled in with the signed-in user');
select throws_ok($$ insert into public.blocks (blocked_id) values ('cccccccc-0000-0000-0000-000000000001') $$,
  '23505', null, 'Blocking the same person twice is rejected');
select throws_ok($$ insert into public.blocks (blocked_id) values ('cccccccc-0000-0000-0000-000000000002') $$,
  '23514', null, 'Nobody can block themselves');
select throws_ok($$ insert into public.blocks (blocker_id, blocked_id)
  values ('cccccccc-0000-0000-0000-000000000003', 'cccccccc-0000-0000-0000-000000000001') $$,
  '42501', null, 'Ben can''t add a block as Cam');

-- HIDDEN BOTH WAYS
select results_eq($$ select id from public.games where id::text like 'dddddddd-%' $$,
  $$ values ('dddddddd-0000-0000-0000-000000000002'::uuid) $$,
  'Ben no longer sees Ana''s game, only his own');
select throws_ok($$ select public.join_game('dddddddd-0000-0000-0000-000000000001') $$,
  'P0001', 'Game not found', 'Ben can''t join the game of someone he blocked');

select pg_temp.sign_in(1);
select results_eq($$ select id from public.games where id::text like 'dddddddd-%' $$,
  $$ values ('dddddddd-0000-0000-0000-000000000001'::uuid) $$,
  'Ana no longer sees Ben''s game, only her own');
select throws_ok($$ select public.join_game('dddddddd-0000-0000-0000-000000000002') $$,
  'P0001', 'Game not found', 'Ana can''t join the game of someone who blocked her');
select is((select count(*)::int from public.blocks), 0, 'Ana can''t see that Ben blocked her');
-- Ana and then Cam try to delete every block; checked as the owner below.
delete from public.blocks;
select pg_temp.sign_in(3);
delete from public.blocks;
select is((select count(*)::int from public.blocks where blocker_id = 'cccccccc-0000-0000-0000-000000000002'), 0,
  'Cam can''t see Ben''s blocks either');

select is(pg_temp.games_seen(), 2, 'Cam, who blocked nobody, still sees both games');
select is(public.join_game('dddddddd-0000-0000-0000-000000000001'), 'joined', 'Cam can still join Ana''s game');

reset role;
select is((select count(*)::int from public.blocks), 1, 'Ana and Cam couldn''t remove Ben''s block');
set local role authenticated;

-- BEN UNBLOCKS ANA: everything comes back
select pg_temp.sign_in(2);
delete from public.blocks where blocked_id = 'cccccccc-0000-0000-0000-000000000001';
select is((select count(*)::int from public.blocks), 0, 'Ben can unblock Ana');
select is(pg_temp.games_seen(), 2, 'After unblocking, Ben sees Ana''s game again');
select is(public.join_game('dddddddd-0000-0000-0000-000000000001'), 'joined', 'After unblocking, Ben can join Ana''s game');
select pg_temp.sign_in(1);
select is(pg_temp.games_seen(), 2, 'After unblocking, Ana sees Ben''s game again');

-- REPORTS: anyone signed in can send one, nobody can read them
select lives_ok($$ insert into public.reports (target_type, target_id, reason, details)
  values ('user', 'cccccccc-0000-0000-0000-000000000002', 'harassment', 'Rude in chat') $$,
  'Ana can report Ben');
select throws_ok($$ select * from public.reports $$, '42501', null, 'Ana can''t read reports, not even her own');
select throws_ok($$ insert into public.reports (reporter_id, target_type, target_id, reason)
  values ('cccccccc-0000-0000-0000-000000000003', 'game', 'dddddddd-0000-0000-0000-000000000002', 'spam') $$,
  '42501', null, 'Ana can''t report as Cam');
select throws_ok($$ insert into public.reports (target_type, target_id, reason, details)
  values ('game', 'dddddddd-0000-0000-0000-000000000002', 'spam', repeat('x', 501)) $$,
  '23514', null, 'Details over 500 characters are rejected');

reset role;
select is((select reporter_id from public.reports where target_id = 'cccccccc-0000-0000-0000-000000000002'),
  'cccccccc-0000-0000-0000-000000000001'::uuid, 'The reporter is filled in with the signed-in user');

select * from finish();
rollback;
