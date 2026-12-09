# Assessment persistence: offline compatibility review

Status: **code and SQL proposed for review only**. No SQL has been executed. Live migration is not approved.

## Interface reviewed

- `GET /assessment` supplies the authenticated profile UUID and current questionnaire version to `fsc_assessment_read(uuid, text)`. Its proposed JSON contains draft, history, latest completed assessment, active and pending paths, progress, storage and publication marker.
- Draft writes target `public.future_skills_assessments` using `(student_id, questionnaire_version, status)` and conditional `revision`; insert expects revision 1. The proposal has a partial unique draft index. Duplicate inserts and conditional-update misses are reconciled by re-reading the draft.
- Completion calls `fsc_assessment_complete(uuid, integer, text, integer, jsonb, jsonb, jsonb)` with server-computed scores and path. It proposes an advisory transaction lock, draft row lock, revision and answer comparison, a student/request unique constraint, and a saved response for duplicate requests.
- Activation calls `fsc_assessment_activate(uuid, uuid)`, locks by student, requires the latest completed assessment for that student and changes the active flag in the same database transaction.
- UUIDs are normalized by Python; SQL columns/arguments assume UUID. SQL uses `timestamptz` and returns a JSON timestamp; database session timezone and PostgREST serialization have not been checked. Completed records have an immutability trigger except for `active`.
- Static tests check names, parameter names/types, selected columns, response-key literals and proposed grants. They are not a SQL parser or execution test; mocks do not prove result shape, transaction behavior, locking, error codes, timestamp serialization or PostgREST compatibility.

## Security boundary

The existing `get_current_user` validates a bearer token through Supabase Auth and returns the user, not a request-scoped PostgREST client. `require_student` fetches the profile; routes bind its ID to the authenticated user and reject browser-supplied grade/identity fields. User-JWT propagation with `auth.uid()`-bound RLS/RPCs is a plausible least-privilege alternative but has not been implemented or tested; sharing a mutable authenticated client across requests would risk token leakage. This assessment-only prototype uses the existing service-role client and requires a separate security review before any integration.

Service role bypasses RLS: PostgreSQL cannot independently establish the end user's identity from the passed UUID. Anyone with that credential can access records or invoke RPCs for other students. The proposal revokes table and function access from PUBLIC, anon and authenticated and grants service role only; actual owners, inherited memberships, default privileges, schema CREATE permissions, existing grants and role behavior must be independently verified. SECURITY DEFINER functions fix `search_path` to `pg_catalog` and qualify application relations/functions. Function owner is the executing DDL role and must be trusted and reviewed. A profile/grade check exists in RPCs; direct draft table writes depend on API-side authentication and eligibility checks.

Target validation is an accidental-write safeguard, not a security boundary against a configuration or code administrator. It requires an explicit mode, approved test reference, test-write opt-in, matching canonical Supabase URL, captured client and PostgREST session endpoint; the documented application project is conservatively denied. It cannot establish project ownership or prevent DNS/proxy manipulation. No target has been approved.

## BLOCKED until explicitly approved isolated database execution

Verify actual profile UUID/type, role and grade formats, grants/owners, function resolution and PostgreSQL/PostgREST JSON shape and timestamps. Test real authentication and untrusted direct RPC/table access, cross-student isolation, all grades, concurrent draft/completion/activation operations, duplicate requests, durable history, injected transaction failure and rollback, and real error translation. Confirm grade whitespace/case behavior between Python and PostgreSQL. Review deletion/retention requirements: the proposed completed-record trigger prohibits deletion and is not a production retention design.

The file `20261202_future_skills_assessment_REVIEW_ONLY.sql` ends in `ROLLBACK` and is not a migration or rollback procedure for committed objects. Its DDL can acquire locks on `profiles`; never run it on a hosted target under this assignment. Any future execution requires explicit owner/security/database approval, target verification and a confirmed usable backup. No production activation or student exposure is approved.
