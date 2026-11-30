begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

insert into auth.users (id, email) values
    ('de1e7e00-0000-0000-0000-000000000001', 'delete-host@example.test'),
    ('de1e7e00-0000-0000-0000-000000000002', 'delete-player@example.test'),
    ('de1e7e00-0000-0000-0000-000000000003', 'delete-waitlist@example.test');
insert into public.profile_sports (user_id, sport, level)
values ('de1e7e00-0000-0000-0000-000000000001', 'soccer', 'beginner');

insert into public.games (id, host_id, sport, location_id, starts_at, duration_minutes, skill_level, max_players)
select fixture.game_id::uuid, fixture.host_id::uuid, 'soccer',
    (select id from public.locations limit 1), now() + interval '1 day', 60, 'beginner', 2
from (values
    ('de1e7e00-0000-0000-0001-000000000001', 'de1e7e00-0000-0000-0000-000000000001'),
    ('de1e7e00-0000-0000-0001-000000000002', 'de1e7e00-0000-0000-0000-000000000001'),
    ('de1e7e00-0000-0000-0001-000000000003', 'de1e7e00-0000-0000-0000-000000000002')
) as fixture(game_id, host_id);

insert into public.game_players (game_id, user_id, status) values
    ('de1e7e00-0000-0000-0001-000000000001', 'de1e7e00-0000-0000-0000-000000000001', 'joined'),
    ('de1e7e00-0000-0000-0001-000000000001', 'de1e7e00-0000-0000-0000-000000000002', 'waitlisted'),
    ('de1e7e00-0000-0000-0001-000000000002', 'de1e7e00-0000-0000-0000-000000000001', 'joined'),
    ('de1e7e00-0000-0000-0001-000000000002', 'de1e7e00-0000-0000-0000-000000000002', 'joined'),
    ('de1e7e00-0000-0000-0001-000000000002', 'de1e7e00-0000-0000-0000-000000000003', 'waitlisted'),
    ('de1e7e00-0000-0000-0001-000000000003', 'de1e7e00-0000-0000-0000-000000000001', 'waitlisted'),
    ('de1e7e00-0000-0000-0001-000000000003', 'de1e7e00-0000-0000-0000-000000000003', 'waitlisted');

set local role anon;
select throws_ok($$ select public.delete_account('de1e7e00-0000-0000-0000-000000000001') $$,
    '42501', null, 'Anonymous clients cannot invoke account deletion');
set local role authenticated;
select set_config('request.jwt.claims',
    '{"sub":"de1e7e00-0000-0000-0000-000000000002","role":"authenticated"}', true);
select throws_ok($$ select public.delete_account('de1e7e00-0000-0000-0000-000000000001') $$,
    '42501', null, 'Ordinary signed-in clients cannot invoke account deletion');
reset role;

-- Simulate a database error at Auth deletion, after game cleanup has run.
create function public.test_reject_auth_delete()
returns trigger language plpgsql as $$
begin
    raise exception 'Simulated Auth delete failure';
end;
$$;
create trigger test_reject_auth_delete before delete on auth.users
for each row execute function public.test_reject_auth_delete();

set local role service_role;
select throws_ok($$ select public.delete_account('de1e7e00-0000-0000-0000-000000000001') $$,
    'P0001', 'Simulated Auth delete failure', 'Auth deletion errors abort the operation');
reset role;
select ok(exists (select 1 from public.games where id = 'de1e7e00-0000-0000-0001-000000000001'),
    'A game removed before an Auth failure is restored by rollback');
drop trigger test_reject_auth_delete on auth.users;

set local role service_role;
select lives_ok($$ select public.delete_account('de1e7e00-0000-0000-0000-000000000001') $$,
    'The service role can complete account deletion');
reset role;

select is_empty($$ select id from auth.users where id = 'de1e7e00-0000-0000-0000-000000000001' $$,
    'The Auth user is permanently deleted');
select ok(
    not exists (select 1 from public.profiles where id = 'de1e7e00-0000-0000-0000-000000000001')
    and not exists (select 1 from public.profile_sports where user_id = 'de1e7e00-0000-0000-0000-000000000001')
    and not exists (select 1 from public.game_players where user_id = 'de1e7e00-0000-0000-0000-000000000001'),
    'The profile, sports and all player rows cascade');
select is_empty($$ select id from public.games where id = 'de1e7e00-0000-0000-0001-000000000001' $$,
    'A waitlisted player does not keep a hosted game alive');
select is_empty($$ select id from public.conversations where game_id = 'de1e7e00-0000-0000-0001-000000000001' $$,
    'The deleted game chat cascades');
select results_eq(
    $$ select host_id from public.games where id = 'de1e7e00-0000-0000-0001-000000000002' $$,
    $$ values (null::uuid) $$, 'A game with another joined player survives without its host');
select results_eq(
    $$ select user_id from public.game_players
        where game_id = 'de1e7e00-0000-0000-0001-000000000002' and status = 'joined'
        order by user_id $$,
    $$ values ('de1e7e00-0000-0000-0000-000000000002'::uuid), ('de1e7e00-0000-0000-0000-000000000003'::uuid) $$,
    'Existing joined players stay and the vacated joined spot is filled from the waitlist');
select is(
    (select status::text from public.game_players where game_id = 'de1e7e00-0000-0000-0001-000000000003'
        and user_id = 'de1e7e00-0000-0000-0000-000000000003'),
    'waitlisted', 'Removing a waitlisted user does not trigger promotion');

-- Use the remaining host and disposable Storage metadata. The enclosing rollback
-- removes the fixture, so this test does not need to delete Storage rows directly.
do $$
begin
    if to_regclass('storage.objects') is not null then
        insert into storage.buckets (id, name) values ('delete-account-test', 'delete-account-test');
        insert into storage.objects (bucket_id, name, owner_id)
        values ('delete-account-test', 'owned.png', 'de1e7e00-0000-0000-0000-000000000002');
    end if;
end;
$$;
select case when to_regclass('storage.objects') is null then skip('Storage is absent in the database-only stack')
else throws_ok($$ select public.delete_account('de1e7e00-0000-0000-0000-000000000002') $$,
    'P0001', 'Account owns Storage objects', 'Owned Storage objects block account deletion') end;
select case when to_regclass('storage.objects') is null then skip('Storage is absent in the database-only stack')
else ok(exists (select 1 from auth.users where id = 'de1e7e00-0000-0000-0000-000000000002')
    and exists (select 1 from public.games where id = 'de1e7e00-0000-0000-0001-000000000003'
        and host_id = 'de1e7e00-0000-0000-0000-000000000002'),
    'The Storage guard preserves the user and their game') end;

select * from finish();
rollback;
