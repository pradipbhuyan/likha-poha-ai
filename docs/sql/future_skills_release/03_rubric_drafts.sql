-- Stage 03: rubric editorial state, draft authoring and history.
-- RELEASE CANDIDATE: execute only after the runbook gates and explicit target approval.
-- This stage is atomic and commits on success; psql ON_ERROR_STOP is mandatory.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '30s';

-- Existing immutable rows are not necessarily approved for publication.
alter table public.future_skills_rubric_versions
  add column editorial_status text not null default 'reference'
    check (editorial_status in ('reference', 'published'));

-- Mutable selection state is separate from immutable rubric snapshots.
create table public.future_skills_rubric_editorial (
  rubric_id text not null,
  version integer not null,
  active boolean not null default false,
  retired_at timestamptz,
  primary key (rubric_id, version),
  foreign key (rubric_id, version) references public.future_skills_rubric_versions(rubric_id, version),
  check ((active and retired_at is null) or not active)
);
create unique index fsc_one_active_rubric on public.future_skills_rubric_editorial(rubric_id)
  where active;
alter table public.future_skills_rubric_editorial enable row level security;
revoke all on public.future_skills_rubric_editorial from public, anon, authenticated, service_role;

create table public.future_skills_rubric_drafts (
  rubric_id text not null check (rubric_id in ('tech_ai','creativity','communication','enterprise','analysis','collaboration')),
  version integer not null check (version > 0),
  revision integer not null default 0 check (revision >= 0),
  criteria jsonb not null check (jsonb_typeof(criteria) = 'array'),
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_by uuid not null references public.profiles(id),
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  primary key (rubric_id, version)
);
create unique index fsc_one_rubric_draft on public.future_skills_rubric_drafts(rubric_id)
  where published_at is null;

create table public.future_skills_rubric_draft_history (
  rubric_id text not null,
  version integer not null,
  revision integer not null check (revision >= 0),
  content jsonb not null check (jsonb_typeof(content) = 'object'),
  actor_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  primary key (rubric_id, version, revision),
  foreign key (rubric_id, version)
    references public.future_skills_rubric_drafts(rubric_id, version)
);
alter table public.future_skills_rubric_drafts enable row level security;
alter table public.future_skills_rubric_draft_history enable row level security;
revoke all on public.future_skills_rubric_drafts from public, anon, authenticated, service_role;
revoke all on public.future_skills_rubric_draft_history from public, anon, authenticated, service_role;

create function public.fsc_rubric_history_immutable()
returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  raise exception 'Rubric draft history is immutable';
end;
$$;
revoke all on function public.fsc_rubric_history_immutable() from public, anon, authenticated;
create trigger fsc_rubric_history_immutable before update or delete
  on public.future_skills_rubric_draft_history for each row
  execute function public.fsc_rubric_history_immutable();

create function public.fsc_challenge_rubric_binding()
returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  if new.status = 'draft' and exists (
    select 1 from public.future_skills_rubric_drafts d
    where d.rubric_id = new.rubric_id and d.version = new.rubric_version
      and d.published_at is null
  ) then
    return new;
  end if;
  if exists (
    select 1 from public.future_skills_rubric_versions v
    where v.rubric_id = new.rubric_id and v.version = new.rubric_version
      and (new.status = 'draft' or v.editorial_status = 'published')
  ) then
    return new;
  end if;
  raise exception using errcode = '23503',
    message = 'FSC_INVALID challenge rubric binding';
end;
$$;
revoke all on function public.fsc_challenge_rubric_binding() from public, anon, authenticated;
create constraint trigger fsc_challenge_rubric_binding
  after insert or update of status, rubric_id, rubric_version
  on public.future_skills_challenge_versions
  deferrable initially immediate for each row
  execute function public.fsc_challenge_rubric_binding();

create function public.fsc_admin_rubric(
  p_actor uuid, p_action text, p_key text, p_version integer,
  p_revision integer, p_criteria jsonb
) returns jsonb language plpgsql security definer
set search_path = pg_catalog set lock_timeout = '2s' as $$
declare
  d public.future_skills_rubric_drafts%rowtype;
  item jsonb; labels text[] := array[]::text[]; total integer := 0;
  label text; weight integer; result jsonb; items jsonb; next_version integer;
begin
  if not exists (select 1 from public.profiles where id = p_actor and role::text = 'admin') then
    raise exception using errcode = '42501', message = 'FSC_DENIED';
  end if;
  if p_action is null or p_action not in ('list','get','create','save','history','clone') then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  if p_action = 'list' then
    select coalesce(jsonb_agg(x.item order by x.rubric_id, x.version), '[]'::jsonb)
      into items from (
        select v.rubric_id, v.version, jsonb_build_object('id', v.rubric_id, 'version', v.version,
          'revision', coalesce((select prior_draft.revision from public.future_skills_rubric_drafts prior_draft
            where prior_draft.rubric_id = v.rubric_id and prior_draft.version = v.version
              and prior_draft.published_at is not null), 0),
          'status', case when v.editorial_status = 'published' and not exists (
            select 1 from public.future_skills_rubric_editorial e
            where e.rubric_id = v.rubric_id and e.version = v.version and e.active
          ) then 'archived' else v.editorial_status end, 'criteria', v.content->'criteria') as item
          from public.future_skills_rubric_versions v
        union all
        select rubric_id, version, jsonb_build_object('id', rubric_id, 'version', version,
          'revision', revision, 'status', 'draft', 'criteria', criteria)
          from public.future_skills_rubric_drafts where published_at is null
      ) x;
    return jsonb_build_object('items', items);
  end if;
  if p_key is null or p_key not in ('tech_ai','creativity','communication','enterprise','analysis','collaboration') then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  if p_action in ('get','save','history','clone') and (p_version is null or p_version < 1) then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  if p_action = 'get' then
    select jsonb_build_object('id', rubric_id, 'version', version, 'revision', revision,
      'status', 'draft', 'criteria', criteria) into result
      from public.future_skills_rubric_drafts where rubric_id = p_key and version = p_version
        and published_at is null;
    if not found then
      select jsonb_build_object('id', v.rubric_id, 'version', v.version,
        'revision', coalesce((select prior_draft.revision from public.future_skills_rubric_drafts prior_draft
          where prior_draft.rubric_id = v.rubric_id and prior_draft.version = v.version
            and prior_draft.published_at is not null), 0),
        'status', case when v.editorial_status = 'published' and not exists (
          select 1 from public.future_skills_rubric_editorial e
          where e.rubric_id = v.rubric_id and e.version = v.version and e.active
        ) then 'archived' else v.editorial_status end, 'criteria', v.content->'criteria') into result
        from public.future_skills_rubric_versions v where v.rubric_id = p_key and v.version = p_version;
    end if;
    if result is null then raise exception using errcode = 'P0002', message = 'FSC_NOT_FOUND'; end if;
    return result;
  end if;
  if p_action = 'history' then
    if not exists (select 1 from public.future_skills_rubric_drafts where rubric_id = p_key and version = p_version) then
      raise exception using errcode = 'P0002', message = 'FSC_NOT_FOUND';
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('content', content, 'actor_id', actor_id,
      'created_at', created_at) order by revision), '[]'::jsonb) into items
      from public.future_skills_rubric_draft_history where rubric_id = p_key and version = p_version;
    return jsonb_build_object('items', items);
  end if;
  if p_action = 'clone' then
    perform pg_advisory_xact_lock(hashtextextended('fsc-rubric:' || p_key, 0));
    select content->'criteria' into p_criteria from public.future_skills_rubric_versions
      where rubric_id = p_key and version = p_version and editorial_status = 'published';
    if not found then raise exception using errcode = 'P0002', message = 'FSC_NOT_FOUND'; end if;
    if exists (select 1 from public.future_skills_rubric_drafts
               where rubric_id = p_key and published_at is null) then
      raise exception using errcode = 'P0001', message = 'FSC_CONFLICT draft exists';
    end if;
    select greatest(
      coalesce((select max(version) from public.future_skills_rubric_versions where rubric_id = p_key), 0),
      coalesce((select max(version) from public.future_skills_rubric_drafts where rubric_id = p_key), 0)
    ) + 1 into next_version;
    insert into public.future_skills_rubric_drafts
      (rubric_id, version, criteria, created_by, updated_by)
      values (p_key, next_version, p_criteria, p_actor, p_actor) returning * into d;
    result := jsonb_build_object('id', d.rubric_id, 'version', d.version,
      'revision', d.revision, 'status', 'draft', 'criteria', d.criteria);
    insert into public.future_skills_rubric_draft_history (rubric_id, version, revision, content, actor_id)
      values (d.rubric_id, d.version, d.revision, result, p_actor);
    return result;
  end if;
  if jsonb_typeof(p_criteria) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  if jsonb_array_length(p_criteria) <> 4 then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  for item in select value from jsonb_array_elements(p_criteria) loop
    if jsonb_typeof(item) is distinct from 'object' or
       (select count(*) from jsonb_object_keys(item)) <> 2 or
       jsonb_typeof(item->'label') is distinct from 'string' or
       jsonb_typeof(item->'weight') is distinct from 'number' or
       coalesce(item->>'weight','') !~ '^(0|[1-9][0-9]{0,2})$' then
      raise exception using errcode = '22023', message = 'FSC_INVALID';
    end if;
    label := btrim(item->>'label');
    weight := (item->>'weight')::integer;
    if length(label) < 1 or length(item->>'label') > 200 or weight > 100 or lower(label) = any(labels) then
      raise exception using errcode = '22023', message = 'FSC_INVALID';
    end if;
    labels := array_append(labels, lower(label)); total := total + weight;
  end loop;
  if total <> 100 then raise exception using errcode = '22023', message = 'FSC_INVALID'; end if;
  if p_action = 'create' then
    if p_revision is distinct from 0 or p_version is not null then
      raise exception using errcode = '22023', message = 'FSC_INVALID';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('fsc-rubric:' || p_key, 0));
    if not exists (select 1 from public.future_skills_rubric_versions where rubric_id = p_key) then
      raise exception using errcode = 'P0002', message = 'FSC_NOT_FOUND';
    end if;
    if exists (select 1 from public.future_skills_rubric_drafts where rubric_id = p_key and published_at is null) then
      raise exception using errcode = 'P0001', message = 'FSC_CONFLICT draft exists';
    end if;
    select max(version) + 1 into next_version from public.future_skills_rubric_versions where rubric_id = p_key;
    insert into public.future_skills_rubric_drafts
      (rubric_id, version, criteria, created_by, updated_by)
      values (p_key, next_version, p_criteria, p_actor, p_actor) returning * into d;
  else
    if p_revision is null or p_revision < 0 then
      raise exception using errcode = '22023', message = 'FSC_INVALID';
    end if;
    select * into d from public.future_skills_rubric_drafts
      where rubric_id = p_key and version = p_version and published_at is null for update;
    if not found then
      if exists (select 1 from public.future_skills_rubric_versions where rubric_id = p_key and version = p_version) then
        raise exception using errcode = 'P0001', message = 'FSC_CONFLICT immutable version';
      end if;
      raise exception using errcode = 'P0002', message = 'FSC_NOT_FOUND';
    end if;
    if d.revision <> p_revision then
      raise exception using errcode = 'P0001', message = 'FSC_CONFLICT draft changed';
    end if;
    update public.future_skills_rubric_drafts set criteria = p_criteria,
      revision = revision + 1, updated_by = p_actor, updated_at = now()
      where rubric_id = p_key and version = p_version returning * into d;
  end if;
  result := jsonb_build_object('id', d.rubric_id, 'version', d.version,
    'revision', d.revision, 'status', 'draft', 'criteria', d.criteria);
  insert into public.future_skills_rubric_draft_history (rubric_id, version, revision, content, actor_id)
    values (d.rubric_id, d.version, d.revision, result, p_actor);
  return result;
end;
$$;
revoke all on function public.fsc_admin_rubric(uuid,text,text,integer,integer,jsonb) from public, anon, authenticated;
grant execute on function public.fsc_admin_rubric(uuid,text,text,integer,integer,jsonb) to service_role;

-- lower/btrim and Python casefold/strip may differ for Unicode: review before integration.
-- Stage 06 performs publication-time non-zero weight validation.
commit;
