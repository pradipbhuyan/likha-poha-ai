"""Future Skills Compass deterministic scoring and recommendation reference engine.

This is a dependency-free reference implementation for backend integration.
It does not perform authentication or persistence. All submitted answers must
be validated and computed on the server before saving to Supabase.
"""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ASSESSMENT = json.loads((ROOT / "content" / "assessment.v1.json").read_text())
CHALLENGE_CATALOG = json.loads((ROOT / "content" / "challenges.v1.json").read_text())

CATEGORY_KEYS = tuple(category["key"] for category in ASSESSMENT["categories"])
QUESTION_IDS = tuple(question["id"] for question in ASSESSMENT["questions"])
QUESTIONS_BY_CATEGORY = {
    category: tuple(q["id"] for q in ASSESSMENT["questions"] if q["category"] == category)
    for category in CATEGORY_KEYS
}
PATH_TITLES = {
    frozenset(("tech_ai", "creativity")): "Creative Technologist",
    frozenset(("tech_ai", "analysis")): "Technology Problem Solver",
    frozenset(("tech_ai", "enterprise")): "Digital Innovator",
    frozenset(("communication", "enterprise")): "Community Entrepreneur",
    frozenset(("communication", "creativity")): "Creative Communicator",
    frozenset(("creativity", "enterprise")): "Social Innovator",
    frozenset(("enterprise", "analysis")): "Practical Strategist",
    frozenset(("creativity", "analysis")): "Design Problem Solver",
    frozenset(("communication", "analysis")): "Evidence-Based Communicator",
    frozenset(("communication", "tech_ai")): "Digital Storyteller",
}


def validate_answers(answers: dict) -> None:
    if not isinstance(answers, dict):
        raise ValueError("Answers must be a question-id-to-rating object")
    if set(answers) != set(QUESTION_IDS):
        missing = sorted(set(QUESTION_IDS) - set(answers))
        extra = sorted(set(answers) - set(QUESTION_IDS))
        raise ValueError(f"Exactly 25 known answers required; missing={missing}; extra={extra}")
    for question_id, value in answers.items():
        if type(value) is not int or value not in (1, 2, 3, 4, 5):
            raise ValueError(f"Invalid rating for {question_id}; expected integer 1 through 5")


def score_assessment(answers: dict) -> dict:
    """Return five equal-weight interest scores and ranked categories.

    Per category: 5 questions rated 1..5. (total - 5) / 20 * 100.
    A score is a preference signal, not a validated ability/career prediction.
    """
    validate_answers(answers)
    scores = {
        category: int(round((sum(answers[id] for id in QUESTIONS_BY_CATEGORY[category]) - 5) / 20 * 100))
        for category in CATEGORY_KEYS
    }
    # Stable tie handling: original assessment category order, never random.
    ranked = sorted(CATEGORY_KEYS, key=lambda category: -scores[category])
    return {
        "assessment_version": ASSESSMENT["version"],
        "scores": scores,
        "ranked_categories": ranked,
        "primary_category": ranked[0],
        "secondary_category": ranked[1],
        "interest_not_ability": True,
        "all_equal": len(set(scores.values())) == 1,
    }


def recommend_learning_path(answers: dict, grade: int, max_challenges: int = 6) -> dict:
    if type(grade) is not int or not 5 <= grade <= 12:
        raise ValueError("Expected grade 5 through 12")
    if type(max_challenges) is not int or not 1 <= max_challenges <= 24:
        raise ValueError("max_challenges must be 1 through 24")
    summary = score_assessment(answers)
    first, second = summary["primary_category"], summary["secondary_category"]
    title = PATH_TITLES.get(frozenset((first, second)), "Future Skills Explorer")
    tracks = [first, second]
    # Collaboration is deliberately cross-cutting, not a sixth radar axis.
    if first in ("enterprise", "communication") or second in ("enterprise", "communication"):
        tracks.append("collaboration")
    # Keep both starter and builder opportunities; don't make the student
    # specialise permanently based on a self-report questionnaire.
    eligible = [c for c in CHALLENGE_CATALOG["challenges"]
                if c["grade_min"] <= grade <= c["grade_max"]]
    def priority(c):
        return (
            0 if c["track"] == first else (1 if c["track"] == second else 2 if c["track"] in tracks else 3),
            0 if c["level"] == "starter" else 1,
            c["id"],
        )
    eligible.sort(key=priority)
    recommended = eligible[:max_challenges]
    return {
        **summary,
        "path_title": title,
        "grade": grade,
        "focus_categories": [first, second],
        "challenge_ids": [c["id"] for c in recommended],
        "is_provisional": True,
        "advice": "Start with the recommended challenges, then explore other areas and adjust your path as your interests grow.",
    }


if __name__ == "__main__":
    sample = {q["id"]: 3 for q in ASSESSMENT["questions"]}
    print(json.dumps(recommend_learning_path(sample, grade=8), indent=2))
