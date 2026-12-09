-- REVIEW ONLY: DO NOT APPLY. No SQL execution is authorized.
-- Depends on a separately reviewed, installed Batch 1 assessment proposal:
-- future_skills_assessments and its existing completion RPC/immutability trigger.
-- The Batch 1 review file itself ends in ROLLBACK and does not install that schema.
-- Verify profiles, role membership, function ownership, default privileges, existing
-- names, schema permissions and target compatibility before any isolated test.
-- DDL locks the assessment table; completion takes SHARE on the catalog table,
-- blocking catalog writers until commit. The trigger has a short lock timeout;
-- its lock is held until the completion transaction ends. Review deadlocks and
-- concurrent publication behavior on an approved isolated target.
-- A confirmed usable backup and separate approval are required before any DDL.
-- This file creates no content, publishes nothing, and is not a live migration.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '30s';

create table public.future_skills_rubric_versions (
  rubric_id text not null,
  version integer not null check (version > 0),
  content jsonb not null check (jsonb_typeof(content) = 'object'),
  primary key (rubric_id, version)
);

create table public.future_skills_challenge_versions (
  challenge_key text not null check (length(challenge_key) between 1 and 64),
  version integer not null check (version > 0),
  status text not null check (status in ('draft', 'published')),
  grade_min integer not null check (grade_min between 5 and 12),
  grade_max integer not null check (grade_max between grade_min and 12),
  rubric_id text not null,
  rubric_version integer not null check (rubric_version > 0),
  content jsonb not null check (jsonb_typeof(content) = 'object'),
  primary key (challenge_key, version),
  foreign key (rubric_id, rubric_version)
    references public.future_skills_rubric_versions(rubric_id, version)
);
-- Editorial state is separate from immutable published content. Publication and
-- retirement must update it transactionally with their audit records.
create table public.future_skills_challenge_editorial (
  challenge_key text not null,
  version integer not null,
  active boolean not null default false,
  retired_at timestamptz,
  primary key (challenge_key, version),
  foreign key (challenge_key, version)
    references public.future_skills_challenge_versions(challenge_key, version),
  check ((active and retired_at is null) or not active)
);
create unique index fsc_one_active_challenge_version
  on public.future_skills_challenge_editorial(challenge_key)
  where active;
alter table public.future_skills_challenge_editorial enable row level security;
revoke all on public.future_skills_challenge_editorial from public, anon, authenticated;
grant select on public.future_skills_challenge_editorial to service_role;
create index fsc_published_challenge_grade
  on public.future_skills_challenge_versions(grade_min, grade_max)
  where status = 'published';

create function public.fsc_catalog_protect_published()
returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  if old.status = 'published' then
    raise exception 'Published challenge versions are immutable';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function public.fsc_catalog_protect_published() from public, anon, authenticated;
create trigger fsc_catalog_published_immutable
  before update or delete on public.future_skills_challenge_versions
  for each row execute function public.fsc_catalog_protect_published();

-- Immutable rubric versions avoid concurrent edits while publishing challenges.
-- This protective trigger is not an approved retention or deletion policy.
create function public.fsc_catalog_protect_rubric()
returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  raise exception 'Rubric versions are immutable';
end;
$$;
revoke all on function public.fsc_catalog_protect_rubric() from public, anon, authenticated;
create trigger fsc_catalog_rubric_immutable
  before update or delete on public.future_skills_rubric_versions
  for each row execute function public.fsc_catalog_protect_rubric();

alter table public.future_skills_challenge_versions enable row level security;
alter table public.future_skills_rubric_versions enable row level security;
revoke all on public.future_skills_challenge_versions from public, anon, authenticated;
revoke all on public.future_skills_rubric_versions from public, anon, authenticated;
grant select on public.future_skills_challenge_versions to service_role;
grant select on public.future_skills_rubric_versions to service_role;

-- Recovery is read-only and service-role only. The API must bind p_student_id
-- to the authenticated user; service role bypasses RLS.
create function public.fsc_assessment_completion_recover(
  p_student_id uuid, p_grade integer, p_request_id text, p_answers jsonb
) returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare v_row public.future_skills_assessments%rowtype;
begin
  if public.fsc_assessment_profile_grade(p_student_id) is distinct from p_grade then
    raise exception using errcode = '42501', message = 'FSC_DENIED';
  end if;
  select * into v_row from public.future_skills_assessments
    where student_id = p_student_id and status = 'completed'
      and completion_request_id = p_request_id;
  if not found then
    return jsonb_build_object('found', false);
  end if;
  if v_row.answers is distinct from p_answers or v_row.grade is distinct from p_grade then
    raise exception using errcode = 'P0001', message = 'FSC_CONFLICT request already used';
  end if;
  return jsonb_build_object('found', true, 'response', v_row.completion_response);
end;
$$;
revoke all on function public.fsc_assessment_completion_recover(uuid, integer, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.fsc_assessment_completion_recover(uuid, integer, text, jsonb)
  to service_role;

-- Completion receives a server-computed path. Recheck every selected version
-- inside the same transaction, not merely at the preceding PostgREST read.
-- Service role is trusted and bypasses RLS; this is NOT user authentication.
create function public.fsc_validate_assessment_path()
returns trigger language plpgsql set search_path = pg_catalog set lock_timeout = '2s' as $$
declare
  entry jsonb; item_id text; item_version integer; i integer := 0;
  selected_count integer; eligible_count integer; ids text[] := array[]::text[];
begin
  if old.status <> 'draft' or new.status <> 'completed' then
    return new;
  end if;
  lock table public.future_skills_challenge_versions in share mode;
  lock table public.future_skills_challenge_editorial in share mode;
  if jsonb_typeof(new.suggested_path->'challenge_ids') is distinct from 'array'
     or jsonb_typeof(new.suggested_path->'challenge_versions') is distinct from 'array' then
    raise exception using errcode = 'P0001', message = 'FSC_CONFLICT invalid path';
  end if;
  selected_count := jsonb_array_length(new.suggested_path->'challenge_versions');
  if selected_count > 6 or selected_count <> jsonb_array_length(new.suggested_path->'challenge_ids') then
    raise exception using errcode = 'P0001', message = 'FSC_CONFLICT invalid path';
  end if;
  select count(*) into eligible_count from public.future_skills_challenge_versions c
    join public.future_skills_challenge_editorial e
      on e.challenge_key = c.challenge_key and e.version = c.version and e.active
    where c.status = 'published' and c.grade_min <= new.grade and c.grade_max >= new.grade;
  if selected_count <> least(eligible_count, 6)
     or (new.suggested_path->>'catalog_status') is distinct from
       case when eligible_count >= 6 then 'ready' else 'insufficient_published_content' end then
    raise exception using errcode = 'P0001', message = 'FSC_CONFLICT catalog changed';
  end if;
  for entry in select value from jsonb_array_elements(new.suggested_path->'challenge_versions') loop
    if jsonb_typeof(entry) <> 'object' or jsonb_typeof(entry->'id') is distinct from 'string'
       or jsonb_typeof(entry->'version') is distinct from 'number'
       or (entry->>'version') !~ '^[1-9][0-9]{0,8}$' then
      raise exception using errcode = 'P0001', message = 'FSC_CONFLICT invalid version';
    end if;
    item_id := entry->>'id';
    item_version := (entry->>'version')::integer;
    if item_id = any(ids) or (new.suggested_path->'challenge_ids'->>i) is distinct from item_id
       or not exists (
         select 1 from public.future_skills_challenge_versions c
         join public.future_skills_challenge_editorial e
           on e.challenge_key = c.challenge_key and e.version = c.version and e.active
         where c.challenge_key = item_id and c.version = item_version
           and c.status = 'published' and c.grade_min <= new.grade and c.grade_max >= new.grade
       ) then
      raise exception using errcode = 'P0001', message = 'FSC_CONFLICT catalog changed';
    end if;
    ids := array_append(ids, item_id);
    i := i + 1;
  end loop;
  return new;
end;
$$;
revoke all on function public.fsc_validate_assessment_path() from public, anon, authenticated;
create trigger fsc_assessment_validate_path
  before update on public.future_skills_assessments
  for each row execute function public.fsc_validate_assessment_path();

-- Transactional rollback removes only objects created above. It is not a
-- rollback plan for committed schema or student records.
rollback;
