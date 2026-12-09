import { useState } from "react";
import { questState } from "./FutureSkillsAdventure";
import { matchingWork, questAction } from "./FutureSkillsQuestMap";
import { questArt } from "./futureSkillsQuestArt";
import "./FutureSkillsWorldAdventure.css";

// Positions are percentages of the native full-frame scene, near illustrated paths.
const WORLDS = {
  tech_ai: { asset: "ai-city", ids: ["T02", "T03", "T04", "T01"], points: [[23, 67], [43, 48], [65, 66], [76, 69]] },
  creativity: { asset: "imagination-island", ids: ["C01", "C02", "C03", "C04"], points: [[21, 53], [43, 47], [74, 50], [69, 78]] },
  communication: { asset: "communication-bridge", ids: ["M01", "M02", "M03", "M04"], points: [[20, 48], [39, 60], [65, 48], [72, 80]] },
  enterprise: { asset: "enterprise-village", ids: ["E01", "E02", "E03", "E04"], points: [[22, 48], [45, 56], [68, 48], [58, 84]] },
  analysis: { asset: "discovery-observatory", ids: ["P02", "P03", "P04", "P01"], points: [[23, 55], [44, 48], [68, 62], [44, 84]] },
  collaboration: { asset: "teamwork-base", ids: ["L01", "L02", "L03", "L04"], points: [[22, 50], [39, 70], [58, 52], [68, 80]] },
};

export default function FutureSkillsWorldAdventure({ world, quests, work, readOnly, onQuest, onBack, achievementHint, loading }) {
  const [selectedId, setSelectedId] = useState(null);
  const [unavailable, setUnavailable] = useState(null);
  const config = WORLDS[world.key];
  const slots = config.ids.map((id) => quests.find((quest) => quest.id === id));
  const extra = quests.filter((quest) => !config.ids.includes(quest.id));
  const selected = quests.find((quest) => `${quest.id}:${quest.version}` === selectedId);
  const completed = work && quests.filter((quest) => matchingWork(work, quest)?.attempts?.some((attempt) => ["completed", "reviewed"].includes(attempt.status))).length;

  function details(quest) {
    const entry = matchingWork(work, quest);
    const status = work ? questState(entry) : "Progress unavailable";
    const hint = achievementHint(quest, entry);
    const art = quest.track === "creativity" ? questArt(quest) : null;
    return <div className="fs-world-mission-content">
      {art && <img className="fs-world-quest-cover" src={art.desktop} alt="" loading="lazy" width="1280" height="720" />}
      <h4>{quest.title}</h4><p>{quest.scenario}</p>
      <p className="fs-world-mission-meta">{quest.level}{quest.estimated_minutes ? ` · ${quest.estimated_minutes} min` : ""} · {status}</p>
      {hint && <p className="fs-world-mission-hint">{hint}</p>}
      <button type="button" disabled={loading} onClick={() => onQuest(quest, entry)}>{questAction(entry, !!work, readOnly)}</button>
    </div>;
  }

  return <div className="fs-world-adventure">
    <div className="fs-world-adventure-heading">
      <div><p className="fs-eyebrow">{world.track}</p><h3>{world.title}</h3><p>{world.description}</p>
        <p>{work ? `${completed} of ${quests.length} quests completed` : "Progress unavailable"}</p></div>
      <button type="button" className="fs-secondary" onClick={onBack}>← Adventure Map</button>
    </div>
    <div className="fs-world-environment">
      <picture>
        <source srcSet={`/future-skills/art/worlds/${config.asset}-scene.webp`} type="image/webp" />
        <img src={`/future-skills/art/worlds/${config.asset}-scene.png`} width="1672" height="941" alt="" />
      </picture>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <polyline points={config.points.map((point) => point.join(",")).join(" ")} />
      </svg>
      {slots.map((quest, index) => {
        if (!quest) return <button type="button" className="fs-world-stop" data-state="unavailable" key={config.ids[index]}
          style={{ left: `${config.points[index][0]}%`, top: `${config.points[index][1]}%` }}
          aria-label={`Quest ${index + 1} unavailable`} onClick={() => setUnavailable(index + 1)}>{index + 1}</button>;
        const entry = matchingWork(work, quest);
        const status = work ? questState(entry) : "Progress unavailable";
        const state = !work ? "unavailable" : status === "Quest completed" || status === "Reviewed" ? "completed" : status === "Awaiting feedback" ? "submitted" : entry ? "started" : "ready";
        return <button type="button" className="fs-world-stop" data-state={state} key={`${quest.id}:${quest.version}`}
          style={{ left: `${config.points[index][0]}%`, top: `${config.points[index][1]}%` }}
          aria-label={`Open quest ${index + 1}: ${quest.title} · ${status}`} title={`${quest.title} · ${status}`}
          disabled={loading}
          onClick={() => onQuest(quest, entry)}>{index + 1}</button>;
      })}
    </div>
    {unavailable && <p role="status">Quest {unavailable} is unavailable for your grade or is not currently published.</p>}
    <p className="fs-world-legend"><span className="fs-world-legend-desktop">Blue: ready · Amber: started · Purple: awaiting feedback · Green: completed or reviewed · Gray: unavailable or progress unavailable</span><span className="fs-world-legend-mobile">Quest status appears in each mission below.</span></p>
    <section className="fs-world-selected" aria-label="Mission details">
      <label>Inspect a mission
        <select value={selectedId || ""} onChange={(event) => setSelectedId(event.target.value || null)}>
          <option value="">Choose a mission</option>
          {quests.map((quest) => <option key={`${quest.id}:${quest.version}`} value={`${quest.id}:${quest.version}`}>{quest.title}</option>)}
        </select>
      </label>
      {selected && details(selected)}
    </section>
    <div className="fs-world-mobile-trail" aria-label="World missions">
      {slots.map((quest, index) => quest ? <article className="fs-world-mobile-stop" key={`${quest.id}:${quest.version}`}>
        <button type="button" className="fs-world-mobile-number" disabled={loading}
          aria-label={`Open quest ${index + 1}: ${quest.title} · ${work ? questState(matchingWork(work, quest)) : "Progress unavailable"}`}
          onClick={() => onQuest(quest, matchingWork(work, quest))}>{index + 1}</button>{details(quest)}
      </article> : <article className="fs-world-mobile-stop" key={config.ids[index]}>
        <button type="button" className="fs-world-mobile-number" aria-label={`Quest ${index + 1} unavailable`} onClick={() => setUnavailable(index + 1)}>{index + 1}</button>
        <p>Quest {index + 1} is unavailable for your grade or is not currently published.</p>
      </article>)}
    </div>
    {extra.length > 0 && <section className="fs-world-extra"><h4>More quests</h4>{extra.map((quest) => <article key={`${quest.id}:${quest.version}`}>{details(quest)}</article>)}</section>}
    {!quests.length && <p>No published challenges are available in this world for your grade.</p>}
  </div>;
}
