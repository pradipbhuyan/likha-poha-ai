"""Assessment-only Supabase store. Other Future Skills persistence is unavailable."""
from app.future_skills.engine.compass import ASSESSMENT, score_assessment
from app.future_skills.service import recommend_published
from app.future_skills.supabase_admin_drafts import SupabaseAdminDraftMixin
from app.future_skills.supabase_analytics import SupabaseAnalyticsMixin
from app.future_skills.supabase_catalog import published_challenges
from app.future_skills.supabase_drafts import StorageUnavailable, SupabaseAssessmentDrafts, _identity
from app.future_skills.supabase_objective import SupabaseObjectiveMixin
from app.future_skills.supabase_work import SupabaseWorkMixin


class SupabaseAssessmentStore(SupabaseObjectiveMixin, SupabaseAdminDraftMixin, SupabaseWorkMixin, SupabaseAnalyticsMixin):
    """Service-role access: callers must first authenticate and authorize the profile.

    Completion and path activation are each a single PostgreSQL transaction via RPC.
    """

    def __init__(self, client, *, work_enabled=False, admin_drafts_enabled=False, analytics_enabled=False,
                 objective_enabled=False):
        self.work_enabled = work_enabled is True
        self.objective_enabled = objective_enabled is True
        self.admin_drafts_enabled = admin_drafts_enabled is True
        self.analytics_enabled = analytics_enabled is True and self.work_enabled and self.admin_drafts_enabled
        self.client = client
        self.drafts = SupabaseAssessmentDrafts(client)

    def _work_method(self, student_id, challenge_key, grade, version):
        from app.future_skills.supabase_work import _grade, _key

        self._require_work()
        if version is not None and (type(version) is not int or version < 1):
            raise ValueError("Invalid challenge version")
        result = self._rpc("fsc_objective_resolve", {
            "p_student_id": _identity(student_id), "p_challenge_key": _key(challenge_key),
            "p_grade": _grade(grade), "p_version": version,
        })
        resolved = result.get("version")
        method = result.get("assessment_method")
        if (type(resolved) is not int or resolved < 1
                or (version is not None and resolved != version)
                or method not in ("OBJECTIVE", "HUMAN_REVIEWED_PROJECT")):
            raise StorageUnavailable("Future Skills storage returned an invalid response")
        return method, resolved

    def _guard_legacy_method(self, student_id, challenge_key, grade, version):
        from app.future_skills.supabase_work import _grade, _key

        self._require_work()
        _identity(student_id)
        _grade(grade)
        _key(challenge_key)
        if version is not None and (type(version) is not int or version < 1):
            raise ValueError("Invalid challenge version")
        try:
            query = (self.client.table("future_skills_challenge_versions")
                     .select("version,content").eq("challenge_key", challenge_key)
                     .eq("status", "published"))
            if version is not None:
                query = query.eq("version", version)
            rows = query.execute().data
        except Exception:
            raise StorageUnavailable("Future Skills storage is unavailable") from None
        if not isinstance(rows, list):
            raise StorageUnavailable("Future Skills challenge method is unavailable")
        if not rows:
            raise LookupError("Future Skills challenge not found")
        for row in rows:
            if not isinstance(row, dict) or type(row.get("version")) is not int:
                raise StorageUnavailable("Future Skills challenge method is unavailable")
            if version is not None and row["version"] != version:
                raise StorageUnavailable("Future Skills challenge method is unavailable")
            content = row.get("content")
            if not isinstance(content, dict) or content.get("assessment_method") not in (
                None, "HUMAN_REVIEWED_PROJECT"
            ):
                raise StorageUnavailable("Future Skills challenge method is unavailable")

    def workspace(self, student_id, challenge_key, grade, version=None):
        if not self.objective_enabled:
            self._guard_legacy_method(student_id, challenge_key, grade, version)
            return SupabaseWorkMixin.workspace(self, student_id, challenge_key, grade, version)
        method, resolved = self._work_method(student_id, challenge_key, grade, version)
        if method == "OBJECTIVE":
            return self.objective_workspace(student_id, challenge_key, grade, resolved)
        return SupabaseWorkMixin.workspace(self, student_id, challenge_key, grade, resolved)

    def save_work(self, student_id, challenge_key, grade, artifact, expected_revision, version=None):
        if not self.objective_enabled:
            self._guard_legacy_method(student_id, challenge_key, grade, version)
            return SupabaseWorkMixin.save_work(self, student_id, challenge_key, grade, artifact, expected_revision, version)
        method, resolved = self._work_method(student_id, challenge_key, grade, version)
        if method == "OBJECTIVE":
            return self.objective_save(student_id, challenge_key, grade, artifact, expected_revision, resolved)
        return SupabaseWorkMixin.save_work(self, student_id, challenge_key, grade, artifact, expected_revision, resolved)

    def submit_work(self, student_id, challenge_key, grade, expected_revision, request_id, version=None):
        if not self.objective_enabled:
            self._guard_legacy_method(student_id, challenge_key, grade, version)
            return SupabaseWorkMixin.submit_work(self, student_id, challenge_key, grade, expected_revision, request_id, version)
        method, resolved = self._work_method(student_id, challenge_key, grade, version)
        if method == "OBJECTIVE":
            return self.objective_submit(student_id, challenge_key, grade, expected_revision, request_id, resolved)
        return SupabaseWorkMixin.submit_work(self, student_id, challenge_key, grade, expected_revision, request_id, resolved)

    def studio_snapshot(self, actor=None):
        if self.admin_drafts_enabled:
            return SupabaseAdminDraftMixin.studio_snapshot(self, actor)
        return SupabaseWorkMixin.studio_snapshot(self)

    def _rpc(self, name, params):
        try:
            response = self.client.rpc(name, params).execute()
        except Exception as exc:
            code = str(getattr(exc, "code", ""))
            message = str(getattr(exc, "message", ""))
            if code == "P0001" and message.startswith("FSC_CONFLICT"):
                raise RuntimeError("Future Skills record changed or request ID already used") from None
            if code == "42501":
                raise PermissionError("Future Skills access denied") from None
            if code == "P0002" and message == "FSC_NOT_FOUND":
                raise LookupError("Future Skills record not found") from None
            if code == "22023" and message == "FSC_INVALID":
                raise ValueError("Invalid Future Skills request") from None
            raise StorageUnavailable("Future Skills storage is unavailable") from None
        if not isinstance(response.data, dict):
            raise StorageUnavailable("Future Skills storage returned an invalid response")
        return response.data

    def read(self, student_id):
        record = self._rpc("fsc_assessment_read", {
            "p_student_id": _identity(student_id),
            "p_questionnaire_version": ASSESSMENT["version"],
        })
        if self.work_enabled and record.get("latest_completed"):
            passport = self.passport(student_id)
            work = passport.get("work")
            if not isinstance(work, dict):
                raise StorageUnavailable("Future Skills storage returned an invalid response")
            progress = {}
            ambiguous = set()
            path = record.get("path") or {}
            pinned = {entry["id"]: entry["version"] for entry in path.get("challenge_versions", [])
                      if isinstance(entry, dict) and isinstance(entry.get("id"), str)
                      and type(entry.get("version")) is int}
            for item in work.values():
                if not isinstance(item, dict) or not isinstance(item.get("attempts"), list):
                    raise StorageUnavailable("Future Skills storage returned an invalid response")
                challenge = item.get("challenge")
                if not isinstance(challenge, dict) or not isinstance(challenge.get("id"), str):
                    raise StorageUnavailable("Future Skills storage returned an invalid response")
                key = challenge["id"]
                if pinned and (key not in pinned or challenge.get("version") != pinned[key]):
                    continue
                if key in progress or key in ambiguous:
                    progress.pop(key, None)
                    ambiguous.add(key)
                    continue
                attempts = item["attempts"]
                if item.get("draft") is not None:
                    progress[key] = "draft"
                elif attempts:
                    if not isinstance(attempts[-1], dict) or attempts[-1].get("status") not in ("submitted", "reviewed"):
                        raise StorageUnavailable("Future Skills storage returned an invalid response")
                    progress[key] = attempts[-1]["status"]
                else:
                    progress[key] = "started"
            record["progress"] = progress
        return record

    def save_draft(self, student_id, answers, expected_revision):
        return self.drafts.save_draft(student_id, answers, expected_revision)

    def complete(self, student_id, answers, grade, request_id, expected_revision):
        student_id = _identity(student_id)
        if type(grade) is not int or not 5 <= grade <= 12:
            raise ValueError("Grade must be between 5 and 12")
        if not isinstance(request_id, str) or not 1 <= len(request_id) <= 128:
            raise ValueError("A completion request ID is required")
        if type(expected_revision) is not int or expected_revision < 0:
            raise ValueError("A non-negative draft revision is required")
        result = score_assessment(answers)
        try:
            catalog = self.published_challenges(grade)
        except StorageUnavailable as unavailable:
            recovered = self._rpc("fsc_assessment_completion_recover", {
                "p_student_id": student_id, "p_grade": grade,
                "p_request_id": request_id, "p_answers": answers,
            })
            if recovered.get("found") is True and isinstance(recovered.get("response"), dict):
                return recovered["response"]
            raise unavailable from None
        path = recommend_published(result["scores"], grade, catalog)
        return self._rpc("fsc_assessment_complete", {
            "p_student_id": student_id, "p_grade": grade,
            "p_request_id": request_id, "p_revision": expected_revision,
            "p_answers": answers, "p_result": result, "p_path": path,
        })

    def published_challenges(self, grade):
        if self.objective_enabled:
            self._require_work()
            if self._rpc("fsc_objective_capabilities", {}).get("ready") is not True:
                raise StorageUnavailable("Objective storage is not configured")
            return published_challenges(self.client, grade, objective_enabled=True)
        return published_challenges(self.client, grade)

    def activate_path(self, student_id, assessment_id):
        return self._rpc("fsc_assessment_activate", {
            "p_student_id": _identity(student_id),
            "p_assessment_id": _identity(assessment_id),
        })

    def __getattr__(self, name):
        if name in {
            "studio_snapshot", "analytics",
            "create_rubric_version", "save_rubric_draft", "publish_rubric",
            "create_challenge", "clone_version", "save_challenge", "publish", "retire",
        }:
            def unavailable(*_args, **_kwargs):
                raise StorageUnavailable("Future Skills operation is not configured")
            return unavailable
        raise AttributeError(name)
