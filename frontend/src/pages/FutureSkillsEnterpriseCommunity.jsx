import { useState } from "react";
import { newEnterprise, parseEnterprise, serializeEnterprise } from "./futureSkillsEnterpriseData";
import "./FutureSkillsEnterpriseTimeline.css";

export function EnterpriseCommunityReview({ value }) {
  return <section className="ev-timeline-review" aria-label="Community service plan">
    <h5>Need → questions → service → project plan</h5>
    <div className="ev-timeline">
      <article><h5>Community problem</h5><p>{value.context || "Not yet added"}</p></article>
      <article><h5>Questions for users</h5><p style={{ whiteSpace: "pre-wrap" }}>{value.questions || "Not yet added"}</p></article>
      <article><h5>Low-cost service</h5><p>{value.solution || "Not yet added"}</p></article>
    </div>
    <h5>Project steps</h5>
    {value.rows.length ? <ol className="ev-timeline">{value.rows.map((row) => <li key={row.id}>
      <strong>{row.name || "Untitled step"}</strong>
      <p><strong>Resources or responsibility:</strong> {row.detail || "Not yet added"}</p>
      <p><strong>Timing:</strong> {row.amount || "Not yet added"}</p>
    </li>)}</ol> : <p>No project steps yet.</p>}
    <p><strong>Ethics and privacy:</strong> {value.risk || "Not yet added"}</p>
    <p><strong>Feasibility and revision:</strong> {value.notes || "Not yet added"}</p>
  </section>;
}

export default function FutureSkillsEnterpriseCommunity({ artifact, onChange, disabled }) {
  const parsed = parseEnterprise(artifact, "E04");
  const [selected, setSelected] = useState(null);
  const [undo, setUndo] = useState(null);
  const [message, setMessage] = useState("");
  if (artifact && !parsed) return <div><p>This earlier written draft is preserved in its original format.</p>
    <label htmlFor="ev-community-legacy">Your written work</label>
    <textarea id="ev-community-legacy" rows="8" maxLength={20000} value={artifact} disabled={disabled} onChange={(event) => onChange(event.target.value)} />
  </div>;
  const value = parsed || newEnterprise("E04");
  const row = value.rows.find((item) => item.id === selected);
  function commit(next, structural = false) {
    setUndo(structural ? artifact : null);
    onChange(serializeEnterprise(next));
  }
  function edit(key, text) {
    commit({ ...value, rows: value.rows.map((item) => item.id === selected ? { ...item, [key]: text } : item) });
  }
  function move(id, target) {
    const index = value.rows.findIndex((item) => item.id === id);
    if (index < 0 || target < 0 || target >= value.rows.length || index === target) {
      setMessage("That step cannot be moved there.");
      return;
    }
    const rows = [...value.rows];
    const [item] = rows.splice(index, 1);
    rows.splice(target, 0, item);
    commit({ ...value, rows }, true);
    setMessage(`${item.name || "Step"} moved to position ${target + 1}.`);
  }
  return <section className="ev-workspace" aria-label="Community service design workspace">
    <h4>Connect a need to a service plan</h4>
    <p>Describe an everyday problem, plan questions and develop a low-cost service. Do not collect names, contact details or other private information.</p>
    <fieldset disabled={disabled}>
      <label>Community problem or need <textarea maxLength={2000} value={value.context} onChange={(event) => commit({ ...value, context: event.target.value })} /></label>
      <label>Questions you could ask users without private data <textarea maxLength={2000} value={value.questions} onChange={(event) => commit({ ...value, questions: event.target.value })} /></label>
      <label>Low-cost service idea <textarea maxLength={2000} value={value.solution} onChange={(event) => commit({ ...value, solution: event.target.value })} /></label>
      <h5>Arrange project steps</h5>
      <ol className="ev-timeline" aria-label="Community project steps">{value.rows.map((item, index) => <li key={item.id}
        draggable={!disabled}
        onDragStart={(event) => event.dataTransfer.setData("text/plain", item.id)}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => { event.preventDefault(); move(event.dataTransfer.getData("text/plain"), index); }}>
        <button type="button" className="ev-select" aria-pressed={item.id === selected} onClick={() => setSelected(item.id)}>{index + 1}. {item.name || "Untitled step"}</button>
        <p>{item.detail || "Resources or responsibility not yet added"}</p>
        <div className="ev-actions"><button type="button" aria-label={`Move ${item.name || "step"} earlier`} onClick={() => move(item.id, index - 1)}>Earlier</button>
          <button type="button" aria-label={`Move ${item.name || "step"} later`} onClick={() => move(item.id, index + 1)}>Later</button></div>
      </li>)}</ol>
      <div className="ev-actions">
        <button type="button" disabled={value.rows.length >= 20} onClick={() => {
          const item = { id: crypto.randomUUID(), name: "", detail: "", amount: "" };
          commit({ ...value, rows: [...value.rows, item] }, true);
          setSelected(item.id);
          setMessage("Step added.");
        }}>Add project step</button>
        <button type="button" disabled={undo === null} onClick={() => { onChange(undo); setUndo(null); setSelected(null); setMessage("Last structural change undone."); }}>Undo</button>
      </div>
      <p role="status">{message}</p>
      {row && <div className="ev-editor"><h5>Edit selected step</h5>
        <label>Project step <input maxLength={200} value={row.name} onChange={(event) => edit("name", event.target.value)} /></label>
        <label>Resources or responsibility <textarea rows={4} maxLength={200} value={row.detail} onChange={(event) => edit("detail", event.target.value)} /></label>
        <label>Timing <input maxLength={200} value={row.amount} onChange={(event) => edit("amount", event.target.value)} /></label>
        <button type="button" onClick={() => { commit({ ...value, rows: value.rows.filter((item) => item.id !== selected) }, true); setSelected(null); setMessage("Step removed. Undo is available."); }}>Remove selected step</button>
      </div>}
      <label>Ethics and privacy considerations <textarea maxLength={2000} value={value.risk} onChange={(event) => commit({ ...value, risk: event.target.value })} /></label>
      <label>Feasibility and what you would revise <textarea maxLength={2000} value={value.notes} onChange={(event) => commit({ ...value, notes: event.target.value })} /></label>
    </fieldset>
    <EnterpriseCommunityReview value={value} />
  </section>;
}
