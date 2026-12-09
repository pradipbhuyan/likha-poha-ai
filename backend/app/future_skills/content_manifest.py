"""Prepare and validate curated content locally; this module performs no writes.

The manifest is not a database importer. A future importer must implement an
atomic, authorization-checked insert-only contract and never overwrite authored
or published content. The digest alone does not provide database idempotency.
"""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path

from app.future_skills.studio import MemoryStudioStore

CONTENT = Path(__file__).parent / "content"
TRACKS = frozenset(("tech_ai", "creativity", "communication", "enterprise", "analysis", "collaboration"))
MANIFEST_FIELDS = frozenset((
    "challenge_package_version", "rubric_package_version", "challenges", "rubrics", "sha256",
))


def _unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"Duplicate JSON key: {key}")
        result[key] = value
    return result


def load_curated_manifest():
    """Read the checked-in content only, without opening any network connection."""
    def read(name):
        return json.loads((CONTENT / name).read_text(encoding="utf-8"), object_pairs_hook=_unique_object)

    return prepare_manifest(read("challenges.v1.json"), read("rubrics.v1.json"))


def prepare_manifest(challenge_package, rubric_package):
    """Return a deterministic, validated draft manifest or raise ValueError."""
    if not isinstance(challenge_package, dict) or not isinstance(rubric_package, dict):
        raise ValueError("Content packages must be objects")
    challenges = challenge_package.get("challenges")
    rubrics = rubric_package.get("rubrics")
    if not isinstance(challenges, list) or len(challenges) != 24:
        raise ValueError("The curated package must contain 24 challenges")
    if not isinstance(rubrics, list) or len(rubrics) != 6:
        raise ValueError("The curated package must contain six rubrics")
    for package in (challenge_package, rubric_package):
        if not isinstance(package.get("version"), str) or not package["version"].strip():
            raise ValueError("A content package version is required")

    validated_rubrics = {}
    for rubric in rubrics:
        if not isinstance(rubric, dict) or set(rubric) != {"id", "criteria"}:
            raise ValueError("Invalid rubric definition")
        rubric_id = rubric["id"]
        if not isinstance(rubric_id, str) or rubric_id not in TRACKS or rubric_id in validated_rubrics:
            raise ValueError("Rubric IDs must be unique approved tracks")
        MemoryStudioStore._validate_rubric_criteria(rubric["criteria"])
        validated_rubrics[rubric_id] = {
            "id": rubric_id, "version": 1, "revision": 0, "status": "draft",
            "criteria": deepcopy(rubric["criteria"]),
        }
    if set(validated_rubrics) != TRACKS:
        raise ValueError("All six approved rubrics are required")

    # Reuse the existing authoring validator against the package's own rubrics.
    validator = MemoryStudioStore.__new__(MemoryStudioStore)
    validator._rubrics = validated_rubrics
    validated_challenges = []
    seen = set()
    for challenge in challenges:
        if not isinstance(challenge, dict):
            raise ValueError("Invalid challenge definition")
        validator._validate_challenge(challenge)
        key = challenge["id"]
        if key in seen or challenge["version"] != 1 or challenge["status"] != "draft":
            raise ValueError("Challenges must have unique IDs and be version 1 drafts")
        if challenge["track"] != challenge["rubric_id"]:
            raise ValueError("Challenge track and rubric are incompatible")
        seen.add(key)
        validated_challenges.append({**deepcopy(challenge), "rubric_version": 1})
    for grade in range(5, 13):
        if not any(item["grade_min"] <= grade <= item["grade_max"] for item in validated_challenges):
            raise ValueError(f"No challenge is eligible for grade {grade}")

    manifest = {
        "challenge_package_version": challenge_package["version"],
        "rubric_package_version": rubric_package["version"],
        "challenges": sorted(validated_challenges, key=lambda item: item["id"]),
        "rubrics": sorted(validated_rubrics.values(), key=lambda item: item["id"]),
    }
    canonical = json.dumps(manifest, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return {**manifest, "sha256": sha256(canonical.encode("utf-8")).hexdigest()}


def validate_manifest(manifest):
    """Rebuild a prepared manifest and reject altered or non-draft content.

    Import callers must use this at the trust boundary.  In particular, a
    caller-provided digest is never treated as proof that the body was
    validated.
    """
    if not isinstance(manifest, dict) or set(manifest) != MANIFEST_FIELDS:
        raise ValueError("Invalid content manifest")
    challenges = manifest.get("challenges")
    rubrics = manifest.get("rubrics")
    if not isinstance(challenges, list) or not isinstance(rubrics, list):
        raise ValueError("Invalid content manifest")
    try:
        challenge_package = {
            "version": manifest["challenge_package_version"],
            "challenges": [
                {key: deepcopy(value) for key, value in item.items() if key != "rubric_version"}
                for item in challenges
            ],
        }
        rubric_package = {
            "version": manifest["rubric_package_version"],
            "rubrics": [
                {"id": item["id"], "criteria": deepcopy(item["criteria"])} for item in rubrics
            ],
        }
    except (AttributeError, KeyError, TypeError):
        raise ValueError("Invalid content manifest") from None
    rebuilt = prepare_manifest(challenge_package, rubric_package)
    if rebuilt != manifest:
        raise ValueError("Content manifest body or digest does not match validated draft content")
    return deepcopy(rebuilt)
