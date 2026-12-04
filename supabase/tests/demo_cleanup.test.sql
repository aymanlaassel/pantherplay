-- W8-68 tests: supabase/demo/cleanup.sql removes every demo row and never a real one.
-- Run with `supabase test db`. Everything is rolled back, so your local data never changes.
-- The fixture follows the shared demo contract (supabase/demo/README.md) next to real data, then
-- runs the cleanup twice.

begin;
create extension if not exists pgtap with schema extensions;
select plan(19);
set local client_min_messages = warning;  -- hide the script's count notices in the test output

-- SETUP. Demo: Dina (d1), Dex (d2), Dot (d3). Real: Rita (r1), Rob (r2), and Ray (r3), whose
-- email starts like a demo one but has another domain: only the domain marks demo players.
insert into auth.users (id, email, raw_user_meta_data) values
  ('de000000-0000-0000-0000-000000000001', 'demo01@demo.pantherplay.invalid', '{"full_name":"Dina"}'),
  ('de000000-0000-0000-0000-000000000002', 'demo02@demo.pantherplay.invalid', '{"full_name":"Dex"}'),
  ('de000000-0000-0000-0000-000000000003', 'demo03@demo.pantherplay.invalid', '{"full_name":"Dot"}'),
  ('cc000000-0000-0000-0000-000000000001', 'rita@example.test', '{"full_name":"Rita"}'),
  ('cc000000-0000-0000-0000-000000000002', 'rob@example.test', '{"full_name":"Rob"}'),
  ('cc000000-0000-0000-0000-000000000003', 'demo04@demo.pantherplay.invalid.example.test', '{"full_name":"Ray"}');
insert into public.profile_sports (user_id, sport, level) values
  ('de000000-0000-0000-0000-000000000001', 'soccer', 'beginner'),
  ('cc000000-0000-0000-0000-000000000001', 'soccer', 'beginner');

-- Games: two demo games (hosted by Dina and Dex) and two real ones (hosted by Rita and Rob).
-- Spread over days so no spot is double-booked with the local seed.
insert into public.games (id, host_id, sport, location_id, starts_at, duration_minutes, skill_level, max_players)
select f.id::uuid, f.host::uuid, 'soccer', (select id from public.locations order by name limit 1),
       now() + f.days * interval '1 day' + interval '3 hours', 60, 'beginner', f.max
from (values
  ('de100000-0000-0000-0000-000000000001', 'de000000-0000-0000-0000-000000000001', 10, 4),
  ('de100000-0000-0000-0000-000000000002', 'de000000-0000-0000-0000-000000000002', 11, 2),
  ('cc100000-0000-0000-0000-000000000001', 'cc000000-0000-0000-0000-000000000001', 12, 6),
  ('cc100000-0000-0000-0000-000000000002', 'cc000000-0000-0000-0000-000000000002', 13, 4)
) as f(id, host, days, max);

-- Rita joined demo game 1 and Ray is on its waitlist; demo game 2 is full with Rob waitlisted
-- (the worst case for a "spot opened" or "cancelled" notification). Dex joined Rita's real game.
insert into public.game_players (game_id, user_id, status) values
  ('de100000-0000-0000-0000-000000000001', 'de000000-0000-0000-0000-000000000001', 'joined'),
  ('de100000-0000-0000-0000-000000000001', 'de000000-0000-0000-0000-000000000003', 'joined'),
  ('de100000-0000-0000-0000-000000000001', 'cc000000-0000-0000-0000-000000000001', 'joined'),
  ('de100000-0000-0000-0000-000000000001', 'cc000000-0000-0000-0000-000000000003', 'waitlisted'),
  ('de100000-0000-0000-0000-000000000002', 'de000000-0000-0000-0000-000000000002', 'joined'),
  ('de100000-0000-0000-0000-000000000002', 'cc000000-0000-0000-0000-000000000001', 'joined'),
  ('de100000-0000-0000-0000-000000000002', 'cc000000-0000-0000-0000-000000000002', 'waitlisted'),
  ('cc100000-0000-0000-0000-000000000001', 'cc000000-0000-0000-0000-000000000001', 'joined'),
  ('cc100000-0000-0000-0000-000000000001', 'cc000000-0000-0000-0000-000000000002', 'joined'),
  ('cc100000-0000-0000-0000-000000000001', 'de000000-0000-0000-0000-000000000002', 'joined'),
  ('cc100000-0000-0000-0000-000000000002', 'cc000000-0000-0000-0000-000000000002', 'joined'),
  ('cc100000-0000-0000-0000-000000000002', 'cc000000-0000-0000-0000-000000000003', 'joined');

-- Direct chats: Rita with Dina (demo) and Rita with Rob (real).
insert into public.conversations (id, kind) values
  ('cd000000-0000-0000-0000-000000000001', 'direct'),
  ('cd000000-0000-0000-0000-000000000002', 'direct');
insert into public.conversation_members (conversation_id, user_id) values
  ('cd000000-0000-0000-0000-000000000001', 'cc000000-0000-0000-0000-000000000001'),
  ('cd000000-0000-0000-0000-000000000001', 'de000000-0000-0000-0000-000000000001'),
  ('cd000000-0000-0000-0000-000000000002', 'cc000000-0000-0000-0000-000000000001'),
  ('cd000000-0000-0000-0000-000000000002', 'cc000000-0000-0000-0000-000000000002');

-- Messages: in demo game 1's chat (Dina and Rita), in Rita's real game chat (Rita and Dex),
-- and in both direct chats.
insert into public.messages (conversation_id, sender_id, body)
select c.id, f.sender::uuid, f.body
from (values
  ('de100000-0000-0000-0000-000000000001', 'de000000-0000-0000-0000-000000000001', 'Welcome to the demo!'),
  ('de100000-0000-0000-0000-000000000001', 'cc000000-0000-0000-0000-000000000001', 'See you there'),
  ('cc100000-0000-0000-0000-000000000001', 'cc000000-0000-0000-0000-000000000001', 'Bring water'),
  ('cc100000-0000-0000-0000-000000000001', 'de000000-0000-0000-0000-000000000002', 'Will do')
) as f(game, sender, body)
join public.conversations c on c.game_id = f.game::uuid;
insert into public.messages (conversation_id, sender_id, body) values
  ('cd000000-0000-0000-0000-000000000001', 'de000000-0000-0000-0000-000000000001', 'Hi Rita'),
  ('cd000000-0000-0000-0000-000000000001', 'cc000000-0000-0000-0000-000000000001', 'Hi Dina'),
  ('cd000000-0000-0000-0000-000000000002', 'cc000000-0000-0000-0000-000000000001', 'Hey Rob'),
  ('cd000000-0000-0000-0000-000000000002', 'cc000000-0000-0000-0000-000000000002', 'Hey Rita');

-- Friendships: Rita with Dina and with Rob, and a pending request from Dex to Rob.
insert into public.friendships (requester_id, addressee_id, status) values
  ('cc000000-0000-0000-0000-000000000001', 'de000000-0000-0000-0000-000000000001', 'accepted'),
  ('cc000000-0000-0000-0000-000000000001', 'cc000000-0000-0000-0000-000000000002', 'accepted'),
  ('de000000-0000-0000-0000-000000000002', 'cc000000-0000-0000-0000-000000000002', 'pending');

-- Rita's own notification about her real game (the triggers above already added others).
insert into public.notifications (user_id, type, game_id, title, body) values
  ('cc000000-0000-0000-0000-000000000001', 'starting-soon', 'cc100000-0000-0000-0000-000000000001',
   'Soccer starts soon', 'Your game starts in 1 hour.');

-- WHAT IS DEMO: snapshot the demo ids, then everything else is real.
create temp table demo_players as
  select id from auth.users where email like '%@demo.pantherplay.invalid';
create temp table demo_games as
  select id from public.games where host_id in (select id from demo_players);
create temp table demo_chats as
  select id from public.conversations where game_id in (select id from demo_games)
  union
  select m.conversation_id from public.conversation_members m join public.conversations c on c.id = m.conversation_id
  where c.kind = 'direct' and m.user_id in (select id from demo_players);
create temp table notifications_before as select id from public.notifications;
-- Logs every notification written from now on, even one a cascade deletes again in the same run:
-- the push webhook fires on insert, so a deleted row could still have sent a push.
create table public.test_notification_log (type text, user_id uuid);
create function public.test_log_notification() returns trigger language plpgsql as $$
begin
  insert into public.test_notification_log values (new.type, new.user_id);
  return null;
end;
$$;
create trigger test_log_notification after insert on public.notifications
  for each row execute function public.test_log_notification();

-- Each kind of row that is NOT tied to demo data. Must be the same after cleanup.
create function pg_temp.real_counts() returns table (kind text, n bigint) language sql as $$
  select 'profiles', count(*) from public.profiles where id not in (select id from demo_players)
  union all select 'games', count(*) from public.games where id not in (select id from demo_games)
  union all select 'game_players', count(*) from public.game_players
    where game_id not in (select id from demo_games) and user_id not in (select id from demo_players)
  union all select 'conversations', count(*) from public.conversations where id not in (select id from demo_chats)
  union all select 'messages', count(*) from public.messages
    where conversation_id not in (select id from demo_chats) and sender_id not in (select id from demo_players)
  union all select 'friendships', count(*) from public.friendships
    where requester_id not in (select id from demo_players) and addressee_id not in (select id from demo_players)
  union all select 'notifications', count(*) from public.notifications
    where user_id not in (select id from demo_players)
      and (actor_id is null or actor_id not in (select id from demo_players))
      and (game_id is null or game_id not in (select id from demo_games))
  union all select 'profile_sports', count(*) from public.profile_sports where user_id not in (select id from demo_players)
$$;
-- Every row of the same kinds, demo or not.
create function pg_temp.all_counts() returns table (kind text, n bigint) language sql as $$
  select 'profiles', count(*) from public.profiles
  union all select 'games', count(*) from public.games
  union all select 'game_players', count(*) from public.game_players
  union all select 'conversations', count(*) from public.conversations
  union all select 'messages', count(*) from public.messages
  union all select 'friendships', count(*) from public.friendships
  union all select 'notifications', count(*) from public.notifications
  union all select 'profile_sports', count(*) from public.profile_sports
$$;
create temp table real_before as select * from pg_temp.real_counts();

-- The fixture really has demo rows of every kind, so the checks below mean something.
select is((select count(*) from demo_players), 3::bigint, 'The fixture has 3 demo players (Ray is not one)');
select ok(
  (select count(*) from demo_chats) = 3  -- 2 demo game chats + the direct chat with Dina
  and exists (select 1 from public.notifications where actor_id in (select id from demo_players)
              and user_id = 'cc000000-0000-0000-0000-000000000001')
  and exists (select 1 from public.notifications where game_id in (select id from demo_games)
              and user_id = 'cc000000-0000-0000-0000-000000000001'),
  'The fixture has demo chats and real players'' notifications about demo players and games');

-- RUN THE CLEANUP: a copy of the DO block in supabase/demo/cleanup.sql, as a function so it can
-- run twice. Why a copy and not `\ir ../demo/cleanup.sql`: `supabase test db` runs the tests in a
-- container that only sees supabase/tests/, so the real file isn't there.
-- KEEP IN SYNC: after changing cleanup.sql, paste its DO block body here again
-- (app/__tests__/demo-scripts.test.ts fails in CI if they differ).
create function pg_temp.demo_cleanup() returns void language plpgsql as $cleanup$
declare
    v_players uuid[];
    v_games uuid[];
    v_n bigint;
begin
    -- Lock the demo accounts so nothing new attaches to them while we work.
    select coalesce(array_agg(id order by id), '{}') into v_players
    from (select id from auth.users where email like '%@demo.pantherplay.invalid' for update) demo;

    -- Lock their games the same way join_game and leave_game do, so nobody joins mid-cleanup.
    select coalesce(array_agg(id order by id), '{}') into v_games
    from (select id from public.games where host_id = any(v_players) order by id for update) g;

    -- Counted before the deletes, because cascades don't report what they removed.
    select count(*) into v_n from public.game_players where game_id = any(v_games);
    raise notice 'players in demo games: %', v_n;
    select count(*) into v_n from public.game_players
    where user_id = any(v_players) and not game_id = any(v_games);
    raise notice 'demo players in real games: %', v_n;
    select count(*) into v_n from public.messages m join public.conversations c on c.id = m.conversation_id
    where c.game_id = any(v_games);
    raise notice 'messages in demo game chats: %', v_n;

    -- 1. Notifications for, about, or caused by demo players and games. Done first: actor_id is
    --    "on delete set null", so deleting the players later would otherwise keep these rows.
    delete from public.notifications
    where user_id = any(v_players) or actor_id = any(v_players) or game_id = any(v_games);
    get diagnostics v_n = row_count;
    raise notice 'notifications: %', v_n;

    -- 2. Direct chats with a demo member, including the real player's messages in them.
    select count(*) into v_n from public.messages m join public.conversations c on c.id = m.conversation_id
    where c.kind = 'direct'
      and exists (select 1 from public.conversation_members cm
                  where cm.conversation_id = c.id and cm.user_id = any(v_players));
    raise notice 'messages in direct chats with demo players: %', v_n;
    delete from public.conversations c
    where c.kind = 'direct'
      and exists (select 1 from public.conversation_members cm
                  where cm.conversation_id = c.id and cm.user_id = any(v_players));
    get diagnostics v_n = row_count;
    raise notice 'direct chats with demo players: %', v_n;

    -- 3. Demo games, deleted and not cancelled: cancelling fires notify_game_status, which would
    --    send "was cancelled" to real players. Deleting cascades to their players, game chat and
    --    its messages; the game_players delete triggers don't notify anyone.
    --    Done before step 6: games.host_id is "on delete set null", so deleting the host first
    --    would leave the games behind with no host.
    delete from public.games where id = any(v_games);
    get diagnostics v_n = row_count;
    raise notice 'demo games: %', v_n;

    -- 4. Messages demo players sent in real game chats.
    delete from public.messages where sender_id = any(v_players);
    get diagnostics v_n = row_count;
    raise notice 'demo messages in real chats: %', v_n;

    -- 5. Friendships and friend requests with demo players, and their sports.
    delete from public.friendships where requester_id = any(v_players) or addressee_id = any(v_players);
    get diagnostics v_n = row_count;
    raise notice 'friendships: %', v_n;
    delete from public.profile_sports where user_id = any(v_players);
    get diagnostics v_n = row_count;
    raise notice 'profile_sports: %', v_n;

    -- Demo players have no photos. If one does, its file would be left behind, so say so.
    -- (The database-only test stack can leave out Storage.)
    if pg_catalog.to_regclass('storage.objects') is not null then
        execute 'select count(*) from storage.objects where owner_id = any($1)'
            into v_n using (select array_agg(p::text) from unnest(v_players) p);
        if v_n > 0 then
            raise warning '% Storage file(s) belong to demo players: delete them in the dashboard (Storage).', v_n;
        end if;
    end if;

    -- 6. The demo players. Cascades remove their profiles, game_players rows in real games,
    --    chat memberships, blocks and push tokens. No waitlist promotion is run for real games
    --    they were in: the contract never puts demo players in real games, and a promotion would
    --    send a "spot opened" notification.
    delete from auth.users where id = any(v_players);
    get diagnostics v_n = row_count;
    raise notice 'demo players: %', v_n;
end;
$cleanup$;
select pg_temp.demo_cleanup();

-- AC1: every demo row is gone and every real row stays.
select is_empty($$ select id from auth.users where email like '%@demo.pantherplay.invalid' $$,
  'No demo accounts are left');
select is_empty($$ select id from public.profiles where id in (select id from demo_players) $$,
  'No demo profiles are left');
select is_empty($$ select id from public.games where id in (select id from demo_games) $$,
  'No demo games are left (not even as hostless games)');
select is_empty($$ select id from public.conversations where id in (select id from demo_chats) $$,
  'No demo game chats or direct chats with demo players are left');
select is_empty($$
  select 1 from public.game_players where user_id in (select id from demo_players) or game_id in (select id from demo_games)
  union all select 1 from public.messages where sender_id in (select id from demo_players) or conversation_id in (select id from demo_chats)
  union all select 1 from public.friendships where requester_id in (select id from demo_players) or addressee_id in (select id from demo_players)
  union all select 1 from public.profile_sports where user_id in (select id from demo_players)
  union all select 1 from public.notifications where actor_id in (select id from demo_players) or game_id in (select id from demo_games)
$$, 'No demo players, messages, friendships, sports or notifications about demo data are left');
select set_eq($$ select * from pg_temp.real_counts() $$, $$ select * from real_before $$,
  'Every kind of real row has the same count as before');
select set_eq($$ select * from pg_temp.all_counts() $$, $$ select * from real_before $$,
  'All that is left is the real rows');

-- AC2: Rita (joined a demo game, chatted in it and with Dina, friends with Dina) keeps her
-- account, her real game, her other chat and her real friend.
select ok(exists (select 1 from auth.users where id = 'cc000000-0000-0000-0000-000000000001')
  and exists (select 1 from public.profiles where id = 'cc000000-0000-0000-0000-000000000001'),
  'Rita keeps her account and profile');
select results_eq($$ select user_id::text, status::text from public.game_players
                     where game_id = 'cc100000-0000-0000-0000-000000000001' order by user_id $$,
  $$ values ('cc000000-0000-0000-0000-000000000001', 'joined'), ('cc000000-0000-0000-0000-000000000002', 'joined') $$,
  'Rita''s real game keeps its real players');
select results_eq($$ select m.body from public.messages m join public.conversations c on c.id = m.conversation_id
                     where c.game_id = 'cc100000-0000-0000-0000-000000000001' $$,
  $$ values ('Bring water') $$, 'Rita''s real game chat keeps her message and loses Dex''s');
select results_eq($$ select body from public.messages where conversation_id = 'cd000000-0000-0000-0000-000000000002' order by body $$,
  $$ values ('Hey Rita'), ('Hey Rob') $$, 'Rita''s direct chat with Rob stays whole');
select results_eq($$ select addressee_id::text from public.friendships where requester_id = 'cc000000-0000-0000-0000-000000000001' $$,
  $$ values ('cc000000-0000-0000-0000-000000000002') $$, 'Rita is still friends with Rob, not with Dina');
select ok(exists (select 1 from public.notifications where user_id = 'cc000000-0000-0000-0000-000000000001' and type = 'starting-soon')
  and exists (select 1 from public.profile_sports where user_id = 'cc000000-0000-0000-0000-000000000001'),
  'Rita keeps her own notification about her real game and her sports');

-- AC3: deleting the demo games told nobody anything: no game-cancelled, spot opened or left rows.
select is_empty($$ select type from public.test_notification_log $$,
  'The cleanup writes no notifications at all, not even briefly (no game-cancelled, waitlist-opened or player-left-late)');
select is_empty($$ select type from public.notifications where id not in (select id from notifications_before) $$,
  'No new notifications are left behind');

-- AC4: a second run removes nothing and doesn't error.
create temp table after_first as select * from pg_temp.all_counts();
select lives_ok('select pg_temp.demo_cleanup()', 'A second run doesn''t error');
select set_eq($$ select * from pg_temp.all_counts() $$, $$ select * from after_first $$,
  'A second run removes nothing');

select * from finish();
rollback;
