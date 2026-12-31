-- Run only on a fresh, disposable staging project. Synthetic account rows and
-- all mutations are transaction-scoped and rolled back on success. Do not run
-- against a production database. Use an administrative SQL session.
begin;
insert into auth.users (id,email,raw_user_meta_data,raw_app_meta_data,aud,role) values
('11111111-1111-4111-8111-111111111111','phase1-a@example.invalid','{"name":"A"}','{}','authenticated','authenticated'),
('22222222-2222-4222-8222-222222222222','phase1-b@example.invalid','{"name":"B"}','{}','authenticated','authenticated');
do $$ begin
 if (select count(*) from public.profiles where user_id in ('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222')) <> 2 then raise exception 'signup trigger failed'; end if;
 if (select prosecdef from pg_proc where oid='public.consume_ai_quota()'::regprocedure) then raise exception 'public function is privileged'; end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true),set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated","user_metadata":{"role":"admin"},"app_metadata":{}}',true);
do $$ begin
 if (select count(*) from public.profiles) <> 1 then raise exception 'profile isolation failed'; end if;
 insert into public.chat_sessions(id,user_id,title) values('33333333-3333-4333-8333-333333333333','11111111-1111-4111-8111-111111111111','synthetic');
 insert into public.chat_messages(session_id,role,content) values('33333333-3333-4333-8333-333333333333','user','test only');
 insert into public.document_scans(user_id,sentences) values('11111111-1111-4111-8111-111111111111','[]');
 insert into storage.objects(bucket_id,name) values('avatars','11111111-1111-4111-8111-111111111111/avatar.png');
 for i in 1..12 loop if not public.consume_ai_quota() then raise exception 'quota incorrectly denied %',i; end if; end loop;
 if public.consume_ai_quota() then raise exception 'quota not limited'; end if;
 begin perform * from public.ai_request_quotas; raise exception 'quota table exposed'; exception when insufficient_privilege then null; end;
 begin insert into public.chat_sessions(user_id) values('22222222-2222-4222-8222-222222222222'); raise exception 'foreign session write allowed'; exception when insufficient_privilege then null; end;
 begin insert into public.document_scans(user_id,sentences) values('22222222-2222-4222-8222-222222222222','[]'); raise exception 'foreign scan write allowed'; exception when insufficient_privilege then null; end;
 begin update public.chat_sessions set user_id='22222222-2222-4222-8222-222222222222' where id='33333333-3333-4333-8333-333333333333'; raise exception 'ownership reassignment allowed'; exception when insufficient_privilege then null; end;
 begin insert into storage.objects(bucket_id,name) values('avatars','22222222-2222-4222-8222-222222222222/avatar.png'); raise exception 'foreign avatar write allowed'; exception when insufficient_privilege then null; end;
 begin insert into public.blogs(title) values('fake admin'); raise exception 'user_metadata admin allowed'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true),set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated","app_metadata":{}}',true);
do $$ begin
 if (select count(*) from public.chat_sessions) <> 0 or (select count(*) from public.chat_messages) <> 0 or (select count(*) from public.document_scans) <> 0 then raise exception 'cross-account leak'; end if;
 if (select count(*) from storage.objects where bucket_id='avatars') <> 0 then raise exception 'avatar listing leak'; end if;
 if not public.consume_ai_quota() then raise exception 'per-user quota not independent'; end if;
 begin insert into public.chat_messages(session_id,role,content) values('33333333-3333-4333-8333-333333333333','user','x'); raise exception 'foreign message write allowed'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated","app_metadata":{"role":"admin"}}',true);
do $$ begin
 insert into public.blogs(title) values ('staging admin test');
 insert into storage.objects(bucket_id,name) values('blogs','test.png');
 if not exists(select 1 from public.blogs where title='staging admin test') then raise exception 'admin write not visible'; end if;
end $$;
reset role;
set local role anon;
select set_config('request.jwt.claim.sub','',true),set_config('request.jwt.claims','{"role":"anon"}',true);
do $$ begin
 if not exists(select 1 from public.blogs where title='staging admin test') then raise exception 'public blog read failed'; end if;
 begin perform * from public.chat_sessions; raise exception 'anon data exposed'; exception when insufficient_privilege then null; end;
 begin perform public.consume_ai_quota(); raise exception 'anon quota available'; exception when insufficient_privilege then null; end;
 begin insert into public.blogs(title) values('anon'); raise exception 'anon blog write allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
rollback;
select 'PASS: hosted signup, ownership RLS, private quota limits, admin/blog/storage and anonymous denial; transaction rolled back' as result;

