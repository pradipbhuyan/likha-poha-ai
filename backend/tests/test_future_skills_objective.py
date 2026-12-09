import json
import unittest
from copy import deepcopy
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from unittest.mock import patch

from app.future_skills.engine.compass import QUESTION_IDS
from app.future_skills.objective import grade_answers, load_definitions, public_questions, validate_answers
from app.future_skills.service import MemoryAssessmentStore
from app.future_skills.studio import MemoryStudioStore


class ObjectiveTests(unittest.TestCase):
    def setUp(self):
        self.definitions = load_definitions()
        self.store = MemoryAssessmentStore(simulated_publication=True)
        self.store.enable_objective_fixture()
        for student in ("alice", "bob"):
            answers = {q: 3 for q in QUESTION_IDS}
            self.store.save_draft(student, answers, 0)
            self.store.complete(student, answers, 8, student, 1)

    def correct_answers(self, definition):
        return {
            q["id"]: q["answer_key"][0] if q["type"] == "OBJECTIVE_SHORT_TEXT" else deepcopy(q["answer_key"])
            for q in definition["questions"]
        }

    def test_all_types_score_and_public_projection(self):
        seen = set()
        for definition in self.definitions.values():
            answers = self.correct_answers(definition)
            self.assertEqual(grade_answers(definition, 8, answers)["score"], 4)
            public = json.dumps(public_questions(definition, 8))
            self.assertNotIn("answer_key", public)
            self.assertNotIn("explanation", public)
            self.assertNotIn("scoring_rule", public)
            for question in definition["questions"]:
                seen.add(question["type"])
                wrong = deepcopy(answers)
                kind = question["type"]
                if kind in ("SINGLE_CHOICE", "SCENARIO_CHOICE"):
                    wrong[question["id"]] = next(x["id"] for x in question["options"] if x["id"] != question["answer_key"])
                    invalid = "invalid"
                elif kind == "MULTIPLE_CHOICE":
                    wrong[question["id"]] = [question["options"][-1]["id"]]
                    invalid = ["invalid"]
                elif kind == "MATCHING":
                    wrong[question["id"]] = {k: question["right"][0]["id"] for k in question["answer_key"]}
                    invalid = {"invalid": "invalid"}
                elif kind == "SEQUENCING":
                    wrong[question["id"]] = list(reversed(question["answer_key"]))
                    invalid = ["invalid"]
                else:
                    wrong[question["id"]] = "wrong"
                    invalid = ""
                self.assertFalse(grade_answers(definition, 8, wrong)["question_results"][definition["questions"].index(question)]["correct"])
                wrong[question["id"]] = invalid
                with self.assertRaises(ValueError):
                    grade_answers(definition, 8, wrong)
            with self.assertRaises(ValueError):
                grade_answers(definition, 8, {})
            with self.assertRaises(LookupError):
                public_questions(definition, 4)
        self.assertEqual(len(seen), 6)
        p = self.definitions[("P01", 2)]
        answers = self.correct_answers(p)
        answers["P01-V2-Q4"] = "  SIXTY! "
        self.assertEqual(grade_answers(p, 8, answers)["score"], 4)

    def test_workspace_submit_retry_and_isolation(self):
        definition = self.definitions[("T01", 2)]
        workspace = self.store.workspace("alice", "T01", 8, 2)
        self.assertNotIn("answer_key", json.dumps(workspace))
        for question in workspace["questions"]:
            self.assertFalse({"answer_key", "scoring_rule", "explanation"} & question.keys())
        self.store.save_work("alice", "T01", 8, "{}", 0, 2)
        with self.assertRaises(ValueError):
            self.store.submit_work("alice", "T01", 8, 1, "incomplete", 2)
        with self.assertRaises(RuntimeError):
            self.store.save_work("alice", "T01", 8, '{"T01-V2-Q1":"a"}', 0, 2)
        draft = self.store.save_work("alice", "T01", 8, json.dumps(self.correct_answers(definition)), 1, 2)
        result = self.store.submit_work("alice", "T01", 8, draft["revision"], "request", 2)
        self.assertEqual(result["feedback"]["score"], 4)
        result["feedback"]["score"] = 0
        self.assertEqual(self.store.submit_work("alice", "T01", 8, draft["revision"], "request", 2)["feedback"]["score"], 4)
        with self.assertRaises(RuntimeError):
            self.store.submit_work("alice", "T01", 8, draft["revision"], "request", 1)
        with self.assertRaises(RuntimeError):
            self.store.submit_work("bob", "T01", 8, draft["revision"], "request", 2)
        self.assertEqual(len(self.store.passport("alice")["work"]["T01"]["attempts"]), 1)
        self.assertEqual(self.store.passport("bob")["work"], {})

    def test_concurrent_submit_retries_and_conflicts(self):
        for student, same_id in (("alice", True), ("bob", False)):
            answers = json.dumps(self.correct_answers(self.definitions[("T01", 2)]))
            draft = self.store.save_work(student, "T01", 8, answers, 0, 2)
            barrier = Barrier(2)

            def submit(index):
                barrier.wait(timeout=5)
                try:
                    request_id = "shared" if same_id else f"request-{index}"
                    return self.store.submit_work(student, "T01", 8, draft["revision"], request_id, 2)
                except RuntimeError as error:
                    return str(error)

            with ThreadPoolExecutor(max_workers=2) as executor:
                results = list(executor.map(submit, range(2)))
            attempts = self.store.passport(student)["work"]["T01"]["attempts"]
            self.assertEqual(len(attempts), 1)
            if same_id:
                self.assertEqual(results[0], results[1])
                self.assertEqual(results[0]["id"], attempts[0]["id"])
            else:
                self.assertEqual(sum(isinstance(result, dict) for result in results), 1)
                self.assertEqual(sum(isinstance(result, str) for result in results), 1)

    def test_missing_grading_material_fails_closed(self):
        self.store.workspace("alice", "T01", 8, 2)
        answers = json.dumps(self.correct_answers(self.definitions[("T01", 2)]))
        draft = self.store.save_work("alice", "T01", 8, answers, 0, 2)
        del self.store._objective_snapshots[("alice", "T01", 2)]
        with self.assertRaisesRegex(ValueError, "definition unavailable"):
            self.store.submit_work("alice", "T01", 8, draft["revision"], "missing-key", 2)
        self.assertEqual(self.store.passport("alice")["work"]["T01"]["attempts"], [])
        with self.assertRaisesRegex(ValueError, "definition unavailable"):
            self.store.save_work("alice", "T01", 8, answers, draft["revision"], 2)

    def test_workspace_keeps_original_private_bank_after_source_change(self):
        workspace = self.store.workspace("alice", "T01", 8, 2)
        self.assertEqual(workspace["question_bank_version"], 1)
        original = self.correct_answers(self.definitions[("T01", 2)])
        self.store._objective_definitions[("T01", 2)]["questions"][0]["answer_key"] = "b"
        draft = self.store.save_work("alice", "T01", 8, json.dumps(original), 0, 2)
        attempt = self.store.submit_work("alice", "T01", 8, draft["revision"], "pinned", 2)
        self.assertEqual(attempt["question_bank_version"], 1)
        self.assertEqual(attempt["feedback"]["score"], 4)
        self.assertEqual(self.store.submit_work("alice", "T01", 8, draft["revision"], "pinned", 2), attempt)

    def test_objective_grading_cannot_connect_to_network(self):
        answers = json.dumps(self.correct_answers(self.definitions[("P01", 2)]))
        with patch("socket.socket.connect", side_effect=AssertionError("Network access during objective grading")), \
                patch("socket.create_connection", side_effect=AssertionError("Network access during objective grading")):
            draft = self.store.save_work("alice", "P01", 8, answers, 0, 2)
            result = self.store.submit_work("alice", "P01", 8, draft["revision"], "offline", 2)
        self.assertEqual(result["feedback"]["score"], 4)

    def test_automatic_attempt_excluded_from_human_review(self):
        store = MemoryStudioStore()
        store.simulated_publication = True
        for challenge in store._challenges:
            challenge["status"] = "published"
        store.enable_objective_fixture()
        interests = {key: 3 for key in QUESTION_IDS}
        store.save_draft("student", interests, 0)
        store.complete("student", interests, 8, "interest", 1)
        answers = json.dumps(self.correct_answers(self.definitions[("T01", 2)]))
        draft = store.save_work("student", "T01", 8, answers, 0, 2)
        attempt = store.submit_work("student", "T01", 8, draft["revision"], "objective", 2)
        self.assertEqual(store.review_queue("admin"), [])
        self.assertEqual(store.review_records("admin", "all")["items"], [])
        with self.assertRaises(LookupError):
            store.review_detail("admin", attempt["id"])
        with self.assertRaises(RuntimeError):
            store.review_submission("admin", attempt["id"], [], "overwrite")
        self.assertEqual(store.passport("student")["work"]["T01"]["attempts"][0], attempt)

    def test_invalid_drafts_are_rejected(self):
        definition = self.definitions[("T01", 2)]
        with self.assertRaises(ValueError):
            validate_answers(definition, 8, {"unexpected": "a"})
        with self.assertRaises(ValueError):
            self.store.workspace("alice", "T01", 4, 2)
        with self.assertRaises(LookupError):
            self.store.workspace("alice", "T01", 8, 1)
        with self.assertRaises(ValueError):
            self.store.save_work("alice", "T01", 8, '{"x":1,"x":2}', 0, 2)


if __name__ == "__main__":
    unittest.main()
