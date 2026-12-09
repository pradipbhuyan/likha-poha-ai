# Future Skills staged database proposal — DO NOT EXECUTE

**Incomplete and not approved for execution on any database.** The requested
dry-run and rollback package is missing; the draft import RPC and seed have
not been independently reviewed or verified. Analytics and other application
contracts remain incomplete. The commands below are historical candidate instructions,
not authorization or an executable runbook. Complete independent security and
contract review before presenting an installable package.

This package consolidates the rollback-terminated review proposals into ordered,
atomic stages. It has **not** been executed or parsed by PostgreSQL and is not
approved for a hosted target. Production storage guards must remain disabled.

## Stage order

1. Run `00_preflight_readonly.sql` and retain its output with the approval record.
2. Review `01_assessment.sql` through `06b_admin_reads.sql` and the target backup/
   restore procedure. `install.psql` currently exits before running any stage;
   its historical stage list references a missing file and the stages commit
   independently. It is not a complete or atomic migration.
3. Run `08_verify_readonly.sql` and `09_smoke_contract_readonly.sql`. Treat any
   unexpected owner, grant, existing object, disabled RLS flag or false result as
   a stop condition.
4. Perform real PostgreSQL/PostgREST/Auth integration tests on a separately
   approved isolated target. Do not enable an adapter from static inspection.
5. Seed only when content approval is separate and explicit. Generate the JSON
   from `load_curated_manifest()` in
   `backend/app/future_skills/content_manifest.py`, compare the displayed SHA-256
   with the reviewed artifact, then pass the whole JSON and an authenticated Admin
   profile UUID to `07_seed_drafts.psql`. The proposed script calls the same
   draft-only import RPC as the backend. Its transaction, idempotency, locking,
   authorization and content constraints are unverified. Do not execute it.
6. Publication remains a distinct Admin action through the guarded backend.
   Imported challenges require an explicitly published rubric before they can
   be published.

Example commands are intentionally target-neutral:

```sh
psql "$APPROVED_ISOLATED_DATABASE_URL" -X -v ON_ERROR_STOP=1 \
  -f docs/sql/future_skills_release/00_preflight_readonly.sql
# install.psql intentionally exits without executing any SQL.
psql "$APPROVED_ISOLATED_DATABASE_URL" -X -v ON_ERROR_STOP=1 \
  -f docs/sql/future_skills_release/08_verify_readonly.sql
```

Do not put credentials in shell history or repository files. The content JSON is
best supplied from an owner-reviewed temporary file or protected session; never
substitute package content automatically during schema installation.

## Transaction and failure behavior

Every numbered schema stage uses `lock_timeout = 2s`, `statement_timeout = 30s`
and one transaction. A failure rolls back that stage, while earlier stages remain
committed. Stop immediately, retain the exact error and verify state before any
retry. DDL is additive but not idempotent: never blindly rerun a successful stage.
The application remains fail-closed because the production storage flags are not
changed by this package.

`10_rollback_empty_only.psql` is deliberately narrow. It requires an exact
confirmation value and refuses when any Future Skills content or user/audit data
exists. Once data exists, do not use destructive rollback; use a reviewed forward
fix or the approved restore procedure. A backup is not considered usable until a
restore rehearsal has succeeded on the isolated target.

## Backend/API contract

The following names are staged proposals, not installed or verified contracts.
The analytics response does not match its adapter. The content-import RPC is
proposed but has not been verified. Do not execute these scripts or enable
the persistent features:

- assessment: `fsc_assessment_read`, `fsc_assessment_complete`,
  `fsc_assessment_activate`, and completion recovery;
- work: `fsc_work_read/save/submit`, `fsc_work_passport`,
  `fsc_work_review_queue`, and `fsc_work_review`, including optional `p_version`;
- Admin: `fsc_admin_rubric`, `fsc_admin_draft`, `fsc_publish_rubric`,
  `fsc_publish_challenge`, `fsc_retire_challenge`, privacy-limited review search/
  detail, aggregate analytics, and sanitized audit readback.

All calls use service-role credentials, so database RLS does not authenticate the
end user. The backend's verified session-to-profile binding and student/Admin
route guards are mandatory. Browser roles receive no table or RPC access.

## Known mismatches and unresolved gates

- `profiles.id` UUID, `profiles.role` values (`admin`, `student`, `child`) and the
  accepted grade text formats are assumptions until preflight and isolated-target
  tests confirm them.
- SQL challenge validation is intentionally narrower than the Python authoring
  validator. A compromised service-role caller could bypass API-only checks;
  publication therefore requires backend identity and validation trust plus a
  separate security review.
- Python uses `strip`/case-sensitive validation in places where SQL uses
  `btrim`/`lower`; Unicode normalization parity is not established.
- The seed records the manifest SHA-256 supplied by the checked-in generator but
  does not recompute SHA-256 in PostgreSQL. The operator must compare it to the
  reviewed local manifest before insertion.
- The adapter expects PostgREST to expose defaulted optional arguments and return
  JSON values with the inspected shapes. That exposure has not been verified.
- The guarded store and Admin routes expose analytics and review search/detail.
  The staged analytics SQL omits required `grades` and `trends` fields, so the
  adapter correctly rejects its response. Dashboard counts are also incomplete.
  Its current cohort filters exclude submissions and reviews when their workspace
  or completed assessment predates the reporting window; these counts are not
  total activity in the window and must be corrected and tested.
- The staged review search now accepts grade and date arguments, and its proposal
  records submission-time grade. These changes have not been verified against
  PostgreSQL or existing data.
- The audit proposal now returns actor IDs and rubric retirement events, and the
  adapter accepts those events. SQL execution, actual response shape, complete
  lifecycle coverage and transaction atomicity remain unverified.
- `fsc_import_content_drafts` is staged and the guarded Admin route uses it.
  The seed script calls the same proposed RPC. Static checks and mocked tests do
  not prove atomicity, idempotency, lock safety, validation parity or grants.
  Independently review and test these on an authorized isolated target before use.
- Advisory-lock ordering, table locks, timeouts, unique constraints, trigger
  behavior, retry idempotency, replacement races and audit atomicity have only
  static/model coverage, not PostgreSQL concurrency evidence.
- No retention approval exists for immutable completed assessments, submissions,
  reviews or audit history. Legal/owner retention decisions remain a release gate.
- Initial seeding deliberately does not make the catalog usable by students.
  Six eligible, explicitly published challenge versions are required for a
  `ready` assessment path; fewer yield `insufficient_published_content`.

## Required lead integrations

The lead must keep production flags off, obtain named isolated-target and backup/
restore approval, review owners/default privileges, run the read-only checks,
execute PostgreSQL/PostgREST/Auth/concurrency/isolation tests, approve content and
publication separately, and record exact outputs. Only after those gates may the
lead consider enabling the existing guarded test adapter on that approved target.
This package does not authorize production activation, deployment or migration.
