-- Tests for the Nov 30 block and chat rules: blocking removes from games, invisible blocks,
-- "who can message me", and blocked messages in group chats.
-- Run with `supabase test db`. Everything is rolled back, so your local data never changes.
-- We "sign in" by setting request.jwt.claims (auth.uid() reads it) and the `authenticated` role.

begin;
create extension if not exists pgtap with schema extensions;

select plan(48);

-- SETUP (as the database owner): Ana (1), Ben (2), Cam (3), Dee (4) and Eve (5).
insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at) values
  ('99999999-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ana@test.local', now(), now()),
  ('99999999-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ben@test.local', now(), now()),
  ('99999999-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cam@test.local', now(), now()),
  ('99999999-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'dee@test.local', now(), now()),
  ('99999999-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'eve@test.local', now(), now());
insert into public.profiles (id, display_name) values
  ('99999999-0000-0000-0000-000000000001', 'Ana'),
  ('99999999-0000-0000-0000-000000000002', 'Ben'),
  ('99999999-0000-0000-0000-000000000003', 'Cam'),
  ('99999999-0000-0000-0000-000000000004', 'Dee'),
  ('99999999-0000-0000-0000-000000000005', 'Eve')
  on conflict (id) do update set display_name = excluded.display_name;  -- still works if sign-up creates profiles (W5-04)

-- Signs in as person 1-5.
create function pg_temp.sign_in(n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    format('{"sub":"99999999-0000-0000-0000-00000000000%s","role":"authenticated"}', n), true);
$$;
-- Person n's id.
create function pg_temp.id(n int) returns uuid language sql as $$
  select format('99999999-0000-0000-0000-00000000000%s', n)::uuid
$$;
-- The test game saved under this name (see set_config below).
create function pg_temp.game(name text) returns uuid language sql as $$
  select current_setting('test.' || name)::uuid
$$;
-- These run as the owner, so they always see the real rows, whoever is signed in.
create function pg_temp.status_in(name text, n int) returns text language sql security definer as $$
  select status::text from public.game_players where game_id = pg_temp.game(name) and user_id = pg_temp.id(n)
$$;
create function pg_temp.chat_of(name text) returns uuid language sql security definer as $$
  select id from public.conversations where game_id = pg_temp.game(name)
$$;
create function pg_temp.chat_members(name text) returns int[] language sql security definer as $$
  select coalesce(array_agg(right(user_id::text, 1)::int order by user_id), '{}')
  from public.conversation_members where conversation_id = pg_temp.chat_of(name)
$$;
create function pg_temp.friend_rows(a int, b int) returns int language sql security definer as $$
  select count(*)::int from public.friendships
  where (requester_id = pg_temp.id(a) and addressee_id = pg_temp.id(b))
     or (requester_id = pg_temp.id(b) and addressee_id = pg_temp.id(a))
$$;
create function pg_temp.dm_privacy_of(n int) returns text language sql security definer as $$
  select dm_privacy::text from public.profiles where id = pg_temp.id(n)
$$;

set local role authenticated;

-- GAMES BEFORE THE BLOCK
-- "ana": Ana hosts, 2 spots. Ben joins, Cam and Dee are waitlisted.
-- (at Soccer Field 2: the seed has a game at the first spot then, and spots can't be double-booked, W8-33)
select pg_temp.sign_in(1);
select set_config('test.ana',
  public.create_game('soccer', (select id from public.locations where name = 'Soccer Field 2'), now() + interval '1 day', 60, 2, 'beginner')::text, true);
select pg_temp.sign_in(2);
select public.join_game(pg_temp.game('ana'));
select pg_temp.sign_in(3);
select public.join_game(pg_temp.game('ana'));
select pg_temp.sign_in(4);
select public.join_game(pg_temp.game('ana'));
-- "ben": Ben hosts, Ana joins.
select pg_temp.sign_in(2);
select set_config('test.ben',
  public.create_game('soccer', (select id from public.locations where name = 'Soccer Field 2'), now() + interval '2 days', 60, 10, 'beginner')::text, true);
select pg_temp.sign_in(1);
select public.join_game(pg_temp.game('ben'));
-- "cam": Cam hosts, Ana and Ben both join.
select pg_temp.sign_in(3);
select set_config('test.cam',
  public.create_game('soccer', (select id from public.locations where name = 'Soccer Field 2'), now() + interval '3 days', 60, 10, 'beginner')::text, true);
select pg_temp.sign_in(1);
select public.join_game(pg_temp.game('cam'));
select pg_temp.sign_in(2);
select public.join_game(pg_temp.game('cam'));

-- "past" and "cancelled": two of Ana's games Ben is in that the block must leave alone.
reset role;
insert into public.games (id, host_id, sport, location_id, starts_at, duration_minutes, skill_level, max_players, status) values
  ('99999999-1111-0000-0000-000000000001', pg_temp.id(1), 'soccer', (select id from public.locations limit 1), now() - interval '1 day', 60, 'beginner', 10, 'open'),
  ('99999999-1111-0000-0000-000000000002', pg_temp.id(1), 'soccer', (select id from public.locations limit 1), now() + interval '1 day', 60, 'beginner', 10, 'cancelled');
insert into public.game_players (game_id, user_id, status) values
  ('99999999-1111-0000-0000-000000000001', pg_temp.id(2), 'joined'),
  ('99999999-1111-0000-0000-000000000002', pg_temp.id(2), 'joined');
select set_config('test.past', '99999999-1111-0000-0000-000000000001', true);
select set_config('test.cancelled', '99999999-1111-0000-0000-000000000002', true);
set local role authenticated;

-- A DIRECT CHAT BEFORE THE BLOCK: Ben lets everyone message him, Ana starts a chat, both write.
select pg_temp.sign_in(2);
select lives_ok($$ update public.profiles set dm_privacy = 'everyone' where id = auth.uid() $$,
  'Ben can change his own "who can message me" setting');
select is(pg_temp.dm_privacy_of(2), 'everyone', 'The new setting is saved');
select pg_temp.sign_in(1);
select set_config('test.direct', public.open_direct_conversation(pg_temp.id(2))::text, true);
insert into public.messages (conversation_id, body) values (current_setting('test.direct')::uuid, 'Hi Ben');
select pg_temp.sign_in(2);
insert into public.messages (conversation_id, body) values (current_setting('test.direct')::uuid, 'Hi Ana');

-- 1. ANA BLOCKS BEN: each leaves the other's upcoming games
select pg_temp.sign_in(1);
insert into public.blocks (blocked_id) values (pg_temp.id(2));

select is(pg_temp.status_in('ana', 2), 'left', 'Ben is taken out of Ana''s upcoming game');
select is(pg_temp.status_in('ana', 3), 'joined', 'The first waitlisted player (Cam) gets Ben''s spot');
select is(pg_temp.status_in('ana', 4), 'waitlisted', 'The next one (Dee) stays on the waitlist');
select is(pg_temp.chat_members('ana'), array[1, 3], 'Ben leaves the game''s chat and Cam joins it');
select is(pg_temp.status_in('ben', 1), 'left', 'Ana, the blocker, is taken out of Ben''s upcoming game too');
select is(pg_temp.chat_members('ben'), array[2], 'Ana leaves Ben''s game chat');
select is(pg_temp.status_in('past', 2), 'joined', 'A game that already started is left alone');
select is(pg_temp.status_in('cancelled', 2), 'joined', 'A cancelled game is left alone');
select is(array[pg_temp.status_in('cam', 1), pg_temp.status_in('cam', 2)], array['joined', 'joined'],
  'Both stay in a game someone else hosts');
select throws_ok(format($$ select public.join_game(%L) $$, pg_temp.game('ben')),
  'P0001', 'Game not found', 'Ana can''t join Ben''s game again');

-- Dee, waitlisted in Ana's game, blocks Ana: Dee leaves; no spot opened, so nobody moves.
select pg_temp.sign_in(4);
insert into public.blocks (blocked_id) values (pg_temp.id(1));
select is(pg_temp.status_in('ana', 4), 'left', 'A waitlisted player who blocks the host leaves the waitlist');
select is(array[pg_temp.status_in('ana', 1), pg_temp.status_in('ana', 3)], array['joined', 'joined'],
  'Leaving the waitlist doesn''t change who has a spot');

-- 2. INVISIBLE: PROFILES
select pg_temp.sign_in(2);
select is((select count(*)::int from public.profiles where id = pg_temp.id(1)), 0, 'Ben can''t see the profile of Ana, who blocked him');
select is((select count(*)::int from public.profiles where id = pg_temp.id(2)), 1, 'Ben still sees his own profile');
select is(
  (select array_agg(right(p.user_id::text, 1)::int) from public.game_players p
   left join public.profiles pr on pr.id = p.user_id
   where p.game_id = pg_temp.game('cam') and p.status = 'joined' and pr.id is null),
  array[1], 'In Cam''s game Ben still sees Ana as a player, but without her profile');
select pg_temp.sign_in(1);
select is((select count(*)::int from public.profiles where id = pg_temp.id(2)), 0, 'Ana can''t see the profile of Ben, whom she blocked');
select pg_temp.sign_in(3);
select is((select count(*)::int from public.profiles where id in (pg_temp.id(1), pg_temp.id(2))), 2, 'Cam, who blocked nobody, sees both');

-- The blocked list still shows names and photos, only to the blocker.
select pg_temp.sign_in(1);
select results_eq($$ select id, display_name from public.get_blocked_players() $$,
  $$ values ('99999999-0000-0000-0000-000000000002'::uuid, 'Ben') $$,
  'Ana''s blocked list shows Ben');
select pg_temp.sign_in(2);
select is((select count(*)::int from public.get_blocked_players()), 0, 'Ben''s blocked list doesn''t show who blocked him');

-- 2. INVISIBLE: FRIEND REQUESTS
select lives_ok(format($$ select public.send_friend_request(%L) $$, pg_temp.id(1)),
  'Ben asking Ana, who blocked him, looks like it worked');
select pg_temp.sign_in(1);
select lives_ok(format($$ select public.send_friend_request(%L) $$, pg_temp.id(2)),
  'Ana asking Ben, whom she blocked, looks like it worked');
select is(pg_temp.friend_rows(1, 2), 0, '...but no request was saved either way');
select lives_ok($$ select public.send_friend_request('99999999-0000-0000-0000-000000000009') $$,
  'Asking a player who doesn''t exist looks the same');

select pg_temp.sign_in(3);
select lives_ok(format($$ select public.send_friend_request(%L) $$, pg_temp.id(5)), 'Cam can ask Eve');
select is(pg_temp.friend_rows(3, 5), 1, 'The request is saved');
select is((select status::text from public.friendships where addressee_id = pg_temp.id(5)), 'pending', 'It starts pending');
select lives_ok(format($$ select public.send_friend_request(%L) $$, pg_temp.id(5)), 'Asking again is not an error');
select is(pg_temp.friend_rows(3, 5), 1, '...and doesn''t add a second request');
select throws_ok(format($$ select public.send_friend_request(%L) $$, pg_temp.id(3)),
  '23514', null, 'Nobody can friend themselves');
select throws_ok(format($$ insert into public.friendships (addressee_id) values (%L) $$, pg_temp.id(4)),
  '42501', null, 'Requests can only be sent through send_friend_request');

-- 3. WHO CAN MESSAGE ME
select is(pg_temp.dm_privacy_of(5), 'friends', 'It is friends only by default');
select throws_ok(format($$ select public.open_direct_conversation(%L) $$, pg_temp.id(5)),
  'P0001', 'Player not found', 'Cam can''t start a chat with Eve before they are friends');
select pg_temp.sign_in(5);
update public.friendships set status = 'accepted' where requester_id = pg_temp.id(3);
select pg_temp.sign_in(3);
select lives_ok(format($$ select public.open_direct_conversation(%L) $$, pg_temp.id(5)),
  'Once Eve accepts, Cam can start a chat with her');

select pg_temp.sign_in(4);
select throws_ok(format($$ select public.open_direct_conversation(%L) $$, pg_temp.id(3)),
  'P0001', 'Player not found', 'Dee, not a friend, can''t start a chat with Cam (friends only)');
select pg_temp.sign_in(3);
update public.profiles set dm_privacy = 'everyone' where id = auth.uid();
select pg_temp.sign_in(4);
select set_config('test.dee_cam', public.open_direct_conversation(pg_temp.id(3))::text, true);
select isnt(current_setting('test.dee_cam'), '', 'When Cam lets everyone message him, Dee can start a chat');
select pg_temp.sign_in(3);
update public.profiles set dm_privacy = 'friends' where id = auth.uid();
select pg_temp.sign_in(4);
select is(public.open_direct_conversation(pg_temp.id(3))::text, current_setting('test.dee_cam'),
  'After Cam switches back to friends only, the chat he already has with Dee still opens');

update public.profiles set dm_privacy = 'everyone' where id = pg_temp.id(3);
select is(pg_temp.dm_privacy_of(3), 'friends', 'Dee can''t change Cam''s setting');
select throws_ok($$ update public.profiles set dm_privacy = 'nobody' where id = auth.uid() $$,
  '22P02', null, 'Only friends or everyone are allowed');

-- 5. GROUP CHATS: Ana, Ben and Cam all write in Cam's game chat
select pg_temp.sign_in(1);
insert into public.messages (conversation_id, body) values (pg_temp.chat_of('cam'), 'Ana here');
select pg_temp.sign_in(2);
insert into public.messages (conversation_id, body) values (pg_temp.chat_of('cam'), 'Ben here');
select pg_temp.sign_in(3);
insert into public.messages (conversation_id, body) values (pg_temp.chat_of('cam'), 'Cam here');

select pg_temp.sign_in(1);
select is((select count(*)::int from public.messages where conversation_id = pg_temp.chat_of('cam')), 3,
  'In a game chat Ana sees every message, Ben''s too');
select is(
  (select array_agg(m.body) from public.messages m left join public.profiles p on p.id = m.sender_id
   where m.conversation_id = pg_temp.chat_of('cam') and p.id is null),
  array['Ben here'], '...but Ben''s message comes without his profile');
select pg_temp.sign_in(2);
select is((select count(*)::int from public.messages where conversation_id = pg_temp.chat_of('cam')), 3,
  'Ben, who was blocked, sees Ana''s message too');

-- DIRECT CHATS still hide them
select pg_temp.sign_in(1);
select is((select array_agg(body) from public.messages where conversation_id = current_setting('test.direct')::uuid),
  array['Hi Ben'], 'In the old direct chat Ana only sees her own message');
select pg_temp.sign_in(2);
select lives_ok(format($$ insert into public.messages (conversation_id, body) values (%L, 'Still there?') $$, current_setting('test.direct')),
  'Ben can still write in the old direct chat');
select pg_temp.sign_in(1);
select is((select count(*)::int from public.messages where conversation_id = current_setting('test.direct')::uuid), 1,
  '...and Ana doesn''t see it');

-- LOGGED OUT
set local role anon;
select throws_ok($$ select public.send_friend_request('99999999-0000-0000-0000-000000000001') $$, '42501', null, 'Logged-out users can''t send requests');
select throws_ok($$ select * from public.get_blocked_players() $$, '42501', null, 'Logged-out users can''t read a blocked list');

select * from finish();
rollback;
