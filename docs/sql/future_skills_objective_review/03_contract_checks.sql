-- REVIEW ONLY. DO NOT EXECUTE. Not PostgreSQL-verified.
-- These queries do not prove transaction semantics or authorize installation.
select signature, to_regprocedure(signature) as function_oid
from (values
  ('public.fsc_objective_submit(uuid,text,integer,integer,text,integer,integer,integer,jsonb,text,text,jsonb)'),
  ('public.fsc_objective_scoring_input(uuid,text,integer,integer,text)'),
  ('public.fsc_objective_workspace(uuid,text,integer,integer)'),
  ('public.fsc_objective_save(uuid,text,integer,text,integer,integer)'),
  ('public.fsc_objective_result(uuid,uuid)'),
  ('public.fsc_objective_resolve(uuid,text,integer,integer)'),
  ('public.fsc_objective_capabilities()'),
  ('public.fsc_objective_publish(uuid,text,integer,integer,integer,integer,integer,jsonb,jsonb)'),
  ('public.fsc_objective_bank_draft(uuid,text,integer,integer)'),
  ('public.fsc_objective_bank_save(uuid,jsonb,integer)')
) as required(signature);

select p.oid::regprocedure, p.prosecdef, p.proconfig,
  has_function_privilege('anon', p.oid, 'EXECUTE') as anon_execute,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_execute,
  has_function_privilege('service_role', p.oid, 'EXECUTE') as service_role_execute
from pg_catalog.pg_proc p
join pg_catalog.pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname like 'fsc_objective_%'
order by 1;

select c.relname, t.tgname, t.tgenabled
from pg_catalog.pg_trigger t
join pg_catalog.pg_class c on c.oid = t.tgrelid
join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and t.tgname like 'fsc_objective_%'
  and not t.tgisinternal
order by c.relname, t.tgname;

select c.relname, c.relrowsecurity, con.conname, pg_catalog.pg_get_constraintdef(con.oid)
from pg_catalog.pg_class c
join pg_catalog.pg_namespace n on n.oid = c.relnamespace
left join pg_catalog.pg_constraint con on con.conrelid = c.oid
where n.nspname = 'public' and c.relname like 'future_skills_objective_%'
order by c.relname, con.conname;
