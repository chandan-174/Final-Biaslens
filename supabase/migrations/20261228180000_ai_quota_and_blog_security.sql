-- Atomic quotas shared by Express and serverless instances. No client table access.
create table if not exists public.ai_request_quotas (
  user_id uuid primary key references auth.users(id) on delete cascade,
  minute_start timestamptz not null,
  minute_count integer not null,
  day_start timestamptz not null,
  day_count integer not null
);
alter table public.ai_request_quotas enable row level security;
revoke all on public.ai_request_quotas from public, anon, authenticated;

create or replace function public.consume_ai_quota()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  minute_bucket timestamptz := date_trunc('minute', now());
  day_bucket timestamptz := date_trunc('day', now(), 'UTC');
begin
  if caller is null then return false; end if;
  insert into public.ai_request_quotas as q
    (user_id, minute_start, minute_count, day_start, day_count)
  values (caller, minute_bucket, 1, day_bucket, 1)
  on conflict (user_id) do update set
    minute_start = excluded.minute_start,
    minute_count = case when q.minute_start = excluded.minute_start then q.minute_count + 1 else 1 end,
    day_start = excluded.day_start,
    day_count = case when q.day_start = excluded.day_start then q.day_count + 1 else 1 end
  where (q.minute_start <> excluded.minute_start or q.minute_count < 12)
    and (q.day_start <> excluded.day_start or q.day_count < 100);
  return found;
end;
$$;
revoke all on function public.consume_ai_quota() from public, anon, authenticated;
grant execute on function public.consume_ai_quota() to authenticated;

-- Blog data is public; mutations require a server-assigned app_metadata role.
-- Existing installations may already have a blogs table and bucket; keep their data.
create table if not exists public.blogs (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  content text not null default '',
  image text,
  created_at timestamptz not null default now()
);
alter table public.blogs enable row level security;
grant select on public.blogs to anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on public.blogs from public, anon;
revoke truncate, references, trigger on public.blogs from authenticated;
grant insert, update, delete on public.blogs to authenticated;

-- Restrictive policies prevent pre-existing permissive policies granting writes.
create policy biaslens_blog_public_read on public.blogs for select to anon, authenticated using (true);
create policy biaslens_blog_admin_allow on public.blogs for all to authenticated
  using ((auth.jwt()->'app_metadata'->>'role') = 'admin')
  with check ((auth.jwt()->'app_metadata'->>'role') = 'admin');
create policy biaslens_blog_insert_guard on public.blogs as restrictive for insert to public
  with check ((auth.jwt()->'app_metadata'->>'role') = 'admin');
create policy biaslens_blog_update_guard on public.blogs as restrictive for update to public
  using ((auth.jwt()->'app_metadata'->>'role') = 'admin')
  with check ((auth.jwt()->'app_metadata'->>'role') = 'admin');
create policy biaslens_blog_delete_guard on public.blogs as restrictive for delete to public
  using ((auth.jwt()->'app_metadata'->>'role') = 'admin');

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('blogs', 'blogs', true, 5242880, array['image/jpeg','image/png','image/webp','image/gif'])
on conflict (id) do update set file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
create policy biaslens_blog_images_admin_allow on storage.objects for all to authenticated
  using (bucket_id = 'blogs' and (auth.jwt()->'app_metadata'->>'role') = 'admin')
  with check (bucket_id = 'blogs' and (auth.jwt()->'app_metadata'->>'role') = 'admin');
create policy biaslens_blog_images_insert_guard on storage.objects as restrictive for insert to public
  with check (bucket_id <> 'blogs' or (auth.jwt()->'app_metadata'->>'role') = 'admin');
create policy biaslens_blog_images_update_guard on storage.objects as restrictive for update to public
  using (bucket_id <> 'blogs' or (auth.jwt()->'app_metadata'->>'role') = 'admin')
  with check (bucket_id <> 'blogs' or (auth.jwt()->'app_metadata'->>'role') = 'admin');
create policy biaslens_blog_images_delete_guard on storage.objects as restrictive for delete to public
  using (bucket_id <> 'blogs' or (auth.jwt()->'app_metadata'->>'role') = 'admin');
