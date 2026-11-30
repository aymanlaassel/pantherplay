-- W8-02 tests: friend requests, accepting, declining and removing, and blocked people.
-- Run with `supabase test db`. Everything is rolled back, so your local data never changes.
-- We "sign in" by setting request.jwt.claims (auth.uid() reads it) and the `authenticated` role.

begin;
create extension if not exists pgtap with schema extensions;

select plan(25);

-- SETUP (as the database owner): Ana (1), Ben (2), Cam (3) and Dee (4).
insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at) values
  ('eeeeeeee-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ana@test.local', now(), now()),
  ('eeeeeeee-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ben@test.local', now(), now()),
  ('eeeeeeee-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cam@test.local', now(), now()),
  ('eeeeeeee-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'dee@test.local', now(), now());
insert into public.profiles (id, display_name) values
  ('eeeeeeee-0000-0000-0000-000000000001', 'Ana'),
  ('eeeeeeee-0000-0000-0000-000000000002', 'Ben'),
  ('eeeeeeee-0000-0000-0000-000000000003', 'Cam'),
  ('eeeeeeee-0000-0000-0000-000000000004', 'Dee')
  on conflict (id) do update set display_name = excluded.display_name;  -- still works if sign-up creates profiles (W5-04)

-- Signs in as Ana (1), Ben (2), Cam (3) or Dee (4).
create function pg_temp.sign_in(n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    format('{"sub":"eeeeeeee-0000-0000-0000-00000000000%s","role":"authenticated"}', n), true);
$$;
-- The status of the row between two people (either way round), or null if there is none.
create function pg_temp.status_between(a int, b int) returns text language sql as $$
  select status::text from public.friendships
  where least(requester_id, addressee_id) = least(format('eeeeeeee-0000-0000-0000-00000000000%s', a)::uuid, format('eeeeeeee-0000-0000-0000-00000000000%s', b)::uuid)
    and greatest(requester_id, addressee_id) = greatest(format('eeeeeeee-0000-0000-0000-00000000000%s', a)::uuid, format('eeeeeeee-0000-0000-0000-00000000000%s', b)::uuid)
$$;

-- LOGGED OUT: no access at all
set local role anon;
select throws_ok($$ select * from public.friendships $$, '42501', null, 'Logged-out users can''t read friendships');

set local role authenticated;

-- ANA ASKS BEN
select pg_temp.sign_in(1);
-- Requests go through send_friend_request (see the Nov 30 block and chat rules migration).
select lives_ok($$ select public.send_friend_request('eeeeeeee-0000-0000-0000-000000000002') $$,
  'Ana can send Ben a friend request');
select results_eq($$ select requester_id, status::text from public.friendships $$,
  $$ values ('eeeeeeee-0000-0000-0000-000000000001'::uuid, 'pending') $$,
  'Ana sees it as pending, sent by her');
select pg_temp.sign_in(2);
select results_eq($$ select requester_id, status::text from public.friendships $$,
  $$ values ('eeeeeeee-0000-0000-0000-000000000001'::uuid, 'pending') $$,
  'Ben sees the same pending request from Ana');
select pg_temp.sign_in(3);
select is((select count(*)::int from public.friendships), 0, 'Cam can''t see Ana and Ben''s request');

-- WHAT A REQUEST CAN'T DO
select pg_temp.sign_in(1);
select public.send_friend_request('eeeeeeee-0000-0000-0000-000000000002');
select is(pg_temp.status_between(1, 2), 'pending', 'Asking Ben twice keeps the one request');
select throws_ok($$ select public.send_friend_request('eeeeeeee-0000-0000-0000-000000000001') $$,
  '23514', null, 'Nobody can friend themselves');
select throws_ok($$ insert into public.friendships (requester_id, addressee_id)
  values ('eeeeeeee-0000-0000-0000-000000000003', 'eeeeeeee-0000-0000-0000-000000000004') $$,
  '42501', null, 'Ana can''t send a request as Cam');
select throws_ok($$ insert into public.friendships (addressee_id, status) values ('eeeeeeee-0000-0000-0000-000000000003', 'accepted') $$,
  '42501', null, 'A request can''t start out accepted');
select pg_temp.sign_in(2);
select public.send_friend_request('eeeeeeee-0000-0000-0000-000000000001');
select results_eq($$ select requester_id from public.friendships $$,
  $$ values ('eeeeeeee-0000-0000-0000-000000000001'::uuid) $$,
  'Ben asking Ana back while hers exists keeps her request as it is');

-- ONLY THE ADDRESSEE ACCEPTS
select pg_temp.sign_in(1);
update public.friendships set status = 'accepted';
select is(pg_temp.status_between(1, 2), 'pending', 'Ana can''t accept her own request');
select pg_temp.sign_in(3);
update public.friendships set status = 'accepted';
select pg_temp.sign_in(1);  -- Cam can't see the row, so check as Ana
select is(pg_temp.status_between(1, 2), 'pending', 'Cam can''t accept someone else''s request');

select pg_temp.sign_in(2);
update public.friendships set status = 'accepted' where requester_id = 'eeeeeeee-0000-0000-0000-000000000001';
select is(pg_temp.status_between(1, 2), 'accepted', 'Ben can accept Ana''s request');
select isnt((select responded_at from public.friendships), null, 'Accepting stamps responded_at');
select throws_ok($$ update public.friendships set status = 'pending' $$,
  '42501', null, 'An accepted friendship can''t go back to pending');
select throws_ok($$ update public.friendships set requester_id = 'eeeeeeee-0000-0000-0000-000000000003' $$,
  '42501', null, 'Accepting can''t change who the friendship is between');

-- REMOVING AND DECLINING
select pg_temp.sign_in(3);
delete from public.friendships;
select pg_temp.sign_in(1);  -- checked as Ana, as above
select is(pg_temp.status_between(1, 2), 'accepted', 'Cam can''t remove Ana and Ben''s friendship');
delete from public.friendships where addressee_id = 'eeeeeeee-0000-0000-0000-000000000002';
select is(pg_temp.status_between(1, 2), null, 'Ana can remove Ben as a friend');

select pg_temp.sign_in(3);
select public.send_friend_request('eeeeeeee-0000-0000-0000-000000000004');
select pg_temp.sign_in(4);
delete from public.friendships where requester_id = 'eeeeeeee-0000-0000-0000-000000000003';
select is(pg_temp.status_between(3, 4), null, 'Dee can decline Cam''s request');

-- BLOCKED PEOPLE (W8-01): Dee blocks Cam
insert into public.blocks (blocked_id) values ('eeeeeeee-0000-0000-0000-000000000003');
-- No error either way (so Cam can't tell), but nothing is saved.
select public.send_friend_request('eeeeeeee-0000-0000-0000-000000000003');
select is(pg_temp.status_between(3, 4), null, 'Dee can''t send a request to someone she blocked');
select pg_temp.sign_in(3);
select public.send_friend_request('eeeeeeee-0000-0000-0000-000000000004');
select is(pg_temp.status_between(3, 4), null, 'Cam can''t send a request to someone who blocked him');

-- Blocking ends what's already there: Ana and Ben become friends again, Ana has a pending request to Cam.
select pg_temp.sign_in(1);
select public.send_friend_request('eeeeeeee-0000-0000-0000-000000000002');
select public.send_friend_request('eeeeeeee-0000-0000-0000-000000000003');
select pg_temp.sign_in(2);
update public.friendships set status = 'accepted';
insert into public.blocks (blocked_id) values ('eeeeeeee-0000-0000-0000-000000000001');
select is(pg_temp.status_between(1, 2), null, 'Blocking a friend removes the friendship');
select pg_temp.sign_in(3);
insert into public.blocks (blocked_id) values ('eeeeeeee-0000-0000-0000-000000000001');
select is(pg_temp.status_between(1, 3), null, 'Blocking someone removes their pending request');

-- UNBLOCKING: requests work again
select pg_temp.sign_in(4);
delete from public.blocks where blocked_id = 'eeeeeeee-0000-0000-0000-000000000003';
select public.send_friend_request('eeeeeeee-0000-0000-0000-000000000003');
select is(pg_temp.status_between(3, 4), 'pending', 'After unblocking, Dee can send Cam a request');

reset role;
select is((select count(*)::int from public.friendships where requester_id::text like 'eeeeeeee-%'), 1,
  'Only Dee''s request to Cam is left');

select * from finish();
rollback;
