# Future Skills six-world illustration pack

Six original illustrated world environments were cropped from the generated six-scene concept sheet. Each is free of embedded titles, buttons, progress counts, and labels. The artwork itself is NOT interactive; implement meaningful status, titles, and actions in React.

## Owner-attested AI-generated provenance

According to the project owner, the Future Skills illustrations were generated specifically for Likha Poha AI using AI tools operated through the owner's own accounts. Independent verification of individual tool licence terms and publication rights has not been completed.

## Image files

- `worlds/<slug>.webp`: **preferred sharp panoramic hero** for wide desktop world pages (832px wide).
- `worlds/<slug>.png`: lossless reference of the same panoramic hero.
- `worlds/<slug>-16x9.webp`: 1280x720 composition that preserves the sharp full panorama in the center with softly blurred illustration extensions above and below. This is a derived layout aid, not newly generated extra scene detail.

The four marker coordinates in `manifest.json` are provisional landmark waypoints. They are not a required quest sequence or a claim about grade eligibility. Review placement with actual screenshots.

## Install to existing app (after downloading ZIP to Downloads)

```bash
mkdir -p ~/Pradips_Project/cbse-tutor-platform-future-skills/frontend/public/future-skills/art
unzip -o ~/Downloads/future-skills-six-worlds.zip -d ~/Pradips_Project/cbse-tutor-platform-future-skills/frontend/public/future-skills/art/
```

The image URLs will have the prefix `/future-skills/art/worlds/`, for example `/future-skills/art/worlds/ai-city.webp`.

## Integration cautions

- Keep approved Adventure Map, Compass, Passport, grading, achievements, publication, and Admin Question Bank unchanged.
- Bind actual quests from the existing catalog and student records; do not map synthetic icons to nonexistent challenges.
- Preserve the difference between human-reviewed projects and automatically graded objective challenges.
- Student status controls: Start/Continue/View Results/Review feedback, only as supported by existing versioned data.
- Keep unapproved drafts unavailable; no hosted DB writes, migrations, or automatic publication.
- Keep labels and hit targets as accessible React DOM controls on top of illustration, with contrast scrims where needed.
- All crops are illustrations and deliberately contain no UI text, scores, or status labels.
