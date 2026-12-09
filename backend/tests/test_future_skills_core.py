"""Offline tests for the Future Skills fixture adapter."""
import unittest

from app.future_skills.engine.compass import ASSESSMENT, QUESTION_IDS, recommend_learning_path
from app.future_skills.service import MemoryAssessmentStore, recommend_published


def answers(value=3):
    return {question_id: value for question_id in QUESTION_IDS}


class FutureSkillsCoreTests(unittest.TestCase):
    def test_source_has_five_questions_per_domain(self):
        self.assertEqual(len(ASSESSMENT["questions"]), 25)
        for category in ASSESSMENT["categories"]:
            self.assertEqual(sum(q["category"] == category["key"] for q in ASSESSMENT["questions"]), 5)

    def test_default_catalog_is_unpublished(self):
        store = MemoryAssessmentStore()
        self.assertEqual(store.published_challenges(8), [])
        store.save_draft("student-a", answers(), 0)
        result = store.complete("student-a", answers(), 8, "request-1", 1)
        self.assertEqual(result["path"]["challenge_ids"], [])

    def test_simulated_catalog_matches_reference_recommendations(self):
        store = MemoryAssessmentStore(simulated_publication=True)
        for grade in range(5, 13):
            expected = recommend_learning_path(answers(), grade)
            store.save_draft(f"student-{grade}", answers(), 0)
            result = store.complete(f"student-{grade}", answers(), grade, "request-1", 1)
            self.assertEqual(result["path"]["challenge_ids"], expected["challenge_ids"])
            self.assertTrue(store.read(f"student-{grade}")["simulated_publication"])

    def test_scores_and_ties(self):
        for value, expected in ((1, 0), (3, 50), (5, 100)):
            store = MemoryAssessmentStore()
            store.save_draft("student", answers(value), 0)
            result = store.complete("student", answers(value), 8, "request", 1)
            self.assertEqual(set(result["assessment"]["scores"].values()), {expected})
            self.assertEqual(result["assessment"]["ranked_categories"], [
                c["key"] for c in ASSESSMENT["categories"]
            ])

    def test_invalid_answers_and_grades_rejected(self):
        store = MemoryAssessmentStore()
        for value in (True, 0, 6, "3", 1.5, None):
            bad = answers()
            bad[QUESTION_IDS[0]] = value
            with self.subTest(value=value), self.assertRaises(ValueError):
                store.complete("student", bad, 8, "request", 0)
        for bad in ({}, {**answers(), "FS-26": 3}):
            with self.assertRaises(ValueError):
                store.complete("student", bad, 8, "request", 0)
        with self.assertRaises(ValueError):
            recommend_published({c["key"]: 50 for c in ASSESSMENT["categories"]}, True, [])
        with self.assertRaises(ValueError):
            store.save_draft("student", {"FS-26": 1}, 0)

    def test_draft_ownership_and_optimistic_revision(self):
        store = MemoryAssessmentStore()
        original = store.save_draft("student-a", {"FS-01": 3}, 0)
        self.assertEqual(store.save_draft("student-a", {"FS-01": 3}, 0), original)
        self.assertIsNone(store.read("student-b")["draft"])
        with self.assertRaises(RuntimeError):
            store.save_draft("student-a", {"FS-01": 4}, 0)
        self.assertEqual(store.read("student-a")["draft"]["answers"], {"FS-01": 3})

    def test_reassessment_requires_explicit_path_switch_and_preserves_work(self):
        store = MemoryAssessmentStore(simulated_publication=True)
        first_answers = answers(1)
        store.save_draft("student", first_answers, 0)
        first = store.complete("student", first_answers, 8, "first", 1)
        store.save_work("student", first["path"]["challenge_ids"][0], 8, "my work", 0)
        new_answers = answers(1)
        for question in ASSESSMENT["questions"]:
            if question["category"] in ("communication", "analysis"):
                new_answers[question["id"]] = 5
        store.save_draft("student", new_answers, 0)
        retake = store.complete("student", new_answers, 8, "retake", 1)
        self.assertTrue(retake["requires_path_confirmation"])
        self.assertEqual(retake["path"], first["path"])
        self.assertNotEqual(retake["suggested_path"], first["path"])
        self.assertEqual(store.read("student")["path"], first["path"])
        self.assertEqual(store.activate_path("student", retake["assessment"]["id"]), retake["suggested_path"])
        self.assertEqual(store.activate_path("student", retake["assessment"]["id"]), retake["suggested_path"])
        self.assertTrue(store.passport("student")["work"])
        with self.assertRaises(RuntimeError):
            store.activate_path("other", retake["assessment"]["id"])

    def test_fixture_work_revisions_and_retry_snapshots(self):
        store = MemoryAssessmentStore(simulated_publication=True)
        store.save_draft("student", answers(), 0)
        path = store.complete("student", answers(), 8, "assessment", 1)["path"]
        key = path["challenge_ids"][0]
        workspace = store.workspace("student", key, 8)
        self.assertEqual(workspace["revision"], 0)
        track = workspace["challenge"]["track"]
        passport = store.passport("student")
        self.assertEqual(len(passport["track_progress"]), 6)
        self.assertEqual(passport["track_progress"][track], {"started": 1, "submitted": 0, "reviewed": 0})
        self.assertEqual(store.read("student")["progress"][key], "started")
        store.save_work("student", key, 8, "first", 0)
        first = store.submit_work("student", key, 8, 1, "first")
        self.assertEqual(first["workspace_revision"], 2)
        self.assertEqual(store.workspace("student", key, 8)["revision"], 2)
        with self.assertRaises(RuntimeError):
            store.save_work("student", key, 8, "stale", 0)
        store.save_work("student", key, 8, "second", 2)
        second = store.submit_work("student", key, 8, 3, "second")
        self.assertEqual(second["workspace_revision"], 4)
        self.assertEqual(store.submit_work("student", key, 8, 1, "first"), first)
        self.assertEqual(len(store.workspace("student", key, 8)["attempts"]), 2)

    def test_retry_and_reassessment_history(self):
        store = MemoryAssessmentStore()
        store.save_draft("student", answers(), 0)
        original = store.complete("student", answers(), 8, "same-request", 1)
        self.assertEqual(store.complete("student", answers(), 8, "same-request", 1), original)
        with self.assertRaises(RuntimeError):
            store.complete("student", answers(5), 8, "same-request", 1)
        with self.assertRaises(RuntimeError):
            store.complete("student", answers(), 8, "different-request", 1)
        store.save_draft("student", answers(5), 0)
        store.complete("student", answers(5), 8, "retake", 1)
        self.assertEqual(len(store.read("student")["history"]), 2)
        self.assertEqual(store.read("other")["history"], [])


if __name__ == "__main__":
    unittest.main()
