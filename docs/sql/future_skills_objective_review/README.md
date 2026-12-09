# Future Skills objective persistence — REVIEW ONLY

**DO NOT EXECUTE.** These are unverified design drafts, not a migration or installation sequence. The SQL files each roll back; dependencies in the other Future Skills proposals also roll back. PostgreSQL transaction, locking, grants, trigger behavior, and compatibility have not been verified.

## Trust boundary

The authenticated backend validates the caller's Supabase token and binds the profile identity at the route. The server-only service-role credential invokes the privileged RPCs. It bypasses RLS and does not establish an end-user identity: RPC parameters are trustworthy only when supplied by that authenticated backend. Never expose the service-role credential or these RPCs to clients. SQL rechecks profile role, eligibility, and workspace ownership as defense in depth.

The existing Python objective grader computes scores from a private, immutable bank snapshot and saved answers. `fsc_objective_submit` compares the supplied snapshot, database-generated hash, artifact, version, and revision while holding locks, and commits the result, workspace update, and audit together. Only the backend may supply feedback. Static tests and mocked RPC tests do not prove database atomicity.

## Outstanding integration and review

- The configured `get_store` currently permits only explicitly selected non-production test targets. It is not production-enabled.
- Objective catalog projection requires an explicit capability flag and successful database capability check. When enabled, the Supabase store resolves the persisted method before dispatching existing student work routes. The proposed legacy guard must also be installed and independently verified before allowing objective publication.
- `fsc_objective_publish` checks for required grading functions and legacy guard triggers, but those checks do not verify their correctness or privileges. Installation order and safe ownership/default privileges require independent review.
- Review SQL must be reconciled with the actual target schema and migration ordering. `00_schema.sql`, `01_atomic_grading.sql`, and `02_atomic_publication.sql` are not executable in sequence as written.
- Validate concurrency, retries, conflicting request IDs, retirement/replacement, authorization, permissions, and rollback on a separately approved isolated PostgreSQL instance before any deployment. No such execution is authorized here.
- Objective content must remain disabled if the required capability is absent. Never substitute fixture storage or the legacy project submission RPC.

No deployment, hosted write, or SQL execution is authorized by these files.
