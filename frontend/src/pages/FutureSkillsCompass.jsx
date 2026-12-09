import { useState } from "react";
import { authFetch } from "../api/authClient";
import { WorldIcon, interestBand } from "./FutureSkillsAdventure";
import FutureSkillsRecommendations from "./FutureSkillsRecommendations";
import FutureSkillsInterestWeb from "./FutureSkillsInterestWeb";
import "./FutureSkillsCompass.css";

const scenes = {
  tech_ai: ["ai-city", "AI City"],
  creativity: ["imagination-island", "Imagination Island"],
  communication: ["communication-bridge", "Communication Bridge"],
  enterprise: ["enterprise-village", "Enterprise Village"],
  analysis: ["discovery-observatory", "Discovery Observatory"],
};

export default function FutureSkillsCompass({ questionnaire, result, path, progress, onExplore, onChallenge, onRetake, hasDraft }) {
  const [history, setHistory] = useState(null);
  const [historyError, setHistoryError] = useState("");
  const [loadingHistory, setLoadingHistory] = useState(false);
  const categories = questionnaire.categories;
  const leading = [result.primary_category, result.secondary_category]
    .map((key) => categories.find((item) => item.key === key))
    .filter(Boolean);
  const worlds = (path?.focus_categories || []).filter((key, index, all) => scenes[key] && all.indexOf(key) === index);

  async function loadHistory() {
    setLoadingHistory(true);
    setHistoryError("");
    try {
      const response = await authFetch("/api/future-skills/passport");
      if (!Array.isArray(response.assessments)) throw new Error("Interest history is unavailable.");
      setHistory(response.assessments);
    } catch {
      setHistoryError("Interest history is unavailable right now.");
    } finally {
      setLoadingHistory(false);
    }
  }

  return <div className="fs-compass">
    <header className="fs-compass-hero">
      <div><p className="fs-compass-kicker">YOUR INTEREST GALAXY</p>
        <h3>My Interest Galaxy</h3>
        <p>Your curiosity can take you anywhere. Discover what you enjoy and find an adventure to try.</p>
        <p className="fs-compass-disclaimer">These interests are self-reported. {questionnaire.disclaimer}</p>
        <button type="button" onClick={onExplore}>Explore Skill Quests <span aria-hidden="true">→</span></button>
      </div>
      <div className="fs-compass-orbit" aria-hidden="true"><span>✦</span><WorldIcon world={result.primary_category} size={44} /><span>✧</span></div>
    </header>

    <section className="fs-compass-section" aria-labelledby="fs-compass-interests">
      <div className="fs-compass-section-heading"><div><p className="fs-compass-kicker">FIVE WAYS TO EXPLORE</p><h3 id="fs-compass-interests">Your interests, at a glance</h3></div><p>Interests can change as you discover new things.</p></div>
      <FutureSkillsInterestWeb categories={categories} scores={result.scores} />
      <div className="fs-compass-meters">{categories.map((category) => {
        const score = result.scores?.[category.key];
        const band = interestBand(score);
        return <article className={`fs-compass-interest fs-compass-${category.key}`} key={category.key}>
          <WorldIcon world={category.key} size={24} />
          <div className="fs-compass-interest-copy"><div className="fs-compass-meter-heading"><h4>{category.label}</h4><span>{band || "Interest unavailable"}</span></div>
            <p>{category.description}</p>
            <div className="fs-compass-meter" aria-label={`${category.label}: ${band || "Interest unavailable"}`} role="img"><span style={{ width: band ? `${score}%` : "0%" }} /></div>
          </div>
        </article>;
      })}</div>
      <p className="fs-compass-leading">Your leading interests: {leading.map((item) => item.label).join(" and ")}.</p>
      {result.scores?.[result.primary_category] === result.scores?.[result.secondary_category] && <p>Your leading interests are tied; the order is only a consistent display order.</p>}
      <details><summary>How interest labels work and exact scores</summary>
        <p>On the 0–100 interest scale: 0–24 Exploring, 25–49 Curious, 50–74 Growing interest, and 75–100 Strong interest. These labels describe responses, not ability.</p>
        <table><caption>Self-reported interest scores, out of 100</caption><tbody>{categories.map((category) => <tr key={category.key}><th scope="row">{category.label}</th><td>{interestBand(result.scores?.[category.key]) ? result.scores[category.key] : "Unavailable"}</td></tr>)}</tbody></table>
      </details>
    </section>

    <section className="fs-compass-path" aria-labelledby="fs-compass-path-heading">
      <div><p className="fs-compass-kicker">YOUR ACTIVE PATHWAY</p><h3 id="fs-compass-path-heading">{path?.title || "Your learning path"}</h3>
        <p>Your pathway suggests quests linked to your interests. Every world is open to explore.</p>
        {path?.challenge_ids && <p>{progress ? `${path.challenge_ids.filter((id) => ["submitted", "reviewed"].includes(progress[id])).length} of ${path.challenge_ids.length} suggested quests sent in (including reviewed quests).` : "Quest progress is unavailable right now."}</p>}
        {path?.catalog_status === "insufficient_published_content" && <p role="status">Fewer than six published challenges are available for your grade.</p>}
      </div>
      {worlds.length > 0 && <div className="fs-compass-worlds" aria-label="Pathway focus worlds">{worlds.map((key) => <button type="button" className="fs-compass-world" key={key} onClick={onExplore}>
        <img src={`/future-skills/art/worlds/${scenes[key][0]}-${["tech_ai", "creativity"].includes(key) ? "scene" : "16x9"}.webp`} alt="" loading="lazy" />
        <strong>Find {scenes[key][1]} on the Quest Map →</strong>
      </button>)}</div>}
      <details className="fs-compass-recommendations"><summary>See recommended quests</summary>
        <FutureSkillsRecommendations challengeIds={path?.challenge_ids || []} challengeVersions={path?.challenge_versions || []} progress={progress || {}} progressAvailable={Boolean(progress)} onExplore={onChallenge} />
      </details>
    </section>

    <section className="fs-compass-section fs-compass-history" aria-labelledby="fs-compass-history-heading">
      <div><p className="fs-compass-kicker">YOUR JOURNEY</p><h3 id="fs-compass-history-heading">Your interests can grow</h3><p>Come back for another check-in whenever you are curious.</p></div>
      <button type="button" className="fs-secondary" onClick={onRetake}>{hasDraft ? "Resume reassessment" : "Retake assessment"}</button>
      <details onToggle={(event) => { if (event.currentTarget.open && history === null && !loadingHistory && !historyError) loadHistory(); }}>
        <summary>View and compare interest history</summary>
        {loadingHistory && <p role="status">Loading interest history…</p>}
        {historyError && <div role="alert"><p>{historyError}</p><button type="button" onClick={loadHistory}>Retry history</button></div>}
        {history && (history.length ? history.map((item, index) => <article key={item.id}>
          <h4>Check-in {index + 1}{item.completed_at ? ` · ${new Date(item.completed_at).toLocaleDateString()}` : ""}{item.id === result.id ? " · Current" : ""}</h4>
          <ul>{categories.map((category) => {
            const previous = item.scores?.[category.key];
            const current = result.scores?.[category.key];
            return <li key={category.key}>{category.label}: {interestBand(previous) ? `${previous} / 100 (${interestBand(previous)})` : "Unavailable"}{item.id !== result.id && interestBand(current) ? ` · current ${current} / 100 (${interestBand(current)})` : ""}</li>;
          })}</ul>
        </article>) : <p>No previous check-ins are available.</p>)}
      </details>
    </section>
  </div>;
}
