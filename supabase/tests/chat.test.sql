-- W8-03 tests: game chats follow the game's players, direct chats, who can read and post, and blocks.
-- Run with `supabase test db`. Everything is rolled back, so your local data never changes.
-- We "sign in" by setting request.jwt.claims (auth.uid() reads it) and the `authenticated` role.

begin;
create extension if not exists pgtap with schema extensions;

select plan(34);

-- SETUP (as the database owner): Ana (1) hosts, Ben (2), Cam (3) and Dee (4) play.
insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at) values
  ('ffffffff-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ana@test.local', now(), now()),
  ('ffffffff-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ben@test.local', now(), now()),
  ('ffffffff-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cam@test.local', now(), now()),
  ('ffffffff-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'dee@test.local', now(), now());
insert into public.profiles (id, display_name) values
  ('ffffffff-0000-0000-0000-000000000001', 'Ana'),
  ('ffffffff-0000-0000-0000-000000000002', 'Ben'),
  ('ffffffff-0000-0000-0000-000000000003', 'Cam'),
  ('ffffffff-0000-0000-0000-000000000004', 'Dee')
  on conflict (id) do update set display_name = excluded.display_name;  -- still works if sign-up creates profiles (W5-04)
-- Ben takes messages from everyone, so Ana can start a direct chat with him without being friends
-- (the default is friends only, see the Nov 30 block and chat rules migration).
update public.profiles set dm_privacy = 'everyone' where id = 'ffffffff-0000-0000-0000-000000000002';

-- Signs in as Ana (1), Ben (2), Cam (3) or Dee (4).
create function pg_temp.sign_in(n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    format('{"sub":"ffffffff-0000-0000-0000-00000000000%s","role":"authenticated"}', n), true);
$$;
-- The members of a conversation, as numbers 1-4 in order. Runs as the owner, so it always sees them.
create function pg_temp.members(conv uuid) returns int[] language sql security definer as $$
  select coalesce(array_agg(right(user_id::text, 1)::int order by user_id), '{}')
  from public.conversation_members where conversation_id = conv
$$;

-- LOGGED OUT: no access at all
set local role anon;
select throws_ok($$ select * from public.messages $$, '42501', null, 'Logged-out users can''t read messages');
select throws_ok($$ select public.open_direct_conversation('ffffffff-0000-0000-0000-000000000001') $$,
  '42501', null, 'Logged-out users can''t open a chat');

set local role authenticated;

-- A GAME GETS ITS CHAT: Ana posts a game for 2 players
-- (at Soccer Field 2: the seed has a game at the first spot then, and spots can't be double-booked, W8-33)
select pg_temp.sign_in(1);
select set_config('test.game',
  public.create_game('soccer', (select id from public.locations where name = 'Soccer Field 2'), now() + interval '1 day', 60, 2, 'beginner')::text, true);
-- Looked up as the owner, so this checks the chat exists whether or not Ana can see it.
reset role;
select set_config('test.chat',
  coalesce((select id::text from public.conversations where game_id = current_setting('test.game')::uuid), ''), true);
set local role authenticated;

select isnt(current_setting('test.chat'), '', 'Posting a game creates its group chat');
select is((select kind::text from public.conversations where id = current_setting('test.chat')::uuid), 'game',
  'The chat is a game chat');
select is(pg_temp.members(current_setting('test.chat')::uuid), array[1], 'The host is in the game chat');

-- MEMBERS FOLLOW THE PLAYERS: Ben joins (2 of 2), Cam is waitlisted
select pg_temp.sign_in(2);
select public.join_game(current_setting('test.game')::uuid);
select is(pg_temp.members(current_setting('test.chat')::uuid), array[1, 2], 'Joining a game adds you to its chat');
select pg_temp.sign_in(3);
select public.join_game(current_setting('test.game')::uuid);
select is(pg_temp.members(current_setting('test.chat')::uuid), array[1, 2], 'A waitlisted player isn''t in the chat yet');

-- POSTING
select pg_temp.sign_in(2);
select lives_ok(format($$ insert into public.messages (conversation_id, body) values (%L, 'On my way') $$, current_setting('test.chat')),
  'A member can post in the chat');
select is((select sender_id from public.messages where body = 'On my way'), 'ffffffff-0000-0000-0000-000000000002'::uuid,
  'The sender is filled in with the signed-in user');
select pg_temp.sign_in(1);
select is((select count(*)::int from public.messages where conversation_id = current_setting('test.chat')::uuid), 1,
  'The other member can read it');

select pg_temp.sign_in(2);
select throws_ok(format($$ insert into public.messages (conversation_id, body) values (%L, '   ') $$, current_setting('test.chat')),
  '23514', null, 'A blank message is rejected');
select throws_ok(format($$ insert into public.messages (conversation_id, body) values (%L, repeat('x', 1001)) $$, current_setting('test.chat')),
  '23514', null, 'A message over 1000 characters is rejected');
select lives_ok(format($$ insert into public.messages (conversation_id, body) values (%L, repeat('x', 1000)) $$, current_setting('test.chat')),
  'A message of exactly 1000 characters is fine');
select throws_ok(format($$ insert into public.messages (conversation_id, sender_id, body) values (%L, 'ffffffff-0000-0000-0000-000000000001', 'Fake') $$, current_setting('test.chat')),
  '42501', null, 'Nobody can post as someone else');
select throws_ok($$ update public.messages set body = 'Edited' $$, '42501', null, 'Nobody can edit messages');
select throws_ok($$ delete from public.messages $$, '42501', null, 'Nobody can delete messages');
select throws_ok(format($$ insert into public.conversation_members (conversation_id, user_id) values (%L, 'ffffffff-0000-0000-0000-000000000004') $$, current_setting('test.chat')),
  '42501', null, 'Nobody can add people to a chat themselves');

-- NON-MEMBERS: Cam (waitlisted) sees nothing and can't post
select pg_temp.sign_in(3);
select is((select count(*)::int from public.conversations where id = current_setting('test.chat')::uuid), 0, 'A non-member can''t see the chat');
select is((select count(*)::int from public.messages where conversation_id = current_setting('test.chat')::uuid), 0, 'A non-member can''t read its messages');
select is((select count(*)::int from public.conversation_members where conversation_id = current_setting('test.chat')::uuid), 0, 'A non-member can''t see who''s in it');
select throws_ok(format($$ insert into public.messages (conversation_id, body) values (%L, 'Let me in') $$, current_setting('test.chat')),
  '42501', null, 'A non-member can''t post');

-- LEAVING: Ben leaves, so Cam is promoted from the waitlist
select pg_temp.sign_in(2);
select public.leave_game(current_setting('test.game')::uuid);
select is(pg_temp.members(current_setting('test.chat')::uuid), array[1, 3], 'Leaving removes you; the promoted player is added');
select is((select count(*)::int from public.messages where conversation_id = current_setting('test.chat')::uuid), 0, 'After leaving, Ben can''t read the chat');
select pg_temp.sign_in(3);
select is((select count(*)::int from public.messages where conversation_id = current_setting('test.chat')::uuid), 2, 'Cam can now read the chat''s messages');

-- MARK READ: Cam can move his own read time, not Ana's
update public.conversation_members set last_read_at = now() + interval '1 minute' where conversation_id = current_setting('test.chat')::uuid;
reset role;
select results_eq(
  format($$ select right(user_id::text, 1)::int, last_read_at > now() from public.conversation_members where conversation_id = %L order by user_id $$, current_setting('test.chat')),
  $$ values (1, false), (3, true) $$,
  'A member can mark the chat read for themselves only');
set local role authenticated;

-- DIRECT CHATS
select pg_temp.sign_in(1);
select set_config('test.direct', public.open_direct_conversation('ffffffff-0000-0000-0000-000000000002')::text, true);
select is(pg_temp.members(current_setting('test.direct')::uuid), array[1, 2], 'Opening a direct chat puts both people in it');
select is(public.open_direct_conversation('ffffffff-0000-0000-0000-000000000002')::text, current_setting('test.direct'),
  'Opening it again returns the same chat');
select pg_temp.sign_in(2);
select is(public.open_direct_conversation('ffffffff-0000-0000-0000-000000000001')::text, current_setting('test.direct'),
  'The other person opening it gets the same chat');
select throws_ok($$ select public.open_direct_conversation('ffffffff-0000-0000-0000-000000000002') $$,
  'P0001', 'You can''t message yourself', 'Nobody can open a chat with themselves');
insert into public.messages (conversation_id, body) values (current_setting('test.direct')::uuid, 'Hey Ana');
select pg_temp.sign_in(3);
select is((select count(*)::int from public.messages where conversation_id = current_setting('test.direct')::uuid), 0,
  'Someone else can''t read a direct chat');

-- BLOCKS (W8-01): Ana blocks Ben
select pg_temp.sign_in(1);
insert into public.blocks (blocked_id) values ('ffffffff-0000-0000-0000-000000000002');
select is((select count(*)::int from public.messages where conversation_id = current_setting('test.direct')::uuid), 0,
  'Messages from someone you blocked are hidden');
select throws_ok($$ select public.open_direct_conversation('ffffffff-0000-0000-0000-000000000002') $$,
  'P0001', 'Player not found', 'Nobody can open a chat with someone blocked');

-- REALTIME AND EXISTING GAMES
reset role;
select ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'),
  'messages is in the supabase_realtime publication');
select is((select count(*)::int from public.games g where (select count(*) from public.conversations c where c.game_id = g.id) <> 1), 0,
  'Every game, including the seed games, has exactly one chat');

select * from finish();
rollback;
