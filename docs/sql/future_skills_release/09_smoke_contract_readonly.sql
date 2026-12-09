-- Read-only shape checks. These deliberately avoid calling mutating RPCs.
select to_regprocedure('public.fsc_assessment_read(uuid,text)') is not null
  as assessment_read_present;
select to_regprocedure('public.fsc_assessment_complete(uuid,integer,text,integer,jsonb,jsonb,jsonb)') is not null
  as assessment_complete_present;
select to_regprocedure('public.fsc_assessment_activate(uuid,uuid)') is not null
  as assessment_activate_present;
select to_regprocedure('public.fsc_assessment_completion_recover(uuid,integer,text,jsonb)') is not null
  as assessment_recovery_present;
select to_regprocedure('public.fsc_work_read(uuid,text,integer,integer)') is not null
  as work_read_present;
select to_regprocedure('public.fsc_work_save(uuid,text,integer,text,integer,integer)') is not null
  as work_save_present;
select to_regprocedure('public.fsc_work_submit(uuid,text,integer,integer,text,integer)') is not null
  as work_submit_present;
select to_regprocedure('public.fsc_work_passport(uuid)') is not null
  as passport_present;
select to_regprocedure('public.fsc_work_review_queue(uuid)') is not null
  as review_queue_present;
select to_regprocedure('public.fsc_work_review(uuid,uuid,jsonb,text)') is not null
  as review_present;
select to_regprocedure('public.fsc_admin_rubric(uuid,text,text,integer,integer,jsonb)') is not null
  as admin_rubric_present;
select to_regprocedure('public.fsc_admin_draft(uuid,text,text,text,integer,integer,jsonb)') is not null
  as admin_challenge_present;
select to_regprocedure('public.fsc_publish_rubric(uuid,text,integer,integer,jsonb,integer)') is not null
  as publish_rubric_present;
select to_regprocedure('public.fsc_publish_challenge(uuid,text,integer,integer,jsonb,integer)') is not null
  as publish_challenge_present;
select to_regprocedure('public.fsc_retire_challenge(uuid,text,integer)') is not null
  as retire_challenge_present;
select to_regprocedure('public.fsc_work_review_search(uuid,text,text,text,uuid,integer,integer,integer,date,date)') is not null
  as review_search_present;
select to_regprocedure('public.fsc_work_review_detail(uuid,uuid)') is not null
  as review_detail_present;
select to_regprocedure('public.fsc_admin_analytics_read(uuid,integer)') is not null
  as analytics_present;
select to_regprocedure('public.fsc_admin_audit_read(uuid,integer,text)') is not null
  as audit_readback_present;
select to_regprocedure('public.fsc_import_content_drafts(uuid,text,jsonb)') is not null
  as content_import_present;

select count(*) = 0 as no_browser_table_grants
from information_schema.role_table_grants
where table_schema = 'public' and table_name like 'future_skills%'
  and grantee in ('anon', 'authenticated');

select count(*) = 0 as no_browser_rpc_execute
from information_schema.routine_privileges
where routine_schema = 'public' and routine_name like 'fsc\_%' escape '\'
  and grantee in ('PUBLIC', 'anon', 'authenticated') and privilege_type = 'EXECUTE';
