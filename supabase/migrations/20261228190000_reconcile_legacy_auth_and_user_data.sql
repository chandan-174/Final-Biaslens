-- The hosted legacy database has chat tables but no ownership policies, and lacks
-- the profiles/document_scans schema used by the application. This migration also
-- works after the original April migrations on a fresh database.
create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  display_name text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.document_scans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  title text not null default 'Untitled scan',
  snippet text,
  sentences jsonb not null,
  total_sentences integer not null default 0,
  bias_count integer not null default 0,
  high_count integer not null default 0,
  score integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.chat_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  title text not null default 'New conversation',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.chat_sessions(id) on delete cascade,
  role text not null check (role in ('user', 'ai')),
  content text not null,
  bias_data jsonb,
  created_at timestamptz not null default now()
);
alter table public.chat_sessions add column if not exists title text not null default 'New conversation';
alter table public.chat_sessions add column if not exists updated_at timestamptz not null default now();
alter table public.chat_messages add column if not exists bias_data jsonb;
-- NOT VALID preserves existing legacy rows; all new writes must satisfy the FK.
-- The named FK also enables the relationship used by PostgREST queries.
do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.chat_messages'::regclass and conname = 'chat_messages_session_id_fkey') then
    alter table public.chat_messages add constraint chat_messages_session_id_fkey
      foreign key (session_id) references public.chat_sessions(id) on delete cascade not valid;
  end if;
end;
$$;
create index if not exists idx_chat_messages_session on public.chat_messages(session_id);
create index if not exists idx_chat_sessions_user on public.chat_sessions(user_id);
create index if not exists idx_document_scans_user on public.document_scans(user_id, created_at desc);

-- Only owners may read or change their data, even if permissive legacy policies exist.
do $$
declare t text;
begin
  foreach t in array array['profiles','chat_sessions','document_scans'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    if t = 'profiles' then
      execute format('grant select, insert, update on public.%I to authenticated', t);
    else
      execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    end if;
    execute format('create policy biaslens_owner_allow on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('create policy biaslens_owner_guard on public.%I as restrictive for all to public using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
  end loop;
end;
$$;
alter table public.chat_messages enable row level security;
revoke all on public.chat_messages from public, anon, authenticated;
grant select, insert, update, delete on public.chat_messages to authenticated;
create policy biaslens_message_owner_allow on public.chat_messages for all to authenticated
  using (exists (select 1 from public.chat_sessions s where s.id = session_id and s.user_id = (select auth.uid())))
  with check (exists (select 1 from public.chat_sessions s where s.id = session_id and s.user_id = (select auth.uid())));
create policy biaslens_message_owner_guard on public.chat_messages as restrictive for all to public
  using (exists (select 1 from public.chat_sessions s where s.id = session_id and s.user_id = (select auth.uid())))
  with check (exists (select 1 from public.chat_sessions s where s.id = session_id and s.user_id = (select auth.uid())));

-- Preserve the legacy profile table (including plan information) but keep it private.
do $$ begin
  if to_regclass('public.user_profiles') is not null then
    alter table public.user_profiles enable row level security;
    revoke all on public.user_profiles from public, anon, authenticated;
  end if;
end $$;

-- Privileged signup work lives outside the API-exposed public schema. Use explicit
-- schema references, an empty search_path and an insert-only, non-callable trigger.
create schema if not exists biaslens_private;
revoke all on schema biaslens_private from public, anon, authenticated;
create or replace function biaslens_private.provision_profile()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (user_id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', ''))
  on conflict (user_id) do nothing;
  if to_regclass('public.user_profiles') is not null then
    insert into public.user_profiles (id, email) values (new.id, new.email) on conflict (id) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function biaslens_private.provision_profile() from public, anon, authenticated;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function biaslens_private.provision_profile();
drop function if exists public.handle_new_user();
insert into public.profiles (user_id, display_name)
select id, coalesce(raw_user_meta_data->>'full_name', raw_user_meta_data->>'name', '') from auth.users
on conflict (user_id) do nothing;

create or replace function public.update_updated_at_column()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end;
$$;
revoke all on function public.update_updated_at_column() from public, anon, authenticated;
do $$ declare t text; begin
  foreach t in array array['profiles','chat_sessions','document_scans'] loop
    execute format('drop trigger if exists %I on public.%I', 'update_' || t || '_updated_at', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.update_updated_at_column()', 'update_' || t || '_updated_at', t);
  end loop;
end $$;

-- Avatar images remain publicly viewable; only the owning user's folder is writable.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars','avatars',true,5242880,array['image/jpeg','image/png','image/webp','image/gif'])
on conflict (id) do nothing;
-- Public bucket URLs do not need a storage.objects SELECT policy. Restrict listing.
create policy biaslens_avatar_list_guard on storage.objects as restrictive for select to public
  using (bucket_id <> 'avatars' or (storage.foldername(name))[1] = (select auth.uid())::text);
create policy biaslens_avatar_owner_allow on storage.objects for all to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy biaslens_avatar_insert_guard on storage.objects as restrictive for insert to public
  with check (bucket_id <> 'avatars' or (storage.foldername(name))[1] = (select auth.uid())::text);
create policy biaslens_avatar_update_guard on storage.objects as restrictive for update to public
  using (bucket_id <> 'avatars' or (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id <> 'avatars' or (storage.foldername(name))[1] = (select auth.uid())::text);
create policy biaslens_avatar_delete_guard on storage.objects as restrictive for delete to public
  using (bucket_id <> 'avatars' or (storage.foldername(name))[1] = (select auth.uid())::text);
