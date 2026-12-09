-- Stage 06a: append-only provenance for an explicit draft-only manifest seed.
-- Run after 06_publication_lifecycle.sql and before 07_seed_drafts.psql.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '30s';

create table public.future_skills_content_seed_audit (
  manifest_sha256 text primary key check (manifest_sha256 ~ '^[0-9a-f]{64}$'),
  challenge_package_version text not null check (length(btrim(challenge_package_version)) > 0),
  rubric_package_version text not null check (length(btrim(rubric_package_version)) > 0),
  challenge_count integer not null check (challenge_count = 24),
  rubric_count integer not null check (rubric_count = 6),
  manifest jsonb not null check (jsonb_typeof(manifest) = 'object'),
  actor_id uuid not null references public.profiles(id),
  seeded_at timestamptz not null default now()
);
alter table public.future_skills_content_seed_audit enable row level security;
revoke all on public.future_skills_content_seed_audit from public, anon, authenticated, service_role;

create trigger fsc_content_seed_audit_immutable
  before update or delete on public.future_skills_content_seed_audit
  for each row execute function public.fsc_publication_audit_immutable();

-- DO NOT EXECUTE: proposed import RPC, not verified against PostgreSQL.
-- Only the authenticated backend may hold the service credential. Full content
-- validation and digest calculation occur in the backend before this RPC.
create function public.fsc_import_content_drafts(
  p_actor uuid, p_manifest_digest text, p_manifest jsonb
) returns jsonb language plpgsql security definer
set search_path = pg_catalog set lock_timeout = '2s' as $$
declare
  item jsonb;
  previous jsonb;
  challenge jsonb;
begin
  if not exists (select 1 from public.profiles where id = p_actor and role::text = 'admin') then
    raise exception using errcode = '42501', message = 'FSC_DENIED';
  end if;
  if p_manifest_digest is null or p_manifest_digest !~ '^[0-9a-f]{64}$'
     or jsonb_typeof(p_manifest) is distinct from 'object'
     or p_manifest->>'sha256' is distinct from p_manifest_digest
     or nullif(btrim(p_manifest->>'challenge_package_version'), '') is null
     or nullif(btrim(p_manifest->>'rubric_package_version'), '') is null
     or jsonb_typeof(p_manifest->'rubrics') is distinct from 'array'
     or jsonb_typeof(p_manifest->'challenges') is distinct from 'array' then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  if jsonb_array_length(p_manifest->'rubrics') <> 6
     or jsonb_array_length(p_manifest->'challenges') <> 24 then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;

  -- Block competing authoring/publication writers for the entire transaction.
  -- Timeout or deadlock aborts the transaction; callers must not fall back.
  lock table public.future_skills_challenge_versions,
    public.future_skills_rubric_drafts, public.future_skills_rubric_versions
    in share row exclusive mode;
  perform pg_advisory_xact_lock(hashtextextended('fsc-content-import', 0));
  select manifest into previous from public.future_skills_content_seed_audit
    where manifest_sha256 = p_manifest_digest;
  if found then
    if previous is distinct from p_manifest then
      raise exception using errcode = 'P0001', message = 'FSC_CONFLICT digest';
    end if;
    return jsonb_build_object('digest', p_manifest_digest, 'outcome', 'already_imported',
      'challenge_count', 24, 'rubric_count', 6);
  end if;

  if (select count(distinct x->>'id') from jsonb_array_elements(p_manifest->'rubrics') x) <> 6
     or (select count(distinct x->>'id') from jsonb_array_elements(p_manifest->'challenges') x) <> 24 then
    raise exception using errcode = '22023', message = 'FSC_INVALID';
  end if;
  for item in select value from jsonb_array_elements(p_manifest->'rubrics') loop
    if jsonb_typeof(item) is distinct from 'object'
       or coalesce(item->>'id', '') not in
          ('tech_ai','creativity','communication','enterprise','analysis','collaboration')
       or item->>'version' is distinct from '1'
       or item->>'revision' is distinct from '0'
       or item->>'status' is distinct from 'draft'
       or jsonb_typeof(item->'criteria') is distinct from 'array' then
      raise exception using errcode = '22023', message = 'FSC_INVALID';
    end if;
    if jsonb_array_length(item->'criteria') <> 4
       or exists (select 1 from jsonb_array_elements(item->'criteria') c
         where jsonb_typeof(c) is distinct from 'object'
           or jsonb_typeof(c->'label') is distinct from 'string'
           or length(btrim(c->>'label')) not between 1 and 200
           or jsonb_typeof(c->'weight') is distinct from 'number'
           or coalesce(c->>'weight', '') !~ '^(0|[1-9][0-9]{0,2})$'
           or (c->>'weight')::integer > 100)
       or (select count(distinct lower(btrim(c->>'label')))
           from jsonb_array_elements(item->'criteria') c) <> 4
       or (select sum((c->>'weight')::integer)
           from jsonb_array_elements(item->'criteria') c) <> 100 then
      raise exception using errcode = '22023', message = 'FSC_INVALID';
    end if;
    if exists (select 1 from public.future_skills_rubric_versions where rubric_id = item->>'id')
       or exists (select 1 from public.future_skills_rubric_drafts where rubric_id = item->>'id') then
      raise exception using errcode = 'P0001', message = 'FSC_CONFLICT rubric exists';
    end if;
    insert into public.future_skills_rubric_drafts
      (rubric_id, version, revision, criteria, created_by, updated_by)
      values (item->>'id', 1, 0, item->'criteria', p_actor, p_actor);
    insert into public.future_skills_rubric_draft_history
      (rubric_id, version, revision, content, actor_id)
      values (item->>'id', 1, 0, item, p_actor);
  end loop;

  for item in select value from jsonb_array_elements(p_manifest->'challenges') loop
    if jsonb_typeof(item) is distinct from 'object'
       or item->>'version' is distinct from '1'
       or item->>'status' is distinct from 'draft'
       or item ? 'revision'
       or item->>'rubric_version' is distinct from '1'
       or item->>'track' is distinct from item->>'rubric_id'
       or not exists (select 1 from public.future_skills_rubric_drafts d
         where d.rubric_id = item->>'rubric_id' and d.version = 1 and d.published_at is null) then
      raise exception using errcode = '22023', message = 'FSC_INVALID';
    end if;
    if exists (select 1 from public.future_skills_challenge_versions
               where challenge_key = item->>'id') then
      raise exception using errcode = 'P0001', message = 'FSC_CONFLICT challenge exists';
    end if;
    challenge := item || jsonb_build_object('revision', 0);
    perform public.fsc_admin_draft(p_actor, 'create', 'challenge', item->>'id', 1, 0, challenge);
  end loop;

  insert into public.future_skills_content_seed_audit
    (manifest_sha256, challenge_package_version, rubric_package_version,
     challenge_count, rubric_count, manifest, actor_id)
    values (p_manifest_digest, p_manifest->>'challenge_package_version',
      p_manifest->>'rubric_package_version', 24, 6, p_manifest, p_actor);
  return jsonb_build_object('digest', p_manifest_digest, 'outcome', 'imported',
    'challenge_count', 24, 'rubric_count', 6);
end;
$$;
revoke all on function public.fsc_import_content_drafts(uuid,text,jsonb)
  from public, anon, authenticated;
grant execute on function public.fsc_import_content_drafts(uuid,text,jsonb)
  to service_role;

commit;
