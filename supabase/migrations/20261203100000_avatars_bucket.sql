-- Profile photos (W8-52). A public `avatars` bucket where each player keeps their photo in their own
-- folder, `avatars/<their user id>/...`. The app saves the photo's public URL in profiles.avatar_url,
-- like the Google photo today, so anyone can show it without signing in.
--
-- This migration needs the Storage service (it writes storage.buckets and storage.objects policies).
-- Every stack we use has it: local `supabase start`, CI's `database` job and the hosted projects.
-- delete_account itself still runs without Storage (its to_regclass guard).
begin;

-- Public: photos are fetched by URL with no sign-in. The size and type limits are checked by the
-- Storage API on every upload: 5 MB, and only JPEG, PNG and HEIC (iPhone photos).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 5242880, array['image/jpeg', 'image/png', 'image/heic']);

-- RLS on storage.objects: a signed-in player can only touch files directly in their own folder,
-- `<their user id>/<file>`. (storage.foldername('<id>/photo.jpg') is {'<id>'}; a subfolder would add
-- a second entry.) No subfolders keeps delete-account's cleanup, which lists one folder, complete.
-- Nobody can write in someone else's folder.
-- Reading by public URL skips these rules; the read rule below is what the Storage API needs to
-- replace (upsert) or remove your own file.
create policy "Players read their own avatar files"
on storage.objects for select to authenticated
using (bucket_id = 'avatars' and storage.foldername(name) = array[(select auth.uid())::text]);

create policy "Players upload to their own avatar folder"
on storage.objects for insert to authenticated
with check (bucket_id = 'avatars' and storage.foldername(name) = array[(select auth.uid())::text]);

create policy "Players replace their own avatar files"
on storage.objects for update to authenticated
using (bucket_id = 'avatars' and storage.foldername(name) = array[(select auth.uid())::text])
with check (bucket_id = 'avatars' and storage.foldername(name) = array[(select auth.uid())::text]);

create policy "Players delete their own avatar files"
on storage.objects for delete to authenticated
using (bucket_id = 'avatars' and storage.foldername(name) = array[(select auth.uid())::text]);

commit;
