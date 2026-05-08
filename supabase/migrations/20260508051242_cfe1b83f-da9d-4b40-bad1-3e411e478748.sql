
-- Make avatars bucket non-public so it doesn't allow listing; we'll use signed URLs
update storage.buckets set public = false where id = 'avatars';

-- Allow authenticated users to read avatars (via signed URL or direct fetch)
drop policy if exists "avatars: public file read" on storage.objects;
do $$ begin
  create policy "avatars: authenticated read" on storage.objects for select to authenticated
    using (bucket_id = 'avatars');
exception when duplicate_object then null; end $$;
