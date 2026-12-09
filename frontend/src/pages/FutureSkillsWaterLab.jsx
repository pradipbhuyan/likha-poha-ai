import { useRef, useState } from "react";
import { PREFIX, LIBRARY, blank, parseWaterLab } from "./futureSkillsWaterLabData";
import "./FutureSkillsWaterLab.css";

const STAGES = ["Discover", "Invent three ideas", "Build a prototype", "Improve & review"];

function Scene({ name, objects, selected, onCell, onStart, gridRef }) {
  return <section className="fs-water-scene" aria-label={`${name} scene`}>
    <h5>{name}</h5>
    <div className="fs-water-grid" ref={gridRef}>
      {Array.from({ length: 24 }, (_, i) => {
        const x = i % 6, y = Math.floor(i / 6);
        const object = objects.find((o) => o.x === x && o.y === y);
        const entry = object && LIBRARY.find(([id]) => id === object.type);
        const label = object ? object.label || entry[1] : "empty";
        return <button type="button" key={i} data-x={x} data-y={y} className={object ? "has-item" : ""} disabled={!onCell}
          aria-label={`${name} row ${y + 1}, column ${x + 1}: ${label}${object?.note ? `, callout ${object.note}` : ""}`}
          aria-pressed={onCell ? object?.id === selected : undefined}
          onPointerDown={object && onStart ? (e) => onStart(e, name.toLowerCase(), object) : undefined}
          onClick={() => onCell?.(name.toLowerCase(), x, y)}>
          {object && <><span className="fs-water-icon" aria-hidden="true">{entry[2]}</span><span className="fs-water-label">{label}</span>{object.note > 0 && <b className="fs-water-note">{object.note}</b>}</>}
        </button>;
      })}
    </div>
    <details><summary>Full labels and positions</summary><ol>{objects.map((o) => <li key={o.id}>{o.label || LIBRARY.find(([id]) => id === o.type)[1]} — row {o.y + 1}, column {o.x + 1}{o.note ? ` · callout ${o.note}` : ""}</li>)}</ol></details>
  </section>;
}

export function WaterLabReview({ value, onEdit }) {
  return <div className="fs-water-review">
    <h4>{value.title || "Water-saving project"}</h4>
    <p><strong>Context:</strong> {value.context} · {value.hotspot || "Student-defined problem"}</p>
    <p><strong>Where:</strong> {value.where || "Not yet added"} · <strong>Who:</strong> {value.who || "Not yet added"}</p>
    <p><strong>Why it matters:</strong> {value.why || "Not yet added"}</p>
    <h5>Three ideas</h5><div className="fs-water-compare">{value.ideas.map((idea, i) => <article key={i}>
      <h5>{idea.icon} {idea.name || `Idea ${i + 1}`}{value.chosen === i ? " · Selected" : ""}</h5>
      <p><strong>Problem:</strong> {idea.problem || "Not yet added"}</p><p><strong>How it works:</strong> {idea.works || "Not yet added"}</p>
      <p><strong>Materials / actions:</strong> {idea.materials || "Not yet added"}</p><p><strong>Expected benefit:</strong> {idea.benefit || "Not yet added"}</p>
    </article>)}</div>
    <p><strong>Why this idea:</strong> {value.rationale || "Not yet added"}</p>
    <div className="fs-water-scenes"><Scene name="Before" objects={value.before} /><Scene name="After" objects={value.after} /></div>
    <h5>Numbered callouts</h5><ol>{["Problem", "Intervention", "What changes", "Why it could help"].map((label, i) => <li key={label}><strong>{label}:</strong> {value.notes[i] || "Not yet added"}</li>)}</ol>
    <p><strong>How it could reduce waste:</strong> {value.explanation || "Not yet added"}</p>
    <p><strong>Limitations or challenges:</strong> {value.limitations || "Not yet added"}</p>
    <p><strong>{value.feedbackKind}:</strong> {value.feedback || "Not yet added"}</p>
    <p><strong>Revision note:</strong> {value.revision || "Not yet added"}</p>
    {onEdit && <button type="button" onClick={() => onEdit(2)}>Edit prototype</button>}
  </div>;
}

export default function FutureSkillsWaterLab({ artifact, onChange, disabled, challenge }) {
  const [stage, setStage] = useState(0), [ideaIndex, setIdeaIndex] = useState(0);
  const [library, setLibrary] = useState("tap"), [selection, setSelection] = useState(null), [mode, setMode] = useState("place");
  const [undo, setUndo] = useState(null), [message, setMessage] = useState("");
  const refs = { before: useRef(null), after: useRef(null) }, gesture = useRef(null), suppress = useRef(false);
  const value = parseWaterLab(artifact) || blank();
  function update(next, remember = false) {
    const text = PREFIX + JSON.stringify(next);
    if (Array.from(text).length > 20000) { setMessage("Draft limit reached. Shorten your work before adding more."); return false; }
    if (remember) setUndo(artifact);
    setMessage(""); onChange(text); return true;
  }
  const field = (key, val) => update({ ...value, [key]: val });
  const selected = selection && value[selection.scene].find((o) => o.id === selection.id);
  function place(scene, x, y, source) {
    if (!scene || x < 0 || x > 5 || y < 0 || y > 3) { setMessage("Drop inside a scene."); return; }
    if (value[scene].some((o) => o.x === x && o.y === y && o.id !== source.id)) { setMessage("That cell is occupied. Choose an empty cell."); return; }
    if (source.id) {
      if (source.scene !== scene) { setMessage("Move elements within their own scene."); return; }
      const item = value[scene].find((o) => o.id === source.id);
      if (!item || (item.x === x && item.y === y)) return;
      if (update({ ...value, [scene]: value[scene].map((o) => o.id === source.id ? { ...o, x, y } : o) }, true)) setSelection({ scene, id: source.id });
    } else {
      if (value[scene].length >= 24) { setMessage("This scene is full."); return; }
      const id = `item-${value.nextId}`;
      const item = { id, type: library, label: LIBRARY.find(([t]) => t === library)[1], x, y, note: 0 };
      if (update({ ...value, nextId: value.nextId + 1, [scene]: [...value[scene], item] }, true)) { setSelection({ scene, id }); setMode("select"); }
    }
  }
  function cell(scene, x, y) {
    if (suppress.current) { suppress.current = false; return; }
    const item = value[scene].find((o) => o.x === x && o.y === y);
    if (item) { setSelection({ scene, id: item.id }); setMode("select"); }
    else if (mode === "place") place(scene, x, y, {});
    else if (selected) place(scene, x, y, { ...selection });
  }
  function target(x, y) {
    for (const scene of ["before", "after"]) {
      for (const el of refs[scene].current?.querySelectorAll("[data-x]") || []) {
        const r = el.getBoundingClientRect();
        if (x >= r.left && x < r.right && y >= r.top && y < r.bottom) return { scene, x: Number(el.dataset.x), y: Number(el.dataset.y) };
      }
    }
    return null;
  }
  function start(e, scene, object) {
    if (disabled || e.button !== 0 || !e.isPrimary) return;
    gesture.current = { id: object.id, scene, pointerId: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e) {
    const g = gesture.current;
    if (g && g.pointerId === e.pointerId && Math.hypot(e.clientX - g.x, e.clientY - g.y) >= 6) g.moved = true;
  }
  function end(e, cancel = false) {
    const g = gesture.current;
    if (!g || g.pointerId !== e.pointerId) return;
    gesture.current = null;
    if (g.moved) {
      suppress.current = true; setTimeout(() => { suppress.current = false; }, 0);
      if (cancel) setMessage("Move cancelled.");
      else { const t = target(e.clientX, e.clientY); if (t) place(t.scene, t.x, t.y, g); else setMessage("Drop inside a scene."); }
    }
  }
  if (artifact && !parseWaterLab(artifact)) return <div><p>Your earlier written work is preserved and can still be edited and submitted.</p><label htmlFor="fs-water-legacy">Your written work</label><textarea id="fs-water-legacy" rows="8" maxLength={20000} value={artifact} disabled={disabled} onChange={(e) => onChange(e.target.value)} /></div>;
  return <div className="fs-water" onPointerMove={move} onPointerUp={(e) => end(e)} onPointerCancel={(e) => end(e, true)} onKeyDown={(e) => { if (e.key === "Escape" && gesture.current) { gesture.current = null; setMessage("Move cancelled."); } }}>
    <nav aria-label="Water lab stages"><ol>{STAGES.map((s, i) => <li key={s}><button type="button" aria-current={stage === i ? "step" : undefined} onClick={() => setStage(i)}>{i + 1}. {s}</button></li>)}</ol></nav>
    <p className="fs-water-kicker">STAGE {stage + 1} OF 4 · WATER-SAVING INNOVATION LAB</p>
    {message && <p role="status">{message}</p>}
    {stage === 0 && <section><h4>Discover water-saving opportunities</h4><p>Your school wants ideas to reduce water waste. Explore a setting for inspiration and choose your own problem.</p>
      <label>Project title<input value={value.title} disabled={disabled} maxLength={180} onChange={(e) => field("title", e.target.value)} /></label>
      <div className="fs-water-contexts">{["School", "Home bathroom", "Kitchen or washing area", "Garden"].map((c) => <button type="button" key={c} disabled={disabled} aria-pressed={value.context === c} onClick={() => field("context", c)}>{c === "Garden" ? "🌱" : c === "School" ? "🏫" : "🚰"} {c}</button>)}</div>
      <div className="fs-water-discover" aria-label={`${value.context} exploration scene`}>
        <p>Explore {value.context.toLowerCase()}: select a hotspot or describe your own problem below.</p>
        <div className="fs-water-hotspot-scene">
          <div className="fs-water-scene-wall" aria-hidden="true"><span>🚰</span><span>💧</span><span>🪣</span><span>🌱</span></div>
          {[
            ["Tap left running", "🚰", "running"],
            ["Leaking tap", "💧", "leak"],
            ["Excess water for cleaning", "🪣", "cleaning"],
            ["Unnecessary watering", "🌱", "watering"],
          ].map(([problem, icon, position]) => <button type="button" key={problem} className={`fs-water-hotspot ${position}`}
            disabled={disabled} aria-label={`Explore: ${problem}`} aria-pressed={value.hotspot === problem}
            onClick={() => field("hotspot", problem)}><span aria-hidden="true">{icon}</span><small>{problem}</small></button>)}
        </div>
        <p role="status">Selected problem: {value.hotspot || "none yet — choose a hotspot or write your own."}</p>
      </div>
      <label>Where is water used or wasted?<textarea value={value.where} disabled={disabled} maxLength={1000} onChange={(e) => field("where", e.target.value)} /></label>
      <label>Who is affected?<input value={value.who} disabled={disabled} maxLength={500} onChange={(e) => field("who", e.target.value)} /></label>
      <label>Why does it matter?<textarea value={value.why} disabled={disabled} maxLength={1000} onChange={(e) => field("why", e.target.value)} /></label>
    </section>}
    {stage === 1 && <section><h4>Invent three ideas</h4><p>Try different approaches. Select a card to edit it; choose one for your prototype.</p>
      <div className="fs-water-compare">{value.ideas.map((idea, i) => <article key={i}><button type="button" aria-pressed={ideaIndex === i} onClick={() => setIdeaIndex(i)}>{idea.icon} {idea.name || `Idea ${i + 1}`}</button><p>{idea.works || "Add your idea"}</p><button type="button" disabled={disabled} aria-pressed={value.chosen === i} onClick={() => field("chosen", i)}>{value.chosen === i ? "Selected for prototype" : "Select for prototype"}</button></article>)}</div>
      <fieldset disabled={disabled}><legend>Edit idea {ideaIndex + 1}</legend>{[["name", "Idea name"], ["problem", "Problem addressed"], ["works", "How the solution works"], ["materials", "Materials or actions needed"], ["benefit", "Expected benefit"]].map(([key, label]) => <label key={key}>{label}<textarea rows="2" maxLength={900} value={value.ideas[ideaIndex][key]} onChange={(e) => update({ ...value, ideas: value.ideas.map((v, i) => i === ideaIndex ? { ...v, [key]: e.target.value } : v) })} /></label>)}
        <label>Idea icon<select value={value.ideas[ideaIndex].icon} onChange={(e) => update({ ...value, ideas: value.ideas.map((v, i) => i === ideaIndex ? { ...v, icon: e.target.value } : v) })}>{["💡", "🚰", "⏱", "🪧", "🌱", "🪣", "💧"].map((icon) => <option key={icon}>{icon}</option>)}</select></label></fieldset>
      <label>Why choose this idea?<textarea value={value.rationale} disabled={disabled} maxLength={1000} onChange={(e) => field("rationale", e.target.value)} /></label>
    </section>}
    {stage === 2 && <section><h4>Build a prototype</h4><p>Selected: {value.ideas[value.chosen].name || `Idea ${value.chosen + 1}`}. Drag an item, or select it and choose an empty cell. Choose a library item and tap or use the keyboard on a cell to add it. This is a conceptual design, not certified plumbing.</p>
      <div className="fs-water-builder"><div className="fs-water-scenes">{["Before", "After"].map((name) => <Scene key={name} name={name} objects={value[name.toLowerCase()]} selected={selection?.scene === name.toLowerCase() ? selection.id : null} onCell={disabled ? undefined : cell} onStart={disabled ? undefined : start} gridRef={refs[name.toLowerCase()]} />)}</div>
        <aside className="fs-water-editor"><label>Element library<select value={library} disabled={disabled} onChange={(e) => { setLibrary(e.target.value); setMode("place"); setSelection(null); }}>{LIBRARY.map(([id, name, icon]) => <option value={id} key={id}>{icon} {name}</option>)}</select></label><button type="button" disabled={disabled} aria-pressed={mode === "place"} onClick={() => { setMode("place"); setSelection(null); }}>Add selected element</button>
          {selected && <fieldset disabled={disabled}><legend>Selected element</legend><p>{selection.scene} · row {selected.y + 1}, column {selected.x + 1}</p><label>Element label<input value={selected.label} maxLength={120} onChange={(e) => update({ ...value, [selection.scene]: value[selection.scene].map((o) => o.id === selected.id ? { ...o, label: e.target.value } : o) })} /></label>
            <label>Numbered callout<select value={selected.note} onChange={(e) => { const note = Number(e.target.value); if (note && [...value.before, ...value.after].some((o) => o.id !== selected.id && o.note === note)) { setMessage("That callout is already attached to an element."); return; } update({ ...value, [selection.scene]: value[selection.scene].map((o) => o.id === selected.id ? { ...o, note } : o) }); }}><option value="0">None</option>{["Problem", "Intervention", "What changes", "Why it could help"].map((n, i) => <option value={i + 1} key={n}>{i + 1}. {n}</option>)}</select></label>
            <button type="button" onClick={() => { update({ ...value, [selection.scene]: value[selection.scene].filter((o) => o.id !== selected.id) }, true); setSelection(null); }}>Remove element</button></fieldset>}
          <button type="button" disabled={disabled || undo === null} onClick={() => { onChange(undo); setUndo(null); setSelection(null); setMode("place"); }}>Undo last scene change</button>
        </aside></div>
      <div className="fs-water-annotations"><h5>Explain your callouts</h5>{["Problem", "Intervention", "What changes", "Why it could help"].map((label, i) => <label key={label}>{i + 1}. {label}<textarea rows="2" maxLength={700} value={value.notes[i]} disabled={disabled} onChange={(e) => update({ ...value, notes: value.notes.map((n, j) => i === j ? e.target.value : n) })} /></label>)}</div>
      <label>How could your solution reduce unnecessary water use?<textarea value={value.explanation} disabled={disabled} maxLength={1200} onChange={(e) => field("explanation", e.target.value)} /></label>
      <p>Collected or reused water is not automatically safe for drinking, washing, or food preparation. Ask a responsible adult and follow local guidance before any reuse.</p>
    </section>}
    {stage === 3 && <section><h4>Improve & review</h4><p>Describe a proposed test or clearly distinguish real observations. A drawing is not evidence of a physical build or test.</p>
      <label>Limitations or potential challenges<textarea value={value.limitations} disabled={disabled} maxLength={1000} onChange={(e) => field("limitations", e.target.value)} /></label>
      <label>Feedback type<select value={value.feedbackKind} disabled={disabled} onChange={(e) => field("feedbackKind", e.target.value)}><option>Proposed or simulated test</option><option>Student-reported observation</option></select></label>
      <label>Feedback or observations<textarea value={value.feedback} disabled={disabled} maxLength={1200} onChange={(e) => field("feedback", e.target.value)} /></label>
      <label>Revision note<textarea value={value.revision} disabled={disabled} maxLength={1200} onChange={(e) => field("revision", e.target.value)} /></label>
      <WaterLabReview value={value} onEdit={setStage} /><h5>Success criteria</h5><ul>{challenge.success_criteria.map((c) => <li key={c}>{c}</li>)}</ul>
    </section>}
    <div className="fs-actions"><button type="button" disabled={stage === 0} onClick={() => setStage(stage - 1)}>Previous stage</button><button type="button" disabled={stage === 3} onClick={() => setStage(stage + 1)}>Next stage</button></div>
  </div>;
}
