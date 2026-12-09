import { newDiscovery, parseDiscovery, serializeDiscovery } from "./futureSkillsDiscoveryData";
import "./FutureSkillsDiscovery.css";

const CLUES = [
  { id: "rise", text: "The reading rises from 104 on Wednesday to 145 on Thursday." },
  { id: "pattern", text: "The readings remain higher on Friday than on Wednesday." },
  { id: "tap", text: "A leaking tap might explain the increase." },
  { id: "meter", text: "The meter might have been read incorrectly." },
];

function Readings({ value }) {
  const max = Math.max(1, ...value.readings.map((row) => row.amount));
  return <section aria-label="Fictional daily water readings">
    <h5>Fictional daily readings</h5>
    <p>These example readings are invented for this activity; they do not identify a real school.</p>
    <ul className="do-readings">{value.readings.map((row) => <li key={row.id}>
      <span>{row.day}</span><span className="do-bar-track" aria-hidden="true"><span className="do-bar" style={{ width: `${row.amount / max * 100}%` }} /></span>
      <strong>{row.amount} units</strong>
    </li>)}</ul>
  </section>;
}

export function DiscoveryWaterReview({ value }) {
  return <section className="do-review" aria-label="Water investigation">
    <Readings value={value} />
    <h5>Evidence sorting</h5>
    <ul>{CLUES.map((clue) => <li key={clue.id}>{clue.text} <strong>— {value.classifications[clue.id] || "Not classified"}</strong></li>)}</ul>
    <p><strong>Likely cause and reasoning:</strong> {value.hypothesis || "Not yet added"}</p>
    <p><strong>Fair next check:</strong> {value.nextCheck || "Not yet added"}</p>
  </section>;
}

export default function FutureSkillsDiscoveryWater({ artifact, onChange, disabled }) {
  const parsed = parseDiscovery(artifact, "P01");
  if (artifact && !parsed) return <div>
    <p>This earlier written draft is preserved in its original format.</p>
    <label htmlFor="do-water-legacy">Your written work</label>
    <textarea id="do-water-legacy" rows={8} maxLength={20000} value={artifact} disabled={disabled} onChange={(event) => onChange(event.target.value)} />
  </div>;
  const value = parsed || newDiscovery("P01");
  function update(next) {
    const serialized = serializeDiscovery(next);
    if (serialized.length <= 20000) onChange(serialized);
  }
  return <section className="do-workspace" aria-label="Water leak investigation workspace">
    <h4>Investigate the readings</h4>
    <p>Look for a pattern, then decide which statements describe evidence and which suggest a possible explanation. A hypothesis is not proof.</p>
    <Readings value={value} />
    <fieldset disabled={disabled}>
      <legend>Sort the clues</legend>
      <p>Choose a category for each statement. You can change your choices.</p>
      <div className="do-clues">{CLUES.map((clue) => <fieldset className="do-clue" key={clue.id}>
        <legend>{clue.text}</legend>
        {["observation", "inference"].map((kind) => <label key={kind}>
          <input type="radio" name={`water-clue-${clue.id}`} value={kind} checked={value.classifications[clue.id] === kind}
            onChange={() => update({ ...value, classifications: { ...value.classifications, [clue.id]: kind } })} /> {kind === "observation" ? "Observation" : "Inference"}
        </label>)}
      </fieldset>)}</div>
      <label>What might explain the change, and which reading supports your idea?
        <textarea rows={4} maxLength={2000} value={value.hypothesis} onChange={(event) => update({ ...value, hypothesis: event.target.value })} />
      </label>
      <label>What fair check could distinguish possible causes?
        <textarea rows={4} maxLength={2000} value={value.nextCheck} onChange={(event) => update({ ...value, nextCheck: event.target.value })} />
      </label>
    </fieldset>
    <DiscoveryWaterReview value={value} />
  </section>;
}
