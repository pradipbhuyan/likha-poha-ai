-- REVIEW ONLY. DO NOT EXECUTE. NOT POSTGRESQL-VERIFIED.
-- Requires the assessment, catalog, rubric, draft, publication and 00_schema
-- proposals. The API authenticates the actor and validates the entire bank
-- using objective.validate_definition. The service role is trusted, not an
-- end-user identity; its credential must never be exposed to clients.
begin;

create function public.fsc_objective_publish(
  p_actor uuid, p_key text, p_version integer, p_revision integer,
  p_expected_active integer, p_bank_version integer, p_bank_revision integer,
  p_definition jsonb, p_content jsonb
) returns jsonb language plpgsql security definer
set search_path = pg_catalog set lock_timeout = '2s' as $$
declare
  c public.future_skills_challenge_versions%rowtype;
  d public.future_skills_objective_bank_drafts%rowtype;
  active_version integer;
  q jsonb;
  ids text[] := array[]::text[];
  result jsonb;
begin
  if p_actor is null or not exists (
    select 1 from public.profiles where id = p_actor and role::text = 'admin'
  ) then
    raise exception using errcode = '42501', message = 'FSC_DENIED';
  end if;
  if p_key is null or p_key !~ '^[A-Z][A-Z0-9_-]{1,31}$'
     or p_version is null or p_version < 1
     or p_revision is null or p_revision < 0
     or p_bank_version is null or p_bank_version < 1
     or p_bank_revision is null or p_bank_revision < 1
     or (p_expected_active is not null and p_expected_active < 1)
     or jsonb_typeof(p_definition) is distinct from 'object'
     or jsonb_typeof(p_content) is distinct from 'object' then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;

  -- Never activate content against a partially installed objective contract.
  if to_regprocedure('public.fsc_objective_capabilities()') is null then
    raise exception using errcode = '55000', message = 'FSC_OBJECTIVE_UNAVAILABLE';
  end if;
  if public.fsc_objective_capabilities()->'ready' is distinct from 'true'::jsonb then
    raise exception using errcode = '55000', message = 'FSC_OBJECTIVE_UNAVAILABLE';
  end if;
  if to_regprocedure('public.fsc_objective_submit(uuid,text,integer,integer,text,integer,integer,integer,jsonb,text,text,jsonb)') is null
     or to_regprocedure('public.fsc_objective_scoring_input(uuid,text,integer,integer,text)') is null
     or to_regprocedure('public.fsc_objective_workspace(uuid,text,integer,integer)') is null
     or to_regprocedure('public.fsc_objective_save(uuid,text,integer,text,integer,integer)') is null
     or to_regprocedure('public.fsc_objective_result(uuid,uuid)') is null
     or to_regprocedure('public.fsc_objective_resolve(uuid,text,integer,integer)') is null
     or not exists (
       select 1 from pg_catalog.pg_trigger
       where tgrelid = 'public.future_skills_workspaces'::regclass
         and tgname = 'fsc_objective_guard_project_workspace'
         and tgenabled in ('O', 'A') and not tgisinternal
     )
     or not exists (
       select 1 from pg_catalog.pg_trigger
       where tgrelid = 'public.future_skills_submissions'::regclass
         and tgname = 'fsc_objective_guard_project_submission'
         and tgenabled in ('O', 'A') and not tgisinternal
     ) then
    raise exception using errcode = '55000', message = 'FSC_OBJECTIVE_UNAVAILABLE';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('fsc-admin:' || p_key, 0));
  lock table public.future_skills_challenge_versions in row exclusive mode;
  select * into c from public.future_skills_challenge_versions
    where challenge_key = p_key and version = p_version for update;
  if not found then raise exception using errcode = 'P0002', message = 'FSC_NOT_FOUND'; end if;
  if c.status <> 'draft' or c.draft_revision <> p_revision
     or c.content is distinct from p_content then
    raise exception using errcode = 'P0001', message = 'FSC_CONFLICT challenge changed';
  end if;
  select * into d from public.future_skills_objective_bank_drafts
    where challenge_key = p_key and challenge_version = p_version
      and bank_version = p_bank_version for update;
  if not found then raise exception using errcode = 'P0002', message = 'FSC_NOT_FOUND'; end if;
  if d.revision <> p_bank_revision or d.definition is distinct from p_definition then
    raise exception using errcode = 'P0001', message = 'FSC_CONFLICT bank changed';
  end if;
  if exists (select 1 from public.future_skills_objective_banks
             where challenge_key = p_key and challenge_version = p_version) then
    raise exception using errcode = 'P0001', message = 'FSC_CONFLICT already published';
  end if;
  if d.definition->>'id' is distinct from p_key
     or d.definition->>'version' is distinct from p_version::text
     or d.definition->>'question_bank_version' is distinct from p_bank_version::text
     or d.definition->>'grade_min' is distinct from c.grade_min::text
     or d.definition->>'grade_max' is distinct from c.grade_max::text
     or d.definition->>'status' is distinct from 'draft'
     or jsonb_typeof(d.definition->'questions') is distinct from 'array'
     or jsonb_array_length(d.definition->'questions') = 0
     or c.content->>'id' is distinct from p_key
     or c.content->>'version' is distinct from p_version::text
     or c.content->>'revision' is distinct from p_revision::text
     or c.content->>'status' is distinct from 'draft'
     or c.content->>'rubric_id' is distinct from c.rubric_id
     or c.content->>'track' is distinct from c.rubric_id
     or c.content->>'rubric_version' is distinct from c.rubric_version::text
     or c.content->>'grade_min' is distinct from c.grade_min::text
     or c.content->>'grade_max' is distinct from c.grade_max::text then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  -- The trusted API performs full per-type option/key and Unicode validation.
  -- These independent checks prevent missing keys and identity mismatches.
  for q in select value from jsonb_array_elements(d.definition->'questions') loop
    if jsonb_typeof(q) is distinct from 'object'
       or jsonb_typeof(q->'id') is distinct from 'string'
       or length(btrim(q->>'id')) = 0 or q->>'id' = any(ids)
       or q->>'challenge_id' is distinct from p_key
       or q->>'challenge_version' is distinct from p_version::text
       or q->>'status' is distinct from 'draft'
       or q->>'scoring_rule' is distinct from 'ALL_OR_NOTHING'
       or q->>'type' not in ('SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'SCENARIO_CHOICE',
                             'MATCHING', 'SEQUENCING', 'OBJECTIVE_SHORT_TEXT')
       or not (q ? 'answer_key') or q->'answer_key' = 'null'::jsonb
       or jsonb_typeof(q->'explanation') is distinct from 'string'
       or length(btrim(q->>'explanation')) = 0 then
      raise exception using errcode = '22023', message = 'FSC_INVALID';
    end if;
    ids := array_append(ids, q->>'id');
  end loop;
  perform pg_advisory_xact_lock(hashtextextended('fsc-rubric:' || c.rubric_id, 0));
  if not exists (
    select 1 from public.future_skills_rubric_versions r
    join public.future_skills_rubric_editorial e
      on e.rubric_id = r.rubric_id and e.version = r.version and e.active
    where r.rubric_id = c.rubric_id and r.version = c.rubric_version
      and r.editorial_status = 'published'
  ) then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  select version into active_version from public.future_skills_challenge_editorial
    where challenge_key = p_key and active for update;
  if active_version is distinct from p_expected_active
     or (active_version is not null and p_version <= active_version) then
    raise exception using errcode = 'P0001', message = 'FSC_CONFLICT active version changed';
  end if;

  result := c.content || jsonb_build_object(
    'status', 'published', 'assessment_method', 'OBJECTIVE',
    'question_bank_version', p_bank_version, 'question_bank_revision', p_bank_revision);
  update public.future_skills_challenge_versions set status = 'published', content = result
    where challenge_key = p_key and version = p_version;
  insert into public.future_skills_objective_banks
    (challenge_key, challenge_version, bank_version, bank_revision, definition, published_by)
    values (p_key, p_version, p_bank_version, p_bank_revision, d.definition, p_actor);
  update public.future_skills_challenge_editorial set active = false, retired_at = clock_timestamp()
    where challenge_key = p_key and active;
  if active_version is not null then
    insert into public.future_skills_lifecycle_audit(kind, content_key, version, action, actor_id)
      values ('challenge', p_key, active_version, 'retire', p_actor);
  end if;
  insert into public.future_skills_challenge_editorial(challenge_key, version, active)
    values (p_key, p_version, true);
  insert into public.future_skills_publication_audit(kind, content_key, version, draft_revision, actor_id)
    values ('challenge', p_key, p_version, p_revision, p_actor);
  insert into public.future_skills_objective_audit
    (actor_id, action, challenge_key, challenge_version, bank_version, bank_revision)
    values (p_actor, 'publish', p_key, p_version, p_bank_version, p_bank_revision);
  return jsonb_build_object('id', p_key, 'version', p_version, 'revision', p_revision,
    'status', 'published', 'assessment_method', 'OBJECTIVE',
    'question_bank_version', p_bank_version, 'question_bank_revision', p_bank_revision);
end;
$$;
revoke all on function public.fsc_objective_publish(uuid,text,integer,integer,integer,integer,integer,jsonb,jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.fsc_objective_publish(uuid,text,integer,integer,integer,integer,integer,jsonb,jsonb)
  to service_role;

create function public.fsc_objective_bank_draft(
  p_actor uuid, p_key text, p_version integer, p_bank_version integer
) returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare d public.future_skills_objective_bank_drafts%rowtype;
begin
  if p_actor is null or not exists (
    select 1 from public.profiles where id = p_actor and role::text = 'admin'
  ) then
    raise exception using errcode = '42501', message = 'FSC_DENIED';
  end if;
  select * into d from public.future_skills_objective_bank_drafts
    where challenge_key = p_key and challenge_version = p_version
      and bank_version = p_bank_version;
  if not found then raise exception using errcode = 'P0002', message = 'FSC_NOT_FOUND'; end if;
  return jsonb_build_object('definition', d.definition, 'revision', d.revision);
end;
$$;
revoke all on function public.fsc_objective_bank_draft(uuid,text,integer,integer)
  from public, anon, authenticated, service_role;
grant execute on function public.fsc_objective_bank_draft(uuid,text,integer,integer)
  to service_role;

-- Trusted backend validates all question and answer-key semantics before saving.
create function public.fsc_objective_bank_save(p_actor uuid, p_definition jsonb, p_revision integer)
returns jsonb language plpgsql security definer set search_path = pg_catalog set lock_timeout = '2s' as $$
declare c public.future_skills_challenge_versions%rowtype;
  d public.future_skills_objective_bank_drafts%rowtype;
  v_key text; v_version integer; v_bank integer;
begin
  if p_actor is null or not exists (select 1 from public.profiles where id = p_actor and role::text = 'admin') then
    raise exception using errcode = '42501', message = 'FSC_DENIED';
  end if;
  if jsonb_typeof(p_definition) is distinct from 'object' or p_revision is null or p_revision < 0
     or coalesce(p_definition->>'id', '') !~ '^[A-Z][A-Z0-9_-]{1,31}$'
     or coalesce(p_definition->>'version', '') !~ '^[1-9][0-9]{0,8}$'
     or coalesce(p_definition->>'question_bank_version', '') !~ '^[1-9][0-9]{0,8}$'
     or p_definition->>'status' is distinct from 'draft' then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  v_key := p_definition->>'id';
  v_version := (p_definition->>'version')::integer;
  v_bank := (p_definition->>'question_bank_version')::integer;
  perform pg_advisory_xact_lock(hashtextextended('fsc-admin:' || v_key, 0));
  select * into c from public.future_skills_challenge_versions
    where challenge_key = v_key and version = v_version for update;
  if not found then raise exception using errcode = 'P0002', message = 'FSC_NOT_FOUND'; end if;
  if c.status <> 'draft' or p_definition->>'grade_min' is distinct from c.grade_min::text
     or p_definition->>'grade_max' is distinct from c.grade_max::text then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  select * into d from public.future_skills_objective_bank_drafts
    where challenge_key = v_key and challenge_version = v_version and bank_version = v_bank for update;
  if found then
    if d.revision <> p_revision then raise exception using errcode = 'P0001', message = 'FSC_CONFLICT bank changed'; end if;
    update public.future_skills_objective_bank_drafts
      set revision = revision + 1, definition = p_definition, updated_by = p_actor, updated_at = clock_timestamp()
      where challenge_key = v_key and challenge_version = v_version and bank_version = v_bank
      returning * into d;
  else
    if p_revision <> 0 then raise exception using errcode = 'P0001', message = 'FSC_CONFLICT bank changed'; end if;
    insert into public.future_skills_objective_bank_drafts
      (challenge_key, challenge_version, bank_version, revision, definition, updated_by)
      values (v_key, v_version, v_bank, 1, p_definition, p_actor) returning * into d;
  end if;
  return jsonb_build_object('revision', d.revision, 'definition', d.definition);
end;
$$;
revoke all on function public.fsc_objective_bank_save(uuid,jsonb,integer) from public, anon, authenticated, service_role;
grant execute on function public.fsc_objective_bank_save(uuid,jsonb,integer) to service_role;

rollback;
