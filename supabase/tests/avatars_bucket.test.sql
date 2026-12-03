-- Profile photos bucket and its Storage rules (W8-52). The upload size and type limits are enforced by
-- the Storage API, so this checks the bucket's settings; the delete-account integration test uploads
-- real files through the API and checks the limits are refused there.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

insert into auth.users (id, email) values
    ('a7a7a700-0000-0000-0000-000000000001', 'avatar-owner@example.test'),
    ('a7a7a700-0000-0000-0000-000000000002', 'avatar-other@example.test');

-- The bucket.
select results_eq(
    $$ select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'avatars' $$,
    $$ values (true, 5242880::bigint, array['image/jpeg', 'image/png', 'image/heic']) $$,
    'avatars is public, limited to 5 MB and to JPEG, PNG and HEIC');

-- The other player already has a photo.
insert into storage.objects (bucket_id, name, owner_id)
values ('avatars', 'a7a7a700-0000-0000-0000-000000000002/photo.jpg', 'a7a7a700-0000-0000-0000-000000000002');

-- Act as the owner from here on.
set local role authenticated;
select set_config('request.jwt.claims',
    '{"sub":"a7a7a700-0000-0000-0000-000000000001","role":"authenticated"}', true);

-- Uploading.
select lives_ok(
    $$ insert into storage.objects (bucket_id, name, owner_id)
       values ('avatars', 'a7a7a700-0000-0000-0000-000000000001/photo.jpg', 'a7a7a700-0000-0000-0000-000000000001') $$,
    'A player can upload to their own folder');
select throws_ok(
    $$ insert into storage.objects (bucket_id, name, owner_id)
       values ('avatars', 'a7a7a700-0000-0000-0000-000000000002/mine-now.jpg', 'a7a7a700-0000-0000-0000-000000000001') $$,
    '42501', null, 'A player cannot upload to another player''s folder');
select throws_ok(
    $$ insert into storage.objects (bucket_id, name, owner_id)
       values ('avatars', 'loose.jpg', 'a7a7a700-0000-0000-0000-000000000001') $$,
    '42501', null, 'A player cannot upload outside any folder');
select throws_ok(
    $$ insert into storage.objects (bucket_id, name, owner_id)
       values ('avatars', 'a7a7a700-0000-0000-0000-000000000001/nested/photo.jpg', 'a7a7a700-0000-0000-0000-000000000001') $$,
    '42501', null, 'A player cannot upload to a subfolder of their own folder');

-- Reading (the API needs this to replace or remove a file; public URLs don't use it).
select results_eq(
    $$ select name from storage.objects where bucket_id = 'avatars' order by name $$,
    $$ values ('a7a7a700-0000-0000-0000-000000000001/photo.jpg') $$,
    'A signed-in player sees only their own avatar files');

-- Replacing.
select lives_ok(
    $$ update storage.objects set metadata = '{"replaced":true}'
       where bucket_id = 'avatars' and name = 'a7a7a700-0000-0000-0000-000000000001/photo.jpg' $$,
    'A player can replace their own photo');
select lives_ok(
    $$ update storage.objects set metadata = '{"replaced":true}'
       where bucket_id = 'avatars' and name = 'a7a7a700-0000-0000-0000-000000000002/photo.jpg' $$,
    'Changing another player''s photo is silently skipped');
select throws_ok(
    $$ update storage.objects set name = 'a7a7a700-0000-0000-0000-000000000002/moved.jpg'
       where bucket_id = 'avatars' and name = 'a7a7a700-0000-0000-0000-000000000001/photo.jpg' $$,
    '42501', null, 'A player cannot move their photo into another player''s folder');

-- Deleting. Storage blocks direct SQL deletes unless this setting is on; the Storage API turns it on.
select set_config('storage.allow_delete_query', 'true', true);
select lives_ok(
    $$ delete from storage.objects
       where bucket_id = 'avatars' and name = 'a7a7a700-0000-0000-0000-000000000002/photo.jpg' $$,
    'Deleting another player''s photo is silently skipped');
select lives_ok(
    $$ delete from storage.objects
       where bucket_id = 'avatars' and name = 'a7a7a700-0000-0000-0000-000000000001/photo.jpg' $$,
    'A player can delete their own photo');

-- Check the results as the database owner, who sees every row.
reset role;
select is(
    (select metadata from storage.objects
        where bucket_id = 'avatars' and name = 'a7a7a700-0000-0000-0000-000000000002/photo.jpg'),
    null::jsonb, 'The other player''s photo was not changed');
select ok(
    exists (select 1 from storage.objects
        where bucket_id = 'avatars' and name = 'a7a7a700-0000-0000-0000-000000000002/photo.jpg'),
    'The other player''s photo was not deleted');
select ok(
    not exists (select 1 from storage.objects
        where bucket_id = 'avatars' and name = 'a7a7a700-0000-0000-0000-000000000001/photo.jpg'),
    'The owner''s photo was deleted');

select * from finish();
rollback;
