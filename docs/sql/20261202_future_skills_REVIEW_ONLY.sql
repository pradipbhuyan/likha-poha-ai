-- SUPERSEDED REVIEW ONLY: NOT AN APPROVED MIGRATION. DO NOT EXECUTE.
-- Incompatible with the later assessment, pathway and work proposals.
-- No data is inserted. Requires schema, privacy, RLS and transactional
-- persistence review and explicit owner approval of a named database target.
-- In particular, unique indexes alone do not make multi-table completion atomic.

begin;

create table public.future_skills_assessments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  questionnaire_version text not null,
  status text not null check (status in ('draft', 'completed')),
  revision integer not null default 0 check (revision >= 0),
  answers jsonb not null default '{}'::jsonb check (jsonb_typeof(answers) = 'object'),
  scores jsonb check (scores is null or jsonb_typeof(scores) = 'object'),
  ranking jsonb check (ranking is null or jsonb_typeof(ranking) = 'array'),
  completion_request_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (student_id, id),
  unique (student_id, completion_request_id),
  check (status <> 'completed' or
    (scores is not null and ranking is not null and completed_at is not null
     and completion_request_id is not null))
);
create unique index fsc_one_draft_per_version
  on public.future_skills_assessments(student_id, questionnaire_version)
  where status = 'draft';

create table public.future_skills_rubric_definitions (
  id uuid primary key default gen_random_uuid(),
  rubric_key text not null,
  version integer not null check (version > 0),
  definition jsonb not null check (jsonb_typeof(definition) = 'object'),
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  published_at timestamptz,
  unique (rubric_key, version)
);

create table public.future_skills_challenges (
  id uuid primary key default gen_random_uuid(),
  challenge_key text not null,
  version integer not null check (version > 0),
  rubric_id uuid not null references public.future_skills_rubric_definitions(id),
  track text not null check (track in ('tech_ai', 'creativity', 'communication', 'enterprise', 'analysis', 'collaboration')),
  grade_min integer not null check (grade_min between 5 and 12),
  grade_max integer not null check (grade_max between grade_min and 12),
  definition jsonb not null check (jsonb_typeof(definition) = 'object'),
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  published_at timestamptz,
  unique (challenge_key, version),
  unique (id, rubric_id)
);
create unique index fsc_one_published_challenge
  on public.future_skills_challenges(challenge_key) where status = 'published';

create table public.future_skills_student_paths (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  assessment_id uuid not null,
  title text not null,
  challenge_plan jsonb not null default '[]'::jsonb check (jsonb_typeof(challenge_plan) = 'array'),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  foreign key (student_id, assessment_id)
    references public.future_skills_assessments(student_id, id)
);
create unique index fsc_one_active_path on public.future_skills_student_paths(student_id) where active;

create table public.future_skills_submissions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  challenge_id uuid not null,
  rubric_id uuid not null,
  attempt_number integer not null check (attempt_number > 0),
  revision integer not null default 0 check (revision >= 0),
  artifact jsonb not null default '{}'::jsonb check (jsonb_typeof(artifact) = 'object'),
  status text not null check (status in ('draft', 'submitted', 'reviewed')),
  submission_request_id text,
  created_at timestamptz not null default now(),
  submitted_at timestamptz,
  unique (student_id, challenge_id, attempt_number),
  unique (student_id, submission_request_id),
  unique (id, rubric_id),
  foreign key (challenge_id, rubric_id)
    references public.future_skills_challenges(id, rubric_id),
  check (status = 'draft' or (submitted_at is not null and submission_request_id is not null))
);
create unique index fsc_one_submission_draft
  on public.future_skills_submissions(student_id, challenge_id) where status = 'draft';

create table public.future_skills_reviews (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null,
  rubric_id uuid not null,
  reviewer_type text not null check (reviewer_type in ('ai_formative', 'human_review')),
  reviewer_id uuid references public.profiles(id),
  criteria jsonb not null check (jsonb_typeof(criteria) = 'array'),
  feedback text not null default '',
  created_at timestamptz not null default now(),
  foreign key (submission_id, rubric_id)
    references public.future_skills_submissions(id, rubric_id) on delete cascade,
  check (reviewer_type <> 'human_review' or reviewer_id is not null)
);

create table public.future_skills_admin_audit (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id),
  action text not null,
  challenge_id uuid references public.future_skills_challenges(id),
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now()
);

-- Immutable content once published: only transition from published to archived
-- is permitted. This must be reviewed alongside the publication transaction.
create function public.fsc_protect_published_content() returns trigger
language plpgsql set search_path = public as $$
begin
  if old.status in ('published', 'archived') then
    if tg_op = 'DELETE' then
      raise exception 'Published or archived content cannot be deleted';
    end if;
    if (to_jsonb(new) - 'status') <> (to_jsonb(old) - 'status')
       or not (new.status = old.status or (old.status = 'published' and new.status = 'archived')) then
      raise exception 'Published or archived content is immutable';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
create trigger fsc_challenge_immutable before update or delete on public.future_skills_challenges
  for each row execute function public.fsc_protect_published_content();
create trigger fsc_rubric_immutable before update or delete on public.future_skills_rubric_definitions
  for each row execute function public.fsc_protect_published_content();

alter table public.future_skills_assessments enable row level security;
alter table public.future_skills_rubric_definitions enable row level security;
alter table public.future_skills_challenges enable row level security;
alter table public.future_skills_student_paths enable row level security;
alter table public.future_skills_submissions enable row level security;
alter table public.future_skills_reviews enable row level security;
alter table public.future_skills_admin_audit enable row level security;

revoke all on public.future_skills_assessments, public.future_skills_rubric_definitions,
  public.future_skills_challenges, public.future_skills_student_paths,
  public.future_skills_submissions, public.future_skills_reviews,
  public.future_skills_admin_audit from anon, authenticated;

-- OPEN REVIEW ITEMS:
-- * Validate composite version-pinning foreign keys against the approved target.
-- * Implement atomic completion/path creation and idempotent concurrent retries.
-- * Validate published content and rubric weights in a controlled transaction.
-- * Review role grants, retention, audit access and deployment rollback.
-- * Verify actual existing schema and RLS on an explicitly approved test target.

rollback;
