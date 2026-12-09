-- REVIEW ONLY. DO NOT EXECUTE. NOT POSTGRESQL-VERIFIED.
-- Depends on 00_schema.sql and the existing assessment, work and catalog
-- proposals. These review files roll back and are not an install sequence.
-- Trusted-backend boundary: the API verifies the caller's JWT, binds the
-- actor to the profile, and calculates p_feedback using the Python grader.
-- A service-role credential is NOT end-user authentication. Never expose it.
begin;

create function public.fsc_objective_submit(
  p_student_id uuid, p_challenge_key text, p_grade integer, p_revision integer,
  p_request_id text, p_version integer, p_bank_version integer,
  p_bank_revision integer, p_snapshot jsonb, p_snapshot_hash text, p_artifact text, p_feedback jsonb
) returns jsonb language plpgsql security definer
set search_path = pg_catalog set lock_timeout = '2s' as $$
declare
  w public.future_skills_objective_workspaces%rowtype;
  b public.future_skills_objective_banks%rowtype;
  r public.future_skills_objective_results%rowtype;
  c public.future_skills_challenge_versions%rowtype;
  v_id uuid;
  v_response jsonb;
  v_attempt integer;
begin
  if p_student_id is null or p_challenge_key is null or length(p_challenge_key) not between 1 and 64
     or p_grade is null or p_grade not between 5 and 12
     or p_revision is null or p_revision < 1 or p_version is null or p_version < 1
     or p_bank_version is null or p_bank_version < 1
     or p_bank_revision is null or p_bank_revision < 1
     or p_request_id is null or length(p_request_id) not between 1 and 128
     or p_artifact is null or char_length(p_artifact) not between 1 and 20000
     or jsonb_typeof(p_snapshot) is distinct from 'object'
     or p_snapshot_hash is null or p_snapshot_hash !~ '^[0-9a-f]{32}$'
     or jsonb_typeof(p_feedback) is distinct from 'object'
     or jsonb_typeof(p_feedback->'score') is distinct from 'number'
     or jsonb_typeof(p_feedback->'max_score') is distinct from 'number'
     or jsonb_typeof(p_feedback->'question_results') is distinct from 'array' then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  if not exists (select 1 from public.profiles
                 where id = p_student_id and role::text in ('student', 'child')) then
    raise exception using errcode = '42501', message = 'FSC_DENIED';
  end if;
  perform public.fsc_work_authorize(p_student_id, p_grade);
  -- Shared with the existing work proposal, serializing request IDs per student.
  perform pg_advisory_xact_lock(hashtextextended('fsc-work:' || p_student_id::text, 0));

  select * into w from public.future_skills_objective_workspaces
   where student_id = p_student_id and challenge_key = p_challenge_key
     and challenge_version = p_version for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'FSC_NOT_FOUND';
  end if;
  select * into b from public.future_skills_objective_banks
   where challenge_key = w.challenge_key and challenge_version = w.challenge_version
     and bank_version = w.bank_version and bank_revision = w.bank_revision for share;
  if not found or b.bank_version <> p_bank_version or b.bank_revision <> p_bank_revision
     or b.definition is distinct from p_snapshot
     or md5(b.definition::text) is distinct from p_snapshot_hash then
    raise exception using errcode = 'P0001', message = 'FSC_CONFLICT snapshot';
  end if;
  select * into c from public.future_skills_challenge_versions
   where challenge_key = w.challenge_key and version = w.challenge_version
     and status = 'published' and grade_min <= p_grade and grade_max >= p_grade for share;
  if not found then
    raise exception using errcode = '42501', message = 'FSC_DENIED';
  end if;

  -- Replay is checked before the current revision and active status: the
  -- immutable committed result remains retrievable after completion/retirement.
  select * into r from public.future_skills_objective_results
   where student_id = p_student_id and request_id = p_request_id;
  if found then
    if r.workspace_id <> w.id or r.draft_revision <> p_revision
       or r.artifact is distinct from p_artifact
       or r.response->'feedback' is distinct from p_feedback then
      raise exception using errcode = 'P0001', message = 'FSC_CONFLICT request already used';
    end if;
    return r.response;
  end if;
  perform 1 from public.future_skills_challenge_editorial
    where challenge_key = w.challenge_key and version = w.challenge_version and active for share;
  if not found then
    raise exception using errcode = '42501', message = 'FSC_DENIED';
  end if;
  if not w.has_draft or w.revision <> p_revision
     or w.draft_artifact is distinct from p_artifact then
    raise exception using errcode = 'P0001', message = 'FSC_CONFLICT revision';
  end if;
  if exists (select 1 from public.future_skills_objective_results
             where workspace_id = w.id and draft_revision = p_revision) then
    raise exception using errcode = 'P0001', message = 'FSC_CONFLICT revision already submitted';
  end if;
  select count(*) + 1 into v_attempt from public.future_skills_objective_results
   where workspace_id = w.id and student_id = p_student_id;
  v_id := gen_random_uuid();
  v_response := jsonb_build_object(
    'id', v_id, 'request_id', p_request_id, 'draft_revision', p_revision,
    'artifact', p_artifact, 'attempt', v_attempt, 'status', 'completed',
    'assessment_method', 'OBJECTIVE', 'question_bank_version', b.bank_version,
    'question_bank_revision', b.bank_revision, 'workspace_revision', w.revision + 1,
    'challenge', public.fsc_work_student_challenge(c.content) ||
      jsonb_build_object('status', 'published', 'assessment_method', 'OBJECTIVE'),
    'feedback', p_feedback);
  insert into public.future_skills_objective_results
    (id, workspace_id, student_id, request_id, draft_revision, artifact, response)
    values (v_id, w.id, p_student_id, p_request_id, p_revision, p_artifact, v_response);
  insert into public.future_skills_objective_audit
    (actor_id, action, challenge_key, challenge_version, bank_version, bank_revision, result_id)
    values (p_student_id, 'submit', w.challenge_key, w.challenge_version,
            w.bank_version, w.bank_revision, v_id);
  update public.future_skills_objective_workspaces
    set has_draft = false, draft_artifact = '', revision = revision + 1,
        updated_at = clock_timestamp()
    where id = w.id and student_id = p_student_id;
  return v_response;
end;
$$;

revoke all on function public.fsc_objective_submit(uuid,text,integer,integer,text,integer,integer,integer,jsonb,text,text,jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.fsc_objective_submit(uuid,text,integer,integer,text,integer,integer,integer,jsonb,text,text,jsonb)
  to service_role;

-- Private scoring input, returned only to the trusted backend. A replay uses
-- the original artifact rather than the current draft.
create function public.fsc_objective_scoring_input(
  p_student_id uuid, p_challenge_key text, p_grade integer,
  p_version integer, p_request_id text
) returns jsonb language plpgsql security definer
set search_path = pg_catalog as $$
declare
  w public.future_skills_objective_workspaces%rowtype;
  b public.future_skills_objective_banks%rowtype;
  r public.future_skills_objective_results%rowtype;
begin
  if p_student_id is null or p_grade not between 5 and 12
     or p_version is null or p_version < 1
     or p_request_id is null or length(p_request_id) not between 1 and 128 then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  if not exists (select 1 from public.profiles where id = p_student_id
                 and role::text in ('student', 'child')) then
    raise exception using errcode = '42501', message = 'FSC_DENIED';
  end if;
  perform public.fsc_work_authorize(p_student_id, p_grade);
  select * into w from public.future_skills_objective_workspaces
    where student_id = p_student_id and challenge_key = p_challenge_key
      and challenge_version = p_version;
  if not found then
    raise exception using errcode = 'P0002', message = 'FSC_NOT_FOUND';
  end if;
  if not exists (select 1 from public.future_skills_challenge_versions
                 where challenge_key = w.challenge_key and version = w.challenge_version
                   and status = 'published' and grade_min <= p_grade and grade_max >= p_grade) then
    raise exception using errcode = '42501', message = 'FSC_DENIED';
  end if;
  select * into b from public.future_skills_objective_banks
    where challenge_key = w.challenge_key and challenge_version = w.challenge_version
      and bank_version = w.bank_version and bank_revision = w.bank_revision;
  if not found then
    raise exception using errcode = 'P0002', message = 'FSC_NOT_FOUND';
  end if;
  select * into r from public.future_skills_objective_results
    where student_id = p_student_id and request_id = p_request_id;
  if found and r.workspace_id <> w.id then
    raise exception using errcode = 'P0001', message = 'FSC_CONFLICT request already used';
  end if;
  return jsonb_build_object(
    'snapshot', b.definition, 'snapshot_hash', md5(b.definition::text),
    'bank_version', b.bank_version, 'bank_revision', b.bank_revision,
    'revision', case when r.id is not null then r.draft_revision else w.revision end,
    'artifact', case when r.id is not null then r.artifact
                     when w.has_draft then w.draft_artifact else null end,
    'replay', case when r.id is not null then r.response else null end);
end;
$$;
revoke all on function public.fsc_objective_scoring_input(uuid,text,integer,integer,text)
  from public, anon, authenticated, service_role;
grant execute on function public.fsc_objective_scoring_input(uuid,text,integer,integer,text)
  to service_role;

-- These RPCs are privileged: the authenticated backend must bind p_student_id.
create function public.fsc_objective_workspace(
  p_student_id uuid, p_challenge_key text, p_grade integer, p_version integer
) returns jsonb language plpgsql security definer
set search_path = pg_catalog set lock_timeout = '2s' as $$
declare
  w public.future_skills_objective_workspaces%rowtype;
  b public.future_skills_objective_banks%rowtype;
  c public.future_skills_challenge_versions%rowtype;
  v_attempts jsonb;
begin
  if p_student_id is null or p_grade is null or p_grade not between 5 and 12
     or p_version is null or p_version < 1 or p_challenge_key is null then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  if not exists (select 1 from public.profiles where id = p_student_id
                 and role::text in ('student', 'child')) then
    raise exception using errcode = '42501', message = 'FSC_DENIED';
  end if;
  perform public.fsc_work_authorize(p_student_id, p_grade);
  perform pg_advisory_xact_lock(hashtextextended('fsc-work:' || p_student_id::text, 0));
  select * into c from public.future_skills_challenge_versions
    where challenge_key = p_challenge_key and version = p_version and status = 'published'
      and grade_min <= p_grade and grade_max >= p_grade for share;
  if not found then raise exception using errcode = 'P0002', message = 'FSC_NOT_FOUND'; end if;
  select * into w from public.future_skills_objective_workspaces
    where student_id = p_student_id and challenge_key = p_challenge_key
      and challenge_version = p_version for update;
  if not found then
    perform 1 from public.future_skills_challenge_editorial
      where challenge_key = p_challenge_key and version = p_version and active for share;
    if not found then raise exception using errcode = 'P0002', message = 'FSC_NOT_FOUND'; end if;
    select * into b from public.future_skills_objective_banks
      where challenge_key = p_challenge_key and challenge_version = p_version;
    if not found then raise exception using errcode = 'P0002', message = 'FSC_NOT_FOUND'; end if;
    insert into public.future_skills_objective_workspaces
      (student_id, challenge_key, challenge_version, bank_version, bank_revision)
      values (p_student_id, p_challenge_key, p_version, b.bank_version, b.bank_revision)
      returning * into w;
  end if;
  select * into b from public.future_skills_objective_banks
    where challenge_key = w.challenge_key and challenge_version = w.challenge_version
      and bank_version = w.bank_version and bank_revision = w.bank_revision;
  if not found then raise exception using errcode = 'P0002', message = 'FSC_NOT_FOUND'; end if;
  select coalesce(jsonb_agg(response order by created_at, id), '[]'::jsonb)
    into v_attempts from public.future_skills_objective_results
    where workspace_id = w.id and student_id = p_student_id;
  return jsonb_build_object(
    'challenge', public.fsc_work_student_challenge(c.content) ||
      jsonb_build_object('status', 'published', 'assessment_method', 'OBJECTIVE',
                         'rubric_version', c.rubric_version),
    'rubric', (select jsonb_build_object('id', rubric_id, 'version', version,
                                         'criteria', content->'criteria')
      from public.future_skills_rubric_versions
      where rubric_id = c.rubric_id and version = c.rubric_version),
    'revision', w.revision,
    'draft', case when w.has_draft then
      jsonb_build_object('artifact', w.draft_artifact, 'revision', w.revision) else null end,
    'attempts', v_attempts, 'snapshot', b.definition,
    'question_bank_version', b.bank_version, 'question_bank_revision', b.bank_revision);
end;
$$;

create function public.fsc_objective_save(
  p_student_id uuid, p_challenge_key text, p_grade integer,
  p_artifact text, p_revision integer, p_version integer
) returns jsonb language plpgsql security definer
set search_path = pg_catalog set lock_timeout = '2s' as $$
declare w public.future_skills_objective_workspaces%rowtype;
begin
  if p_student_id is null or p_grade is null or p_grade not between 5 and 12
     or p_version is null or p_version < 1 or p_revision is null or p_revision < 0
     or p_artifact is null or char_length(p_artifact) > 20000 then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  if not exists (select 1 from public.profiles where id = p_student_id
                 and role::text in ('student', 'child')) then
    raise exception using errcode = '42501', message = 'FSC_DENIED';
  end if;
  perform public.fsc_work_authorize(p_student_id, p_grade);
  perform pg_advisory_xact_lock(hashtextextended('fsc-work:' || p_student_id::text, 0));
  select * into w from public.future_skills_objective_workspaces
    where student_id = p_student_id and challenge_key = p_challenge_key
      and challenge_version = p_version for update;
  if not found then raise exception using errcode = 'P0002', message = 'FSC_NOT_FOUND'; end if;
  perform 1 from public.future_skills_challenge_versions
    where challenge_key = w.challenge_key and version = w.challenge_version
      and status = 'published' and grade_min <= p_grade and grade_max >= p_grade for share;
  if not found then raise exception using errcode = '42501', message = 'FSC_DENIED'; end if;
  perform 1 from public.future_skills_challenge_editorial
    where challenge_key = w.challenge_key and version = w.challenge_version and active for share;
  if not found then raise exception using errcode = '42501', message = 'FSC_DENIED'; end if;
  if w.revision <> p_revision then
    if w.has_draft and w.revision = p_revision + 1 and w.draft_artifact = p_artifact then
      return jsonb_build_object('artifact', w.draft_artifact, 'revision', w.revision);
    end if;
    raise exception using errcode = 'P0001', message = 'FSC_CONFLICT revision';
  end if;
  update public.future_skills_objective_workspaces
    set draft_artifact = p_artifact, has_draft = true, revision = revision + 1,
        updated_at = clock_timestamp()
    where id = w.id returning * into w;
  return jsonb_build_object('artifact', w.draft_artifact, 'revision', w.revision);
end;
$$;

create function public.fsc_objective_result(p_student_id uuid, p_result_id uuid)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare v_grade integer; v_response jsonb;
begin
  if not exists (select 1 from public.profiles where id = p_student_id
                 and role::text in ('student', 'child')) then
    raise exception using errcode = '42501', message = 'FSC_DENIED';
  end if;
  v_grade := public.fsc_assessment_profile_grade(p_student_id);
  perform public.fsc_work_authorize(p_student_id, v_grade);
  select r.response into v_response from public.future_skills_objective_results r
    join public.future_skills_objective_workspaces w on w.id = r.workspace_id and w.student_id = r.student_id
    join public.future_skills_challenge_versions c on c.challenge_key = w.challenge_key
      and c.version = w.challenge_version
    where r.id = p_result_id and r.student_id = p_student_id
      and c.grade_min <= v_grade and c.grade_max >= v_grade;
  if not found then raise exception using errcode = 'P0002', message = 'FSC_NOT_FOUND'; end if;
  return v_response;
end;
$$;

revoke all on function public.fsc_objective_workspace(uuid,text,integer,integer) from public, anon, authenticated, service_role;
revoke all on function public.fsc_objective_save(uuid,text,integer,text,integer,integer) from public, anon, authenticated, service_role;
revoke all on function public.fsc_objective_result(uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.fsc_objective_workspace(uuid,text,integer,integer) to service_role;
grant execute on function public.fsc_objective_save(uuid,text,integer,text,integer,integer) to service_role;
grant execute on function public.fsc_objective_result(uuid,uuid) to service_role;

-- Prevent the legacy project path from accepting objective versions.
create function public.fsc_objective_guard_project()
returns trigger language plpgsql security definer set search_path = pg_catalog as $$
declare v_key text; v_version integer; v_method text;
begin
  if tg_table_name = 'future_skills_workspaces' then
    v_key := new.challenge_key;
    v_version := new.challenge_version;
  else
    select challenge_key, challenge_version into v_key, v_version
      from public.future_skills_workspaces
      where id = new.workspace_id and student_id = new.student_id;
    if not found then raise exception using errcode = '42501', message = 'FSC_DENIED'; end if;
  end if;
  select content->>'assessment_method' into v_method
    from public.future_skills_challenge_versions
    where challenge_key = v_key and version = v_version;
  if not found or (v_method is not null and v_method <> 'HUMAN_REVIEWED_PROJECT') then
    raise exception using errcode = '42501', message = 'FSC_DENIED';
  end if;
  return new;
end;
$$;
revoke all on function public.fsc_objective_guard_project() from public, anon, authenticated, service_role;
create trigger fsc_objective_guard_project_workspace
  before insert or update on public.future_skills_workspaces
  for each row execute function public.fsc_objective_guard_project();
create trigger fsc_objective_guard_project_submission
  before insert on public.future_skills_submissions
  for each row execute function public.fsc_objective_guard_project();

-- Trusted backend resolves the persisted method; this is not end-user authentication.
create function public.fsc_objective_resolve(
  p_student_id uuid, p_challenge_key text, p_grade integer, p_version integer
) returns jsonb language plpgsql security definer
set search_path = pg_catalog set lock_timeout = '2s' as $$
declare v_version integer; v_count integer; v_method text;
begin
  if p_student_id is null or p_challenge_key is null or length(p_challenge_key) not between 1 and 64
     or p_grade is null or p_grade not between 5 and 12
     or (p_version is not null and p_version < 1) then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  if not exists (select 1 from public.profiles where id = p_student_id
                 and role::text in ('student', 'child')) then
    raise exception using errcode = '42501', message = 'FSC_DENIED';
  end if;
  perform public.fsc_work_authorize(p_student_id, p_grade);
  perform pg_advisory_xact_lock(hashtextextended('fsc-work:' || p_student_id::text, 0));
  v_version := p_version;
  if v_version is null then
    select count(*), min(version) into v_count, v_version from (
      select challenge_version as version from public.future_skills_workspaces
       where student_id = p_student_id and challenge_key = p_challenge_key
      union
      select challenge_version as version from public.future_skills_objective_workspaces
       where student_id = p_student_id and challenge_key = p_challenge_key
    ) versions;
    if v_count > 1 then
      raise exception using errcode = 'P0001', message = 'FSC_CONFLICT specify version';
    end if;
    if v_count = 0 then
      select version into v_version from public.future_skills_challenge_editorial
       where challenge_key = p_challenge_key and active;
    end if;
  end if;
  select coalesce(content->>'assessment_method', 'HUMAN_REVIEWED_PROJECT') into v_method
    from public.future_skills_challenge_versions
    where challenge_key = p_challenge_key and version = v_version
      and status = 'published' and grade_min <= p_grade and grade_max >= p_grade;
  if not found then raise exception using errcode = 'P0002', message = 'FSC_NOT_FOUND'; end if;
  if v_method not in ('OBJECTIVE', 'HUMAN_REVIEWED_PROJECT') then
    raise exception using errcode = '55000', message = 'FSC_OBJECTIVE_UNAVAILABLE';
  end if;
  if v_method = 'OBJECTIVE' and not exists (
    select 1 from public.future_skills_objective_banks
      where challenge_key = p_challenge_key and challenge_version = v_version
  ) then
    raise exception using errcode = '55000', message = 'FSC_OBJECTIVE_UNAVAILABLE';
  end if;
  return jsonb_build_object('version', v_version, 'assessment_method', v_method);
end;
$$;
revoke all on function public.fsc_objective_resolve(uuid,text,integer,integer)
  from public, anon, authenticated, service_role;
grant execute on function public.fsc_objective_resolve(uuid,text,integer,integer) to service_role;

-- Trusted-backend readiness check. Existence is not transactional verification.
create function public.fsc_objective_capabilities()
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare signature text; target regprocedure;
begin
  foreach signature in array array[
    'public.fsc_objective_submit(uuid,text,integer,integer,text,integer,integer,integer,jsonb,text,text,jsonb)',
    'public.fsc_objective_scoring_input(uuid,text,integer,integer,text)',
    'public.fsc_objective_workspace(uuid,text,integer,integer)',
    'public.fsc_objective_save(uuid,text,integer,text,integer,integer)',
    'public.fsc_objective_result(uuid,uuid)',
    'public.fsc_objective_resolve(uuid,text,integer,integer)'
  ] loop
    target := to_regprocedure(signature);
    if target is null then return jsonb_build_object('ready', false); end if;
    if not has_function_privilege('service_role', target, 'EXECUTE')
       or has_function_privilege('anon', target, 'EXECUTE')
       or has_function_privilege('authenticated', target, 'EXECUTE') then
      return jsonb_build_object('ready', false);
    end if;
  end loop;
  if not exists (
    select 1 from pg_trigger where tgrelid = 'public.future_skills_workspaces'::regclass
      and tgname = 'fsc_objective_guard_project_workspace' and tgenabled in ('O','A') and not tgisinternal
  ) or not exists (
    select 1 from pg_trigger where tgrelid = 'public.future_skills_submissions'::regclass
      and tgname = 'fsc_objective_guard_project_submission' and tgenabled in ('O','A') and not tgisinternal
  ) then
    return jsonb_build_object('ready', false);
  end if;
  return jsonb_build_object('ready', true);
end;
$$;
revoke all on function public.fsc_objective_capabilities() from public, anon, authenticated, service_role;
grant execute on function public.fsc_objective_capabilities() to service_role;

-- Review only: no schema or data is committed.
rollback;
