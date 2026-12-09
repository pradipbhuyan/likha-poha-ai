# Release blocker: assessment-only interest history

**Status: open — separate persistence/release blocker.**

My Compass loads historical assessments from `/api/future-skills/passport`. The assessment-only Supabase adapter does not provide that endpoint independently: `SupabaseWorkMixin.passport` requires work storage to be enabled. Consequently, a student can have saved assessments while history comparison is unavailable in an assessment-only configuration.

The Compass displays an unavailable message and retry action when the history request fails or does not return an assessments array. A successful empty array is distinct from a failed or unavailable request. This presentation does not establish that durable assessment history is available in production.

Release requires a separately reviewed, authorized persistence and API solution for assessment history, including ownership, security and integration verification. This assignment does not change that dependency, execute SQL, or write to hosted services. In-memory fixture history is not evidence of Supabase persistence readiness.
