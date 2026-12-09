-- INCOMPLETE REVIEW DRAFT: DO NOT EXECUTE OR DEPLOY.
-- Depends on separately installed, reviewed assessment and catalog proposals.
-- Those proposals roll back, so this is not a runnable migration sequence.
-- RPCs, grants, security review and integration verification are outstanding.
-- No retention policy or destructive cleanup is approved.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '30s';

-- Needed for the composite foreign key that pins the challenge's rubric.
create unique index fsc_challenge_rubric_binding
  on public.future_skills_challenge_versions(challenge_key, version, rubric_id, rubric_version);

create table public.future_skills_workspaces (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id),
  challenge_key text not null,
  challenge_version integer not null,
  rubric_id text not null,
  rubric_version integer not null,
  draft_artifact text not null default '' check (char_length(draft_artifact) <= 20000),
  has_draft boolean not null default false,
  revision integer not null default 0 check (revision >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Preserve independent work and attempts for each published version.
  unique (student_id, challenge_key, challenge_version),
  unique (id, student_id),
  foreign key (challenge_key, challenge_version, rubric_id, rubric_version)
    references public.future_skills_challenge_versions(challenge_key, version, rubric_id, rubric_version),
  foreign key (rubric_id, rubric_version)
    references public.future_skills_rubric_versions(rubric_id, version)
);
create index fsc_workspace_owner on public.future_skills_workspaces(student_id, updated_at desc);

-- No destructive workspace deletion is approved; revisions may change,
-- but the workspace's owner and published bindings may not.
create function public.fsc_work_protect_workspace_binding()
returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Workspace history cannot be deleted';
  end if;
  if (new.id, new.student_id, new.challenge_key, new.challenge_version,
      new.rubric_id, new.rubric_version, new.created_at)
     is distinct from
     (old.id, old.student_id, old.challenge_key, old.challenge_version,
      old.rubric_id, old.rubric_version, old.created_at) then
    raise exception 'Workspace identity and version bindings are immutable';
  end if;
  return new;
end;
$$;
revoke all on function public.fsc_work_protect_workspace_binding() from public, anon, authenticated;
create trigger fsc_workspace_binding_immutable before update or delete on public.future_skills_workspaces
  for each row execute function public.fsc_work_protect_workspace_binding();

create table public.future_skills_submissions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  student_id uuid not null references public.profiles(id),
  request_id text not null check (length(request_id) between 1 and 128),
  draft_revision integer not null check (draft_revision > 0),
  artifact text not null check (char_length(artifact) between 1 and 20000),
  challenge_snapshot jsonb not null check (jsonb_typeof(challenge_snapshot) = 'object'),
  rubric_snapshot jsonb not null check (jsonb_typeof(rubric_snapshot) = 'object'),
  response_snapshot jsonb not null check (jsonb_typeof(response_snapshot) = 'object'),
  submitted_at timestamptz not null default now(),
  unique (student_id, request_id),
  unique (workspace_id, draft_revision),
  foreign key (workspace_id, student_id)
    references public.future_skills_workspaces(id, student_id)
);
create index fsc_submission_workspace on public.future_skills_submissions(workspace_id, submitted_at, id);

create table public.future_skills_reviews (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null unique references public.future_skills_submissions(id),
  reviewer_id uuid not null references public.profiles(id),
  criteria jsonb not null check (jsonb_typeof(criteria) = 'array'),
  feedback text not null check (char_length(feedback) <= 5000),
  reviewed_at timestamptz not null default now()
);
create index fsc_reviews_submission on public.future_skills_reviews(submission_id, reviewed_at, id);

create table public.future_skills_review_audit (
  review_id uuid primary key references public.future_skills_reviews(id),
  submission_id uuid not null references public.future_skills_submissions(id),
  actor_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

-- Append-only records; this guard is not an approved deletion/retention policy.
create function public.fsc_work_protect_history()
returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  raise exception 'Submission and review history is immutable';
end;
$$;
revoke all on function public.fsc_work_protect_history() from public, anon, authenticated;
create trigger fsc_submission_immutable before update or delete on public.future_skills_submissions
  for each row execute function public.fsc_work_protect_history();
create trigger fsc_review_immutable before update or delete on public.future_skills_reviews
  for each row execute function public.fsc_work_protect_history();
create trigger fsc_review_audit_immutable before update or delete on public.future_skills_review_audit
  for each row execute function public.fsc_work_protect_history();

-- Default-deny immediately. Table owner and service roles may bypass RLS.
alter table public.future_skills_workspaces enable row level security;
alter table public.future_skills_submissions enable row level security;
alter table public.future_skills_reviews enable row level security;
alter table public.future_skills_review_audit enable row level security;
revoke all on public.future_skills_review_audit from public, anon, authenticated, service_role;
revoke all on public.future_skills_workspaces from public, anon, authenticated;
revoke all on public.future_skills_submissions from public, anon, authenticated;
revoke all on public.future_skills_reviews from public, anon, authenticated;

-- The service role is trusted and bypasses RLS; the API must bind the student
-- UUID to the validated bearer token. These checks do not authenticate a caller.
create function public.fsc_work_authorize(p_student_id uuid, p_grade integer)
returns void language plpgsql security definer set search_path = pg_catalog as $$
begin
  if public.fsc_assessment_profile_grade(p_student_id) is distinct from p_grade then
    raise exception using errcode = '42501', message = 'FSC_DENIED';
  end if;
  if not exists (
    select 1 from public.future_skills_assessments
    where student_id = p_student_id and status = 'completed'
  ) then
    raise exception using errcode = '42501', message = 'FSC_DENIED';
  end if;
end;
$$;
revoke all on function public.fsc_work_authorize(uuid, integer) from public, anon, authenticated;

-- Do not pass internal authoring fields through the service-role client.
create function public.fsc_work_student_challenge(p_content jsonb)
returns jsonb language sql immutable set search_path = pg_catalog as $$
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb)
  from jsonb_each(p_content)
  where key in ('id', 'version', 'title', 'track', 'secondary_categories',
    'grade_min', 'grade_max', 'level', 'estimated_minutes', 'scenario',
    'deliverable', 'student_steps', 'success_criteria', 'rubric_id');
$$;
revoke all on function public.fsc_work_student_challenge(jsonb) from public, anon, authenticated;

-- Internal projection; callers must authorize and scope workspace ownership first.
create function public.fsc_work_render(p_workspace_id uuid)
returns jsonb language sql volatile security definer set search_path = pg_catalog as $$
  select jsonb_build_object(
    'challenge', coalesce(
      (select s.challenge_snapshot from public.future_skills_submissions s
        where s.workspace_id = w.id and s.student_id = w.student_id
        order by s.submitted_at desc, s.id desc limit 1),
      case when c.status = 'published'
        then public.fsc_work_student_challenge(c.content) ||
          jsonb_build_object('status', c.status, 'rubric_version', c.rubric_version)
        else null end),
    'rubric', jsonb_build_object('id', r.rubric_id, 'version', r.version, 'criteria', r.content->'criteria'),
    'revision', w.revision,
    'draft', case when w.has_draft then jsonb_build_object(
      'artifact', w.draft_artifact, 'revision', w.revision) else null end,
    'attempts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'request_id', s.request_id, 'draft_revision', s.draft_revision,
        'artifact', s.artifact, 'challenge', s.challenge_snapshot,
        'attempt', (select count(*) from public.future_skills_submissions prior
          where prior.workspace_id = s.workspace_id
            and (prior.submitted_at, prior.id) <= (s.submitted_at, s.id)),
        'rubric', s.rubric_snapshot, 'submitted_at', s.submitted_at,
        'status', case when rv.id is null then 'submitted' else 'reviewed' end,
        'feedback', case when rv.id is null then jsonb_build_object(
          'type', 'pending_review', 'formal', false,
          'criteria', coalesce((select jsonb_agg(jsonb_build_object(
            'label', q->>'label', 'score', null, 'status', 'Not Assessed'))
            from jsonb_array_elements(s.rubric_snapshot->'criteria') q), '[]'::jsonb))
          else jsonb_build_object('type', 'human_review', 'formal', true,
            'criteria', rv.criteria, 'feedback', rv.feedback,
            'reviewer_id', rv.reviewer_id, 'reviewed_at', rv.reviewed_at) end)
        order by s.submitted_at, s.id)
      from public.future_skills_submissions s
      left join lateral (select * from public.future_skills_reviews x
        where x.submission_id = s.id order by x.reviewed_at desc, x.id desc limit 1) rv on true
      where s.workspace_id = w.id and s.student_id = w.student_id
    ), '[]'::jsonb)
  )
  from public.future_skills_workspaces w
  join public.future_skills_challenge_versions c on c.challenge_key = w.challenge_key and c.version = w.challenge_version
  join public.future_skills_rubric_versions r on r.rubric_id = w.rubric_id and r.version = w.rubric_version
  where w.id = p_workspace_id;
$$;
revoke all on function public.fsc_work_render(uuid) from public, anon, authenticated;

-- Called under the per-student advisory lock. Versionless requests can use a
-- single existing workspace, or the active version when there is no workspace.
-- Never silently choose among historical workspaces.
create function public.fsc_work_resolve_version(p_student_id uuid, p_challenge_key text, p_version integer)
returns integer language plpgsql security definer set search_path = pg_catalog as $$
declare v_count integer; v_version integer;
begin
  if p_version is not null then
    if p_version < 1 then raise exception using errcode = '22023', message = 'FSC_INVALID'; end if;
    return p_version;
  end if;
  select count(*), min(challenge_version) into v_count, v_version
    from public.future_skills_workspaces
    where student_id = p_student_id and challenge_key = p_challenge_key;
  if v_count > 1 then
    raise exception using errcode = 'P0001', message = 'FSC_CONFLICT specify version';
  end if;
  if v_count = 1 then return v_version; end if;
  select version into v_version from public.future_skills_challenge_editorial
    where challenge_key = p_challenge_key and active;
  if v_version is null then
    raise exception using errcode = 'P0002', message = 'FSC_NOT_FOUND';
  end if;
  return v_version;
end;
$$;
revoke all on function public.fsc_work_resolve_version(uuid, text, integer) from public, anon, authenticated;

create function public.fsc_work_read(p_student_id uuid, p_challenge_key text, p_grade integer, p_version integer)
returns jsonb language plpgsql security definer set search_path = pg_catalog set lock_timeout = '2s' as $$
declare
  w public.future_skills_workspaces%rowtype;
  c public.future_skills_challenge_versions%rowtype;
  v_version integer;
begin
  perform public.fsc_work_authorize(p_student_id, p_grade);
  perform pg_advisory_xact_lock(hashtextextended('fsc-work:' || p_student_id::text, 0));
  v_version := public.fsc_work_resolve_version(p_student_id, p_challenge_key, p_version);
  select * into w from public.future_skills_workspaces
    where student_id = p_student_id and challenge_key = p_challenge_key
      and challenge_version = v_version;
  if w.id is null then
    select * into c from public.future_skills_challenge_versions
      where challenge_key = p_challenge_key and status = 'published'
        and version = v_version and grade_min <= p_grade and grade_max >= p_grade
      for share;
    if not found then
      raise exception using errcode = 'P0002', message = 'FSC_NOT_FOUND';
    end if;
    -- Lock availability after the catalog row to align with path validation.
    perform 1 from public.future_skills_challenge_editorial
      where challenge_key = p_challenge_key and version = v_version and active for share;
    if not found then
      raise exception using errcode = 'P0002', message = 'FSC_NOT_FOUND';
    end if;
    insert into public.future_skills_workspaces
      (student_id, challenge_key, challenge_version, rubric_id, rubric_version)
      values (p_student_id, c.challenge_key, c.version, c.rubric_id, c.rubric_version)
      returning * into w;
  end if;
  return public.fsc_work_render(w.id);
end;
$$;
revoke all on function public.fsc_work_read(uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function public.fsc_work_read(uuid, text, integer, integer) to service_role;

-- Draft saves and submissions serialize per student. No browser-supplied owner
-- is trusted: the calling API binds p_student_id to the validated profile.
create function public.fsc_work_save(p_student_id uuid, p_challenge_key text,
  p_grade integer, p_artifact text, p_revision integer, p_version integer default null)
returns jsonb language plpgsql security definer set search_path = pg_catalog set lock_timeout = '2s' as $$
declare w public.future_skills_workspaces%rowtype; v_version integer;
begin
  if p_artifact is null or char_length(p_artifact) > 20000
     or p_revision is null or p_revision < 0 then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  perform public.fsc_work_authorize(p_student_id, p_grade);
  perform pg_advisory_xact_lock(hashtextextended('fsc-work:' || p_student_id::text, 0));
  v_version := public.fsc_work_resolve_version(p_student_id, p_challenge_key, p_version);
  select * into w from public.future_skills_workspaces
    where student_id = p_student_id and challenge_key = p_challenge_key
      and challenge_version = v_version for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'FSC_NOT_FOUND';
  end if;
  perform 1 from public.future_skills_challenge_versions c
    where c.challenge_key = w.challenge_key and c.version = w.challenge_version
      and c.status = 'published'
    for share;
  if not found then
    raise exception using errcode = '42501', message = 'FSC_DENIED';
  end if;
  if w.revision <> p_revision then
    if w.has_draft and w.revision = p_revision + 1 and w.draft_artifact = p_artifact then
      return jsonb_build_object('artifact', w.draft_artifact, 'revision', w.revision);
    end if;
    raise exception using errcode = 'P0001', message = 'FSC_CONFLICT revision';
  end if;
  update public.future_skills_workspaces set draft_artifact = p_artifact,
    has_draft = true, revision = revision + 1, updated_at = clock_timestamp()
    where id = w.id returning * into w;
  return jsonb_build_object('artifact', w.draft_artifact, 'revision', w.revision);
end;
$$;
revoke all on function public.fsc_work_save(uuid, text, integer, text, integer, integer) from public, anon, authenticated;
grant execute on function public.fsc_work_save(uuid, text, integer, text, integer, integer) to service_role;

create function public.fsc_work_submit(p_student_id uuid, p_challenge_key text,
  p_grade integer, p_revision integer, p_request_id text, p_version integer default null)
returns jsonb language plpgsql security definer set search_path = pg_catalog set lock_timeout = '2s' as $$
declare
  w public.future_skills_workspaces%rowtype;
  s public.future_skills_submissions%rowtype;
  c public.future_skills_challenge_versions%rowtype;
  r public.future_skills_rubric_versions%rowtype;
  v_id uuid; v_now timestamptz; v_challenge jsonb; v_rubric jsonb;
  v_response jsonb; v_attempt integer; v_version integer;
begin
  if p_request_id is null or length(p_request_id) not between 1 and 128
     or p_revision is null or p_revision < 0 then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  perform public.fsc_work_authorize(p_student_id, p_grade);
  perform pg_advisory_xact_lock(hashtextextended('fsc-work:' || p_student_id::text, 0));
  select * into s from public.future_skills_submissions
    where student_id = p_student_id and request_id = p_request_id;
  if found then
    if s.draft_revision <> p_revision or not exists (
      select 1 from public.future_skills_workspaces x
      where x.id = s.workspace_id and x.student_id = p_student_id
        and x.challenge_key = p_challenge_key
        and (p_version is null or x.challenge_version = p_version)) then
      raise exception using errcode = 'P0001', message = 'FSC_CONFLICT request already used';
    end if;
    return s.response_snapshot;
  end if;
  v_version := public.fsc_work_resolve_version(p_student_id, p_challenge_key, p_version);
  select * into w from public.future_skills_workspaces
    where student_id = p_student_id and challenge_key = p_challenge_key
      and challenge_version = v_version for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'FSC_NOT_FOUND';
  end if;
  if not w.has_draft or w.revision <> p_revision then
    raise exception using errcode = 'P0001', message = 'FSC_CONFLICT revision';
  end if;
  if length(btrim(w.draft_artifact)) = 0 then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  select * into c from public.future_skills_challenge_versions
    where challenge_key = w.challenge_key and version = w.challenge_version
      and status = 'published'
    for share;
  if not found then
    raise exception using errcode = '42501', message = 'FSC_DENIED';
  end if;
  select * into strict r from public.future_skills_rubric_versions
    where rubric_id = w.rubric_id and version = w.rubric_version;
  if jsonb_typeof(r.content->'criteria') is distinct from 'array' then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  if jsonb_array_length(r.content->'criteria') <> 4 or exists (
    select 1 from jsonb_array_elements(r.content->'criteria') q
    where jsonb_typeof(q) is distinct from 'object'
      or jsonb_typeof(q->'label') is distinct from 'string'
      or length(btrim(q->>'label')) not between 1 and 200
      or jsonb_typeof(q->'weight') is distinct from 'number'
      or (q->>'weight') !~ '^([1-9]|[1-9][0-9]|100)$'
  ) then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  if (select count(distinct lower(btrim(q->>'label')))
      from jsonb_array_elements(r.content->'criteria') q) <> 4
     or (select sum((q->>'weight')::integer)
         from jsonb_array_elements(r.content->'criteria') q) <> 100 then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  v_id := gen_random_uuid();
  v_now := clock_timestamp();
  v_challenge := public.fsc_work_student_challenge(c.content) ||
    jsonb_build_object('status', 'published', 'rubric_version', c.rubric_version);
  v_rubric := jsonb_build_object('id', r.rubric_id, 'version', r.version, 'criteria', r.content->'criteria');
  select count(*) + 1 into v_attempt from public.future_skills_submissions
    where workspace_id = w.id and student_id = p_student_id;
  v_response := jsonb_build_object(
    'id', v_id, 'artifact', w.draft_artifact, 'challenge', v_challenge,
    'rubric', v_rubric, 'attempt', v_attempt, 'submitted_at', v_now,
    'status', 'submitted', 'workspace_revision', w.revision + 1,
    'feedback', jsonb_build_object('type', 'pending_review', 'formal', false,
      'criteria', coalesce((select jsonb_agg(jsonb_build_object(
        'label', q->>'label', 'score', null, 'status', 'Not Assessed'))
        from jsonb_array_elements(r.content->'criteria') q), '[]'::jsonb)));
  insert into public.future_skills_submissions
    (id, workspace_id, student_id, request_id, draft_revision, artifact,
     challenge_snapshot, rubric_snapshot, response_snapshot, submitted_at)
    values (v_id, w.id, p_student_id, p_request_id, p_revision, w.draft_artifact,
      v_challenge, v_rubric, v_response, v_now);
  update public.future_skills_workspaces set has_draft = false, draft_artifact = '',
    revision = revision + 1, updated_at = clock_timestamp() where id = w.id;
  return v_response;
end;
$$;
revoke all on function public.fsc_work_submit(uuid, text, integer, integer, text, integer) from public, anon, authenticated;
grant execute on function public.fsc_work_submit(uuid, text, integer, integer, text, integer) to service_role;

-- Admin identity is supplied by the authenticated API, not the request body.
-- The database checks the profile role but cannot authenticate a service-role caller.
create function public.fsc_work_review(p_reviewer_id uuid, p_submission_id uuid,
  p_criteria jsonb, p_feedback text)
returns jsonb language plpgsql security definer set search_path = pg_catalog set lock_timeout = '2s' as $$
declare
  s public.future_skills_submissions%rowtype;
  review_id uuid;
  expected jsonb; actual jsonb; output jsonb := '[]'::jsonb;
  n integer; i integer; score integer; evidence text; assessed boolean := false;
  rendered jsonb;
begin
  if not exists (select 1 from public.profiles where id = p_reviewer_id and role::text = 'admin') then
    raise exception using errcode = '42501', message = 'FSC_DENIED';
  end if;
  if jsonb_typeof(p_criteria) is distinct from 'array' or p_feedback is null
     or char_length(p_feedback) > 5000 then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  select * into s from public.future_skills_submissions where id = p_submission_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'FSC_NOT_FOUND';
  end if;
  if exists (select 1 from public.future_skills_reviews where submission_id = s.id) then
    raise exception using errcode = 'P0001', message = 'FSC_CONFLICT already reviewed';
  end if;
  if jsonb_typeof(s.rubric_snapshot->'criteria') is distinct from 'array' then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  n := jsonb_array_length(s.rubric_snapshot->'criteria');
  if n = 0 or jsonb_array_length(p_criteria) <> n then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  for i in 0..n-1 loop
    expected := s.rubric_snapshot->'criteria'->i;
    actual := p_criteria->i;
    if jsonb_typeof(actual) is distinct from 'object'
       or actual->>'label' is distinct from expected->>'label'
       or jsonb_typeof(actual->'evidence') is distinct from 'string'
       or jsonb_typeof(expected->'weight') is distinct from 'number'
       or (expected->>'weight') !~ '^[1-9][0-9]{0,2}$'
       or not (actual ? 'score') then
      raise exception using errcode = '22023', message = 'FSC_INVALID';
    end if;
    evidence := actual->>'evidence';
    if char_length(evidence) > 2000 then
      raise exception using errcode = '22023', message = 'FSC_INVALID';
    end if;
    if actual->'score' = 'null'::jsonb then
      if length(btrim(evidence)) > 0 then
        raise exception using errcode = '22023', message = 'FSC_INVALID';
      end if;
      score := null;
    else
      if jsonb_typeof(actual->'score') is distinct from 'number'
         or (actual->>'score') !~ '^(0|[1-9][0-9]{0,2})$'
         or (actual->>'score')::integer > (expected->>'weight')::integer
         or length(btrim(evidence)) = 0 then
        raise exception using errcode = '22023', message = 'FSC_INVALID';
      end if;
      score := (actual->>'score')::integer;
      assessed := true;
    end if;
    output := output || jsonb_build_array(jsonb_build_object(
      'label', expected->>'label', 'weight', (expected->>'weight')::integer,
      'score', score, 'evidence', evidence,
      'status', case when score is null then 'Not Assessed' else 'Assessed' end));
  end loop;
  if not assessed then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  insert into public.future_skills_reviews(submission_id, reviewer_id, criteria, feedback)
    values (s.id, p_reviewer_id, output, p_feedback) returning id into review_id;
  insert into public.future_skills_review_audit(review_id, submission_id, actor_id)
    values (review_id, s.id, p_reviewer_id);
  rendered := public.fsc_work_render(s.workspace_id);
  return (select item from jsonb_array_elements(rendered->'attempts') item where item->>'id' = s.id::text);
end;
$$;
revoke all on function public.fsc_work_review(uuid, uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.fsc_work_review(uuid, uuid, jsonb, text) to service_role;

-- Student ownership is bound by the API. The service role bypasses RLS.
create function public.fsc_work_passport(p_student_id uuid)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare v_grade integer; v_assessments jsonb; v_path jsonb; v_work jsonb;
begin
  v_grade := public.fsc_assessment_profile_grade(p_student_id);
  perform public.fsc_work_authorize(p_student_id, v_grade);
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', a.id, 'answers', a.answers, 'completed_at', a.completed_at,
    'suggested_path', a.suggested_path) || a.result order by a.completed_at, a.id), '[]'::jsonb)
    into v_assessments from public.future_skills_assessments a
    where a.student_id = p_student_id and a.status = 'completed';
  select a.suggested_path into v_path from public.future_skills_assessments a
    where a.student_id = p_student_id and a.active;
  select coalesce(jsonb_object_agg(w.id::text, public.fsc_work_render(w.id)), '{}'::jsonb)
    into v_work from public.future_skills_workspaces w
    where w.student_id = p_student_id;
  return jsonb_build_object('assessments', v_assessments, 'path', v_path,
    'work', v_work, 'storage', 'supabase');
end;
$$;
revoke all on function public.fsc_work_passport(uuid) from public, anon, authenticated;
grant execute on function public.fsc_work_passport(uuid) to service_role;

-- Caller identity is still established by require_admin in the API; the
-- service-role credential itself must never be exposed to clients.
create function public.fsc_work_review_queue(p_reviewer_id uuid)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare v_items jsonb;
begin
  if not exists (select 1 from public.profiles where id = p_reviewer_id and role::text = 'admin') then
    raise exception using errcode = '42501', message = 'FSC_DENIED';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'student_id', s.student_id,
    'submission', (select item from jsonb_array_elements(public.fsc_work_render(s.workspace_id)->'attempts') item
      where item->>'id' = s.id::text)
  ) order by s.submitted_at, s.id), '[]'::jsonb) into v_items
  from public.future_skills_submissions s
  where not exists (select 1 from public.future_skills_reviews r where r.submission_id = s.id);
  return jsonb_build_object('items', v_items);
end;
$$;
revoke all on function public.fsc_work_review_queue(uuid) from public, anon, authenticated;
grant execute on function public.fsc_work_review_queue(uuid) to service_role;

-- This transaction must never be committed; functions and immutability guards
-- have not yet been designed or verified. ROLLBACK is not a migration rollback.
rollback;
