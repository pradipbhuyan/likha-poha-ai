"""Volatile Future Skills Studio fixture. Never a production storage fallback."""
from copy import deepcopy
from datetime import date, datetime, timezone
import re

from app.future_skills.service import MemoryAssessmentStore


_UNSPECIFIED = object()


class MemoryStudioStore(MemoryAssessmentStore):
    """Fixture for authoring and publication tests; all changes are simulated."""

    def __init__(self):
        super().__init__()
        self._audit = []
        self._challenge_revisions = {}
        self._revision_required = set()
        self._rubric_history = {}
        self._question_banks = {}
        self._question_bank_history = {}
        self._objective_required_drafts = set()
        self._rubric_versions = [
            {**deepcopy(rubric), "status": "published"}
            for rubric in self._rubrics.values()
        ]

    def _event(self, actor, action, challenge):
        if not isinstance(actor, str) or not actor:
            raise ValueError("An authenticated administrator ID is required")
        self._audit.append({
            "actor_id": actor, "action": action, "challenge_id": challenge["id"],
            "version": challenge["version"],
            "created_at": datetime.now(timezone.utc).isoformat(),
        })

    def studio_snapshot(self, actor=None):
        with self._lock:
            return deepcopy({
                "challenges": [
                    {**item, "status": "archived"}
                    if (item["id"], item["version"]) in self._retired_challenge_versions
                    else item
                    for item in self._challenges
                ],
                "rubrics": self._rubric_versions,
                "audit": self._audit,
                "storage": "volatile_fixture",
                "publication": "simulated",
            })

    def review_queue(self, actor=None):
        with self._lock:
            return deepcopy([
                {"student_id": student_id, "submission": submission}
                for student_id, record in self._students.items()
                for work in record["work"].values()
                for submission in work["attempts"]
                if submission["status"] == "submitted"
            ])

    def review_records(self, actor, status="pending", track=None, challenge_key=None,
                       student_id=None, limit=25, offset=0, grade=None,
                       submitted_from=None, submitted_to=None):
        if not actor or status not in ("pending", "reviewed", "all"):
            raise ValueError("Invalid review request")
        if type(limit) is not int or not 1 <= limit <= 100 or type(offset) is not int or offset < 0:
            raise ValueError("Invalid review pagination")
        if grade is not None and (type(grade) is not int or not 5 <= grade <= 12):
            raise ValueError("Invalid review grade")
        try:
            date_from = date.fromisoformat(submitted_from) if submitted_from is not None else None
            date_to = date.fromisoformat(submitted_to) if submitted_to is not None else None
        except (TypeError, ValueError) as exc:
            raise ValueError("Invalid review date") from exc
        if ((date_from and date_from.isoformat() != submitted_from)
                or (date_to and date_to.isoformat() != submitted_to)
                or (date_from and date_to and date_from > date_to)):
            raise ValueError("Invalid review date range")
        with self._lock:
            items = []
            for owner, record in self._students.items():
                student_grade = record["history"][-1].get("grade") if record["history"] else None
                for work in record["work"].values():
                    for submission in work["attempts"]:
                        if submission["status"] not in ("submitted", "reviewed"):
                            continue
                        state = "reviewed" if submission["status"] == "reviewed" else "pending"
                        challenge = submission["challenge"]
                        submitted_at = submission.get("submitted_at")
                        try:
                            submitted_on = datetime.fromisoformat(
                                submitted_at.replace("Z", "+00:00")
                            ).date() if isinstance(submitted_at, str) else None
                        except ValueError:
                            submitted_on = None
                        if ((status != "all" and state != status)
                                or (track and challenge["track"] != track)
                                or (challenge_key and challenge["id"] != challenge_key)
                                or (student_id and owner != student_id)
                                or (grade is not None and student_grade != grade)
                                or (date_from is not None and (submitted_on is None or submitted_on < date_from))
                                or (date_to is not None and (submitted_on is None or submitted_on > date_to))):
                            continue
                        items.append({"student_id": owner, "status": state, "submission": submission})
            return {"items": deepcopy(items[offset:offset + limit]), "total": len(items),
                    "limit": limit, "offset": offset}

    def review_detail(self, actor, submission_id):
        if not actor:
            raise PermissionError("Administrator identity required")
        with self._lock:
            for owner, record in self._students.items():
                for work in record["work"].values():
                    for submission in work["attempts"]:
                        if submission["id"] == submission_id and submission["status"] in ("submitted", "reviewed"):
                            state = "reviewed" if submission["status"] == "reviewed" else "pending"
                            history = [submission["feedback"]] if state == "reviewed" else []
                            return deepcopy({"student_id": owner, "status": state,
                                             "submission": submission, "history": history})
        raise LookupError("Submission not found")

    def analytics(self):
        with self._lock:
            attempts = [
                submission
                for record in self._students.values()
                for work in record["work"].values()
                for submission in work["attempts"]
            ]
            tracks = {}
            for submission in attempts:
                track = submission["challenge"]["track"]
                bucket = tracks.setdefault(track, {"submitted": 0, "reviewed": 0})
                bucket["submitted"] += 1
                bucket["reviewed"] += int(submission["status"] == "reviewed")
            return {"tracks": tracks, "storage": "volatile_fixture"}

    def review_submission(self, actor, submission_id, criteria, feedback):
        if not isinstance(criteria, list) or not isinstance(feedback, str) or len(feedback) > 5000:
            raise ValueError("Invalid review")
        with self._lock:
            submission = next((
                item
                for record in self._students.values()
                for work in record["work"].values()
                for item in work["attempts"]
                if item["id"] == submission_id
            ), None)
            if submission is None:
                raise LookupError("Submission not found")
            if submission["status"] != "submitted":
                raise RuntimeError("Submission has already been reviewed")
            rubric = submission["rubric"]["criteria"]
            if len(criteria) != len(rubric):
                raise ValueError("Review must cover every rubric criterion")
            reviewed = []
            for expected, item in zip(rubric, criteria):
                if not isinstance(item, dict) or set(item) != {"label", "score", "evidence"}:
                    raise ValueError("Invalid criterion")
                score, evidence = item["score"], item["evidence"]
                if item["label"] != expected["label"] or not isinstance(evidence, str) or len(evidence) > 2000:
                    raise ValueError("Invalid criterion or evidence")
                if score is None:
                    if evidence.strip():
                        raise ValueError("Not Assessed criteria cannot have evidence")
                    status = "Not Assessed"
                elif type(score) is not int or not 0 <= score <= expected["weight"] or not evidence.strip():
                    raise ValueError("Scores require evidence and must fit the criterion weight")
                else:
                    status = "Assessed"
                reviewed.append({"label": expected["label"], "weight": expected["weight"],
                                 "score": score, "evidence": evidence, "status": status})
            if not any(item["status"] == "Assessed" for item in reviewed):
                raise ValueError("A human review requires at least one assessed criterion with evidence")
            self._event(actor, "human_review", submission["challenge"])
            submission["feedback"] = {
                "type": "human_review", "formal": True, "criteria": reviewed,
                "feedback": feedback, "reviewer_id": actor,
                "reviewed_at": datetime.now(timezone.utc).isoformat(),
            }
            submission["status"] = "reviewed"
            return deepcopy(submission)

    @staticmethod
    def _validate_rubric_criteria(criteria):
        if not isinstance(criteria, list) or len(criteria) != 4:
            raise ValueError("A rubric must have exactly four criteria")
        labels = []
        for criterion in criteria:
            if not isinstance(criterion, dict) or set(criterion) != {"label", "weight"}:
                raise ValueError("Invalid rubric criterion")
            label, weight = criterion["label"], criterion["weight"]
            if not isinstance(label, str) or not label.strip() or len(label) > 200:
                raise ValueError("Invalid criterion label")
            if type(weight) is not int or not 0 <= weight <= 100:
                raise ValueError("Invalid criterion weight")
            labels.append(label.strip().casefold())
        if len(set(labels)) != 4 or sum(item["weight"] for item in criteria) != 100:
            raise ValueError("Criteria must be unique and weights must total 100")

    def list_rubric_versions(self, actor):
        with self._lock:
            return {"items": deepcopy([{**r, "revision": r.get("revision", 0)}
                                       for r in self._rubric_versions])}

    def get_rubric_version(self, actor, rubric_id, version):
        if type(version) is not int or version < 1:
            raise ValueError("Invalid rubric version")
        with self._lock:
            item = next((r for r in self._rubric_versions
                         if r["id"] == rubric_id and r["version"] == version), None)
            if item is None:
                raise LookupError("Rubric version not found")
            return deepcopy({**item, "revision": item.get("revision", 0)})

    def validate_rubric_draft(self, actor, rubric_id, criteria):
        if not isinstance(rubric_id, str) or rubric_id not in self._rubrics:
            raise ValueError("Unknown rubric")
        self._validate_rubric_criteria(criteria)
        return {"valid": True}

    def rubric_revision(self, actor, rubric_id, version):
        item = self.get_rubric_version(actor, rubric_id, version)
        return {key: item[key] for key in ("id", "version", "revision", "status")}

    def rubric_history(self, actor, rubric_id, version):
        with self._lock:
            if not any(r["id"] == rubric_id and r["version"] == version and r["status"] == "draft"
                       for r in self._rubric_versions):
                raise LookupError("Rubric draft not found")
            return {"items": deepcopy(self._rubric_history.get((rubric_id, version), []))}

    def create_rubric_version(self, actor, rubric_id, criteria):
        self._validate_rubric_criteria(criteria)
        with self._lock:
            if rubric_id not in self._rubrics:
                raise LookupError("Rubric not found")
            if any(r["id"] == rubric_id and r["status"] == "draft" for r in self._rubric_versions):
                raise RuntimeError("A rubric draft already exists")
            version = max(r["version"] for r in self._rubric_versions if r["id"] == rubric_id) + 1
            result = {"id": rubric_id, "version": version, "status": "draft", "revision": 0, "criteria": deepcopy(criteria)}
            self._event(actor, "create_rubric_draft", result)
            self._rubric_versions.append(result)
            self._rubric_history[(rubric_id, version)] = [{
                "content": deepcopy(result), "actor_id": actor,
                "created_at": datetime.now(timezone.utc).isoformat(),
            }]
            return deepcopy(result)

    def clone_rubric_version(self, actor, rubric_id, version):
        with self._lock:
            source = self.get_rubric_version(actor, rubric_id, version)
            if source["status"] not in ("published", "archived"):
                raise ValueError("A published rubric version is required")
            return self.create_rubric_version(actor, rubric_id, source["criteria"])

    def save_rubric_draft(self, actor, rubric_id, version, revision, criteria):
        self._validate_rubric_criteria(criteria)
        if type(version) is not int or type(revision) is not int or revision < 0:
            raise ValueError("Invalid rubric version or revision")
        with self._lock:
            draft = next((r for r in self._rubric_versions
                          if r["id"] == rubric_id and r["version"] == version), None)
            if draft is None:
                raise LookupError("Rubric version not found")
            if draft["status"] != "draft":
                raise RuntimeError("Only draft rubrics may be edited")
            if draft["revision"] != revision:
                raise RuntimeError("Rubric draft changed; reload before saving")
            self._event(actor, "save_rubric_draft", draft)
            draft["criteria"] = deepcopy(criteria)
            draft["revision"] += 1
            self._rubric_history.setdefault((rubric_id, version), []).append({
                "content": deepcopy(draft), "actor_id": actor,
                "created_at": datetime.now(timezone.utc).isoformat(),
            })
            return deepcopy(draft)

    def publish_rubric(self, actor, rubric_id, version, revision, expected_active=_UNSPECIFIED):
        with self._lock:
            draft = next((r for r in self._rubric_versions
                          if r["id"] == rubric_id and r["version"] == version), None)
            if draft is None:
                raise LookupError("Rubric version not found")
            if draft["status"] != "draft":
                raise RuntimeError("Only a draft rubric may be published")
            if type(revision) is not int or revision != draft["revision"]:
                raise RuntimeError("Rubric draft changed; reload before publishing")
            self._validate_rubric_criteria(draft["criteria"])
            if any(item["weight"] == 0 for item in draft["criteria"]):
                raise ValueError("Published rubric weights must be positive")
            active = next((r for r in self._rubric_versions
                           if r["id"] == rubric_id and r["status"] == "published"), None)
            if expected_active is not _UNSPECIFIED and expected_active != (active["version"] if active else None):
                raise RuntimeError("Active rubric changed; reload before publishing")
            self._event(actor, "simulate_publish_rubric", draft)
            if expected_active is not _UNSPECIFIED and active:
                self._event(actor, "simulate_retire_rubric", active)
                active["status"] = "archived"
            draft["status"] = "published"
            self._rubrics[rubric_id] = {
                "id": rubric_id, "version": version, "criteria": deepcopy(draft["criteria"])
            }
            return deepcopy(draft)

    def validate_question_bank(self, actor, definition):
        from app.future_skills.objective import validate_definition
        if not isinstance(actor, str) or not actor:
            raise PermissionError("Administrator identity required")
        validate_definition(definition)
        with self._lock:
            challenge = next((c for c in self._challenges
                              if c["id"] == definition["id"]
                              and c["version"] == definition["version"]), None)
            if not challenge:
                raise LookupError("Challenge version not found")
            if challenge["status"] != "draft" or definition["status"] != "draft":
                raise RuntimeError("Question banks can only be edited for draft challenges")
            if (definition["grade_min"], definition["grade_max"]) != (challenge["grade_min"], challenge["grade_max"]):
                raise ValueError("Question bank grade range must match its challenge")
        return {"valid": True}

    def save_question_bank(self, actor, definition, expected_revision):
        if type(expected_revision) is not int or expected_revision < 0:
            raise ValueError("Invalid expected revision")
        with self._lock:
            self.validate_question_bank(actor, definition)
            identity = (definition["id"], definition["version"], definition["question_bank_version"])
            current = self._question_banks.get(identity)
            revision = current["revision"] if current else 0
            if revision != expected_revision:
                raise RuntimeError("Question bank changed; reopen before saving")
            saved = {"definition": deepcopy(definition), "revision": revision + 1}
            self._event(actor, "save_question_bank_draft", definition)
            self._question_banks[identity] = saved
            self._question_bank_history.setdefault(identity, []).append(deepcopy(saved))
            return deepcopy(saved)

    def get_question_bank(self, actor, key, version, bank_version):
        if not isinstance(actor, str) or not actor:
            raise PermissionError("Administrator identity required")
        with self._lock:
            item = self._question_banks.get((key, version, bank_version))
            if item is None:
                raise LookupError("Question bank not found")
            return deepcopy(item)

    def question_bank_history(self, actor, key, version, bank_version):
        self.get_question_bank(actor, key, version, bank_version)
        with self._lock:
            return {"items": deepcopy(self._question_bank_history[(key, version, bank_version)])}

    def preview_question_bank(self, actor, definition, grade):
        from app.future_skills.objective import public_questions
        self.validate_question_bank(actor, definition)
        return {"id": definition["id"], "version": definition["version"],
                "question_bank_version": definition["question_bank_version"],
                "questions": public_questions(definition, grade)}

    def _draft_view(self, challenge):
        return {**deepcopy(challenge),
                "revision": self._challenge_revisions.get((challenge["id"], challenge["version"]), 0),
                "rubric_version": self._challenge_rubrics[(challenge["id"], challenge["version"])]["version"]}

    def list_challenge_drafts(self, actor):
        with self._lock:
            return {"items": [self._draft_view(item) for item in self._challenges if item["status"] == "draft"]}

    def get_challenge_draft(self, actor, key, version=1):
        with self._lock:
            item = next((c for c in self._challenges
                         if c["id"] == key and c["version"] == version and c["status"] == "draft"), None)
            if item is None:
                raise LookupError("Challenge draft not found")
            return self._draft_view(item)

    def challenge_draft_revision(self, actor, key, version=1):
        draft = self.get_challenge_draft(actor, key, version)
        return {key: draft[key] for key in ("id", "version", "revision")}

    def validate_challenge_draft(self, actor, definition):
        from app.future_skills.supabase_admin_drafts import _challenge
        _challenge(definition)
        return {"valid": True}

    def create_challenge(self, actor, definition):
        if not isinstance(definition, dict):
            raise ValueError("Challenge must be an object")
        extended = "revision" in definition or "rubric_version" in definition
        if extended:
            from app.future_skills.supabase_admin_drafts import _challenge
            _challenge(definition)
            if definition["revision"] != 0:
                raise ValueError("New drafts must start at revision 0")
            rubric_version = definition["rubric_version"]
            definition = {k: v for k, v in definition.items() if k not in ("revision", "rubric_version")}
        key = definition.get("id")
        if not isinstance(key, str) or not re.fullmatch(r"[A-Z][A-Z0-9_-]{1,31}", key):
            raise ValueError("Invalid challenge ID")
        if type(definition.get("version")) is not int or definition["version"] != 1:
            raise ValueError("New challenges must start at version 1")
        if definition.get("status") != "draft":
            raise ValueError("New challenges must start as drafts")
        with self._lock:
            if any(item["id"] == key for item in self._challenges):
                raise RuntimeError("Challenge ID already exists")
            self._validate_challenge(definition)
            rubric = next((r for r in self._rubric_versions if r["id"] == definition["rubric_id"]
                           and r["version"] == rubric_version and r["status"] == "published"), None) if extended else self._rubrics[definition["rubric_id"]]
            if rubric is None:
                raise ValueError("An immutable rubric version is required")
            self._event(actor, "create_draft", definition)
            self._challenges.append(deepcopy(definition))
            self._challenge_rubrics[(key, 1)] = deepcopy(rubric)
            self._challenge_revisions[(key, 1)] = 0
            if extended:
                self._revision_required.add((key, 1))
            return self._draft_view(definition) if extended else deepcopy(definition)

    def clone_version(self, actor, key, version):
        with self._lock:
            source = next((c for c in self._challenges if c["id"] == key and c["version"] == version), None)
            if source is None:
                raise LookupError("Challenge version not found")
            if source["status"] != "published":
                raise RuntimeError("Only published challenge versions may be cloned")
            if any(c["id"] == key and c["status"] == "draft" for c in self._challenges):
                raise RuntimeError("A draft version already exists")
            result = deepcopy(source)
            requires_bank = result.pop("assessment_method", None) == "OBJECTIVE"
            result.pop("question_bank_revision", None)
            result["version"] = max(c["version"] for c in self._challenges if c["id"] == key) + 1
            result["status"] = "draft"
            self._event(actor, "clone", result)
            if requires_bank:
                self._objective_required_drafts.add((key, result["version"]))
            self._challenges.append(result)
            self._challenge_rubrics[(key, result["version"])] = deepcopy(
                self._challenge_rubrics[(key, version)]
            )
            self._challenge_revisions[(key, result["version"])] = 0
            return self._draft_view(result)

    def save_challenge(self, actor, definition):
        if not isinstance(definition, dict):
            raise ValueError("Challenge must be an object")
        extended = "revision" in definition or "rubric_version" in definition
        if extended:
            from app.future_skills.supabase_admin_drafts import _challenge
            _challenge(definition)
            expected_revision = definition["revision"]
            rubric_version = definition["rubric_version"]
            definition = {k: v for k, v in definition.items() if k not in ("revision", "rubric_version")}
        key, version = definition.get("id"), definition.get("version")
        with self._lock:
            current = next((c for c in self._challenges if c["id"] == key and c["version"] == version), None)
            if current is None:
                raise LookupError("Challenge version not found")
            if current["status"] != "draft":
                raise RuntimeError("Published or retired versions cannot be edited; clone a draft")
            if not extended and (key, version) in self._revision_required:
                raise ValueError("Expected revision is required")
            if extended and self._challenge_revisions.get((key, version), 0) != expected_revision:
                raise RuntimeError("Challenge draft changed; reload before saving")
            if definition.get("status") != "draft":
                raise ValueError("Use the publication action to change status")
            self._validate_challenge(definition)
            rubric = next((r for r in self._rubric_versions if r["id"] == definition["rubric_id"]
                           and r["version"] == rubric_version and r["status"] == "published"), None) if extended else self._rubrics[definition["rubric_id"]]
            if rubric is None:
                raise ValueError("An immutable rubric version is required")
            self._event(actor, "save_draft", current)
            current.clear()
            current.update(deepcopy(definition))
            self._challenge_rubrics[(key, version)] = deepcopy(rubric)
            self._challenge_revisions[(key, version)] = self._challenge_revisions.get((key, version), 0) + 1
            if extended:
                self._revision_required.add((key, version))
            return self._draft_view(current) if extended else deepcopy(current)

    def _validate_challenge(self, challenge):
        allowed = {
            "id", "version", "title", "track", "secondary_categories", "grade_min",
            "grade_max", "level", "estimated_minutes", "status", "scenario",
            "deliverable", "success_criteria", "rubric_id", "student_steps",
        }
        if set(challenge) != allowed:
            raise ValueError("Challenge must contain exactly the supported fields")
        if (not isinstance(challenge["id"], str)
                or not re.fullmatch(r"[A-Z][A-Z0-9_-]{1,31}", challenge["id"])
                or type(challenge["version"]) is not int or challenge["version"] < 1):
            raise ValueError("Invalid challenge identity or version")
        secondary = challenge["secondary_categories"]
        if (not isinstance(secondary, list) or len(secondary) > 5
                or any(not isinstance(value, str) or value not in
                       ("tech_ai", "creativity", "communication", "enterprise", "analysis")
                       for value in secondary)
                or len(set(secondary)) != len(secondary)):
            raise ValueError("Invalid secondary categories")
        if challenge.get("track") not in ("tech_ai", "creativity", "communication", "enterprise", "analysis", "collaboration"):
            raise ValueError("Invalid track")
        lo, hi = challenge.get("grade_min"), challenge.get("grade_max")
        if type(lo) is not int or type(hi) is not int or not 5 <= lo <= hi <= 12:
            raise ValueError("Invalid grade range")
        if challenge.get("level") not in ("starter", "builder"):
            raise ValueError("Invalid level")
        if type(challenge.get("estimated_minutes")) is not int or not 1 <= challenge["estimated_minutes"] <= 180:
            raise ValueError("Invalid duration")
        for field in ("title", "scenario", "deliverable"):
            if not isinstance(challenge.get(field), str) or not 1 <= len(challenge[field].strip()) <= 5000:
                raise ValueError(f"Invalid {field}")
        for field in ("student_steps", "success_criteria"):
            values = challenge.get(field)
            if not isinstance(values, list) or not values or any(not isinstance(v, str) or not v.strip() or len(v) > 1000 for v in values):
                raise ValueError(f"Invalid {field}")
        rubric_id = challenge.get("rubric_id")
        if not isinstance(rubric_id, str):
            raise ValueError("Invalid rubric ID")
        rubric = self._rubrics.get(rubric_id)
        if not rubric or len(rubric["criteria"]) != 4 or sum(c["weight"] for c in rubric["criteria"]) != 100:
            raise ValueError("A valid four-criterion rubric totaling 100 is required")

    def publish(self, actor, key, version, revision=None, expected_active=_UNSPECIFIED,
                bank_version=None, bank_revision=None):
        with self._lock:
            challenge = next((c for c in self._challenges if c["id"] == key and c["version"] == version), None)
            if challenge is None:
                raise LookupError("Challenge version not found")
            if challenge["status"] != "draft":
                raise RuntimeError("Only a draft may be published")
            if revision is not None:
                if type(revision) is not int or revision < 0:
                    raise ValueError("Invalid revision")
                if self._challenge_revisions.get((key, version), 0) != revision:
                    raise RuntimeError("Challenge draft changed; reload before publishing")
                pinned = self._challenge_rubrics[(key, version)]
                if not any(r["id"] == pinned["id"] and r["version"] == pinned["version"]
                           and r["status"] == "published" for r in self._rubric_versions):
                    raise ValueError("A published rubric version is required")
            self._validate_challenge(challenge)
            available_banks = [bank_key for bank_key in self._question_banks if bank_key[:2] == (key, version)]
            bank = None
            if (key, version) in self._objective_required_drafts and not available_banks:
                raise RuntimeError("Objective replacement requires a question bank")
            if available_banks or bank_version is not None or bank_revision is not None:
                if type(bank_version) is not int or bank_version < 1 or type(bank_revision) is not int or bank_revision < 1:
                    raise RuntimeError("An exact question bank version and revision are required")
                bank = self._question_banks.get((key, version, bank_version))
                if bank is None or bank["revision"] != bank_revision:
                    raise RuntimeError("Question bank changed or not found; reopen before publishing")
                self.validate_question_bank(actor, bank["definition"])
            active = next((c for c in self._challenges if c["id"] == key
                           and c["status"] == "published"
                           and (c["id"], c["version"]) not in self._retired_challenge_versions), None)
            if expected_active is not _UNSPECIFIED:
                actual = active["version"] if active else None
                if expected_active != actual:
                    raise RuntimeError("Active version changed; reload before publishing")
            elif active and revision is None:
                raise RuntimeError("Retire the current published version first")
            result = self._draft_view(challenge) if revision is not None else deepcopy(challenge)
            audit_start = len(self._audit)
            try:
                self._event(actor, "simulate_publish", challenge)
                if active:
                    self._event(actor, "simulate_retire_replaced", active)
            except Exception:
                del self._audit[audit_start:]
                raise
            if active:
                self._retired_challenge_versions.add((active["id"], active["version"]))
            if bank is not None:
                if not hasattr(self, "_objective_definitions"):
                    self._objective_definitions = {}
                self._objective_definitions[(key, version)] = deepcopy(bank["definition"])
                challenge["assessment_method"] = "OBJECTIVE"
                challenge["question_bank_revision"] = bank_revision
                result["assessment_method"] = "OBJECTIVE"
                result["question_bank_version"] = bank_version
                result["question_bank_revision"] = bank_revision
            challenge["status"] = "published"
            result["status"] = "published"
            return result

    def retire(self, actor, key, version):
        with self._lock:
            challenge = next((c for c in self._challenges if c["id"] == key and c["version"] == version), None)
            if challenge is None:
                raise LookupError("Challenge version not found")
            if challenge["status"] != "published" or (key, version) in self._retired_challenge_versions:
                raise RuntimeError("Only an active published version may be retired")
            self._event(actor, "simulate_retire", challenge)
            self._retired_challenge_versions.add((key, version))
            return {**deepcopy(challenge), "status": "archived"}
