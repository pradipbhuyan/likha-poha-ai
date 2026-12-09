"""Offline tests for draft-only manifest preparation."""
import json

import pytest

from app.future_skills.content_manifest import CONTENT, load_curated_manifest, prepare_manifest


def packages():
    return [
        json.loads((CONTENT / name).read_text(encoding="utf-8"))
        for name in ("challenges.v1.json", "rubrics.v1.json")
    ]


def test_curated_manifest_is_deterministic_and_draft_only():
    first = load_curated_manifest()
    assert first == load_curated_manifest()
    assert len(first["sha256"]) == 64
    assert len(first["challenges"]) == 24
    assert len(first["rubrics"]) == 6
    assert all(item["status"] == "draft" for item in first["challenges"] + first["rubrics"])
    assert all(item["rubric_version"] == 1 for item in first["challenges"])
    assert all(
        any(item["grade_min"] <= grade <= item["grade_max"] for item in first["challenges"])
        for grade in range(5, 13)
    )


@pytest.mark.parametrize("defect", ["duplicate", "published", "incompatible", "weight", "grade"])
def test_invalid_curated_packages_are_rejected(defect):
    challenges, rubrics = packages()
    if defect == "duplicate":
        challenges["challenges"][1]["id"] = challenges["challenges"][0]["id"]
    elif defect == "published":
        challenges["challenges"][0]["status"] = "published"
    elif defect == "incompatible":
        challenges["challenges"][0]["rubric_id"] = "analysis"
    elif defect == "weight":
        rubrics["rubrics"][0]["criteria"][0]["weight"] += 1
    else:
        challenges["challenges"][0]["grade_min"] = 4
    with pytest.raises(ValueError):
        prepare_manifest(challenges, rubrics)
