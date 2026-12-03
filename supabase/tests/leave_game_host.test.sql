-- W8-32 tests: the host can't leave their own game, and everyone else still can.
-- Run with `supabase test db`. Everything is rolled back, so your local data never changes.
-- We "sign in" by setting request.jwt.claims (auth.uid() reads it) and the `authenticated` role.

begin;
create extension if not exists pgtap with schema extensions;

select plan(6);

-- SETUP (as the database owner): Ana (1, the host), Ben (2) and Cam (3).
insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at) values
  ('1ea7e000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ana@test.local', now(), now()),
  ('1ea7e000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ben@test.local', now(), now()),
  ('1ea7e000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cam@test.local', now(), now());
insert into public.profiles (id, display_name) values
  ('1ea7e000-0000-0000-0000-000000000001', 'Ana'),
  ('1ea7e000-0000-0000-0000-000000000002', 'Ben'),
  ('1ea7e000-0000-0000-0000-000000000003', 'Cam')
  on conflict (id) do update set display_name = excluded.display_name;  -- still works if sign-up creates profiles (W5-04)

-- Signs in as person 1-3.
create function pg_temp.sign_in(n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    format('{"sub":"1ea7e000-0000-0000-0000-00000000000%s","role":"authenticated"}', n), true);
$$;
-- Person n's place in the test game. Runs as the owner, so it always sees the real row.
create function pg_temp.place(n int) returns text language sql security definer as $$
  select status::text from public.game_players
  where game_id = current_setting('test.game')::uuid
    and user_id = format('1ea7e000-0000-0000-0000-00000000000%s', n)::uuid
$$;

set local role authenticated;

-- Ana posts a 2-player game (she takes one spot), Ben takes the other and Cam is waitlisted.
select pg_temp.sign_in(1);
select set_config('test.game',
  public.create_game('soccer', (select id from public.locations where name = 'Soccer Field 2'), now() + interval '1 day', 60, 2, 'beginner')::text,
  true);
select pg_temp.sign_in(2); select public.join_game(current_setting('test.game')::uuid);
select pg_temp.sign_in(3); select public.join_game(current_setting('test.game')::uuid);

-- 1. THE HOST IS REFUSED
select pg_temp.sign_in(1);
select throws_ok(
  $$ select public.leave_game(current_setting('test.game')::uuid) $$,
  'P0001', 'The host can''t leave their own game. Cancel it instead.',
  'The host cannot leave their own game');
select is(pg_temp.place(1), 'joined', 'The host is still in the game after being refused');
select is(pg_temp.place(3), 'waitlisted', 'Nobody is promoted when the host is refused');

-- 2. A PLAYER CAN STILL LEAVE, AND THE WAITLIST STILL MOVES UP
select pg_temp.sign_in(2);
select lives_ok($$ select public.leave_game(current_setting('test.game')::uuid) $$, 'A player who is not the host can leave');
select is(pg_temp.place(2), 'left', 'The player is marked as left');
select is(pg_temp.place(3), 'joined', 'The first waitlisted player gets the open spot');

select * from finish();
rollback;
