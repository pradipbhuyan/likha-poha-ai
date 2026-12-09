-- REVIEW ONLY: DO NOT APPLY OR EXECUTE. Not PostgreSQL-verified.
-- Depends on separately installed and reviewed 20261202_future_skills_assessment_REVIEW_ONLY.sql
-- and 20261202_future_skills_pathways_REVIEW_ONLY.sql, including profiles,
-- future_skills_challenge_versions, future_skills_rubric_versions and their protections.
-- Also depends on the rubric editorial schema from the Admin rubric proposal.
-- Those files roll back and do not form an installable migration sequence.
-- Verify schema ownership, profile types, privileges and existing data before any
-- separately approved isolated database test. No publication is implemented.
-- The service role bypasses RLS: p_actor is NOT authentication. The API must
-- authenticate an Admin and bind p_actor to that session before every RPC.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '30s';

alter table public.future_skills_challenge_versions
  add column draft_revision integer not null default 0 check (draft_revision >= 0),
  add column draft_created_by uuid references public.profiles(id),
  add column draft_created_at timestamptz,
  add column draft_updated_by uuid references public.profiles(id),
  add column draft_updated_at timestamptz;

create table public.future_skills_admin_draft_history (
  challenge_key text not null,
  version integer not null,
  revision integer not null check (revision >= 0),
  content jsonb not null check (jsonb_typeof(content) = 'object'),
  actor_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  primary key (challenge_key, version, revision),
  foreign key (challenge_key, version)
    references public.future_skills_challenge_versions(challenge_key, version)
);

create index fsc_admin_draft_list on public.future_skills_challenge_versions(challenge_key, version)
  where status = 'draft';

create function public.fsc_admin_draft_history_immutable()
returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  raise exception 'Admin draft history is immutable';
end;
$$;
revoke all on function public.fsc_admin_draft_history_immutable() from public, anon, authenticated;
create trigger fsc_admin_draft_history_immutable
  before update or delete on public.future_skills_admin_draft_history
  for each row execute function public.fsc_admin_draft_history_immutable();

alter table public.future_skills_admin_draft_history enable row level security;
revoke all on public.future_skills_admin_draft_history from public, anon, authenticated, service_role;

create function public.fsc_admin_draft(
  p_actor uuid, p_action text, p_kind text, p_key text, p_version integer,
  p_revision integer, p_content jsonb
) returns jsonb language plpgsql security definer
set search_path = pg_catalog set lock_timeout = '2s' as $$
declare
  v_row public.future_skills_challenge_versions%rowtype;
  v_content jsonb;
  v_items jsonb;
  v_next integer;
begin
  if not exists (select 1 from public.profiles where id = p_actor and role::text = 'admin') then
    raise exception using errcode = '42501', message = 'FSC_DENIED';
  end if;
  if p_kind is distinct from 'challenge' or p_action not in ('list', 'list_versions', 'get', 'create', 'save', 'history', 'clone') then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  if p_action in ('list', 'list_versions') then
    select coalesce(jsonb_agg(c.content || jsonb_build_object(
                                'revision', c.draft_revision, 'rubric_version', c.rubric_version,
                                'status', case when c.status = 'published' and not exists (
                                  select 1 from public.future_skills_challenge_editorial e
                                  where e.challenge_key = c.challenge_key and e.version = c.version and e.active
                                ) then 'archived' else c.status end)
                              order by c.challenge_key, c.version), '[]'::jsonb)
      into v_items from public.future_skills_challenge_versions c
      where c.status = 'draft' or (p_action = 'list_versions' and c.status = 'published');
    return jsonb_build_object('items', v_items);
  end if;
  if p_key is null or p_key !~ '^[A-Z][A-Z0-9_-]{1,31}$'
     or p_version is null or p_version < 1 then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  if p_action = 'history' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'revision', revision, 'content', content, 'actor_id', actor_id, 'created_at', created_at)
      order by revision), '[]'::jsonb) into v_items
      from public.future_skills_admin_draft_history
      where challenge_key = p_key and version = p_version;
    return jsonb_build_object('items', v_items);
  end if;
  if p_action = 'get' then
    select * into v_row from public.future_skills_challenge_versions
      where challenge_key = p_key and version = p_version and status = 'draft';
    if not found then raise exception using errcode = 'P0002', message = 'FSC_NOT_FOUND'; end if;
    return v_row.content || jsonb_build_object('revision', v_row.draft_revision);
  end if;
  if p_action = 'clone' then
    perform pg_advisory_xact_lock(hashtextextended('fsc-admin:' || p_key, 0));
    select * into v_row from public.future_skills_challenge_versions
      where challenge_key = p_key and version = p_version and status = 'published';
    if not found then raise exception using errcode = 'P0002', message = 'FSC_NOT_FOUND'; end if;
    if exists (select 1 from public.future_skills_challenge_versions
               where challenge_key = p_key and status = 'draft') then
      raise exception using errcode = 'P0001', message = 'FSC_CONFLICT draft exists';
    end if;
    select max(version) + 1 into v_next from public.future_skills_challenge_versions
      where challenge_key = p_key;
    v_content := v_row.content || jsonb_build_object(
      'version', v_next, 'revision', 0, 'status', 'draft', 'rubric_version', v_row.rubric_version);
    insert into public.future_skills_challenge_versions
      (challenge_key, version, status, grade_min, grade_max, rubric_id, rubric_version, content,
       draft_revision, draft_created_by, draft_created_at, draft_updated_by, draft_updated_at)
    values (p_key, v_next, 'draft', v_row.grade_min, v_row.grade_max, v_row.rubric_id,
      v_row.rubric_version, v_content, 0, p_actor, now(), p_actor, now());
    insert into public.future_skills_admin_draft_history
      (challenge_key, version, revision, content, actor_id)
      values (p_key, v_next, 0, v_content, p_actor);
    return v_content;
  end if;
  -- Full editorial/content validation is performed by the trusted API. These
  -- checks protect identities, draft status and relational column consistency.
  if jsonb_typeof(p_content) is distinct from 'object'
     or p_revision is null or p_revision < 0
     or p_content->>'id' is distinct from p_key
     or p_content->>'version' is distinct from p_version::text
     or p_content->>'revision' is distinct from p_revision::text
     or p_content->>'status' is distinct from 'draft'
     or p_content->>'rubric_id' is distinct from p_content->>'track'
     or coalesce(p_content->>'rubric_version', '') !~ '^[1-9][0-9]{0,8}$'
     or coalesce(p_content->>'grade_min', '') !~ '^(5|6|7|8|9|10|11|12)$'
     or coalesce(p_content->>'grade_max', '') !~ '^(5|6|7|8|9|10|11|12)$' then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  if (p_content->>'grade_min')::integer > (p_content->>'grade_max')::integer then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  -- Use the same ordering as challenge publication: challenge lock, draft row,
  -- then rubric lock. All writers must follow this convention.
  perform pg_advisory_xact_lock(hashtextextended('fsc-admin:' || p_key, 0));
  if p_action = 'save' then
    select * into v_row from public.future_skills_challenge_versions
      where challenge_key = p_key and version = p_version for update;
    if not found then raise exception using errcode = 'P0002', message = 'FSC_NOT_FOUND'; end if;
    if v_row.status <> 'draft' or v_row.draft_revision <> p_revision then
      raise exception using errcode = 'P0001', message = 'FSC_CONFLICT draft changed';
    end if;
  end if;
  -- The rubric editorial proposal must be installed before this RPC is used.
  -- Coordinate with rubric publication so a retired version cannot be selected.
  perform pg_advisory_xact_lock(hashtextextended('fsc-rubric:' || (p_content->>'rubric_id'), 0));
  if not exists (
    select 1 from public.future_skills_rubric_versions r
    where r.rubric_id = p_content->>'rubric_id'
      and r.version = (p_content->>'rubric_version')::integer
      and (r.editorial_status = 'reference' or (
        r.editorial_status = 'published' and exists (
          select 1 from public.future_skills_rubric_editorial e
          where e.rubric_id = r.rubric_id and e.version = r.version and e.active
        )
      ))
  ) then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  if p_action = 'create' then
    if p_version <> 1 or p_revision <> 0 then
      raise exception using errcode = '22023', message = 'FSC_INVALID';
    end if;
    -- Serialize key allocation, including collisions with published versions.
    perform pg_advisory_xact_lock(hashtextextended('fsc-admin:' || p_key, 0));
    if exists (select 1 from public.future_skills_challenge_versions where challenge_key = p_key) then
      raise exception using errcode = 'P0001', message = 'FSC_CONFLICT challenge exists';
    end if;
    insert into public.future_skills_challenge_versions
      (challenge_key, version, status, grade_min, grade_max, rubric_id, rubric_version, content,
       draft_revision, draft_created_by, draft_created_at, draft_updated_by, draft_updated_at)
    values (p_key, p_version, 'draft', (p_content->>'grade_min')::integer,
      (p_content->>'grade_max')::integer, p_content->>'rubric_id',
      (p_content->>'rubric_version')::integer, p_content, 0, p_actor, now(), p_actor, now());
    v_content := p_content;
  else
    v_content := jsonb_set(p_content, '{revision}', to_jsonb(p_revision + 1));
    update public.future_skills_challenge_versions set
      content = v_content, draft_revision = p_revision + 1,
      grade_min = (p_content->>'grade_min')::integer,
      grade_max = (p_content->>'grade_max')::integer,
      rubric_id = p_content->>'rubric_id',
      rubric_version = (p_content->>'rubric_version')::integer,
      draft_updated_by = p_actor, draft_updated_at = now()
      where challenge_key = p_key and version = p_version and status = 'draft';
  end if;
  insert into public.future_skills_admin_draft_history
    (challenge_key, version, revision, content, actor_id)
    values (p_key, p_version, (v_content->>'revision')::integer, v_content, p_actor);
  return v_content;
end;
$$;
revoke all on function public.fsc_admin_draft(uuid, text, text, text, integer, integer, jsonb)
  from public, anon, authenticated;
grant execute on function public.fsc_admin_draft(uuid, text, text, text, integer, integer, jsonb)
  to service_role;

-- Transaction rollback is not a rollback plan for an applied migration.
rollback;
