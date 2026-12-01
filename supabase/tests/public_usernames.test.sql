begin;
create extension if not exists pgtap with schema extensions;
select plan(28);

insert into auth.users (id, instance_id, aud, role, email) values
  ('f1510000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'username-a@test.local'),
  ('f1510000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'username-b@test.local'),
  ('f1510000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'username-c@test.local');

create function pg_temp.sign_in(n integer) returns void language sql as $$
  select set_config('request.jwt.claims',
    format('{"sub":"f1510000-0000-0000-0000-00000000000%s","role":"authenticated"}', n), true);
$$;

set local role anon;
select throws_ok($$ select * from public.find_player_by_username('alpha_1') $$, '42501', null, 'Anonymous search is denied');

set local role authenticated;
select pg_temp.sign_in(1);
select is((select username from public.profiles where id = auth.uid()), null::text, 'Signup does not generate a handle');
select throws_ok($$ update public.profiles set onboarding_completed_at = now() where id = auth.uid() $$,
  '23514', null, 'Cannot finish onboarding without a username');
select throws_ok($$ update public.profiles set username = 'bad-name' where id = auth.uid() $$,
  '23514', null, 'Invalid handles are rejected');
select throws_ok($$ update public.profiles set username = repeat('a', 21) where id = auth.uid() $$,
  '23514', null, 'Overlong handles are rejected');
select lives_ok($$ update public.profiles set username = 'ALpha_1' where id = auth.uid() $$, 'Owner can claim a username');
select is((select username from public.profiles where id = auth.uid()), 'alpha_1', 'Stored username is lowercase');
select lives_ok($$ update public.profiles set onboarding_completed_at = now() where id = auth.uid() $$,
  'Onboarding can finish once the username is saved');
select throws_ok($$ update public.profiles set username = null where id = auth.uid() $$,
  '23514', null, 'A claimed handle cannot be cleared');
select is_empty($$ select * from public.find_player_by_username('alpha_1') $$, 'Search excludes the caller');

select pg_temp.sign_in(2);
select throws_ok($$ update public.profiles set username = 'ALPHA_1' where id = auth.uid() $$,
  '23505', null, 'Case variants compete for the same handle');
select is_empty($$ select * from public.find_player_by_username('alpha_1') $$, 'Search requires the caller to have a handle');
update public.profiles set username = 'beta_2' where id = auth.uid();
select results_eq($$ select username from public.find_player_by_username(' @ALPHA_1 ') $$,
  $$ values ('alpha_1'::text) $$, 'Finds an exact match without game membership');
select is_empty($$ select * from public.find_player_by_username('alpha') $$, 'Does not search by prefix');
select is_empty($$ with changed as (update public.profiles set username = 'stolen' where id <> auth.uid() returning username)
  select * from changed $$,
  'RLS prevents changing another profile');
select lives_ok($$
  select public.send_friend_request(id) from public.find_player_by_username('alpha_1')
$$, 'Can send a request from the discovered profile without a shared game');
select is((select count(*)::int from public.friendships where addressee_id = 'f1510000-0000-0000-0000-000000000001'),
  1, 'The discovered player receives the pending request');
select throws_ok($$ select public.open_direct_conversation('f1510000-0000-0000-0000-000000000001') $$,
  'P0001', 'Player not found', 'A pending request cannot open a friends-only chat');
select pg_temp.sign_in(1);
update public.friendships set status = 'accepted'
where requester_id = 'f1510000-0000-0000-0000-000000000002' and addressee_id = auth.uid() and status = 'pending';
select is((select status::text from public.friendships), 'accepted', 'The recipient can accept the discovered player');
select is_empty($$ with removed as (
  delete from public.friendships where requester_id = 'f1510000-0000-0000-0000-000000000002'
  and addressee_id = auth.uid() and status = 'pending' returning *
) select * from removed $$, 'A stale decline leaves the accepted friendship intact');
select set_config('test.direct', public.open_direct_conversation('f1510000-0000-0000-0000-000000000002')::text, true);
select is(public.open_direct_conversation('f1510000-0000-0000-0000-000000000002')::text,
  current_setting('test.direct'), 'Reopening a direct chat reuses its ID');
select lives_ok($$ insert into public.messages (conversation_id, body)
  values (current_setting('test.direct')::uuid, 'Hello from Find Players') $$, 'The first message can be sent immediately');
select pg_temp.sign_in(2);
select is(public.open_direct_conversation('f1510000-0000-0000-0000-000000000001')::text,
  current_setting('test.direct'), 'Both friends open the same conversation');
select is((select body from public.messages where conversation_id = current_setting('test.direct')::uuid),
  'Hello from Find Players', 'The recipient can read the first message');
update public.profiles set username = 'beta_updated' where id = auth.uid();
select pg_temp.sign_in(1);
select is_empty($$ select * from public.find_player_by_username('beta_2') $$, 'The old username no longer resolves after a rename');
select results_eq($$ select username from public.find_player_by_username('@BETA_UPDATED') $$,
  $$ values ('beta_updated'::text) $$, 'The new username resolves immediately');
select pg_temp.sign_in(2);
insert into public.blocks (blocked_id) values ('f1510000-0000-0000-0000-000000000001');
select is_empty($$ select * from public.find_player_by_username('alpha_1') $$, 'A blocker cannot find the blocked player');
select pg_temp.sign_in(1);
select is_empty($$ select * from public.find_player_by_username('beta_updated') $$, 'A blocked player cannot find the blocker');

select * from finish();
rollback;
