import { newAiCityProject, parseAiCityProject, serializeAiCityProject } from "./futureSkillsAiCityData";
import "./FutureSkillsAiCity.css";

const CLAIMS = [
  ["Plants get all their food from soil.", "Plants use light, water and carbon dioxide to make sugars; soil supplies water and minerals."],
  ["Plants only need sunlight at night.", "Photosynthesis requires light; plants also respire day and night."],
  ["Every plant grows at the same speed.", "Growth varies with species and conditions such as water, light and temperature."],
];
const FEATURES = [
  ["hints", "Give a hint before a solution"],
  ["examples", "Show a different worked example"],
  ["feedback", "Explain feedback on the student's reasoning"],
  ["privacy", "Avoid collecting unnecessary personal data"],
];
const DIRECTIONS = [["up", "↑", 0, -1], ["left", "←", -1, 0], ["right", "→", 1, 0], ["down", "↓", 0, 1]];

function simulateAiCityRoute(route) {
  let x = 0, y = 0;
  const visited = ["0,0"];
  for (let i = 0; i < route.length; i++) {
    const direction = DIRECTIONS.find(([name]) => name === route[i]);
    if (!direction) return { x, y, visited, message: `Unknown instruction at step ${i + 1}.` };
    const nx = x + direction[2], ny = y + direction[3];
    if (nx < 0 || nx > 3 || ny < 0 || ny > 3 || (nx === 1 && ny === 1)) {
      return { x, y, visited, message: `Step ${i + 1} hits ${nx === 1 && ny === 1 ? "the obstacle" : "the edge"}. Revise the route.` };
    }
    x = nx; y = ny; visited.push(`${x},${y}`);
  }
  return { x, y, visited, message: x === 3 && y === 3 ? "Route reaches the goal." : "Route ends before the goal." };
}

function FactCheck({ value, update, disabled }) {
  return <>
    <h4>Evidence desk</h4>
    <p>Fictional classroom answer: check each claim against the evidence card. Your choices and explanations are not automatically graded.</p>
    <div className="ac-cards">{CLAIMS.map(([claim, evidence], i) => <section className="ac-card" key={claim}>
      <h5>Claim {i + 1}</h5><p>{claim}</p><p><strong>Evidence:</strong> {evidence}</p>
      {update ? <fieldset disabled={disabled}><legend>How does the evidence relate to claim {i + 1}?</legend>
        {["supported", "unsupported"].map(status => <button type="button" key={status}
          aria-pressed={value.verdicts[i] === status} onClick={() => update({ verdicts: value.verdicts.map((v, j) => j === i ? status : v) })}>{status === "supported" ? "Supported" : "Unsupported"}</button>)}
        <label>Correction and evidence for claim {i + 1}
          <textarea maxLength={2000} value={value.corrections[i]} onChange={e => update({ corrections: value.corrections.map((v, j) => j === i ? e.target.value : v) })} />
        </label>
      </fieldset> : <><p><strong>Decision:</strong> {value.verdicts[i] || "Not yet selected"}</p><p><strong>Correction:</strong> {value.corrections[i] || "Not yet added"}</p></>}
    </section>)}</div>
    {update ? <label>Corrected answer<textarea maxLength={2000} disabled={disabled} value={value.answer} onChange={e => update({ answer: e.target.value })} /></label> : <p><strong>Corrected answer:</strong> {value.answer || "Not yet added"}</p>}
  </>;
}

function Route({ value, update, disabled }) {
  const run = simulateAiCityRoute(value.route);
  return <>
    <h4>Robot route lab</h4>
    <p>Start at the top-left, reach the bottom-right and avoid the obstacle. Add directions in order; the test stops at the first invalid move.</p>
    <div className="ac-route-grid" role="img" aria-label={`Four by four grid. Start row 1 column 1; obstacle row 2 column 2; goal row 4 column 4. Robot at row ${run.y + 1} column ${run.x + 1}.`}>
      {Array.from({ length: 16 }, (_, i) => {
        const x = i % 4, y = Math.floor(i / 4);
        const cell = x === run.x && y === run.y ? "🤖" : x === 1 && y === 1 ? "■" : x === 3 && y === 3 ? "★" : run.visited.includes(`${x},${y}`) ? "•" : "";
        return <span key={i} className={run.visited.includes(`${x},${y}`) ? "ac-visited" : ""} aria-hidden="true">{cell}</span>;
      })}
    </div>
    <p role="status">{run.message}</p>
    <p><strong>Instructions:</strong> {value.route.length ? value.route.map((d, i) => `${i + 1}. ${d}`).join(" · ") : "No steps yet"}</p>
    {update ? <fieldset disabled={disabled}><legend>Build and revise the route</legend>
      <div className="ac-actions">{DIRECTIONS.map(([name, icon]) => <button type="button" key={name}
        aria-label={`Add ${name} step`} disabled={value.route.length >= 30}
        onClick={() => update({ route: [...value.route, name] })}>{icon} {name}</button>)}
        <button type="button" disabled={!value.route.length} onClick={() => update({ route: value.route.slice(0, -1) })}>Undo last step</button>
        <button type="button" disabled={!value.route.length} onClick={() => update({ route: [] })}>Clear route</button>
      </div>
      <label>Describe a failed test and what happened<textarea maxLength={2000} value={value.failedRoute} onChange={e => update({ failedRoute: e.target.value })} /></label>
      <label>Explain your correction or efficiency improvement<textarea maxLength={2000} value={value.improvement} onChange={e => update({ improvement: e.target.value })} /></label>
    </fieldset> : <><p><strong>Failed test:</strong> {value.failedRoute || "Not yet added"}</p><p><strong>Improvement:</strong> {value.improvement || "Not yet added"}</p></>}
  </>;
}

function Helper({ value, update, disabled }) {
  return <>
    <h4>Design a responsible helper</h4>
    <p>Choose the features in your prototype. Describe risks, limits and an example interaction; choices are not automatically scored.</p>
    <section className="ac-helper-preview" aria-label="Homework helper prototype">
      <h5>Homework helper prototype</h5>
      <p>A plan for how the student, helper and safeguards work together.</p>
      <div className="ac-helper-flow">
        <article>
          <h5>1. Student interaction</h5>
          <p>{value.example || "Add an example student and helper interaction below."}</p>
        </article>
        <article>
          <h5>2. Helper capabilities</h5>
          {value.features.length ? <ul>{FEATURES.filter(([id]) => value.features.includes(id)).map(([id, label]) => <li key={id}>{label}</li>)}</ul> : <p>No features selected yet.</p>}
        </article>
        <article>
          <h5>3. Safety boundaries</h5>
          <p><strong>Risks and mitigations:</strong> {value.risks || "Not yet described."}</p>
          <p><strong>Rules and limits:</strong> {value.rules || "Not yet described."}</p>
        </article>
      </div>
    </section>
    {update ? <fieldset disabled={disabled}><legend>Feature plan</legend><div className="ac-actions">
      {FEATURES.map(([id, label]) => <button type="button" key={id} aria-pressed={value.features.includes(id)}
        onClick={() => update({ features: value.features.includes(id) ? value.features.filter(x => x !== id) : [...value.features, id] })}>{label}</button>)}
    </div>
      <label>Two misuse risks and how to reduce them<textarea maxLength={2000} value={value.risks} onChange={e => update({ risks: e.target.value })} /></label>
      <label>Safety rules and limits<textarea maxLength={2000} value={value.rules} onChange={e => update({ rules: e.target.value })} /></label>
      <label>Example student and helper interaction<textarea maxLength={2000} value={value.example} onChange={e => update({ example: e.target.value })} /></label>
    </fieldset> : <><p><strong>Risks:</strong> {value.risks || "Not yet added"}</p><p><strong>Rules:</strong> {value.rules || "Not yet added"}</p><p><strong>Example interaction:</strong> {value.example || "Not yet added"}</p></>}
  </>;
}

function Activity({ value, update, disabled }) {
  if (value.quest === "T01") return <FactCheck value={value} update={update} disabled={disabled} />;
  if (value.quest === "T03") return <Route value={value} update={update} disabled={disabled} />;
  return <Helper value={value} update={update} disabled={disabled} />;
}

export function AiCityReview({ value }) {
  return <section className="ac-workspace" aria-label="AI City project review"><Activity value={value} /></section>;
}

export default function FutureSkillsAiCity({ quest, artifact, onChange, disabled }) {
  const parsed = parseAiCityProject(artifact, quest);
  if (artifact && !parsed) return <div><p>Your earlier written work is preserved in its original format.</p>
    <label htmlFor="ac-legacy">Your written work</label><textarea id="ac-legacy" rows={8} maxLength={20000} value={artifact} disabled={disabled} onChange={e => onChange(e.target.value)} /></div>;
  const value = parsed || newAiCityProject(quest);
  function update(changes) {
    const next = serializeAiCityProject({ ...value, ...changes });
    if (next.length <= 20000) onChange(next);
  }
  return <section className="ac-workspace" aria-label="AI City activity workspace"><Activity value={value} update={update} disabled={disabled} /></section>;
}
