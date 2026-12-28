-- Keep the privileged atomic counter out of the exposed Data API schema.
-- The public RPC name and boolean contract are unchanged. The inner function
-- retains its auth.uid() check, fixed search_path and single-purpose logic.
alter function public.consume_ai_quota() set schema biaslens_private;
revoke all on function biaslens_private.consume_ai_quota() from public, anon, authenticated;
grant usage on schema biaslens_private to authenticated;
grant execute on function biaslens_private.consume_ai_quota() to authenticated;

create function public.consume_ai_quota()
returns boolean
language sql
security invoker
set search_path = ''
as $$ select biaslens_private.consume_ai_quota() $$;
revoke all on function public.consume_ai_quota() from public, anon, authenticated;
grant execute on function public.consume_ai_quota() to authenticated;
