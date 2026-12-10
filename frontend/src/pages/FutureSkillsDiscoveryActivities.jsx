import { newDiscovery, parseDiscovery, serializeDiscovery } from "./futureSkillsDiscoveryData";
import "./FutureSkillsDiscovery.css";

const SLOTS = ["9:00–9:30", "9:30–10:00", "10:00–10:30 · break", "10:30–11:00"];
const EVENTS = ["Science display", "Art workshop", "Story circle"];
const CRITERIA = ["Cost", "Time", "Impact"];
const OPTIONS = [
  { name: "Bus", details: "₹30 · 30 minutes · 3 impact units", scores: [3, 3, 3] },
  { name: "Bicycle", details: "₹0 · 40 minutes · 1 impact unit", scores: [5, 2, 5] },
  { name: "Car", details: "₹100 · 20 minutes · 5 impact units", scores: [1, 5, 1] },
];
const HABITS = ["Reading", "Practice", "Group study", "Other"];

function Timetable({ value, update, disabled }) {
  const clash = value.slots.some((slot, i) => value.slots.some((other, j) => i !== j && slot === other));
  const breakBusy = value.slots.includes(2);
  return <>
    <h4>Rebuild the event timetable</h4>
    <p>Fictional example: each event needs the same hall for 30 minutes. Protect the 10:00 break. Choose an available time for each event.</p>
    <div className="do-schedule" aria-label="Event timetable">
      {SLOTS.map((slot, index) => <section className="do-slot" key={slot}>
        <h5>{slot}</h5>
        {EVENTS.filter((_, i) => value.slots[i] === index).map((event) => <p className="do-event" key={event}>{event} · hall</p>)}
        {!value.slots.includes(index) && <p>{index === 2 ? "Break available" : "Available"}</p>}
      </section>)}
    </div>
    <p role="status">{clash ? "Room clash: two events use the hall at the same time." : "No shared-hall clash."} {breakBusy ? "The break is occupied." : "The break is clear."}</p>
    {update && <fieldset disabled={disabled}>
      <legend>Move event blocks</legend>
      <div className="do-event-controls">{EVENTS.map((event, i) => <div className="do-event-control" role="group" aria-label={`${event} time`} key={event}>
        <strong>{event}</strong>
        <div className="do-slot-choices">{SLOTS.map((slot, j) => {
          const selected = value.slots[i] === j;
          const occupants = value.slots.map((current, k) => k !== i && current === j ? k : -1).filter((k) => k >= 0);
          const sourceClear = value.slots[i] !== 2 && !value.slots.some((current, k) => k !== i && current === value.slots[i]);
          const canSwap = j !== 2 && occupants.length === 1 && sourceClear;
          const unavailable = j === 2 || (occupants.length > 0 && !canSwap);
          const description = !selected && canSwap ? ` · swap with ${EVENTS[occupants[0]]}` : !selected && unavailable ? " · unavailable" : "";
          return <button type="button" key={slot} aria-label={`${event}: ${slot}${description}`} aria-pressed={selected}
            disabled={disabled || (unavailable && !selected)}
            onClick={() => {
              if (!unavailable && !selected) update({ slots: value.slots.map((current, k) => k === i ? j : canSwap && k === occupants[0] ? value.slots[i] : current) });
            }}>{slot}{description}</button>;
        })}</div>
      </div>)}</div>
      <label>Explain your changes and any trade-offs
        <textarea rows={3} maxLength={2000} value={value.explanation} onChange={(e) => update({ explanation: e.target.value })} />
      </label>
    </fieldset>}
    {!update && <p><strong>Explanation:</strong> {value.explanation || "Not yet added"}</p>}
  </>;
}

function Travel({ value, update, disabled }) {
  const total = value.weights.reduce((a, b) => a + b, 0);
  return <>
    <h4>Compare travel options</h4>
    <p>Fictional values for one journey. Impact units are invented for comparison, not measured emissions. Higher scores are better; lower cost, time and impact receive higher scores.</p>
    {update && <fieldset disabled={disabled}>
      <legend>How important is each criterion?</legend>
      <div className="do-controls">{CRITERIA.map((criterion, i) => <label key={criterion}>{criterion} weight: {value.weights[i]}
        <input type="range" min="0" max="5" step="1" value={value.weights[i]} onChange={(e) => update({ weights: value.weights.map((weight, j) => j === i ? Number(e.target.value) : weight) })} />
      </label>)}</div>
    </fieldset>}
    {!update && <p><strong>Weights:</strong> {CRITERIA.map((criterion, i) => `${criterion} ${value.weights[i]}`).join(" · ")}</p>}
    <div className="do-options">{OPTIONS.map((option) => {
      const points = option.scores.reduce((sum, score, i) => sum + score * value.weights[i], 0);
      return <article className="do-option" key={option.name}>
        <h5>{option.name}</h5><p>{option.details}</p>
        <p>Scores (cost / time / impact): {option.scores.join(" / ")}</p>
        <p>{option.scores.map((score, i) => `${score} × ${value.weights[i]}`).join(" + ")} = {points} points</p>
        <strong>{total ? `Weighted average: ${(points / total).toFixed(2)} / 5` : "Choose at least one weight to compare."}</strong>
      </article>;
    })}</div>
    {update ? <fieldset disabled={disabled}>
      <legend>Your decision</legend>
      <label>Which option would you recommend, and why?
        <textarea rows={3} maxLength={2000} value={value.recommendation} onChange={(e) => update({ recommendation: e.target.value })} />
      </label>
      <label>What uncertainty or limitation matters?
        <textarea rows={3} maxLength={2000} value={value.uncertainty} onChange={(e) => update({ uncertainty: e.target.value })} />
      </label>
    </fieldset> : <>
      <p><strong>Recommendation:</strong> {value.recommendation || "Not yet added"}</p>
      <p><strong>Uncertainty:</strong> {value.uncertainty || "Not yet added"}</p>
    </>}
  </>;
}

function Survey({ value, update, disabled }) {
  const max = Math.max(1, ...value.counts);
  const sample = value.counts.reduce((a, b) => a + b, 0);
  return <>
    <h4>Build a data story</h4>
    <p>These are fictional, anonymous survey counts, not a representative sample. Each response belongs to one category.</p>
    {update && <fieldset disabled={disabled}>
      <legend>Chart labels and dataset</legend>
      <div className="do-controls">
        <label>Chart title <input maxLength={120} value={value.title} onChange={(e) => update({ title: e.target.value })} /></label>
        <label>Count label <input maxLength={80} value={value.unit} onChange={(e) => update({ unit: e.target.value })} /></label>
        {HABITS.map((habit, i) => <div className="do-count-control" key={habit}>
          <label>{habit} count
            <input type="number" min="0" max="100" step="1" value={value.counts[i]} onChange={(e) => {
              const n = e.target.valueAsNumber;
              if (Number.isInteger(n) && n >= 0 && n <= 100) update({ counts: value.counts.map((count, j) => i === j ? n : count) });
            }} />
          </label>
          <div className="do-count-buttons">
            <button type="button" aria-label={`Decrease ${habit} count`} disabled={disabled || value.counts[i] <= 0}
              onClick={() => update({ counts: value.counts.map((count, j) => i === j ? count - 1 : count) })}>−</button>
            <button type="button" aria-label={`Increase ${habit} count`} disabled={disabled || value.counts[i] >= 100}
              onClick={() => update({ counts: value.counts.map((count, j) => i === j ? count + 1 : count) })}>+</button>
          </div>
        </div>)}
      </div>
    </fieldset>}
    <section aria-label="Survey bar chart">
      <h5>{value.title || "Untitled chart"}</h5>
      <p>Categories: study habit · {value.unit || "Count"} · total responses: {sample}</p>
      <ul className="do-readings">{HABITS.map((habit, i) => <li key={habit}><span>{habit}</span>
        <span className="do-bar-track" aria-hidden="true"><span className="do-bar" style={{ width: `${value.counts[i] / max * 100}%` }} /></span>
        <strong>{value.counts[i]}</strong></li>)}</ul>
    </section>
    {update ? <fieldset disabled={disabled}>
      <legend>Interpret your chart</legend>
      <label>First finding <textarea rows={3} maxLength={2000} value={value.finding1} onChange={(e) => update({ finding1: e.target.value })} /></label>
      <label>Second finding <textarea rows={3} maxLength={2000} value={value.finding2} onChange={(e) => update({ finding2: e.target.value })} /></label>
      <label>What can this sample not establish? <textarea rows={3} maxLength={2000} value={value.limitation} onChange={(e) => update({ limitation: e.target.value })} /></label>
    </fieldset> : <>
      <p><strong>First finding:</strong> {value.finding1 || "Not yet added"}</p>
      <p><strong>Second finding:</strong> {value.finding2 || "Not yet added"}</p>
      <p><strong>Limitation:</strong> {value.limitation || "Not yet added"}</p>
    </>}
  </>;
}

function Activity({ value, update, disabled }) {
  if (value.quest === "P02") return <Timetable value={value} update={update} disabled={disabled} />;
  if (value.quest === "P03") return <Travel value={value} update={update} disabled={disabled} />;
  return <Survey value={value} update={update} disabled={disabled} />;
}

export function DiscoveryActivityReview({ value }) {
  return <section className="do-review" aria-label="Discovery project review"><Activity value={value} /></section>;
}

export default function FutureSkillsDiscoveryActivities({ quest, artifact, onChange, disabled }) {
  const parsed = parseDiscovery(artifact, quest);
  if (artifact && !parsed) return <div>
    <p>This earlier written draft is preserved in its original format.</p>
    <label htmlFor="do-legacy">Your written work</label>
    <textarea id="do-legacy" rows={8} maxLength={20000} value={artifact} disabled={disabled} onChange={(event) => onChange(event.target.value)} />
  </div>;
  const value = parsed || newDiscovery(quest);
  function update(changes) {
    const next = serializeDiscovery({ ...value, ...changes });
    if (next.length <= 20000) onChange(next);
  }
  return <section className="do-workspace" aria-label="Discovery activity workspace">
    <Activity value={value} update={update} disabled={disabled} />
  </section>;
}
