import { Bot, Lightbulb, MessageCircle, Rocket, Search, Users, Sparkles, Lock, Award } from "lucide-react";

export const WORLDS = [
  { key: "tech_ai", name: "Technology & AI", icon: Bot, description: "Investigate technology and build responsible ideas." },
  { key: "creativity", name: "Creativity", icon: Lightbulb, description: "Imagine, design and improve original ideas." },
  { key: "communication", name: "Communication", icon: MessageCircle, description: "Share ideas and listen to other perspectives." },
  { key: "enterprise", name: "Enterprise", icon: Rocket, description: "Turn useful ideas into practical plans." },
  { key: "analysis", name: "Analysis", icon: Search, description: "Explore evidence and solve interesting problems." },
  { key: "collaboration", name: "Collaboration", icon: Users, description: "Work together and learn from others." },
];

export function WorldIcon({ world, size = 28 }) {
  const Icon = (WORLDS.find((item) => item.key === world) || WORLDS[0]).icon;
  return <span className={`fs-world-icon fs-world-${world}`} aria-hidden="true"><Icon size={size} strokeWidth={1.8} /></span>;
}

/* Display bands on the existing 0–100 interest scale, not ability or achievement. */
export function interestBand(score) {
  if (typeof score !== "number" || !Number.isFinite(score) || score < 0 || score > 100) return null;
  if (score < 25) return "Exploring";
  if (score < 50) return "Curious";
  if (score < 75) return "Growing interest";
  return "Strong interest";
}

export function scoreLabel(score, maximum) {
  return typeof score === "number" && Number.isFinite(score) && typeof maximum === "number" && Number.isFinite(maximum)
    ? `${score} / ${maximum}` : "Score unavailable";
}

export function questState(entry) {
  if (!entry) return "Ready to explore";
  if (entry.draft) return "Adventure started";
  const latest = entry.attempts?.at(-1);
  if (latest?.status === "completed") return "Quest completed";
  if (latest?.status === "reviewed") return "Reviewed";
  if (latest?.status === "submitted") return "Awaiting feedback";
  return "Adventure started";
}

function completed(attempt) {
  return attempt?.status === "completed" && attempt?.feedback?.type === "objective"
    || attempt?.status === "reviewed" && attempt?.feedback?.type === "human_review";
}

export function deriveAchievements(work) {
  const entries = Object.values(work || {});
  const rules = [
    { id: "fact-checker", title: "AI Fact-Checker", icon: "✓", requirement: "Complete Spot the AI Mistake.", find: (challenge, attempt) => challenge?.id === "T01" && attempt?.status === "completed" && attempt?.feedback?.type === "objective" },
    { id: "detective", title: "Problem Detective", icon: "⌕", requirement: "Complete The Water Leak Detective.", find: (challenge, attempt) => challenge?.id === "P01" && attempt?.status === "completed" && attempt?.feedback?.type === "objective" },
    { id: "creative", title: "Creative Explorer", icon: "✦", requirement: "Complete an objective Creativity quest or have a Creativity project reviewed.", find: (challenge, attempt) => challenge?.track === "creativity" && completed(attempt) },
  ];
  return rules.map((rule) => {
    for (const entry of entries) {
      for (const attempt of entry.attempts || []) {
        const challenge = attempt.challenge;
        if (challenge && (!entry.challenge || (entry.challenge.id === challenge.id && entry.challenge.version === challenge.version)) && rule.find(challenge, attempt)) {
          return { ...rule, earned: true, challenge, attempt };
        }
      }
    }
    return { ...rule, earned: false };
  });
}

export function WorldCards({ work, onExplore }) {
  return <div className="fs-world-grid">{WORLDS.map((world) => {
    const entries = Object.values(work || {}).filter((entry) => entry.challenge?.track === world.key);
    const status = entries.some((entry) => entry.attempts?.some(completed)) ? "Quest completed"
      : entries.some((entry) => entry.attempts?.some((attempt) => attempt.status === "submitted")) ? "Awaiting feedback"
        : entries.length ? "Adventure started" : "Ready to explore";
    return <article className={`fs-world-card fs-world-${world.key}`} key={world.key}>
      <WorldIcon world={world.key} /><span className="fs-world-orbit" aria-hidden="true">✦</span>
      <p className="fs-eyebrow">SKILL WORLD</p><h4>{world.name}</h4><p>{world.description}</p>
      <p className="fs-state">{status}</p>
      <button type="button" className="fs-secondary" onClick={() => onExplore(world.key)}>{entries.length ? "Continue exploring" : "Explore world"}</button>
    </article>;
  })}</div>;
}

export function AchievementCollection({ work, onEvidence }) {
  const achievements = deriveAchievements(work);
  return <section className="fs-adventure-section"><div className="fs-section-heading"><div><p className="fs-eyebrow">YOUR COLLECTION</p><h3>My achievements</h3><p>Each badge celebrates a completed adventure—not an interest score.</p></div><Award aria-hidden="true" /></div>
    <div className="fs-badge-grid">{achievements.map((badge) => <article className={`fs-badge-card ${badge.earned ? "earned" : "locked"}`} key={badge.id}>
      <div className="fs-badge-art" aria-hidden="true">{badge.earned ? badge.icon : <Lock size={24} />}</div>
      <div><p className="fs-eyebrow">{badge.earned ? "EARNED" : "LOCKED"}</p><h4>{badge.title}</h4><p>{badge.requirement}</p>
        {badge.earned && <button type="button" className="fs-secondary" onClick={() => onEvidence(badge.challenge, badge.attempt)}>View supporting adventure</button>}</div>
    </article>)}</div>
  </section>;
}

export function PassportAdventure({ passport, categories, catalog, onWorld, onAttempt, onQuest }) {
  const work = passport.work || {};
  const entries = Object.values(work);
  const attempts = entries.flatMap((entry) => (entry.attempts || []).map((attempt) => ({ entry, attempt, challenge: attempt.challenge || entry.challenge })));
  const achievements = deriveAchievements(work);
  const earned = achievements.filter((badge) => badge.earned).length;
  const completedCount = new Set(entries.filter((entry) => entry.challenge?.id && entry.attempts?.some(completed)).map((entry) => entry.challenge.id)).size;
  const assessment = passport.assessments?.at(-1);
  const recommendations = passport.path?.challenge_versions || [];
  const available = Array.isArray(catalog) ? catalog : [];
  const isCompleted = (item) => entries.some((entry) => entry.challenge?.id === item.id && entry.challenge?.version === item.version && entry.attempts?.some(completed));
  const completedRecommended = recommendations.filter(isCompleted).length;
  const recommended = recommendations.map((item) => available.find((quest) => quest.id === item.id && quest.version === item.version)).find((item) => item && !isCompleted(item));
  return <div className="fs-adventure">
    <section className="fs-passport-hero"><div className="fs-hero-copy"><p className="fs-eyebrow">MY SKILLS ADVENTURE</p><h3>My Skills Passport</h3><p>Your interests are a starting point—not a test of ability. Explore, try and grow at your own pace.</p>
      <div className="fs-hero-stats"><span><strong>{completedCount}</strong> quests completed</span><span><strong>{earned}</strong> achievements earned</span></div>
      {recommendations.length > 0 && <div><p>Pathway exploration: {completedRecommended} of {recommendations.length} recommended quests completed</p><progress max={recommendations.length} value={completedRecommended} aria-label="Pathway exploration progress" /></div>}
      {recommended && <button type="button" onClick={() => onQuest(recommended)}>Explore suggested quest</button>}
    </div><div className="fs-explorer-emblem" aria-hidden="true"><Sparkles size={56} /><span>✦</span></div></section>
    <section className="fs-path-banner"><WorldIcon world={passport.path?.focus_categories?.[0] || "tech_ai"} /><div><p className="fs-eyebrow">MY EXPLORER PATH</p><h3>{passport.path?.title || "Your journey starts here"}</h3><p>{passport.path ? `Your current pathway connects ${passport.path.focus_categories?.map((key) => WORLDS.find((world) => world.key === key)?.name || key).join(" and ") || "your interests"} with quests to explore.` : "Complete your interest check-in to discover a suggested pathway."}</p></div></section>
    <section className="fs-adventure-section"><div className="fs-section-heading"><div><p className="fs-eyebrow">DISCOVER</p><h3>My interest galaxy</h3><p>These are your reported interests, not marks or measures of ability.</p></div><Sparkles aria-hidden="true" /></div>
      {assessment ? <div className="fs-interest-grid">{categories.map((category) => {
        const score = assessment.scores?.[category.key];
        const band = interestBand(score);
        return <article key={category.key}><WorldIcon world={category.key} size={22} /><div><h4>{category.label}</h4>
          {band ? <><meter min="0" max="100" value={score} aria-label={`${category.label} interest`} /><small>{band}</small></> : <small>Interest unavailable</small>}
        </div></article>;
      })}</div> : <p>No interest check-in yet.</p>}
      <details><summary>How interest labels work</summary><p>On the 0–100 interest scale: 0–24 Exploring, 25–49 Curious, 50–74 Growing interest, and 75–100 Strong interest. These display bands describe responses, not ability.</p></details>
      <details><summary>My interest history</summary>{(passport.assessments || []).map((item, index) => <article key={item.id}><h4>Check-in {index + 1}</h4><ul>{categories.map((category) => <li key={category.key}>{category.label}: {interestBand(item.scores?.[category.key]) ? `${item.scores[category.key]} / 100 interest scale` : "Interest unavailable"}</li>)}</ul></article>)}</details>
    </section>
    <section className="fs-adventure-section"><div className="fs-section-heading"><div><p className="fs-eyebrow">EXPLORE</p><h3>My six skill worlds</h3><p>Choose a world to find your next quest.</p></div></div><WorldCards work={work} onExplore={onWorld} /></section>
    <AchievementCollection work={work} onEvidence={onAttempt} />
    <section className="fs-adventure-section"><div className="fs-section-heading"><div><p className="fs-eyebrow">YOUR JOURNEY</p><h3>My completed adventures</h3><p>Your submissions and feedback stay in your private Passport.</p></div></div>
      {!attempts.length && <p>Your first adventure is waiting to be explored.</p>}
      <div className="fs-completed-grid">{attempts.map(({ entry, attempt, challenge }, index) => <article className="fs-completed-card" key={attempt.id || index}><WorldIcon world={challenge?.track} /><div><h4>{challenge?.title || "Challenge"}</h4><p>{attempt.status === "completed" ? "Quest completed" : attempt.status === "reviewed" ? "Reviewed" : "Awaiting feedback"}</p>
        {attempt.feedback?.type === "objective" && <strong>{scoreLabel(attempt.feedback.score, attempt.feedback.max_score)}</strong>}
        <div className="fs-actions"><button type="button" onClick={() => onAttempt(challenge || entry.challenge, attempt)}>View {attempt.feedback?.type === "objective" ? "Results" : "Feedback"}</button></div>
        <details><summary>Adventure details</summary>{attempt.feedback?.type !== "objective" && <p>{attempt.artifact}</p>}
          {attempt.feedback?.feedback && <p>{attempt.feedback.feedback}</p>}
          <ul>{(attempt.feedback?.criteria || []).map((criterion) => <li key={criterion.label}>{criterion.label}: {criterion.status === "Assessed" ? scoreLabel(criterion.score, criterion.weight) : "Not Assessed"}{criterion.evidence && <p>Evidence: {criterion.evidence}</p>}</li>)}</ul>
          {attempt.feedback?.question_results && <ol>{attempt.feedback.question_results.map((result) => <li key={result.question_id}>{result.correct ? "Correct" : "Keep exploring"}<p>{result.explanation}</p></li>)}</ol>}
        </details></div></article>)}</div>
      {passport.reviewed_evidence?.length > 0 && <details><summary>Reviewed evidence</summary>{passport.reviewed_evidence.map((item, i) => <p key={i}>{item.criterion}: {item.evidence}</p>)}</details>}
    </section>
  </div>;
}
