import { deriveAchievements, questState } from "./FutureSkillsAdventure";
import "./FutureSkillsQuestMap.css";

export const MAP_WORLDS = [
  { key: "tech_ai", title: "AI City", track: "Technology & AI", description: "Investigate clever technology and make responsible ideas." },
  { key: "creativity", title: "Imagination Island", track: "Creativity", description: "Make something original and let your imagination roam." },
  { key: "communication", title: "Communication Bridge", track: "Communication", description: "Connect through stories, listening and sharing ideas." },
  { key: "enterprise", title: "Enterprise Village", track: "Enterprise", description: "Turn useful ideas into plans, products and possibilities." },
  { key: "analysis", title: "Discovery Observatory", track: "Analysis", description: "Follow clues, investigate evidence and solve puzzles." },
  { key: "collaboration", title: "Teamwork Base", track: "Collaboration", description: "Bring different strengths together to solve challenges." },
];

export function WorldScene({ world }) {
  return <svg className="fs-scene" viewBox="0 0 320 180" aria-hidden="true">
    <defs>
      <linearGradient id={`sky-${world}`} x2="0" y2="1"><stop stopColor="var(--scene-sky)" /><stop offset="1" stopColor="var(--scene-light)" /></linearGradient>
    </defs>
    <rect width="320" height="180" rx="22" fill={`url(#sky-${world})`} />
    <circle cx="264" cy="39" r="21" fill="#fff5c6" opacity=".8" />
    <path d="M0 133 Q70 75 139 130 T320 113 V180 H0Z" fill="var(--scene-hill)" opacity=".55" />
    <path d="M0 155 Q65 120 128 150 T320 139 V180 H0Z" fill="var(--scene-ground)" />
    {world === "tech_ai" && <g stroke="#17458b" strokeWidth="3" strokeLinejoin="round">
      <path d="M34 150V77h39v73M78 150V45h49v105M132 150V68h34v82M235 150V52h38v98" fill="#d8f3ff" />
      <path d="M89 59h10m12 0h8M89 74h10m12 0h8M89 89h10m12 0h8M245 68h17m-17 15h17" fill="none" />
      <path d="M176 129V97q0-16 16-16h23q16 0 16 16v32z" fill="#fff" />
      <rect x="183" y="91" width="40" height="24" rx="8" fill="#3b82f6" />
      <circle cx="194" cy="103" r="3" fill="#fff" stroke="none" /><circle cx="212" cy="103" r="3" fill="#fff" stroke="none" />
      <path d="M203 81V70m-7-2h14M181 129l-8 16m54-16 8 16M18 161h64l14-10h65" fill="none" stroke="#5fd4e5" />
    </g>}
    {world === "creativity" && <g stroke="#984e69" strokeWidth="3" strokeLinejoin="round">
      <path d="M47 145V91l27-28 28 28v54z" fill="#ffe6a8" /><path d="M40 91l34-37 35 37z" fill="#f2748c" />
      <path d="M112 146V76l30-18 30 18v70z" fill="#f9d9ee" /><path d="M106 76l36-28 36 28" fill="#ba7bd4" />
      <path d="M186 144l18-67 13 3-8 68z" fill="#ffd674" /><path d="M203 77l11-24 4 27" fill="#ff8da1" />
      <path d="M230 110q5-28 32-23 25 5 17 27-4 11-17 6-9-3-10 8-2 12-14 5-10-6-8-23z" fill="#fff4d6" />
      <circle cx="246" cy="103" r="4" fill="#ee7795" /><circle cx="262" cy="102" r="4" fill="#75b9d5" /><circle cx="266" cy="114" r="4" fill="#f4c855" />
      <path d="M0 165q70-15 135 2t185-2" fill="none" stroke="#e7afca" />
    </g>}
    {world === "communication" && <g stroke="#9a455d" strokeWidth="3" strokeLinejoin="round">
      <path d="M10 153q70-10 120 4t180-5" fill="none" stroke="#78b7d3" strokeWidth="12" />
      <path d="M35 139Q160 53 285 139M50 134v-25m42 6V88m45 11V73m45 26V73m45 42V88m42 46v-25" fill="none" stroke="#fff6e9" strokeWidth="5" />
      <path d="M42 139h236v13H42z" fill="#e99978" />
      <path d="M91 49q0-15 17-15h31q17 0 17 15v12q0 15-17 15h-12l-12 10v-10h-7q-17 0-17-15z" fill="#fff" />
      <path d="M109 49h30m-30 10h21" fill="none" stroke="#e78aa5" />
      <circle cx="90" cy="121" r="8" fill="#ffdfbd" /><path d="M78 140q0-13 12-13t12 13" fill="#517bd4" />
      <circle cx="226" cy="121" r="8" fill="#ffdfbd" /><path d="M214 140q0-13 12-13t12 13" fill="#e87387" />
    </g>}
    {world === "enterprise" && <g stroke="#3d785b" strokeWidth="3" strokeLinejoin="round">
      <path d="M37 148V88h67v60z" fill="#fff3cf" /><path d="M29 88l42-32 41 32z" fill="#f5a66d" />
      <path d="M119 148V74h68v74z" fill="#e9f8db" /><path d="M111 74l42-28 42 28z" fill="#5fb99b" />
      <path d="M204 148V91h72v57z" fill="#fff0d1" /><path d="M196 91l44-29 44 29z" fill="#f5bc59" />
      <path d="M43 91h55v15H43z" fill="#ee7f74" /><path d="M49 92v14m14-14v14m14-14v14m14-14v14" stroke="#fff" />
      <path d="M143 148v-39h21v39M225 111h30v20h-30z" fill="#a9dced" />
      <circle cx="154" cy="33" r="10" fill="#ffe489" /><path d="M154 19v-6m-15 20h-6m42 0h-6" fill="none" stroke="#ffe489" />
    </g>}
    {world === "analysis" && <g stroke="#365d89" strokeWidth="3" strokeLinejoin="round">
      <path d="M79 151V91q0-41 49-41t49 41v60z" fill="#e6f3ff" /><path d="M79 91q0-41 49-41t49 41z" fill="#849dd3" />
      <path d="M128 50V30m-15 0h30M118 91V58" fill="none" /><path d="M91 151h74v-16H91z" fill="#9db7dc" />
      <path d="M193 147v-45h67v45z" fill="#fff7d9" /><path d="M203 135l12-12 11 4 15-18 10 8" fill="none" stroke="#58aab1" strokeWidth="5" />
      <circle cx="58" cy="67" r="17" fill="#eefaff" /><path d="M70 80l17 18" stroke="#365d89" strokeWidth="7" />
      <path d="M219 35h7m-3-4v8M54 29h8m-4-4v8M268 65h8m-4-4v8" fill="none" stroke="#fff" />
    </g>}
    {world === "collaboration" && <g stroke="#865b36" strokeWidth="3" strokeLinejoin="round">
      <path d="M49 148l44-70 43 70z" fill="#ffd27b" /><path d="M93 78l1 70" fill="none" /><path d="M79 148l14-24 15 24z" fill="#835a56" />
      <path d="M164 146l35-58 35 58z" fill="#7ac1ad" /><path d="M199 88v58" fill="none" />
      <path d="M240 149V92m0 0 20 8-20 8" fill="#ff8d78" />
      <circle cx="141" cy="121" r="8" fill="#ffe0bd" /><path d="M129 143q0-14 12-14t12 14" fill="#6c8bd5" />
      <circle cx="158" cy="122" r="8" fill="#f7c59d" /><path d="M146 143q0-13 12-13t12 13" fill="#e58671" />
      <path d="M124 143h46M30 152h261" fill="none" stroke="#fff2cf" strokeWidth="5" />
    </g>}
    <path d="M12 167q38-9 69 0m160 1q36-10 68-2" fill="none" stroke="#fff" strokeOpacity=".45" strokeWidth="3" strokeLinecap="round" />
  </svg>;
}

export function matchingWork(work, quest) {
  return work && Object.values(work).find((entry) => entry.challenge?.id === quest.id && entry.challenge?.version === quest.version);
}

export function questAction(entry, available, readOnly) {
  const latest = entry?.attempts?.at(-1);
  return readOnly ? "Explore quest" : !available ? "Open quest" : entry?.draft ? "Continue" : latest ? (latest.feedback?.type === "objective" ? "View Results" : latest.status === "submitted" ? "View Submission" : "View Feedback") : entry ? "Continue" : "Start quest";
}

export default function FutureSkillsQuestMap({ catalog, work, path, readOnly, onWorld, onBrowse, onQuest }) {
  const saved = path?.challenge_versions || [];
  const recommended = saved.map((item) => catalog.find((quest) => quest.id === item.id && quest.version === item.version))
    .find((quest) => quest && !matchingWork(work, quest)?.attempts?.some((attempt) => ["completed", "reviewed"].includes(attempt.status)));
  const entry = recommended && matchingWork(work, recommended);
  const achievements = work ? deriveAchievements(work) : [];
  return <div className="fs-map">
    <section className="fs-map-next" aria-label="Next quest">
      <div className="fs-map-next-symbol" aria-hidden="true">✧</div>
      <div><p className="fs-map-kicker">{recommended ? "YOUR NEXT QUEST" : "PICK YOUR OWN PATH"}</p><h4>{recommended?.title || "Where will curiosity take you?"}</h4><p>{recommended ? `${MAP_WORLDS.find((world) => world.key === recommended.track)?.track || recommended.track} · ${recommended.scenario}` : "Explore a world below to find a quest that interests you."}</p>
        {recommended && <p className="fs-map-next-meta">{work ? questState(entry) : "Progress unavailable"}{recommended.estimated_minutes ? ` · ${recommended.estimated_minutes} min` : ""}</p>}
      </div>
      {recommended ? <button type="button" onClick={() => onQuest(recommended, entry)}>{questAction(entry, !!work, readOnly)}</button> : <button type="button" onClick={onBrowse}>Explore quests</button>}
    </section>
    <div className="fs-map-heading"><h3>Choose a skill world</h3><button type="button" className="fs-secondary" onClick={onBrowse}>Browse all quests</button></div>
    <div className="fs-map-landscape">
      <picture className="fs-map-art" aria-hidden="true">
        <source srcSet="/future-skills/art/adventure-landscape-clean.webp" type="image/webp" />
        <img src="/future-skills/art/adventure-landscape-clean.png" width="1672" height="941" alt="" />
      </picture>
      <svg className="fs-map-trail" viewBox="0 0 1000 600" preserveAspectRatio="none" aria-hidden="true"><path d="M125 153 C260 46 278 300 500 165 S756 40 865 160 S720 392 520 431 S250 545 125 435" fill="none" stroke="currentColor" strokeWidth="5" strokeDasharray="3 16" strokeLinecap="round" /></svg>
      <div className="fs-map-worlds">{MAP_WORLDS.map((world) => {
        const quests = catalog.filter((quest) => quest.track === world.key);
        const completed = work ? quests.filter((quest) => matchingWork(work, quest)?.attempts?.some((attempt) => attempt.status === "completed" || attempt.status === "reviewed")).length : null;
        const active = work ? quests.filter((quest) => matchingWork(work, quest)?.draft).length : null;
        const pending = work ? quests.filter((quest) => matchingWork(work, quest)?.attempts?.at(-1)?.status === "submitted").length : null;
        const worldBadges = achievements.filter((badge) => badge.earned && badge.challenge?.track === world.key);
        return <button type="button" className={`fs-map-world fs-scene-${world.key}`} key={world.key} aria-label={`Explore ${world.title}`} title={`${world.track} · ${work ? `${completed} of ${quests.length} quests completed` : "Progress unavailable"}`} onClick={() => onWorld(world.key)}>
          <span className="fs-map-pin" aria-hidden="true">✦</span>
          <span className="fs-map-pin-label">{world.title}</span>
          <img className="fs-map-mobile-art" src={`/future-skills/art/mobile-${world.key}.webp`} alt="" width="600" height="360" loading="lazy" />
          <WorldScene world={world.key} />
          <span className="fs-map-world-copy"><span className="fs-map-world-track">{world.track}</span><strong>{world.title}</strong><span>{world.description}</span>
            <span className="fs-map-world-progress">{work ? `${completed} of ${quests.length} quests completed${active ? ` · ${active} in progress` : ""}${pending ? ` · ${pending} awaiting review` : ""}` : "Progress unavailable"}</span>
            {worldBadges.map((badge) => <span key={badge.id} className="fs-map-world-progress">✦ Earned: {badge.title}</span>)}
            <span className="fs-map-enter">Explore world <span aria-hidden="true">→</span></span></span>
          {recommended?.track === world.key && <span className="fs-map-marker">Suggested</span>}
        </button>;
      })}</div>
    </div>
    <section className="fs-map-achievements" aria-label="Achievements">
      <h3>Adventure badges</h3>
      {work ? <div className="fs-map-badges">{achievements.map((badge) => <div className={`fs-map-badge ${badge.earned ? "earned" : "locked"}`} key={badge.id}>
        <span className="fs-map-badge-icon" aria-hidden="true">{badge.earned ? badge.icon : "🔒"}</span>
        <span><strong>{badge.title}</strong><small className="fs-map-badge-status">{badge.earned ? "Earned" : "Locked"}</small><small>{badge.requirement}</small></span>
      </div>)}</div> : <p>Achievement progress is unavailable right now.</p>}
    </section>
  </div>;
}
