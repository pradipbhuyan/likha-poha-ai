import { useState } from "react";
import { newTeamwork, parseTeamwork, serializeTeamwork } from "./futureSkillsTeamworkData";
import "./FutureSkillsTeamwork.css";

const MEMBERS = ["A", "B", "C", "D"];

function Text({ label, value, onChange, disabled }) {
  return onChange ? <label>{label}<textarea maxLength={1000} disabled={disabled} value={value} onChange={e => onChange(e.target.value)} /></label>
    : <p><strong>{label}:</strong> {value || "Not yet added"}</p>;
}

function Activity({ value, update, disabled }) {
  const [selectedStage, setSelectedStage] = useState(null);
  const [notice, setNotice] = useState("");
  const editArray = (key, i, next) => update({ [key]: value[key].map((v, j) => i === j ? next : v) });
  const assignStage = (i) => {
    if (selectedStage === null || !value.timeline[selectedStage].trim()) {
      setNotice("Select a stage containing a task first.");
      return;
    }
    if (value.assignments[i].trim()) {
      setNotice(`Teammate ${MEMBERS[i]} already has a task. Clear or edit it first.`);
      return;
    }
    editArray("assignments", i, value.timeline[selectedStage]);
    setNotice(`Stage ${selectedStage + 1} assigned to teammate ${MEMBERS[i]}.`);
  };
  const move = (key, index, direction) => {
    const target = index + direction;
    if (target < 0 || target >= value[key].length) return;
    const items = [...value[key]];
    [items[index], items[target]] = [items[target], items[index]];
    if (key === "timeline") {
      setSelectedStage(null);
      setNotice("Timeline changed. Select a stage again before assigning it.");
    }
    update({ [key]: items });
  };
  if (value.quest === "L01") return <>
    <h4>Conversation storyboard</h4><p>Build a respectful conversation that hears both teammates, then describe how they decide together.</p>
    <ol className="tb-dialogue">{value.turns.map((turn, i) => <li key={i} className={`tb-speaker-${turn.speaker}`}>
      <strong>{turn.speaker === "Facilitator" ? turn.speaker : `Teammate ${turn.speaker}`}</strong>
      <Text label={`Turn ${i + 1}`} value={turn.text} disabled={disabled} onChange={update ? text => update({ turns: value.turns.map((v, j) => j === i ? { ...v, text } : v) }) : null} />
      {update && <div className="tb-actions">
        <button type="button" disabled={disabled || i === 0} onClick={() => move("turns", i, -1)}>Move turn {i + 1} earlier</button>
        <button type="button" disabled={disabled || i === value.turns.length - 1} onClick={() => move("turns", i, 1)}>Move turn {i + 1} later</button>
        <button type="button" disabled={disabled} onClick={() => update({ turns: value.turns.filter((_, j) => i !== j) })}>Remove turn {i + 1}</button>
      </div>}
    </li>)}</ol>
    {update && <fieldset disabled={disabled}><legend>Add a speaking turn</legend><div className="tb-actions">{["A", "B", "Facilitator"].map(speaker => <button type="button" key={speaker} disabled={value.turns.length >= 8} onClick={() => update({ turns: [...value.turns, { speaker, text: "" }] })}>Add {speaker} turn</button>)}</div><p role="status">{value.turns.length}/8 turns. {value.turns.length === 8 ? "Remove a turn to add another." : ""}</p></fieldset>}
    <Text label="Shared decision steps" value={value.steps} disabled={disabled} onChange={update ? steps => update({ steps }) : null} />
  </>;
  if (value.quest === "L02") return <>
    <h4>Team plan</h4><p>Give each fictional teammate a task and organise three stages. Explain how the team can respond to a delay.</p>
    <div className="tb-grid">{MEMBERS.map((member, i) => <article className="tb-card" key={member}><h5>Teammate {member}</h5><Text label={`Task for teammate ${member}`} value={value.assignments[i]} disabled={disabled} onChange={update ? text => editArray("assignments", i, text) : null} />
      {update && <button type="button" disabled={disabled} onClick={() => assignStage(i)}>Assign selected stage to teammate {member}</button>}
    </article>)}</div>
    {update && <p role="status">{notice || "Write a stage, select it, then assign it to a teammate with an empty task."}</p>}
    <h5>Showcase timeline</h5><ol className="tb-timeline">{value.timeline.map((text, i) => <li key={i}>
      <Text label={`Stage ${i + 1}`} value={text} disabled={disabled} onChange={update ? next => editArray("timeline", i, next) : null} />
      {update && <button type="button" disabled={disabled} aria-pressed={selectedStage === i} onClick={() => setSelectedStage(i)}>Select stage {i + 1} for assignment</button>}
      {update && <div className="tb-actions">
        <button type="button" disabled={disabled || i === 0} onClick={() => move("timeline", i, -1)}>Move stage {i + 1} earlier</button>
        <button type="button" disabled={disabled || i === value.timeline.length - 1} onClick={() => move("timeline", i, 1)}>Move stage {i + 1} later</button>
      </div>}
    </li>)}</ol>
    <Text label="Backup plan for a delay" value={value.backup} disabled={disabled} onChange={update ? backup => update({ backup }) : null} />
  </>;
  if (value.quest === "L03") return <>
    <h4>Retrospective board</h4><p>Consider different perspectives without blame. Turn observations into three measurable improvements and agree on next roles.</p>
    <div className="tb-grid">{["What worked", "What was difficult", "What we learned"].map((label, i) => <article className="tb-card" key={label}><h5>{label}</h5><Text label={`${label} reflection`} value={value.notes[i]} disabled={disabled} onChange={update ? text => editArray("notes", i, text) : null} />
      {update && <div className="tb-actions">
        <button type="button" disabled={disabled || i === 0} onClick={() => move("notes", i, -1)}>Move {label} card left</button>
        <button type="button" disabled={disabled || i === value.notes.length - 1} onClick={() => move("notes", i, 1)}>Move {label} card right</button>
      </div>}
    </article>)}</div>
    <h5>Three improvements</h5><ol className="tb-timeline">{value.improvements.map((text, i) => <li key={i}>
      <Text label={`Improvement ${i + 1} and measure`} value={text} disabled={disabled} onChange={update ? next => editArray("improvements", i, next) : null} />
      {update && <div className="tb-actions">
        <button type="button" disabled={disabled || i === 0} onClick={() => move("improvements", i, -1)}>Move improvement {i + 1} earlier</button>
        <button type="button" disabled={disabled || i === value.improvements.length - 1} onClick={() => move("improvements", i, 1)}>Move improvement {i + 1} later</button>
      </div>}
    </li>)}</ol>
    <Text label="Next roles" value={value.roles} disabled={disabled} onChange={update ? roles => update({ roles }) : null} />
  </>;
  return <>
    <h4>Inclusive decision board</h4><p>Give each proposal a fair hearing. Record transparent criteria, invite quieter voices, and explain the decision.</p>
    <div className="tb-grid">{value.proposals.map((proposal, i) => <article className={`tb-card ${value.choice === (i ? "B" : "A") ? "tb-chosen" : ""}`} key={i}><h5>Proposal {i ? "B" : "A"}</h5><Text label={`Proposal ${i ? "B" : "A"}`} value={proposal} disabled={disabled} onChange={update ? text => editArray("proposals", i, text) : null} />{update && <button type="button" disabled={disabled} aria-pressed={value.choice === (i ? "B" : "A")} onClick={() => update({ choice: i ? "B" : "A" })}>Choose proposal {i ? "B" : "A"}</button>}</article>)}</div>
    <p role="status">Selected: {value.choice ? `Proposal ${value.choice}` : "No decision yet"}</p>
    <h5>Decision criteria</h5><div className="tb-grid">{value.criteria.map((criterion, i) => <article className="tb-card" key={i}><Text label={`Criterion ${i + 1}`} value={criterion} disabled={disabled} onChange={update ? text => editArray("criteria", i, text) : null} /></article>)}</div>
    <Text label="Decision method and how quieter voices are invited" value={value.method} disabled={disabled} onChange={update ? method => update({ method }) : null} />
    <Text label="Fairness rationale" value={value.rationale} disabled={disabled} onChange={update ? rationale => update({ rationale }) : null} />
    <Text label="Action plan" value={value.action} disabled={disabled} onChange={update ? action => update({ action }) : null} />
  </>;
}

export function TeamworkReview({ value }) {
  return <section className="tb-workspace" aria-label="Teamwork Base project review"><Activity value={value} /></section>;
}

export default function FutureSkillsTeamwork({ quest, artifact, onChange, disabled }) {
  const [message, setMessage] = useState("");
  const parsed = parseTeamwork(artifact, quest);
  if (artifact && !parsed) return <div><p>Your earlier written work is preserved in its original format.</p><label>Your written work<textarea maxLength={20000} disabled={disabled} value={artifact} onChange={e => onChange(e.target.value)} /></label></div>;
  const value = parsed || newTeamwork(quest);
  if (!value) return null;
  function update(changes) {
    const next = serializeTeamwork({ ...value, ...changes });
    if (next.length > 20000) setMessage("Draft is too long; shorten your text before adding more.");
    else { setMessage(""); onChange(next); }
  }
  return <section className="tb-workspace" aria-label="Teamwork Base activity workspace"><Activity value={value} update={update} disabled={disabled} /><p role="status">{message}</p></section>;
}
