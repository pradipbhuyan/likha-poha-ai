"""Deterministic objective grading. Private definitions never cross the student boundary.

All questions use one point, all-or-nothing. Short text uses Unicode casefold,
whitespace collapse, and replaces Unicode punctuation with spaces; no semantic
inference or AI provider is involved.
"""
from copy import deepcopy
import json
from pathlib import Path
import unicodedata

TYPES = frozenset({
    "SINGLE_CHOICE", "MULTIPLE_CHOICE", "SCENARIO_CHOICE",
    "MATCHING", "SEQUENCING", "OBJECTIVE_SHORT_TEXT",
})
PUBLIC_FIELDS = frozenset({
    "id", "question_version", "type", "prompt", "scenario", "options",
    "left", "right", "items", "grade_min", "grade_max",
})


def _text(value):
    if not isinstance(value, str) or not value.strip():
        raise ValueError("Expected nonempty text")
    return value


def _options(items):
    if not isinstance(items, list) or len(items) < 2:
        raise ValueError("Expected at least two options")
    ids = []
    for item in items:
        if not isinstance(item, dict) or set(item) != {"id", "label"}:
            raise ValueError("Invalid option")
        ids.append(_text(item["id"]))
        _text(item["label"])
    if len(ids) != len(set(ids)):
        raise ValueError("Duplicate option ID")
    return ids


def normalize_short_text(value):
    _text(value)
    if len(value) > 500:
        raise ValueError("Answer too long")
    return " ".join(
        "".join(" " if unicodedata.category(ch).startswith("P") else ch
                for ch in value.casefold()).split()
    )


def validate_question(question, challenge):
    required = {"id", "question_version", "challenge_id", "challenge_version", "type",
                "prompt", "grade_min", "grade_max", "status", "scoring_rule",
                "answer_key", "explanation"}
    optional = {"scenario", "options", "left", "right", "items"}
    if not isinstance(question, dict) or not required <= question.keys() or question.keys() - required - optional:
        raise ValueError("Invalid question fields")
    _text(question["id"])
    _text(question["prompt"])
    _text(question["explanation"])
    if "scenario" in question:
        _text(question["scenario"])
    if (type(question["challenge_version"]) is not int
            or (question["challenge_id"], question["challenge_version"]) != (challenge["id"], challenge["version"])):
        raise ValueError("Question challenge version mismatch")
    if type(question["question_version"]) is not int or question["question_version"] < 1:
        raise ValueError("Invalid question version")
    if (type(question["grade_min"]) is not int or type(question["grade_max"]) is not int
            or not challenge["grade_min"] <= question["grade_min"] <= question["grade_max"] <= challenge["grade_max"]):
        raise ValueError("Invalid question grade range")
    if question["status"] != challenge["status"] or question["status"] not in ("draft", "published"):
        raise ValueError("Invalid publication state")
    if (not isinstance(question["type"], str) or question["type"] not in TYPES
            or question["scoring_rule"] != "ALL_OR_NOTHING"):
        raise ValueError("Unsupported question type or scoring rule")
    kind = question["type"]
    required_interaction = {
        "SINGLE_CHOICE": {"options"}, "SCENARIO_CHOICE": {"options"},
        "MULTIPLE_CHOICE": {"options"}, "MATCHING": {"left", "right"},
        "SEQUENCING": {"items"}, "OBJECTIVE_SHORT_TEXT": set(),
    }[kind]
    if {key for key in ("options", "left", "right", "items") if key in question} != required_interaction:
        raise ValueError("Invalid interaction fields")
    for key in required_interaction:
        _options(question[key])
    if kind == "SCENARIO_CHOICE" and "scenario" not in question:
        raise ValueError("Scenario required")
    key = question["answer_key"]
    if kind == "OBJECTIVE_SHORT_TEXT":
        if not isinstance(key, list) or not key or len({normalize_short_text(v) for v in key}) != len(key):
            raise ValueError("Invalid approved answer variants")
    else:
        validate_answer(question, key)
    return question


def validate_answer(question, answer, *, partial=False):
    kind = question["type"]
    if kind in ("SINGLE_CHOICE", "SCENARIO_CHOICE"):
        if not isinstance(answer, str) or answer not in _options(question["options"]):
            raise ValueError("Invalid choice")
    elif kind == "MULTIPLE_CHOICE":
        ids = _options(question["options"])
        if (not isinstance(answer, list) or (not partial and not answer) or any(not isinstance(v, str) for v in answer)
                or len(set(answer)) != len(answer) or not set(answer) <= set(ids)):
            raise ValueError("Invalid multiple choices")
    elif kind == "MATCHING":
        left, right = _options(question["left"]), _options(question["right"])
        if (not isinstance(answer, dict) or not set(answer) <= set(left) or (not partial and set(answer) != set(left))
                or any(not isinstance(v, str) or v not in right for v in answer.values())):
            raise ValueError("Invalid mapping")
    elif kind == "SEQUENCING":
        ids = _options(question["items"])
        if (not isinstance(answer, list) or any(not isinstance(v, str) for v in answer)
                or len(answer) != len(set(answer)) or not set(answer) <= set(ids)
                or (not partial and len(answer) != len(ids))):
            raise ValueError("Invalid sequence")
    elif kind == "OBJECTIVE_SHORT_TEXT":
        if not normalize_short_text(answer):
            raise ValueError("Empty normalized answer")
    else:
        raise ValueError("Unsupported question type")


def validate_definition(definition):
    required = {"id", "version", "question_bank_version", "grade_min", "grade_max", "status", "questions"}
    if not isinstance(definition, dict) or set(definition) != required:
        raise ValueError("Invalid objective definition")
    _text(definition["id"])
    if (type(definition["version"]) is not int or definition["version"] < 1
            or type(definition["question_bank_version"]) is not int or definition["question_bank_version"] < 1
            or type(definition["grade_min"]) is not int or type(definition["grade_max"]) is not int
            or not 5 <= definition["grade_min"] <= definition["grade_max"] <= 12
            or definition["status"] not in ("draft", "published")):
        raise ValueError("Invalid objective challenge identity")
    questions = definition["questions"]
    if not isinstance(questions, list) or not questions:
        raise ValueError("Questions required")
    seen = set()
    for question in questions:
        validate_question(question, definition)
        if question["id"] in seen:
            raise ValueError("Duplicate question ID")
        seen.add(question["id"])
    return definition


def public_questions(definition, grade):
    validate_definition(definition)
    if type(grade) is not int or not definition["grade_min"] <= grade <= definition["grade_max"]:
        raise LookupError("Challenge not available")
    questions = definition["questions"]
    if any(not q["grade_min"] <= grade <= q["grade_max"] for q in questions):
        raise LookupError("Question set not available")
    return [{k: deepcopy(v) for k, v in question.items() if k in PUBLIC_FIELDS} for question in questions]


def validate_answers(definition, grade, answers, *, complete=False):
    public_questions(definition, grade)
    if not isinstance(answers, dict):
        raise ValueError("Answers must be an object")
    questions = {q["id"]: q for q in definition["questions"]}
    if not set(answers) <= set(questions) or (complete and set(answers) != set(questions)):
        raise ValueError("Unknown or missing answers")
    for key, answer in answers.items():
        validate_answer(questions[key], answer, partial=not complete)


def grade_answers(definition, grade, answers):
    validate_answers(definition, grade, answers, complete=True)
    results = []
    for question in definition["questions"]:
        answer, key, kind = answers[question["id"]], question["answer_key"], question["type"]
        if kind == "MULTIPLE_CHOICE":
            correct = set(answer) == set(key)
        elif kind == "OBJECTIVE_SHORT_TEXT":
            correct = normalize_short_text(answer) in {normalize_short_text(v) for v in key}
        else:
            correct = answer == key
        results.append({"question_id": question["id"], "question_version": question["question_version"],
                        "correct": correct, "score": int(correct), "max_score": 1,
                        "explanation": question["explanation"]})
    return {"score": sum(result["score"] for result in results), "max_score": len(results),
            "question_results": results}


def load_definitions():
    path = Path(__file__).parent / "content" / "objective.drafts.v2.json"
    data = json.loads(path.read_text())
    if not isinstance(data, list):
        raise ValueError("Invalid objective content")
    definitions = {}
    for definition in data:
        validate_definition(definition)
        identity = (definition["id"], definition["version"])
        if identity in definitions:
            raise ValueError("Duplicate challenge version")
        definitions[identity] = definition
    return definitions
