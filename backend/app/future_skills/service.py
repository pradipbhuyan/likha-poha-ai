"""Future Skills assessment primitives and an isolated, volatile test adapter.

The in-memory adapter is for tests and explicit local demonstrations only. It is
not a persistent store, is not connected to Supabase, and must not be selected
automatically when persistent storage is unavailable.
"""
from copy import deepcopy
from datetime import datetime, timezone
import json
from pathlib import Path
from threading import RLock
from uuid import uuid4

from app.future_skills.engine.compass import (
    ASSESSMENT,
    CATEGORY_KEYS,
    CHALLENGE_CATALOG,
    PATH_TITLES,
    QUESTION_IDS,
    score_assessment,
)


def _unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Duplicate JSON field")
        result[key] = value
    return result


def validate_draft(answers):
    if not isinstance(answers, dict):
        raise ValueError("Answers must be an object")
    for key, value in answers.items():
        if key not in QUESTION_IDS or type(value) is not int or value not in range(1, 6):
            raise ValueError("Answers must contain known question IDs and integer ratings 1 to 5")


def recommend_published(scores, grade, challenges):
    """Apply reference ordering to explicitly published, grade-eligible content."""
    if type(grade) is not int or not 5 <= grade <= 12:
        raise ValueError("Grade must be between 5 and 12")
    ranked = sorted(CATEGORY_KEYS, key=lambda category: -scores[category])
    first, second = ranked[:2]
    tracks = [first, second]
    if first in ("enterprise", "communication") or second in ("enterprise", "communication"):
        tracks.append("collaboration")
    eligible = [
        item for item in challenges
        if item.get("status") == "published"
        and item["grade_min"] <= grade <= item["grade_max"]
    ]
    eligible.sort(key=lambda item: (
        0 if item["track"] == first else 1 if item["track"] == second else
        2 if item["track"] in tracks else 3,
        0 if item["level"] == "starter" else 1,
        item["id"],
    ))
    selected = []
    seen = set()
    for item in eligible:
        if item["id"] not in seen:
            selected.append(item)
            seen.add(item["id"])
        if len(selected) == 6:
            break
    return {
        "title": PATH_TITLES.get(frozenset((first, second)), "Future Skills Explorer"),
        "focus_categories": [first, second],
        "challenge_ids": [item["id"] for item in selected],
        "challenge_versions": [
            {"id": item["id"], "version": item["version"]} for item in selected
        ],
        "catalog_status": "ready" if len(selected) == 6 else "insufficient_published_content",
    }


class MemoryAssessmentStore:
    """Thread-safe fixture-only store; all state disappears on process restart."""

    def __init__(self, *, simulated_publication=False):
        self._lock = RLock()
        self._students = {}
        self._objective_snapshots = {}
        self._retired_challenge_versions = set()
        self._challenges = deepcopy(CHALLENGE_CATALOG["challenges"])
        content = Path(__file__).parent / "content" / "rubrics.v1.json"
        self._rubrics = {
            r["id"]: {**r, "version": 1}
            for r in json.loads(content.read_text())["rubrics"]
        }
        self._challenge_rubrics = {
            (item["id"], item["version"]): deepcopy(self._rubrics[item["rubric_id"]])
            for item in self._challenges
        }
        self.simulated_publication = simulated_publication
        if simulated_publication:
            for item in self._challenges:
                item["status"] = "published"

    def enable_objective_fixture(self):
        """Install simulated replacement versions in a disposable fixture only."""
        if not self.simulated_publication:
            raise RuntimeError("Objective fixture requires simulated publication")
        from app.future_skills.objective import load_definitions

        with self._lock:
            if hasattr(self, "_objective_definitions"):
                raise RuntimeError("Objective fixture is already enabled")
            self._objective_definitions = load_definitions()
            for (challenge_id, version) in self._objective_definitions:
                source = next(c for c in self._challenges if c["id"] == challenge_id and c["version"] == 1)
                replacement = deepcopy(source)
                replacement.update(
                    version=version, status="published", assessment_method="OBJECTIVE", question_bank_revision=1,
                    scenario=(
                        "Review a fictional classroom survey and check an AI-generated answer against its evidence."
                        if challenge_id == "T01" else
                        "Investigate fictional school water readings and distinguish observations from possible causes."
                    ),
                    deliverable="Answer the four questions, review your responses, and submit your saved draft.",
                )
                self._retired_challenge_versions.add((challenge_id, 1))
                self._challenges.append(replacement)
                self._challenge_rubrics[(challenge_id, version)] = deepcopy(self._challenge_rubrics[(challenge_id, 1)])

    def _student(self, student_id):
        if not isinstance(student_id, str) or not student_id:
            raise ValueError("An authenticated profile ID is required")
        return self._students.setdefault(student_id, {
            "draft": None, "history": [], "path": None, "requests": {},
            "proposals": {}, "active_assessment_id": None, "work": {}, "submission_requests": {},
        })

    def read(self, student_id):
        with self._lock:
            record = self._student(student_id)
            pinned = {item["id"]: item["version"] for item in (record["path"] or {}).get("challenge_versions", [])}
            progress = {}
            ambiguous = set()
            for work in record["work"].values():
                challenge = work["challenge"]
                key = challenge["id"]
                if pinned and (key not in pinned or challenge["version"] != pinned[key]):
                    continue
                if key in progress or key in ambiguous:
                    progress.pop(key, None)
                    ambiguous.add(key)
                    continue
                progress[key] = ("draft" if work["draft"] else
                                 work["attempts"][-1]["status"] if work["attempts"] else "started")
            return deepcopy({
                "draft": record["draft"],
                "latest_completed": record["history"][-1] if record["history"] else None,
                "history": record["history"],
                "path": record["path"],
                "pending_path": record["proposals"].get(record["history"][-1]["id"]) if record["history"] else None,
                "progress": progress,
                "storage": "volatile_fixture",
                "simulated_publication": self.simulated_publication,
            })

    def save_draft(self, student_id, answers, expected_revision):
        validate_draft(answers)
        if type(expected_revision) is not int or expected_revision < 0:
            raise ValueError("A non-negative draft revision is required")
        with self._lock:
            record = self._student(student_id)
            revision = record["draft"]["revision"] if record["draft"] else 0
            if expected_revision != revision:
                if (record["draft"] and expected_revision + 1 == revision
                        and record["draft"]["answers"] == answers):
                    return deepcopy(record["draft"])
                raise RuntimeError("Draft changed; reload before saving")
            record["draft"] = {
                "answers": deepcopy(answers),
                "revision": revision + 1,
                "questionnaire_version": ASSESSMENT["version"],
            }
            return deepcopy(record["draft"])

    def complete(self, student_id, answers, grade, request_id, expected_revision):
        if not isinstance(request_id, str) or not 1 <= len(request_id) <= 128:
            raise ValueError("A completion request ID is required")
        result = score_assessment(answers)
        with self._lock:
            path = recommend_published(result["scores"], grade, self.published_challenges(grade))
            record = self._student(student_id)
            existing = record["requests"].get(request_id)
            if existing:
                if existing["answers"] != answers or existing["grade"] != grade:
                    raise RuntimeError("Completion request ID was already used for different data")
                return deepcopy(existing["response"])
            draft = record["draft"]
            if (not draft or type(expected_revision) is not int
                    or expected_revision != draft["revision"]
                    or answers != draft["answers"]):
                raise RuntimeError("Draft changed; reload and save before completing")
            assessment = {
                "id": str(uuid4()),
                "answers": deepcopy(answers),
                "completed_at": datetime.now(timezone.utc).isoformat(),
                **result,
            }
            record["history"].append(assessment)
            if record["path"] is None:
                record["path"] = path
                record["active_assessment_id"] = assessment["id"]
            else:
                record["proposals"][assessment["id"]] = path
            response = {"assessment": assessment, "path": deepcopy(record["path"]),
                        "suggested_path": path, "requires_path_confirmation": assessment["id"] in record["proposals"]}
            record["draft"] = None
            record["requests"][request_id] = {
                "answers": deepcopy(answers), "grade": grade, "response": deepcopy(response),
            }
            return deepcopy(response)

    def activate_path(self, student_id, assessment_id):
        with self._lock:
            record = self._student(student_id)
            if not record["history"] or record["history"][-1]["id"] != assessment_id:
                raise RuntimeError("Only the latest assessment's suggested path can be activated")
            if record["active_assessment_id"] == assessment_id:
                return deepcopy(record["path"])
            proposed = record["proposals"].get(assessment_id)
            if proposed is None:
                raise RuntimeError("No suggested path is waiting for activation")
            record["path"] = deepcopy(proposed)
            record["active_assessment_id"] = assessment_id
            del record["proposals"][assessment_id]
            return deepcopy(record["path"])

    def _challenge_for_student(self, record, challenge_key, grade):
        if not record["history"]:
            raise PermissionError("Complete the interest assessment first")
        matches = [c for c in self.published_challenges(grade) if c["id"] == challenge_key]
        if not matches:
            raise LookupError("Challenge not found")
        return matches[0]

    def _workspace_key(self, record, challenge_key, version):
        return next((key for key, work in record["work"].items()
                     if work["challenge"]["id"] == challenge_key
                     and work["challenge"]["version"] == version), None)

    def _legacy_workspace_version(self, record, challenge_key, grade):
        versions = {work["challenge"]["version"] for work in record["work"].values()
                    if work["challenge"]["id"] == challenge_key}
        if len(versions) > 1:
            raise RuntimeError("Multiple workspace versions exist; specify a version")
        return next(iter(versions)) if versions else self._challenge_for_student(record, challenge_key, grade)["version"]

    def workspace(self, student_id, challenge_key, grade, version=None):
        with self._lock:
            record = self._student(student_id)
            if not record["history"]:
                raise PermissionError("Complete the interest assessment first")
            if version is not None and (type(version) is not int or version < 1):
                raise ValueError("Invalid challenge version")
            if version is None:
                version = self._legacy_workspace_version(record, challenge_key, grade)
            key = self._workspace_key(record, challenge_key, version)
            work = record["work"].get(key) if key is not None else None
            if work is not None and (type(grade) is not int or not work["challenge"]["grade_min"] <= grade <= work["challenge"]["grade_max"]):
                raise LookupError("Challenge not available")
            if work is None:
                challenge = self._challenge_for_student(record, challenge_key, grade)
                if version != challenge["version"]:
                    raise LookupError("Challenge version not found")
                rubric = self._challenge_rubrics[(challenge["id"], challenge["version"])]
                work = {"challenge": deepcopy(challenge), "rubric": deepcopy(rubric),
                        "draft": None, "attempts": [], "revision": 0}
                definition = getattr(self, "_objective_definitions", {}).get((challenge_key, version))
                if challenge.get("assessment_method") == "OBJECTIVE":
                    if not definition:
                        raise ValueError("Objective grading definition unavailable")
                    from app.future_skills.objective import public_questions

                    work["questions"] = public_questions(definition, grade)
                    work["question_bank_version"] = definition["question_bank_version"]
                    work["question_bank_revision"] = challenge["question_bank_revision"]
                    self._objective_snapshots[(student_id, challenge_key, version)] = deepcopy(definition)
                key = challenge_key if challenge_key not in record["work"] else f"{challenge_key}:v{version}"
                record["work"][key] = work
            return deepcopy(work)

    def save_work(self, student_id, challenge_key, grade, artifact, expected_revision, version=None):
        if version is not None and (type(version) is not int or version < 1):
            raise ValueError("Invalid challenge version")
        if not isinstance(artifact, str) or len(artifact) > 20000:
            raise ValueError("Work must be text of at most 20000 characters")
        if type(expected_revision) is not int or expected_revision < 0:
            raise ValueError("A non-negative revision is required")
        with self._lock:
            record = self._student(student_id)
            if not record["history"]:
                raise PermissionError("Complete the interest assessment first")
            if version is None:
                version = self._legacy_workspace_version(record, challenge_key, grade)
            self.workspace(student_id, challenge_key, grade, version)
            key = self._workspace_key(record, challenge_key, version)
            work = record["work"][key]
            challenge = work["challenge"]
            definition = self._objective_snapshots.get((student_id, challenge_key, version))
            if challenge.get("assessment_method") == "OBJECTIVE" and not definition:
                raise ValueError("Objective grading definition unavailable")
            if definition:
                from app.future_skills.objective import validate_answers

                try:
                    answers = json.loads(artifact, object_pairs_hook=_unique_object)
                except (ValueError, TypeError):
                    raise ValueError("Invalid objective answers") from None
                validate_answers(definition, grade, answers)
            revision = work["revision"]
            if revision != expected_revision:
                if (work["draft"] and expected_revision + 1 == revision
                        and work["draft"]["artifact"] == artifact):
                    return deepcopy(work["draft"])
                raise RuntimeError("Draft changed; reload before saving")
            work["revision"] = revision + 1
            work["draft"] = {
                "artifact": artifact, "revision": revision + 1,
                "challenge": deepcopy(challenge),
                "rubric": deepcopy(work["rubric"]),
            }
            return deepcopy(work["draft"])

    def submit_work(self, student_id, challenge_key, grade, expected_revision, request_id, version=None):
        if version is not None and (type(version) is not int or version < 1):
            raise ValueError("Invalid challenge version")
        if not isinstance(request_id, str) or not 1 <= len(request_id) <= 128:
            raise ValueError("A submission request ID is required")
        with self._lock:
            record = self._student(student_id)
            existing = record["submission_requests"].get(request_id)
            if existing:
                challenge = existing["result"]["challenge"]
                if type(grade) is not int or not challenge["grade_min"] <= grade <= challenge["grade_max"]:
                    raise LookupError("Challenge not available")
                if (existing["challenge_key"] != challenge_key or existing["revision"] != expected_revision
                        or (version is not None and existing["result"]["challenge"]["version"] != version)):
                    raise RuntimeError("Submission request ID already used")
                return deepcopy(existing["result"])
            if not record["history"]:
                raise PermissionError("Complete the interest assessment first")
            if version is None:
                version = self._legacy_workspace_version(record, challenge_key, grade)
            key = self._workspace_key(record, challenge_key, version)
            work = record["work"].get(key) if key is not None else None
            if work is not None and (type(grade) is not int or not work["challenge"]["grade_min"] <= grade <= work["challenge"]["grade_max"]):
                raise LookupError("Challenge not available")
            draft = work["draft"] if work else None
            if not draft or type(expected_revision) is not int or draft["revision"] != expected_revision:
                raise RuntimeError("Draft changed; reload before submitting")
            if not draft["artifact"].strip():
                raise ValueError("Write your work before submitting")
            definition = self._objective_snapshots.get((student_id, challenge_key, version))
            if work["challenge"].get("assessment_method") == "OBJECTIVE" and not definition:
                raise ValueError("Objective grading definition unavailable")
            objective_result = None
            if definition:
                from app.future_skills.objective import grade_answers

                try:
                    answers = json.loads(draft["artifact"], object_pairs_hook=_unique_object)
                except (ValueError, TypeError):
                    raise ValueError("Invalid objective answers") from None
                objective_result = grade_answers(definition, grade, answers)
            submission = {
                "id": str(uuid4()), "attempt": len(work["attempts"]) + 1,
                "request_id": request_id, "draft_revision": expected_revision,
                "artifact": draft["artifact"], "challenge": draft["challenge"],
                "rubric": draft["rubric"], "status": "submitted",
                "workspace_revision": work["revision"] + 1,
                "feedback": {
                    "type": "pending_review", "formal": False,
                    "criteria": [
                        {"label": c["label"], "score": None, "status": "Not Assessed"}
                        for c in draft["rubric"]["criteria"]
                    ],
                },
            }
            if objective_result is not None:
                submission["status"] = "completed"
                submission["assessment_method"] = "OBJECTIVE"
                submission["question_bank_version"] = definition["question_bank_version"]
                submission["question_bank_revision"] = work["question_bank_revision"]
                submission["feedback"] = {"type": "objective", "formal": False,
                                          "criteria": [], **objective_result}
            work["attempts"].append(submission)
            work["draft"] = None
            work["revision"] += 1
            record["submission_requests"][request_id] = {
                "challenge_key": challenge_key, "revision": expected_revision,
                "result": deepcopy(submission),
            }
            return deepcopy(submission)

    def passport(self, student_id):
        with self._lock:
            record = self._student(student_id)
            if not record["history"]:
                raise PermissionError("Complete the interest assessment first")
            tracks = {key: {"started": 0, "submitted": 0, "reviewed": 0}
                      for key in (*CATEGORY_KEYS, "collaboration")}
            evidence = []
            progress = {}
            for key, work in record["work"].items():
                track = work["challenge"]["track"]
                identity = work["challenge"]["id"]
                version = work["challenge"]["version"]
                counts = progress.setdefault(identity, {"started": True, "submitted": False, "reviewed": False,
                                                        "track": track, "version": version})
                if version > counts["version"]:
                    counts["track"], counts["version"] = track, version
                counts["submitted"] |= bool(work["attempts"])
                reviewed = [attempt for attempt in work["attempts"] if attempt["status"] == "reviewed"]
                counts["reviewed"] |= bool(reviewed)
                for attempt in reviewed:
                    feedback = attempt["feedback"]
                    if feedback.get("type") != "human_review" or feedback.get("formal") is not True:
                        continue
                    for criterion in feedback["criteria"]:
                        if (criterion.get("status") == "Assessed"
                                and isinstance(criterion.get("evidence"), str)
                                and criterion["evidence"].strip()):
                            evidence.append({"challenge_id": work["challenge"]["id"], "submission_id": attempt["id"],
                                             "track": track, "criterion": criterion["label"],
                                             "evidence": criterion["evidence"]})
            for counts in progress.values():
                for name in ("started", "submitted", "reviewed"):
                    tracks[counts["track"]][name] += int(counts[name])
            return deepcopy({
                "assessments": record["history"],
                "path": record["path"],
                "work": record["work"],
                "track_progress": tracks,
                "reviewed_evidence": evidence,
                "storage": "volatile_fixture",
            })

    def published_challenges(self, grade):
        if type(grade) is not int or not 5 <= grade <= 12:
            raise ValueError("Grade must be between 5 and 12")
        with self._lock:
            return deepcopy([
                item for item in self._challenges
                if item["status"] == "published" and item["grade_min"] <= grade <= item["grade_max"]
                and (item["id"], item["version"]) not in self._retired_challenge_versions
            ])
