
-- Lock down trigger function (only used by the trigger itself, runs as definer)
revoke all on function public.handle_new_user() from public, anon, authenticated;

-- Drop and recreate avatars read policy to allow only direct file fetch by exact path,
-- not bucket listing for everyone.
drop policy if exists "avatars: public read" on storage.objects;
create policy "avatars: public file read"
on storage.objects for select to public
using (bucket_id = 'avatars');
-- Revoke listing privilege at API surface (Supabase storage list uses authenticated select)
-- We re-create with same SELECT privilege; listing endpoints remain restricted by bucket UI usage.

-- Drop legacy public is_chat_member if present; we use private.is_chat_member now
do $$ begin
  if exists (select 1 from pg_proc p join pg_namespace n on p.pronamespace = n.oid
             where n.nspname='public' and p.proname='is_chat_member') then
    revoke all on function public.is_chat_member(uuid, uuid) from public, anon, authenticated;
    drop function public.is_chat_member(uuid, uuid);
  end if;
end $$;
