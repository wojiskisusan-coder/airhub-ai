
-- PROFILES
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  avatar_url text,
  public_key text,
  status text,
  theme text default 'default',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;

do $$ begin
  create policy "profiles readable by all authenticated" on public.profiles for select to authenticated using (true);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "users update own profile" on public.profiles for update to authenticated using (auth.uid() = id);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "users insert own profile" on public.profiles for insert to authenticated with check (auth.uid() = id);
exception when duplicate_object then null; end $$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'display_name', new.raw_user_meta_data->>'full_name', split_part(new.email,'@',1)))
  on conflict (id) do nothing;
  return new;
end; $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- FRIEND STATUS
do $$ begin
  create type public.friend_status as enum ('pending','accepted','rejected','blocked');
exception when duplicate_object then null; end $$;

create table if not exists public.friend_requests (
  id uuid primary key default gen_random_uuid(),
  from_user uuid not null references auth.users(id) on delete cascade,
  to_user uuid not null references auth.users(id) on delete cascade,
  status public.friend_status not null default 'pending',
  created_at timestamptz not null default now(),
  unique(from_user, to_user),
  check (from_user <> to_user)
);
alter table public.friend_requests enable row level security;
do $$ begin
  create policy "see own requests" on public.friend_requests for select to authenticated using (auth.uid() = from_user or auth.uid() = to_user);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "send requests" on public.friend_requests for insert to authenticated with check (auth.uid() = from_user);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "respond to requests" on public.friend_requests for update to authenticated using (auth.uid() = to_user or auth.uid() = from_user);
exception when duplicate_object then null; end $$;

-- CHATS
create table if not exists public.chats (
  id uuid primary key default gen_random_uuid(),
  is_group boolean not null default false,
  name text,
  avatar_url text,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.chats enable row level security;

create table if not exists public.chat_members (
  chat_id uuid not null references public.chats(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (chat_id, user_id)
);
alter table public.chat_members enable row level security;

-- Private (non-public) helper to avoid RLS recursion + linter warnings
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create or replace function private.is_chat_member(_chat uuid, _user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.chat_members where chat_id=_chat and user_id=_user);
$$;
revoke all on function private.is_chat_member(uuid, uuid) from public, anon;
grant execute on function private.is_chat_member(uuid, uuid) to authenticated;

do $$ begin
  create policy "chats: members read" on public.chats for select to authenticated using (private.is_chat_member(id, auth.uid()));
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "chats: creator read during setup" on public.chats for select to authenticated using (auth.uid() = created_by);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "chats: creator insert" on public.chats for insert to authenticated with check (auth.uid() = created_by);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "chats: creator update" on public.chats for update to authenticated using (auth.uid() = created_by);
exception when duplicate_object then null; end $$;

do $$ begin
  create policy "members: read own chats" on public.chat_members for select to authenticated using (private.is_chat_member(chat_id, auth.uid()));
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "members: creator or self insert" on public.chat_members for insert to authenticated with check (
    user_id = auth.uid() or exists (select 1 from public.chats c where c.id = chat_id and c.created_by = auth.uid())
  );
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "members: self leave" on public.chat_members for delete to authenticated using (user_id = auth.uid());
exception when duplicate_object then null; end $$;

-- MESSAGES
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  chat_id uuid not null references public.chats(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  payload jsonb not null,
  content_type text not null default 'text',
  reply_to uuid references public.messages(id) on delete set null,
  edited_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.messages enable row level security;
create index if not exists messages_chat_created_idx on public.messages (chat_id, created_at);

do $$ begin
  create policy "messages: chat members read" on public.messages for select to authenticated using (private.is_chat_member(chat_id, auth.uid()));
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "messages: sender insert" on public.messages for insert to authenticated with check (auth.uid() = sender_id and private.is_chat_member(chat_id, auth.uid()));
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "messages: sender update" on public.messages for update to authenticated using (auth.uid() = sender_id);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "messages: sender delete" on public.messages for delete to authenticated using (auth.uid() = sender_id);
exception when duplicate_object then null; end $$;

-- READ RECEIPTS (blue ticks)
create table if not exists public.message_reads (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (message_id, user_id)
);
alter table public.message_reads enable row level security;
do $$ begin
  create policy "reads: chat members read" on public.message_reads for select to authenticated using (
    exists (select 1 from public.messages m where m.id = message_id and private.is_chat_member(m.chat_id, auth.uid()))
  );
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "reads: self insert" on public.message_reads for insert to authenticated with check (
    user_id = auth.uid() and exists (select 1 from public.messages m where m.id = message_id and private.is_chat_member(m.chat_id, auth.uid()))
  );
exception when duplicate_object then null; end $$;

-- SIGNALING (WebRTC)
create table if not exists public.signaling (
  id uuid primary key default gen_random_uuid(),
  chat_id uuid not null references public.chats(id) on delete cascade,
  from_user uuid not null references auth.users(id) on delete cascade,
  to_user uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  payload jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.signaling enable row level security;
create index if not exists signaling_to_created_idx on public.signaling (to_user, created_at);
do $$ begin
  create policy "signaling: recipient read" on public.signaling for select to authenticated using (auth.uid() = to_user or auth.uid() = from_user);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "signaling: sender insert" on public.signaling for insert to authenticated with check (auth.uid() = from_user);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "signaling: recipient delete" on public.signaling for delete to authenticated using (auth.uid() = to_user or auth.uid() = from_user);
exception when duplicate_object then null; end $$;

-- REALTIME
do $$ begin alter publication supabase_realtime add table public.messages; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table public.message_reads; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table public.friend_requests; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table public.signaling; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table public.profiles; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table public.chat_members; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table public.chats; exception when others then null; end $$;

-- STORAGE: chat-attachments bucket (private)
insert into storage.buckets (id, name, public)
values ('chat-attachments', 'chat-attachments', false)
on conflict (id) do nothing;

do $$ begin
  create policy "chat-attachments: members read" on storage.objects for select to authenticated using (
    bucket_id = 'chat-attachments' and private.is_chat_member( ((storage.foldername(name))[1])::uuid, auth.uid() )
  );
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "chat-attachments: members upload" on storage.objects for insert to authenticated with check (
    bucket_id = 'chat-attachments' and private.is_chat_member( ((storage.foldername(name))[1])::uuid, auth.uid() )
  );
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "chat-attachments: uploader delete" on storage.objects for delete to authenticated using (
    bucket_id = 'chat-attachments' and owner = auth.uid()
  );
exception when duplicate_object then null; end $$;

-- AVATARS bucket (public)
insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', true)
on conflict (id) do nothing;
do $$ begin
  create policy "avatars: public read" on storage.objects for select to public using (bucket_id = 'avatars');
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "avatars: owner write" on storage.objects for insert to authenticated with check (bucket_id = 'avatars' and owner = auth.uid());
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "avatars: owner update" on storage.objects for update to authenticated using (bucket_id = 'avatars' and owner = auth.uid());
exception when duplicate_object then null; end $$;
