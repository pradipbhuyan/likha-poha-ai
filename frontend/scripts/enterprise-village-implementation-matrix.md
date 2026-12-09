# Enterprise Village — implementation matrix

Catalog source: `backend/app/future_skills/content/challenges.v1.json`; map order: E01–E04. All are version 1. Source records are draft; the isolated synthetic fixture exposes them locally as published. E01–E02: grades 5–12; E03–E04: grades 8–12.

| Quest | Catalog deliverable | Distinct interaction | Reusable patterns | Synthetic scenario |
|---|---|---|---|---|
| E01 Plan a Class Activity | Timeline, task list and role plan | Arrange reading-circle tasks on a timeline and assign roles fairly | Stable IDs, reorder buttons/drag, selected-item editor, undo | Prepare books, invite classmates, facilitate and tidy a short reading circle |
| E02 Price a School-Fair Product | Cost table, proposed price and explanation | Editable fictional cost table with transparent revenue/profit calculation | Compact row editor, accessible table, calculated preview | Fictional bookmark paper, ribbon and packaging costs |
| E03 The Rs 500 Mini Business | Budget, simple plan, cost calculation and promotion idea | Allocate fictional expenses against Rs 500; visualize remaining/over-budget amount and explain choices | Editable cost rows, immediate arithmetic feedback, safe numeric inputs | A school-fair bookmark stall for classmates |
| E04 Discover a Community Need | Problem statement, user questions and mini project plan | Link a community need to questions and feasible service steps, with a visual plan | Selected-item editing, safe non-identifying prompts, plan preview | A fictional community book-sharing service |

All use the enterprise human-review rubric: customer/community need 25%, practical plan/priorities 25%, resource/money reasoning 30%, reflection/responsibility 20%. Do not infer subjective grades. Retain original success criteria, mission, version, grade rules and artwork. Quest images are mapped in `futureSkillsQuestArt.js`; provenance and source metadata remain in `public/future-skills/art/quest-visuals/manifest.json`.

Compatibility: existing unstructured text drafts and snapshots must remain readable and editable without silent loss; new graphical artifacts require a versioned, validated serialization. Existing revision checks, saved-draft review, idempotent submission and pending human review remain in the shared journey shell.
