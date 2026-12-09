import { questArt } from "./futureSkillsQuestArt";
import { MAP_WORLDS } from "./FutureSkillsQuestMap";
import "./FutureSkillsQuestBriefing.css";

export default function FutureSkillsQuestBriefing({ challenge, status }) {
  const art = questArt(challenge);
  const world = MAP_WORLDS.find((item) => item.key === challenge.track);
  const planner = challenge.id === "T02" && challenge.version === 1 && challenge.track === "tech_ai" &&
    challenge.title === "Design My Study Planner App" &&
    challenge.scenario === "Students forget assignments. Imagine an easy-to-use digital planner that protects privacy." &&
    challenge.deliverable === "Three annotated app screen sketches and one user story";
  return <section className="fs-quest-briefing" aria-label="Mission briefing">
    {planner ? <picture><img src="/future-skills/art/quests/study-planner/study-planner-hero.webp" alt="Students designing a study planner with an AI helper" /></picture> : art && <picture aria-hidden="true">
      <source media="(max-width: 700px)" srcSet={art.mobile} />
      <img src={art.desktop} alt="" loading="lazy" />
    </picture>}
    <div>
      <p>{world?.title || challenge.track}</p>
      <h3>{challenge.title}</h3>
      <p>{challenge.scenario}</p>
      <p>{challenge.level} · {challenge.estimated_minutes} min</p>
      <p>Status: {status}</p>
      <p><strong>Your mission:</strong> {challenge.deliverable}</p>
      {planner && <><ol className="fs-briefing-stages" aria-label="Mission stages"><li>Discover</li><li>Plan</li><li>Design</li><li>Story & privacy</li></ol><p>Begin or continue your mission below.</p></>}
    </div>
  </section>;
}
