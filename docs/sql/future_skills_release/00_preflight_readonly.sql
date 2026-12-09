-- READ ONLY. Review target identity and every result before approving DDL.
-- Run in Supabase SQL Editor. This script reads system catalogs only.
-- A successful result does not approve or apply any migration.

select current_database() as database_name, current_user as execution_role,
       current_setting('server_version') as server_version;

select n.nspname as schema_name, c.relname as object_name,
       c.relkind as object_kind, pg_get_userbyid(c.relowner) as owner,
       c.relrowsecurity as rls_enabled, c.relforcerowsecurity as rls_forced
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname in ('public', 'auth', 'supabase_migrations')
  and (c.relname = 'profiles' or c.relname like 'future_skills%'
       or c.relname like 'fsc\_%' escape '\' or c.relname = 'schema_migrations')
order by 1, 2;

select a.attname as column_name, format_type(a.atttypid, a.atttypmod) as data_type,
       a.attnotnull as not_null, pg_get_expr(d.adbin, d.adrelid) as default_expression
from pg_attribute a
join pg_class c on c.oid = a.attrelid
join pg_namespace n on n.oid = c.relnamespace
left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
where n.nspname = 'public' and c.relname = 'profiles'
  and a.attnum > 0 and not a.attisdropped
order by a.attnum;

select conname, contype, pg_get_constraintdef(oid) as definition
from pg_constraint where conrelid = to_regclass('public.profiles')
order by conname;

select indexname, indexdef from pg_indexes
where schemaname = 'public' and tablename = 'profiles' order by indexname;

-- Foreign-key dependencies involving profiles; metadata only, no row values.
select conrelid::regclass as referencing_table, confrelid::regclass as referenced_table,
       conname, pg_get_constraintdef(oid) as definition
from pg_constraint
where contype = 'f'
  and (conrelid = to_regclass('public.profiles')
       or confrelid = to_regclass('public.profiles'))
order by 1, 2, 3;

select n.nspname as schema_name, c.relname as table_name, t.tgname,
       pg_get_triggerdef(t.oid) as definition
from pg_trigger t
join pg_class c on c.oid = t.tgrelid
join pg_namespace n on n.oid = c.relnamespace
where not t.tgisinternal and n.nspname = 'public'
  and (c.relname = 'profiles' or c.relname like 'future_skills%'
       or t.tgname like 'fsc\_%' escape '\')
order by 1, 2, 3;

select r.rolname,
       has_schema_privilege(r.oid, 'public', 'USAGE') as public_usage,
       has_schema_privilege(r.oid, 'public', 'CREATE') as public_create
from pg_roles r where r.rolname in ('anon', 'authenticated', 'service_role')
order by r.rolname;

select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
from pg_policies
where schemaname = 'public'
  and (tablename = 'profiles' or tablename like 'future_skills%')
order by tablename, policyname;

select n.nspname as schema_name, p.proname,
       pg_get_function_identity_arguments(p.oid) as arguments,
       pg_get_userbyid(p.proowner) as owner, p.prosecdef as security_definer
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and (p.proname like 'future_skills%' or p.proname like 'fsc\_%' escape '\')
order by 1, 2, 3;

select grantee, privilege_type, is_grantable
from information_schema.role_table_grants
where table_schema = 'public' and table_name = 'profiles'
order by grantee, privilege_type;

select r.rolname, r.rolbypassrls, r.rolsuper
from pg_roles r where r.rolname in ('anon', 'authenticated', 'service_role')
order by r.rolname;

select n.nspname, pg_get_userbyid(d.defaclrole) as owner,
       d.defaclobjtype, d.defaclacl
from pg_default_acl d
left join pg_namespace n on n.oid = d.defaclnamespace
where n.nspname = 'public' or d.defaclnamespace = 0
order by 1, 2, 3;

select extname, extversion from pg_extension
where extname in ('pgcrypto', 'uuid-ossp') order by extname;

select n.nspname as schema_name, c.relname as table_name,
       has_table_privilege(current_user, c.oid, 'SELECT') as can_read
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'supabase_migrations' and c.relname = 'schema_migrations';
