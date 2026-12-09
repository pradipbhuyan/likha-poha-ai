-- REVIEW ONLY. DO NOT EXECUTE. Not PostgreSQL-verified.
-- Depends on separately installed assessment, pathway, work, challenge draft,
-- and rubric draft proposals. Their rollbacks do not form a migration sequence.
-- Service role bypasses RLS. API authentication and binding p_actor to the
-- authenticated admin is essential; a UUID parameter is not authentication.
-- Replacement depends on the separate editorial and per-version workspace
-- proposals; their combined contract has not been database tested.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '30s';

create table public.future_skills_publication_audit (
  kind text not null check (kind in ('rubric','challenge')),
  content_key text not null,
  version integer not null check (version > 0),
  draft_revision integer not null check (draft_revision >= 0),
  actor_id uuid not null references public.profiles(id),
  published_at timestamptz not null default now(),
  primary key (kind, content_key, version)
);
alter table public.future_skills_publication_audit enable row level security;
revoke all on public.future_skills_publication_audit from public, anon, authenticated, service_role;

create function public.fsc_publication_audit_immutable()
returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  raise exception 'Publication audit is immutable';
end;
$$;
revoke all on function public.fsc_publication_audit_immutable() from public, anon, authenticated;
create trigger fsc_publication_audit_immutable before update or delete
  on public.future_skills_publication_audit for each row
  execute function public.fsc_publication_audit_immutable();

create table public.future_skills_lifecycle_audit (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('challenge', 'rubric')),
  content_key text not null,
  version integer not null check (version > 0),
  action text not null check (action = 'retire'),
  actor_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);
alter table public.future_skills_lifecycle_audit enable row level security;
revoke all on public.future_skills_lifecycle_audit from public, anon, authenticated, service_role;
create trigger fsc_lifecycle_audit_immutable before update or delete
  on public.future_skills_lifecycle_audit for each row
  execute function public.fsc_publication_audit_immutable();

create function public.fsc_publish_rubric(
  p_actor uuid, p_key text, p_version integer, p_revision integer, p_criteria jsonb,
  p_expected_active integer default null
) returns jsonb language plpgsql security definer
set search_path = pg_catalog set lock_timeout = '2s' as $$
declare
  d public.future_skills_rubric_drafts%rowtype;
  item jsonb; labels text[] := array[]::text[]; total integer := 0; weight integer; label text;
  active_version integer;
begin
  if not exists (select 1 from public.profiles where id = p_actor and role::text = 'admin') then
    raise exception using errcode = '42501', message = 'FSC_DENIED';
  end if;
  if p_key is null or p_key not in ('tech_ai','creativity','communication','enterprise','analysis','collaboration')
     or p_version is null or p_version < 1 or p_revision is null or p_revision < 0 then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('fsc-rubric:' || p_key, 0));
  select * into d from public.future_skills_rubric_drafts
    where rubric_id = p_key and version = p_version for update;
  if not found then raise exception using errcode = 'P0002', message = 'FSC_NOT_FOUND'; end if;
  if d.published_at is not null or d.revision <> p_revision or d.criteria is distinct from p_criteria then
    raise exception using errcode = 'P0001', message = 'FSC_CONFLICT rubric changed or published';
  end if;
  if exists (select 1 from public.future_skills_rubric_versions
             where rubric_id = p_key and version = p_version) then
    raise exception using errcode = 'P0001', message = 'FSC_CONFLICT version exists';
  end if;
  if exists (select 1 from public.future_skills_rubric_versions
             where rubric_id = p_key and editorial_status = 'published'
               and content->'criteria' = d.criteria) then
    raise exception using errcode = 'P0001', message = 'FSC_CONFLICT identical rubric already published';
  end if;
  if jsonb_typeof(d.criteria) is distinct from 'array' or jsonb_array_length(d.criteria) <> 4 then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  for item in select value from jsonb_array_elements(d.criteria) loop
    if jsonb_typeof(item) is distinct from 'object'
       or jsonb_typeof(item->'label') is distinct from 'string'
       or jsonb_typeof(item->'weight') is distinct from 'number'
       or coalesce(item->>'weight','') !~ '^[1-9][0-9]{0,2}$' then
      raise exception using errcode = '22023', message = 'FSC_INVALID';
    end if;
    label := btrim(item->>'label'); weight := (item->>'weight')::integer;
    if length(label) < 1 or length(label) > 200 or weight > 100 or lower(label) = any(labels) then
      raise exception using errcode = '22023', message = 'FSC_INVALID';
    end if;
    labels := array_append(labels, lower(label)); total := total + weight;
  end loop;
  if total <> 100 then raise exception using errcode = '22023', message = 'FSC_INVALID'; end if;
  select version into active_version from public.future_skills_rubric_editorial
    where rubric_id = p_key and active for update;
  if active_version is distinct from p_expected_active
     or (active_version is not null and p_version <= active_version) then
    raise exception using errcode = 'P0001', message = 'FSC_CONFLICT active rubric changed';
  end if;
  insert into public.future_skills_rubric_versions(rubric_id, version, content, editorial_status)
    values (p_key, p_version, jsonb_build_object('id', p_key, 'criteria', d.criteria), 'published');
  update public.future_skills_rubric_editorial set active = false, retired_at = clock_timestamp()
    where rubric_id = p_key and active;
  if active_version is not null then
    insert into public.future_skills_lifecycle_audit(kind, content_key, version, action, actor_id)
      values ('rubric', p_key, active_version, 'retire', p_actor);
  end if;
  insert into public.future_skills_rubric_editorial(rubric_id, version, active)
    values (p_key, p_version, true);
  update public.future_skills_rubric_drafts set published_at = now()
    where rubric_id = p_key and version = p_version;
  insert into public.future_skills_publication_audit(kind, content_key, version, draft_revision, actor_id)
    values ('rubric', p_key, p_version, p_revision, p_actor);
  return jsonb_build_object('id', p_key, 'version', p_version, 'revision', p_revision,
                            'status', 'published', 'criteria', d.criteria);
end;
$$;

create function public.fsc_publish_challenge(
  p_actor uuid, p_key text, p_version integer, p_revision integer, p_content jsonb,
  p_expected_active integer default null
) returns jsonb language plpgsql security definer
set search_path = pg_catalog set lock_timeout = '2s' as $$
declare
  d public.future_skills_challenge_versions%rowtype;
  result jsonb; active_version integer;
begin
  if not exists (select 1 from public.profiles where id = p_actor and role::text = 'admin') then
    raise exception using errcode = '42501', message = 'FSC_DENIED';
  end if;
  if p_key is null or p_key !~ '^[A-Z][A-Z0-9_-]{1,31}$'
     or p_version is null or p_version < 1 or p_revision is null or p_revision < 0
     or jsonb_typeof(p_content) is distinct from 'object' then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  -- Serialize all publications for this key, including competing versions.
  perform pg_advisory_xact_lock(hashtextextended('fsc-admin:' || p_key, 0));
  -- Acquire the catalog write lock before editorial locks: assessment path
  -- validation holds SHARE on catalog then editorial for its transaction.
  lock table public.future_skills_challenge_versions in row exclusive mode;
  select * into d from public.future_skills_challenge_versions
    where challenge_key = p_key and version = p_version for update;
  if not found then raise exception using errcode = 'P0002', message = 'FSC_NOT_FOUND'; end if;
  if d.status <> 'draft' or d.draft_revision <> p_revision
     or d.content is distinct from p_content then
    raise exception using errcode = 'P0001', message = 'FSC_CONFLICT challenge changed or published';
  end if;
  -- Serialize against rubric replacement before checking selection eligibility.
  perform pg_advisory_xact_lock(hashtextextended('fsc-rubric:' || d.rubric_id, 0));
  if d.content->>'id' is distinct from p_key
     or d.content->>'version' is distinct from p_version::text
     or d.content->>'revision' is distinct from p_revision::text
     or d.content->>'status' is distinct from 'draft'
     or d.content->>'track' is distinct from d.rubric_id
     or d.content->>'rubric_id' is distinct from d.rubric_id
     or d.content->>'rubric_version' is distinct from d.rubric_version::text
     or d.content->>'grade_min' is distinct from d.grade_min::text
     or d.content->>'grade_max' is distinct from d.grade_max::text
     or not exists (select 1 from public.future_skills_rubric_versions r
       join public.future_skills_rubric_editorial e
         on e.rubric_id = r.rubric_id and e.version = r.version and e.active
       where r.rubric_id = d.rubric_id and r.version = d.rubric_version and r.editorial_status = 'published') then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  select version into active_version from public.future_skills_challenge_editorial
    where challenge_key = p_key and active for update;
  if active_version is distinct from p_expected_active then
    raise exception using errcode = 'P0001', message = 'FSC_CONFLICT active version changed';
  end if;
  if active_version is not null and p_version <= active_version then
    raise exception using errcode = 'P0001', message = 'FSC_CONFLICT replacement version';
  end if;
  -- Full challenge authoring validation is performed by the trusted API.
  result := jsonb_set(d.content, '{status}', '"published"'::jsonb);
  update public.future_skills_challenge_versions set status = 'published', content = result
    where challenge_key = p_key and version = p_version;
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
  return result;
end;
$$;
create function public.fsc_retire_challenge(p_actor uuid, p_key text, p_version integer)
returns jsonb language plpgsql security definer
set search_path = pg_catalog set lock_timeout = '2s' as $$
declare result jsonb;
begin
  if not exists (select 1 from public.profiles where id = p_actor and role::text = 'admin') then
    raise exception using errcode = '42501', message = 'FSC_DENIED';
  end if;
  if p_key is null or p_key !~ '^[A-Z][A-Z0-9_-]{1,31}$'
     or p_version is null or p_version < 1 then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('fsc-admin:' || p_key, 0));
  select content || jsonb_build_object(
    'status', 'archived', 'revision', draft_revision, 'rubric_version', rubric_version
  ) into result from public.future_skills_challenge_versions
    where challenge_key = p_key and version = p_version and status = 'published' for share;
  if not found then raise exception using errcode = 'P0002', message = 'FSC_NOT_FOUND'; end if;
  update public.future_skills_challenge_editorial set active = false, retired_at = clock_timestamp()
    where challenge_key = p_key and version = p_version and active;
  if not found then
    raise exception using errcode = 'P0001', message = 'FSC_CONFLICT version is not active';
  end if;
  insert into public.future_skills_lifecycle_audit(kind, content_key, version, action, actor_id)
    values ('challenge', p_key, p_version, 'retire', p_actor);
  return result;
end;
$$;

revoke all on function public.fsc_retire_challenge(uuid,text,integer) from public, anon, authenticated;
grant execute on function public.fsc_retire_challenge(uuid,text,integer) to service_role;
revoke all on function public.fsc_publish_rubric(uuid,text,integer,integer,jsonb,integer) from public, anon, authenticated;
revoke all on function public.fsc_publish_challenge(uuid,text,integer,integer,jsonb,integer) from public, anon, authenticated;
grant execute on function public.fsc_publish_rubric(uuid,text,integer,integer,jsonb,integer) to service_role;
grant execute on function public.fsc_publish_challenge(uuid,text,integer,integer,jsonb,integer) to service_role;

-- Requires review of concurrent writes by any other privileged actor, function
-- ownership, grants, Unicode validation parity and workspace lifecycle.
rollback;
