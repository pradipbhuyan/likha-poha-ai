-- REVIEW ONLY. NOT A MIGRATION. DO NOT APPLY TO A HOSTED DATABASE.
-- Assumptions to verify with 00_preflight_readonly.sql: profiles.id is UUID,
-- profiles.role and profiles.grade exist and contain the application formats;
-- service_role exists and the backend authenticates and binds profile IDs.
-- Service-role access bypasses RLS. No browser role may call these functions.
-- SECURITY DEFINER owner is the executing DDL role; review its ownership,
-- schema CREATE privileges, inherited role memberships, default privileges and
-- execute ACLs before any approved isolated-target test. Do not use an
-- untrusted owner. PostgreSQL cannot independently identify the end student
-- from service-role RPC calls: API token validation and profile binding are
-- mandatory, and anyone holding service-role credentials can bypass RLS.
-- A user JWT could support auth.uid()-bound RPCs, but the current dependency
-- returns a validated user rather than a request-scoped PostgREST client. Such
-- a redesign requires independent auth/RLS integration tests and is not claimed.
-- ROLLBACK below reverses this transaction's DDL only. Never use this draft as
-- a rollback plan for a committed migration or delete assessment history.
-- This file is a transactional dry run only and always ends in ROLLBACK.
-- CREATE TABLE and references acquire locks, including on profiles. Run only
-- after review, a usable backup, target confirmation and explicit approval.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '30s';

create table public.future_skills_assessments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id),
  questionnaire_version text not null,
  status text not null check (status in ('draft', 'completed')),
  revision integer not null default 0 check (revision >= 0),
  answers jsonb not null check (jsonb_typeof(answers) = 'object'),
  grade integer check (grade between 5 and 12),
  result jsonb,
  suggested_path jsonb,
  completion_request_id text,
  completion_response jsonb,
  active boolean not null default false,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (student_id, completion_request_id),
  check (
    (status = 'draft' and completion_request_id is null and completed_at is null
      and result is null and suggested_path is null and completion_response is null and not active)
    or
    (status = 'completed' and grade is not null and completion_request_id is not null
      and length(completion_request_id) between 1 and 128 and completed_at is not null
      and result is not null and jsonb_typeof(result) = 'object'
      and suggested_path is not null and jsonb_typeof(suggested_path) = 'object'
      and completion_response is not null and jsonb_typeof(completion_response) = 'object')
  )
);
create unique index fsc_assessment_one_draft
  on public.future_skills_assessments(student_id, questionnaire_version)
  where status = 'draft';
create unique index fsc_assessment_one_active
  on public.future_skills_assessments(student_id) where active;
create index fsc_assessment_history
  on public.future_skills_assessments(student_id, completed_at desc, id desc)
  where status = 'completed';

create function public.fsc_assessment_protect_completed()
returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  if old.status = 'completed' then
    if tg_op = 'DELETE' then
      raise exception 'Completed assessments cannot be deleted';
    end if;
    if (to_jsonb(new) - 'active') is distinct from (to_jsonb(old) - 'active') then
      raise exception 'Completed assessments are immutable';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function public.fsc_assessment_protect_completed() from public, anon, authenticated;
create trigger fsc_assessment_immutable
  before update or delete on public.future_skills_assessments
  for each row execute function public.fsc_assessment_protect_completed();

alter table public.future_skills_assessments enable row level security;
revoke all on public.future_skills_assessments from public, anon, authenticated;
grant select, insert, update on public.future_skills_assessments to service_role;

-- SECURITY DEFINER functions have a fixed search path; only service_role may
-- invoke them. The API, not the browser, supplies p_student_id. Service role
-- itself is trusted: these functions cannot establish the caller's identity.
create function public.fsc_assessment_profile_grade(p_student_id uuid)
returns integer language plpgsql security definer set search_path = pg_catalog as $$
declare v_role text; v_grade text;
begin
  select role::text, grade::text into v_role, v_grade
    from public.profiles where id = p_student_id;
  if not found or v_role is null or v_role not in ('student', 'child')
     or v_grade is null or btrim(v_grade) !~* '^(Grade[[:space:]]*)?([5-9]|1[0-2])$' then
    raise exception using errcode = '42501', message = 'FSC_DENIED';
  end if;
  return regexp_replace(btrim(v_grade), '[^0-9]', '', 'g')::integer;
end;
$$;
revoke all on function public.fsc_assessment_profile_grade(uuid) from public, anon, authenticated;
grant execute on function public.fsc_assessment_profile_grade(uuid) to service_role;

create function public.fsc_assessment_read(p_student_id uuid, p_questionnaire_version text)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
  v_history jsonb; v_latest jsonb; v_path jsonb; v_pending jsonb; v_draft jsonb;
begin
  perform public.fsc_assessment_profile_grade(p_student_id);
  select jsonb_build_object('answers', answers, 'revision', revision,
                            'questionnaire_version', questionnaire_version)
    into v_draft from public.future_skills_assessments
    where student_id = p_student_id and status = 'draft'
      and questionnaire_version = p_questionnaire_version
    order by created_at desc, id desc limit 1;
  select coalesce(jsonb_agg(
    jsonb_build_object('id', id, 'answers', answers, 'completed_at', completed_at,
                       'suggested_path', suggested_path) || result
    order by completed_at, id), '[]'::jsonb)
    into v_history from public.future_skills_assessments
    where student_id = p_student_id and status = 'completed';
  select jsonb_build_object('id', id, 'answers', answers, 'completed_at', completed_at) || result,
         case when not active then suggested_path else null end
    into v_latest, v_pending from public.future_skills_assessments
    where student_id = p_student_id and status = 'completed'
    order by completed_at desc, id desc limit 1;
  select suggested_path into v_path from public.future_skills_assessments
    where student_id = p_student_id and active;
  return jsonb_build_object('draft', v_draft, 'history', v_history,
    'latest_completed', v_latest, 'path', v_path, 'pending_path', v_pending,
    'progress', '{}'::jsonb, 'storage', 'supabase', 'simulated_publication', false);
end;
$$;

create function public.fsc_assessment_complete(
  p_student_id uuid, p_grade integer, p_request_id text, p_revision integer,
  p_answers jsonb, p_result jsonb, p_path jsonb
) returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
  v_row public.future_skills_assessments%rowtype;
  v_grade integer; v_path jsonb; v_assessment jsonb; v_response jsonb;
  v_is_first boolean; v_now timestamptz;
begin
  if p_request_id is null or length(p_request_id) not between 1 and 128
     or p_revision is null or p_revision < 0
     or jsonb_typeof(p_answers) is distinct from 'object'
     or jsonb_typeof(p_result) is distinct from 'object'
     or jsonb_typeof(p_path) is distinct from 'object' then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('fsc:' || p_student_id::text, 0));
  v_now := clock_timestamp();
  v_grade := public.fsc_assessment_profile_grade(p_student_id);
  if v_grade is distinct from p_grade then
    raise exception using errcode = '42501', message = 'FSC_DENIED';
  end if;
  select * into v_row from public.future_skills_assessments
    where student_id = p_student_id and completion_request_id = p_request_id;
  if found then
    if v_row.answers is distinct from p_answers or v_row.grade is distinct from p_grade then
      raise exception using errcode = 'P0001', message = 'FSC_CONFLICT request already used';
    end if;
    return v_row.completion_response;
  end if;
  select * into v_row from public.future_skills_assessments
    where student_id = p_student_id and status = 'draft'
      and questionnaire_version = p_result->>'assessment_version'
    for update;
  if not found or v_row.revision <> p_revision or v_row.answers is distinct from p_answers then
    raise exception using errcode = 'P0001', message = 'FSC_CONFLICT draft changed';
  end if;
  select suggested_path into v_path from public.future_skills_assessments
    where student_id = p_student_id and active;
  v_is_first := not found;
  if v_is_first then v_path := p_path; end if;
  v_assessment := jsonb_build_object('id', v_row.id, 'answers', p_answers,
                                     'completed_at', v_now) || p_result;
  v_response := jsonb_build_object('assessment', v_assessment, 'path', v_path,
    'suggested_path', p_path, 'requires_path_confirmation', not v_is_first);
  update public.future_skills_assessments set status = 'completed', grade = p_grade,
    result = p_result, suggested_path = p_path, completion_request_id = p_request_id,
    completion_response = v_response, completed_at = v_now, active = v_is_first
    where id = v_row.id and student_id = p_student_id;
  return v_response;
end;
$$;

create function public.fsc_assessment_activate(p_student_id uuid, p_assessment_id uuid)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare v_row public.future_skills_assessments%rowtype;
begin
  perform pg_advisory_xact_lock(hashtextextended('fsc:' || p_student_id::text, 0));
  perform public.fsc_assessment_profile_grade(p_student_id);
  select * into v_row from public.future_skills_assessments
    where student_id = p_student_id and status = 'completed'
    order by completed_at desc, id desc limit 1 for update;
  if not found or v_row.id <> p_assessment_id then
    raise exception using errcode = 'P0001', message = 'FSC_CONFLICT latest assessment required';
  end if;
  if not v_row.active then
    update public.future_skills_assessments set active = false
      where student_id = p_student_id and active;
    update public.future_skills_assessments set active = true
      where student_id = p_student_id and id = p_assessment_id;
  end if;
  return v_row.suggested_path;
end;
$$;

revoke all on function public.fsc_assessment_read(uuid, text) from public, anon, authenticated;
revoke all on function public.fsc_assessment_complete(uuid, integer, text, integer, jsonb, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.fsc_assessment_activate(uuid, uuid) from public, anon, authenticated;
grant execute on function public.fsc_assessment_read(uuid, text) to service_role;
grant execute on function public.fsc_assessment_complete(uuid, integer, text, integer, jsonb, jsonb, jsonb) to service_role;
grant execute on function public.fsc_assessment_activate(uuid, uuid) to service_role;

rollback;
