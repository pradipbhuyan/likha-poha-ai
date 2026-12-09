import { useState } from "react";
import { newEnterprise, parseEnterprise, serializeEnterprise } from "./futureSkillsEnterpriseData";
import "./FutureSkillsEnterpriseTimeline.css";

export function EnterpriseTimelineReview({ value }) {
  return <section className="ev-timeline-review" aria-label="Reading circle plan">
    <h5>Reading-circle timeline and roles</h5>
    <p><strong>Time and materials:</strong> {value.context || "Not yet added"}</p>
    {value.rows.length ? <ol className="ev-timeline">{value.rows.map((row) =>
      <li key={row.id}><strong>{row.name || "Untitled task"}</strong>
        <p><strong>Role:</strong> {row.detail || "Not yet assigned"}</p>
        <p><strong>Time or resources:</strong> {row.amount || "Not yet added"}</p></li>)}</ol> : <p>No tasks yet.</p>}
    <p><strong>Fair inclusion:</strong> {value.purpose || "Not yet added"}</p>
    <p><strong>Revision or reflection:</strong> {value.notes || "Not yet added"}</p>
  </section>;
}

export default function FutureSkillsEnterpriseTimeline({ artifact, onChange, disabled }) {
  const parsed = parseEnterprise(artifact, "E01");
  const [selectedId, setSelectedId] = useState(null);
  const [undo, setUndo] = useState(null);
  const [message, setMessage] = useState("");
  const [dragId, setDragId] = useState(null);

  // Do not silently reinterpret or overwrite an existing unstructured draft.
  if (artifact && !parsed) {
    return <div><p>This earlier written draft is preserved in its original format.</p>
      <label htmlFor="ev-legacy">Your written work</label>
      <textarea id="ev-legacy" rows="8" maxLength={20000} value={artifact} disabled={disabled} onChange={(event) => onChange(event.target.value)} />
    </div>;
  }
  const value = parsed || newEnterprise("E01");
  const selected = value.rows.find((row) => row.id === selectedId);
  function commit(next, remember = false) {
    setUndo(remember ? artifact : null);
    onChange(serializeEnterprise(next));
  }
  function move(id, target) {
    const index = value.rows.findIndex((row) => row.id === id);
    if (index < 0 || target < 0 || target >= value.rows.length || target === index) {
      setMessage("That task cannot be moved there.");
      return;
    }
    const rows = [...value.rows];
    const [item] = rows.splice(index, 1);
    rows.splice(target, 0, item);
    commit({ ...value, rows }, true);
    setMessage(`${item.name || "Task"} moved to position ${target + 1}.`);
  }
  function editRow(key, text) {
    commit({ ...value, rows: value.rows.map((row) => row.id === selectedId ? { ...row, [key]: text } : row) });
  }
  return <section className="ev-workspace" aria-label="Reading circle timeline editor">
    <h4>Build your reading-circle plan</h4>
    <p>Add tasks, then drag them into order or use the move buttons. Select one task to edit its role and resources. Do not include personal information.</p>
    <fieldset disabled={disabled}>
      <label>Available time and materials
        <textarea maxLength={2000} value={value.context} onChange={(event) => commit({ ...value, context: event.target.value })} />
      </label>
      <ol className="ev-timeline" aria-label="Task timeline">
        {value.rows.map((row, index) => <li key={row.id} draggable={!disabled}
          onDragStart={(event) => { setDragId(row.id); event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", row.id); }}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => { event.preventDefault(); move(dragId || event.dataTransfer.getData("text/plain"), index); setDragId(null); }}
          onDragEnd={() => setDragId(null)}>
          <button type="button" className="ev-select" aria-pressed={selectedId === row.id} onClick={() => setSelectedId(row.id)}>
            {index + 1}. {row.name || "Untitled task"}
          </button>
          <p><strong>Role:</strong> {row.detail || "Not yet assigned"}</p>
          <p><strong>Time or resources:</strong> {row.amount || "Not yet added"}</p>
          <div className="ev-actions">
            <button type="button" onClick={() => move(row.id, index - 1)} aria-label={`Move ${row.name || "task"} earlier`}>Earlier</button>
            <button type="button" onClick={() => move(row.id, index + 1)} aria-label={`Move ${row.name || "task"} later`}>Later</button>
          </div>
        </li>)}
      </ol>
      <div className="ev-actions">
        <button type="button" disabled={value.rows.length >= 20} onClick={() => {
          const row = { id: crypto.randomUUID(), name: "", detail: "", amount: "" };
          commit({ ...value, rows: [...value.rows, row] }, true);
          setSelectedId(row.id);
          setMessage("Task added. Edit its details below.");
        }}>Add task</button>
        <button type="button" disabled={undo === null} onClick={() => { onChange(undo); setUndo(null); setSelectedId(null); setMessage("Last structural change undone."); }}>Undo</button>
      </div>
      <p role="status" aria-live="polite">{message}</p>
      {selected && <div className="ev-editor">
        <h5>Edit selected task</h5>
        <label>Task <textarea rows={2} maxLength={200} value={selected.name} onChange={(event) => editRow("name", event.target.value)} /></label>
        <label>Role or responsibility <textarea rows={3} maxLength={200} value={selected.detail} onChange={(event) => editRow("detail", event.target.value)} /></label>
        <label>Time or materials <textarea rows={2} maxLength={200} value={selected.amount} onChange={(event) => editRow("amount", event.target.value)} /></label>
        <button type="button" onClick={() => {
          commit({ ...value, rows: value.rows.filter((row) => row.id !== selectedId) }, true);
          setSelectedId(null);
          setMessage("Task removed. Undo is available.");
        }}>Remove task</button>
      </div>}
      <label>How will everyone be included fairly?
        <textarea maxLength={2000} value={value.purpose} onChange={(event) => commit({ ...value, purpose: event.target.value })} />
      </label>
      <label>What would you revise or check?
        <textarea maxLength={2000} value={value.notes} onChange={(event) => commit({ ...value, notes: event.target.value })} />
      </label>
    </fieldset>
  </section>;
}
