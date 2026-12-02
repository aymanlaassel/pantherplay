-- W8-35 tests: hosts can edit their game, with create_game's rules, and players hear about
-- a new time or spot. Run with `supabase test db`. Everything is rolled back.
-- now() is fixed for the whole test (start of the transaction), so the times below line up.

begin;
create extension if not exists pgtap with schema extensions;

select plan(26);

-- SETUP (as the database owner): Ana (1, the host), Ben (2), Cam (3) and Dee (4).
insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at) values
  ('55555555-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ana@test.local', now(), now()),
  ('55555555-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ben@test.local', now(), now()),
  ('55555555-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cam@test.local', now(), now()),
  ('55555555-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'dee@test.local', now(), now());
insert into public.profiles (id, display_name) values
  ('55555555-0000-0000-0000-000000000001', 'Ana'),
  ('55555555-0000-0000-0000-000000000002', 'Ben'),
  ('55555555-0000-0000-0000-000000000003', 'Cam'),
  ('55555555-0000-0000-0000-000000000004', 'Dee')
  on conflict (id) do update set display_name = excluded.display_name;

create function pg_temp.sign_in(n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    format('{"sub":"55555555-0000-0000-0000-00000000000%s","role":"authenticated"}', n), true);
$$;
create function pg_temp.id(n int) returns uuid language sql as $$
  select format('55555555-0000-0000-0000-00000000000%s', n)::uuid
$$;
create function pg_temp.spot(name text) returns uuid language sql as $$
  select id from public.locations where campus = 'MMC' and name = $1
$$;
create function pg_temp.game(name text) returns uuid language sql as $$
  select current_setting('test.' || name)::uuid
$$;
-- Edits game `name` as whoever is signed in. Every field is sent, like the app will.
create function pg_temp.edit(name text, spot text, ahead interval, minutes int, players int, notes text default null)
returns void language sql as $$
  select public.update_game(pg_temp.game(name), pg_temp.spot(spot), now() + ahead, minutes, players, 'beginner', notes)
$$;
-- These run as the owner, so they see the real rows whoever is signed in.
create function pg_temp.changed_count() returns int language sql security definer as $$
  select count(*)::int from public.notifications where type = 'game-changed' and game_id = pg_temp.game('g')
$$;
create function pg_temp.changed_to(n int) returns int language sql security definer as $$
  select count(*)::int from public.notifications where type = 'game-changed' and user_id = pg_temp.id(n)
$$;
-- Whether person n got a game-changed notification with this text. (Checked by text: inside one
-- test transaction every notification has the same created_at, so "the newest" can't be told apart.)
create function pg_temp.got(n int, body text) returns boolean language sql security definer as $$
  select exists (select 1 from public.notifications
                 where type = 'game-changed' and user_id = pg_temp.id(n) and notifications.body = $2)
$$;
create function pg_temp.status_of(n int) returns text language sql security definer as $$
  select status::text from public.game_players where game_id = pg_temp.game('g') and user_id = pg_temp.id(n)
$$;
create function pg_temp.row_of(name text) returns public.games language sql security definer as $$
  select * from public.games where id = pg_temp.game(name)
$$;

set local role authenticated;

-- THE GAME: Ana posts soccer at Soccer Field 2, 4 days out, 3 players. Ben and Cam join (full),
-- Dee is waitlisted.
select pg_temp.sign_in(1);
select set_config('test.g',
  public.create_game('soccer', pg_temp.spot('Soccer Field 2'), now() + interval '4 days', 60, 3, 'beginner')::text, true);
select pg_temp.sign_in(2); select public.join_game(pg_temp.game('g'));
select pg_temp.sign_in(3); select public.join_game(pg_temp.game('g'));
select pg_temp.sign_in(4); select public.join_game(pg_temp.game('g'));
select is(pg_temp.status_of(4), 'waitlisted', 'Setup: Dee is waitlisted in the full game');

-- 1. ONLY THE HOST
select pg_temp.sign_in(2);
select throws_ok(
  $$ select pg_temp.edit('g', 'Soccer Field 2', interval '4 days', 60, 10) $$,
  'P0001', 'Only the host can edit this game',
  'A player who is not the host cannot edit the game');
select is((pg_temp.row_of('g')).max_players, 3, 'The game is unchanged after that attempt');

select pg_temp.sign_in(1);

-- 2. NOT BELOW THE JOINED COUNT (Ana, Ben and Cam are joined)
select throws_ok(
  $$ select pg_temp.edit('g', 'Soccer Field 2', interval '4 days', 60, 2) $$,
  'P0001', 'Max players can''t be below the 3 players already joined',
  'Max players below the joined count is refused');

-- 3. OTHER EDITS DON'T NOTIFY: notes and skill level only.
select lives_ok(
  $$ select public.update_game(pg_temp.game('g'), pg_temp.spot('Soccer Field 2'), now() + interval '4 days', 60, 3,
                               'advanced', 'Bring water') $$,
  'The host can change the skill level and notes');
select is((pg_temp.row_of('g')).notes, 'Bring water', 'The notes were saved');
select is((pg_temp.row_of('g')).skill_level::text, 'advanced', 'The skill level was saved');
select is(pg_temp.changed_count(), 0, 'Changing only notes and skill level notifies nobody');

-- 4. A NEW TIME NOTIFIES EVERY PLAYER, JOINED AND WAITLISTED, NOT THE HOST
select lives_ok(
  $$ select pg_temp.edit('g', 'Soccer Field 2', interval '4 days 2 hours', 60, 3) $$,
  'The host can move the game to a new time');
select is(pg_temp.changed_count(), 3, 'A new time sends 3 game-changed notifications');
select is(pg_temp.changed_to(1) + pg_temp.changed_to(2) * 10 + pg_temp.changed_to(3) * 100 + pg_temp.changed_to(4) * 1000,
  1110, 'Ben, Cam and Dee (waitlisted) each get one, Ana the host gets none');
select ok(pg_temp.got(2, 'The host changed the time. Open the game to see it.'), 'The text says the time changed, without a time in it');

-- 5. A NEW SPOT NOTIFIES TOO, AND NAMES IT
select lives_ok(
  $$ select pg_temp.edit('g', 'Soccer & Flag Football Field', interval '4 days 2 hours', 60, 3) $$,
  'The host can move the game to another spot for the same sport');
select is(pg_temp.changed_count(), 6, 'A new spot sends 3 more');
select ok(pg_temp.got(3, 'The host moved it to Soccer & Flag Football Field.'), 'The text names the new spot');

-- 6. MORE SPOTS MOVE THE WAITLIST UP
select lives_ok(
  $$ select pg_temp.edit('g', 'Soccer & Flag Football Field', interval '4 days 2 hours', 60, 4) $$,
  'The host can raise max players');
select is(pg_temp.status_of(4), 'joined', 'Dee moves up from the waitlist into the new spot');

-- 7. THE SAME RULES AS CREATE_GAME
select throws_ok(
  $$ select pg_temp.edit('g', 'Soccer & Flag Football Field', interval '15 days', 60, 4) $$,
  'P0001', 'Games can be up to 14 days ahead',
  'Moving it past 14 days is refused');
select throws_ok(
  $$ select pg_temp.edit('g', 'Soccer & Flag Football Field', interval '4 days 2 hours', 60, 31) $$,
  'P0001', 'Players must be between 2 and 30',
  'More than 30 players is refused');
select throws_ok(
  $$ select pg_temp.edit('g', 'Basketball Court 3', interval '4 days 2 hours', 60, 4) $$,
  'P0001', 'That spot isn''t for that sport',
  'Moving soccer to a basketball court is refused');
-- Another game at Soccer Field 2, 6 days out; moving onto it is refused.
select set_config('test.other',
  public.create_game('soccer', pg_temp.spot('Soccer Field 2'), now() + interval '6 days', 60, 10, 'beginner')::text, true);
select throws_ok(
  $$ select pg_temp.edit('g', 'Soccer Field 2', interval '6 days 30 minutes', 60, 4) $$,
  'P0001', 'That spot is already booked then',
  'Moving onto another game''s time at the same spot is refused');
select lives_ok(
  $$ select pg_temp.edit('other', 'Soccer Field 2', interval '6 days 30 minutes', 60, 10) $$,
  'A game can move by 30 minutes over its own old time');

-- 8. CANCELLED AND STARTED GAMES CAN'T BE EDITED
select public.cancel_game(pg_temp.game('other'));
select throws_ok(
  $$ select pg_temp.edit('other', 'Soccer Field 2', interval '7 days', 60, 10) $$,
  'P0001', 'Game is cancelled',
  'A cancelled game cannot be edited');

reset role;
insert into public.games (id, host_id, sport, location_id, starts_at, duration_minutes, skill_level, max_players) values
  ('55555555-1111-0000-0000-000000000001', pg_temp.id(1), 'soccer', pg_temp.spot('Soccer Field 2'),
   now() - interval '30 minutes', 60, 'beginner', 10);
select set_config('test.started', '55555555-1111-0000-0000-000000000001', true);
set local role authenticated;
select pg_temp.sign_in(1);
select throws_ok(
  $$ select pg_temp.edit('started', 'Soccer Field 2', interval '8 days', 60, 10) $$,
  'P0001', 'Game has already started',
  'A game that has started cannot be edited');

select throws_ok(
  $$ select public.update_game(gen_random_uuid(), pg_temp.spot('Soccer Field 2'), now() + interval '8 days', 60, 10, 'beginner') $$,
  'P0001', 'Game not found',
  'An unknown game gets "Game not found"');

-- 9. LOGGED OUT: no access at all.
reset role;
set local role anon;
select throws_ok(
  $$ select public.update_game(gen_random_uuid(), gen_random_uuid(), now() + interval '1 day', 60, 10, 'beginner') $$,
  '42501', null,
  'A logged-out user cannot call update_game');

select * from finish();
rollback;
