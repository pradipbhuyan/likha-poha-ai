-- REVIEW ONLY. DO NOT EXECUTE. NOT POSTGRESQL-VERIFIED.
-- Depends on the separately reviewed Future Skills assessment, catalog,
-- editorial and challenge-draft proposals. This is not a migration.
begin;

create table public.future_skills_objective_bank_drafts (
  challenge_key text not null,
  challenge_version integer not null check (challenge_version > 0),
  bank_version integer not null check (bank_version > 0),
  revision integer not null check (revision > 0),
  definition jsonb not null check (jsonb_typeof(definition) = 'object'),
  updated_by uuid not null references public.profiles(id),
  updated_at timestamptz not null default now(),
  primary key (challenge_key, challenge_version, bank_version),
  foreign key (challenge_key, challenge_version)
    references public.future_skills_challenge_versions(challenge_key, version)
);

create table public.future_skills_objective_banks (
  challenge_key text not null,
  challenge_version integer not null,
  bank_version integer not null check (bank_version > 0),
  bank_revision integer not null check (bank_revision > 0),
  definition jsonb not null check (jsonb_typeof(definition) = 'object'),
  published_by uuid not null references public.profiles(id),
  published_at timestamptz not null default now(),
  primary key (challenge_key, challenge_version),
  unique (challenge_key, challenge_version, bank_version, bank_revision),
  foreign key (challenge_key, challenge_version)
    references public.future_skills_challenge_versions(challenge_key, version)
);

create table public.future_skills_objective_workspaces (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id),
  challenge_key text not null,
  challenge_version integer not null,
  bank_version integer not null,
  bank_revision integer not null,
  draft_artifact text not null default '' check (char_length(draft_artifact) <= 20000),
  has_draft boolean not null default false,
  revision integer not null default 0 check (revision >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (student_id, challenge_key, challenge_version),
  unique (id, student_id),
  foreign key (challenge_key, challenge_version, bank_version, bank_revision)
    references public.future_skills_objective_banks
      (challenge_key, challenge_version, bank_version, bank_revision)
);

create table public.future_skills_objective_results (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  student_id uuid not null references public.profiles(id),
  request_id text not null check (length(request_id) between 1 and 128),
  draft_revision integer not null check (draft_revision > 0),
  artifact text not null check (char_length(artifact) between 1 and 20000),
  response jsonb not null check (jsonb_typeof(response) = 'object'),
  created_at timestamptz not null default now(),
  unique (student_id, request_id),
  unique (workspace_id, draft_revision),
  foreign key (workspace_id, student_id)
    references public.future_skills_objective_workspaces(id, student_id)
);

create table public.future_skills_objective_audit (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references public.profiles(id),
  action text not null check (action in ('submit', 'publish')),
  challenge_key text not null,
  challenge_version integer not null,
  bank_version integer not null,
  bank_revision integer not null,
  result_id uuid references public.future_skills_objective_results(id),
  created_at timestamptz not null default now(),
  check ((action = 'submit') = (result_id is not null)),
  foreign key (challenge_key, challenge_version, bank_version, bank_revision)
    references public.future_skills_objective_banks
      (challenge_key, challenge_version, bank_version, bank_revision)
);

create function public.fsc_objective_immutable()
returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  raise exception 'Objective published history is immutable';
end;
$$;
revoke all on function public.fsc_objective_immutable() from public, anon, authenticated, service_role;
create trigger fsc_objective_bank_immutable before update or delete on public.future_skills_objective_banks
  for each row execute function public.fsc_objective_immutable();
create trigger fsc_objective_result_immutable before update or delete on public.future_skills_objective_results
  for each row execute function public.fsc_objective_immutable();
create trigger fsc_objective_audit_immutable before update or delete on public.future_skills_objective_audit
  for each row execute function public.fsc_objective_immutable();

create function public.fsc_objective_workspace_binding()
returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Objective workspace history cannot be deleted';
  end if;
  if (new.id, new.student_id, new.challenge_key, new.challenge_version,
      new.bank_version, new.bank_revision, new.created_at)
     is distinct from
     (old.id, old.student_id, old.challenge_key, old.challenge_version,
      old.bank_version, old.bank_revision, old.created_at) then
    raise exception 'Objective workspace binding is immutable';
  end if;
  return new;
end;
$$;
revoke all on function public.fsc_objective_workspace_binding() from public, anon, authenticated, service_role;
create trigger fsc_objective_workspace_immutable before update or delete on public.future_skills_objective_workspaces
  for each row execute function public.fsc_objective_workspace_binding();

alter table public.future_skills_objective_bank_drafts enable row level security;
alter table public.future_skills_objective_banks enable row level security;
alter table public.future_skills_objective_workspaces enable row level security;
alter table public.future_skills_objective_results enable row level security;
alter table public.future_skills_objective_audit enable row level security;
revoke all on public.future_skills_objective_bank_drafts, public.future_skills_objective_banks,
  public.future_skills_objective_workspaces, public.future_skills_objective_results,
  public.future_skills_objective_audit from public, anon, authenticated, service_role;

-- No commit. These definitions are for review only, not a deployable sequence.
rollback;
