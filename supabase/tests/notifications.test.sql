-- W8-04 tests: the notifications and push_tokens tables, and the triggers that fill notifications.
-- Run with `supabase test db`. Everything is rolled back, so your local data never changes.
-- We "sign in" by setting request.jwt.claims (auth.uid() reads it) and the `authenticated` role.

begin;
create extension if not exists pgtap with schema extensions;

select plan(38);

-- SETUP (as the database owner): Ana (1, the host), Ben (2), Cam (3), Dee (4) and Eve (5).
insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at) values
  ('77777777-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ana@test.local', now(), now()),
  ('77777777-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ben@test.local', now(), now()),
  ('77777777-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cam@test.local', now(), now()),
  ('77777777-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'dee@test.local', now(), now()),
  ('77777777-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'eve@test.local', now(), now());
insert into public.profiles (id, display_name) values
  ('77777777-0000-0000-0000-000000000001', 'Ana'),
  ('77777777-0000-0000-0000-000000000002', 'Ben'),
  ('77777777-0000-0000-0000-000000000003', 'Cam'),
  ('77777777-0000-0000-0000-000000000004', 'Dee'),
  ('77777777-0000-0000-0000-000000000005', 'Eve')
  on conflict (id) do update set display_name = excluded.display_name;  -- still works if sign-up creates profiles (W5-04)

-- Signs in as person 1-5.
create function pg_temp.sign_in(n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    format('{"sub":"77777777-0000-0000-0000-00000000000%s","role":"authenticated"}', n), true);
$$;
-- Person n's id.
create function pg_temp.id(n int) returns uuid language sql as $$
  select format('77777777-0000-0000-0000-00000000000%s', n)::uuid
$$;
-- The test game saved under this name (see set_config below).
create function pg_temp.game(name text) returns uuid language sql as $$
  select current_setting('test.' || name)::uuid
$$;
-- How many notifications of this type person n has about this game. Runs as the owner, so it
-- always sees the real rows, whoever is signed in.
create function pg_temp.count_of(n int, kind text, name text) returns int language sql security definer as $$
  select count(*)::int from public.notifications
  where user_id = pg_temp.id(n) and type = kind and game_id = pg_temp.game(name)
$$;
-- Everything person n has, as the owner sees it.
create function pg_temp.total_of(n int) returns int language sql security definer as $$
  select count(*)::int from public.notifications where user_id = pg_temp.id(n)
$$;
-- Person n's place in a game, as the owner sees it.
create function pg_temp.status_in(name text, n int) returns text language sql security definer as $$
  select status::text from public.game_players where game_id = pg_temp.game(name) and user_id = pg_temp.id(n)
$$;
-- The tokens saved for person n.
create function pg_temp.tokens_of(n int) returns text[] language sql security definer as $$
  select coalesce(array_agg(token order by token), '{}') from public.push_tokens where user_id = pg_temp.id(n)
$$;

set local role authenticated;

-- =============================================================================================
-- ONE GAME, START TO FINISH: Ana posts a 3-player game (confirmed at 2).
-- =============================================================================================
select pg_temp.sign_in(1);
select set_config('test.g',
  public.create_game('soccer', (select id from public.locations where name = 'Soccer Field 2'), now() + interval '2 days', 60, 3, 'beginner')::text, true);
select is(pg_temp.total_of(1), 0, 'Posting a game notifies nobody, not even the host');

-- BEN JOINS: Ana hears about it; the game reaches 2 of 3 and is confirmed for both of them.
select pg_temp.sign_in(2); select public.join_game(pg_temp.game('g'));
select is(pg_temp.count_of(1, 'player-joined', 'g'), 1, 'Joining creates a player-joined notification for the host');
select is(pg_temp.count_of(2, 'player-joined', 'g'), 0, '...and not for the player who joined');
reset role;  -- the next two read Ana's notification, which Ben (signed in) can't see
select is(
  (select actor_id from public.notifications where type = 'player-joined' and game_id = pg_temp.game('g')),
  pg_temp.id(2),
  'The notification says who joined');
select is(
  (select title || ' / ' || body from public.notifications where type = 'player-joined' and game_id = pg_temp.game('g')),
  'Ben joined your game / 2 of 3 spots filled in Soccer.',
  'The text names the player, the spots and the sport');
set local role authenticated;
select is(pg_temp.count_of(1, 'game-confirmed', 'g'), 1, 'Confirming notifies the host');
select is(pg_temp.count_of(2, 'game-confirmed', 'g'), 1, 'Confirming notifies every joined player');

-- CAM JOINS (3 of 3), DEE JOINS (waitlisted): only Cam's join notifies Ana.
select pg_temp.sign_in(3); select public.join_game(pg_temp.game('g'));
select pg_temp.sign_in(4); select public.join_game(pg_temp.game('g'));
select is(pg_temp.count_of(1, 'player-joined', 'g'), 2, 'Being waitlisted is not a join: the host is not told');
select is(pg_temp.count_of(3, 'game-confirmed', 'g'), 0, 'Joining a game that is already confirmed sends no confirmed notification');

-- BEN LEAVES: Ana hears it; Dee gets Ben's spot and is told, and Ana hears Dee joined.
select pg_temp.sign_in(2); select public.leave_game(pg_temp.game('g'));
select is(pg_temp.count_of(1, 'player-left-late', 'g'), 1, 'Leaving notifies the host');
reset role;
select is(
  (select title || ' / ' || body from public.notifications where type = 'player-left-late' and game_id = pg_temp.game('g')),
  'Ben left your game / Soccer is down to 2 of 3 spots filled.',
  'The leave text names the player and the new count (before the waitlist fills the spot)');
set local role authenticated;
select is(pg_temp.count_of(4, 'waitlist-opened', 'g'), 1, 'A promoted waitlisted player gets waitlist-opened');
select is(pg_temp.count_of(1, 'player-joined', 'g'), 3, 'The host hears that the promoted player joined');
select is(pg_temp.count_of(2, 'player-left-late', 'g'), 0, 'The player who left is not told about it');

-- DROPS TO OPEN AND CONFIRMS AGAIN: nobody is told "confirmed" a second time.
select pg_temp.sign_in(3); select public.leave_game(pg_temp.game('g'));
select pg_temp.sign_in(4); select public.leave_game(pg_temp.game('g'));
select is((select status::text from public.games where id = pg_temp.game('g')), 'open', 'Down to 1 of 3, the game is open again');
select pg_temp.sign_in(2); select public.join_game(pg_temp.game('g'));
select is(pg_temp.count_of(1, 'game-confirmed', 'g'), 1, 'Confirming again does not notify the host twice');
select is(pg_temp.count_of(2, 'game-confirmed', 'g'), 1, 'Confirming again does not notify a player twice');

-- ANA CANCELS with Ben and Eve joined and Cam waitlisted: all three are told, Ana and Dee aren't.
select pg_temp.sign_in(5); select public.join_game(pg_temp.game('g'));
select pg_temp.sign_in(3); select public.join_game(pg_temp.game('g'));  -- full again: waitlisted
select pg_temp.sign_in(1); select public.cancel_game(pg_temp.game('g'));
select is(pg_temp.count_of(2, 'game-cancelled', 'g'), 1, 'Cancelling notifies a joined player');
select is(pg_temp.count_of(5, 'game-cancelled', 'g'), 1, 'Cancelling notifies every joined player');
select is(pg_temp.count_of(3, 'game-cancelled', 'g'), 1, 'Cancelling notifies waitlisted players too');
select is(pg_temp.count_of(4, 'game-cancelled', 'g'), 0, 'Someone who already left is not told');
select is(pg_temp.count_of(1, 'game-cancelled', 'g'), 0, 'The host who cancelled is not told');

-- =============================================================================================
-- BLOCKS STAY INVISIBLE: when Ben blocks Ana, the block takes him out of her game, but she is
-- not told "Ben left", which would hint that a block happened.
-- =============================================================================================
select pg_temp.sign_in(1);
select set_config('test.b',
  public.create_game('soccer', (select id from public.locations where name = 'Soccer Field 2'), now() + interval '3 days', 60, 10, 'beginner')::text, true);
select pg_temp.sign_in(2); select public.join_game(pg_temp.game('b'));
insert into public.blocks (blocked_id) values (pg_temp.id(1));
select is(pg_temp.status_in('b', 2), 'left', 'The block took Ben out of Ana''s game');
select is(pg_temp.count_of(1, 'player-left-late', 'b'), 0, 'A block does not send the host a player-left notification');

-- =============================================================================================
-- WHO MAY DO WHAT: notifications
-- =============================================================================================
select pg_temp.sign_in(2);
select is(
  (select count(*)::int from public.notifications where user_id <> auth.uid()),
  0,
  'A user cannot read anyone else''s notifications');
select ok(
  (select count(*) from public.notifications) > 0,
  'A user can read their own notifications');

-- Mark all read: only read_at changes, only on your own rows.
update public.notifications set read_at = now() where read_at is null;
select is(
  (select count(*)::int from public.notifications where read_at is null),
  0,
  'A user can mark their own notifications read');
select is(
  (select count(*)::int from public.notifications n
   where n.user_id = pg_temp.id(1) and n.read_at is not null),
  0,
  '...and that leaves everyone else''s unread');
select throws_ok(
  $$ update public.notifications set title = 'Something else' $$,
  '42501', null,
  'A user cannot change a notification''s text');
select throws_ok(
  format($$ insert into public.notifications (user_id, type, title, body) values (%L, 'game-cancelled', 'Fake', 'Fake') $$, pg_temp.id(1)),
  '42501', null,
  'A client cannot insert a notification directly');
select throws_ok(
  $$ delete from public.notifications $$,
  '42501', null,
  'A client cannot delete notifications');

-- =============================================================================================
-- WHO MAY DO WHAT: push tokens
-- =============================================================================================
select pg_temp.sign_in(2);
insert into public.push_tokens (token, platform) values ('ExponentPushToken[ben-phone]', 'ios');
select is(pg_temp.tokens_of(2), array['ExponentPushToken[ben-phone]'], 'A user can save a token; user_id fills itself in');

-- Saving it again (what the app does on every start) keeps one row.
insert into public.push_tokens (token, platform) values ('ExponentPushToken[ben-phone]', 'ios')
  on conflict (user_id, token) do update set token = excluded.token, platform = excluded.platform;
select is(pg_temp.tokens_of(2), array['ExponentPushToken[ben-phone]'], 'Saving the same token again keeps one row');

select throws_ok(
  format($$ insert into public.push_tokens (user_id, token, platform) values (%L, 'ExponentPushToken[x]', 'ios') $$, pg_temp.id(1)),
  '42501', null,
  'A user cannot save a token for someone else');

select pg_temp.sign_in(1);
select is(
  (select count(*)::int from public.push_tokens),
  0,
  'A user cannot read anyone else''s tokens');

-- Ana signs in on Ben's phone: the phone is hers now, so Ben's row for it goes.
insert into public.push_tokens (token, platform) values ('ExponentPushToken[ben-phone]', 'ios');
select is(pg_temp.tokens_of(1), array['ExponentPushToken[ben-phone]'], 'A new account on the same phone saves the token');
select is(pg_temp.tokens_of(2), '{}'::text[], '...and the previous account stops receiving on that phone');

-- LOGGED OUT: nothing at all.
set local role anon;
select throws_ok(
  $$ select * from public.notifications $$,
  '42501', null,
  'Logged-out users cannot read notifications');

select * from finish();
rollback;
