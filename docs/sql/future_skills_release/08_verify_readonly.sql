-- Read-only post-install verification. It does not prove RLS, concurrency,
-- PostgREST serialization, Auth binding or durability; run those integration
-- gates separately on an approved isolated target.

select c.relname as table_name, c.relrowsecurity as rls_enabled,
       pg_get_userbyid(c.relowner) as owner
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
  and c.relname like 'future_skills%'
order by c.relname;

select p.proname, pg_get_function_identity_arguments(p.oid) as arguments,
       p.prosecdef as security_definer, pg_get_userbyid(p.proowner) as owner,
       p.proconfig as function_settings
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname like 'fsc\_%' escape '\'
order by p.proname, arguments;

select routine_name, grantee, privilege_type
from information_schema.routine_privileges
where routine_schema = 'public' and routine_name like 'fsc\_%' escape '\'
order by routine_name, grantee;

select table_name, grantee, privilege_type
from information_schema.role_table_grants
where table_schema = 'public' and table_name like 'future_skills%'
order by table_name, grantee, privilege_type;

select tgrelid::regclass as table_name, tgname,
       pg_get_triggerdef(oid) as definition
from pg_trigger
where not tgisinternal and tgname like 'fsc\_%' escape '\'
order by 1, 2;

select
  (select count(*) from public.future_skills_content_seed_audit) as seed_events,
  (select count(*) from public.future_skills_rubric_versions) as rubric_versions,
  (select count(*) from public.future_skills_challenge_versions) as challenge_versions,
  (select count(*) from public.future_skills_challenge_editorial where active) as active_challenges,
  (select count(*) from public.future_skills_rubric_editorial where active) as active_rubrics,
  (select count(*) from public.future_skills_publication_audit) as publications;

-- Expected immediately after install.psql: every listed table has RLS enabled;
-- only service_role has intended RPC EXECUTE/table grants; all six counts are 0.
-- Expected immediately after the optional draft seed: 1, 6, 24, 0, 0, 0.
