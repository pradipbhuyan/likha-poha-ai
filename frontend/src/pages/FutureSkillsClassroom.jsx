import { useRef, useState } from "react";
import { PREFIX, LIBRARY, parseClassroom, findClassroomRoute, signature } from "./futureSkillsClassroomData";
import "./FutureSkillsClassroom.css";

const SUGGESTIONS = ["Clear movement routes", "Different seating preferences", "Good visibility of the board", "Space for collaborative learning", "A quiet or low-distraction area", "Easy-to-reach learning materials", "Clear visual information", "Flexible participation"];
const STAGES = ["Discover", "Design your classroom", "Check & annotate", "Improve & review"];
const blank = () => ({ scenario: "", priorities: [], customPriority: "", width: 6, height: 4, nextId: 1, objects: [], annotations: [], route: null, rationale: "", improvement: "" });
function Plan({ value, selected, onCell, activeCell, gridRef, onDragStart, drag }) {
  const route = value.route?.signature === signature(value) ? value.route.path : [];
  return <section className="fs-class-plan" aria-label="Classroom floor plan">
    <div ref={gridRef} className="fs-class-grid" style={{ gridTemplateColumns: `repeat(${value.width}, minmax(0, 1fr))` }}>
      {Array.from({ length: value.width * value.height }, (_, i) => {
        const x = i % value.width, y = Math.floor(i / value.width);
        const object = value.objects.find((o) => o.x === x && o.y === y);
        const notes = value.annotations.flatMap((a, index) => a.x === x && a.y === y ? [index + 1] : []);
        const label = object ? `${object.label || LIBRARY.find(([t]) => t === object.type)[1]}` : "empty";
        return <button type="button" key={`${x},${y}`} data-x={x} data-y={y} className={`fs-class-cell ${object && onDragStart ? "is-draggable" : ""} ${route.includes(`${x},${y}`) ? "on-route" : ""} ${drag?.target?.x === x && drag?.target?.y === y ? (object && object.id !== drag.id ? "drop-invalid" : "drop-valid") : ""}`}
          onPointerDown={object && onDragStart ? (e) => onDragStart(e, { id: object.id, label }) : undefined}
          aria-label={`Row ${y + 1}, column ${x + 1}: ${label}${notes.length ? `, ${notes.length} annotations` : ""}`}
          aria-pressed={onCell ? (object ? selected === object.id : activeCell?.x === x && activeCell?.y === y) : undefined}
          onClick={() => onCell?.(x, y)} disabled={!onCell}>
          {object && <><span className="fs-class-icon" aria-hidden="true" style={{ transform: `rotate(${object.rotation}deg)` }}>{LIBRARY.find(([t]) => t === object.type)[2]}</span><span className="fs-class-cell-label" aria-hidden="true">{label}</span><span className="fs-class-cell-short" aria-hidden="true">{{ desk: "Desk", seat: "Seat", teacher: "Tchr", board: "Brd", door: "Door", storage: "Shelf", reading: "Read", quiet: "Quiet", group: "Grp", route: "Route", sign: "Sign", adjustable: "Flex" }[object.type]}</span></>}
          {notes.length > 0 && <span className="fs-class-note-count" aria-hidden="true">{notes.length === 1 ? notes[0] : `${notes.length}×`}</span>}
        </button>;
      })}
    </div>
    <p className="fs-class-legend">Blue outline: selected · green: checked route · a badge shows an annotation number, or the count followed by × for a group. On small screens, Brd means board, Tchr means teacher desk, Grp means group table and Flex means adjustable furniture. Open the list for full labels.</p>
    <details><summary>View all placed items and positions</summary><ol>{value.objects.map((o) => <li key={o.id}>{o.label || LIBRARY.find(([t]) => t === o.type)[1]} — row {o.y + 1}, column {o.x + 1}, rotation {o.rotation}°</li>)}</ol></details>
  </section>;
}

export function ClassroomReview({ value, onEdit }) {
  const currentRoute = value.route && value.route.signature === signature(value);
  return <div className="fs-class-review">
    <h4>{value.scenario || "Your classroom design"}</h4>
    <p><strong>Priorities:</strong> {[...value.priorities, value.customPriority].filter(Boolean).join(" · ") || "Not yet added"}</p>
    <Plan value={value} />
    {onEdit && <button type="button" className="fs-secondary" onClick={() => onEdit(1)}>Edit classroom plan</button>}
    <h5>Annotations</h5>
    <ol>{value.annotations.map((a) => <li key={a.id}><strong>{a.label || "Unlabelled"}:</strong> {a.help || "No explanation yet"} — row {a.y + 1}, column {a.x + 1}</li>)}</ol>
    {!value.annotations.length && <p>No annotations yet.</p>}
    {onEdit && <button type="button" className="fs-secondary" onClick={() => onEdit(2)}>Edit annotations and route</button>}
    <h5>Conceptual route</h5><p>{currentRoute ? value.route.path.length ? "A route was found through the conceptual grid." : "No route was found through the conceptual grid." : "Not checked for the current plan."} This is not a certified accessibility assessment.</p>
    {currentRoute && <p>From {value.objects.find((o) => o.id === value.route.start)?.label || "entrance"} to {value.objects.find((o) => o.id === value.route.end)?.label || "destination"}.</p>}
    <h5>Design rationale</h5><p>{value.rationale || "Not yet added"}</p>
    <h5>Possible improvement</h5><p>{value.improvement || "Not yet added"}</p>
    {onEdit && <button type="button" className="fs-secondary" onClick={() => onEdit(0)}>Edit priorities</button>}
  </div>;
}

export default function FutureSkillsClassroom({ artifact, onChange, disabled, challenge }) {
  const [stage, setStage] = useState(0), [library, setLibrary] = useState("desk");
  const [selected, setSelected] = useState(null), [cell, setCell] = useState({ x: 0, y: 0 });
  const [mode, setMode] = useState("place"), [annotation, setAnnotation] = useState(null);
  const [start, setStart] = useState(""), [end, setEnd] = useState("");
  const [undo, setUndo] = useState(null), [message, setMessage] = useState("");
  const gridRef = useRef(null), gesture = useRef(null), suppressClick = useRef(false);
  const [drag, setDrag] = useState(null);
  const parsed = parseClassroom(artifact), value = parsed || blank();
  function update(next, remember = false) {
    const text = PREFIX + JSON.stringify(next);
    if (Array.from(text).length > 20000) { setMessage("Draft limit reached. Shorten your work before adding more."); return false; }
    if (remember) setUndo(artifact);
    setMessage(""); onChange(text); return true;
  }
  const setField = (key, val) => update({ ...value, [key]: val });
  const object = value.objects.find((o) => o.id === selected);
  const note = value.annotations.find((a) => a.id === annotation);
  function place(source, target) {
    if (!source.id && !LIBRARY.some(([type]) => type === source.type)) { setMessage("Select furniture first."); return; }
    if (!target || target.x < 0 || target.x >= value.width || target.y < 0 || target.y >= value.height) {
      setMessage("Drop inside the classroom."); return;
    }
    const { x, y } = target;
    const existing = value.objects.find((o) => o.x === x && o.y === y);
    if (existing && existing.id !== source.id) { setMessage("That cell is occupied. Choose an empty cell."); return; }
    if (source.id) {
      const moving = value.objects.find((o) => o.id === source.id);
      if (!moving || (moving.x === x && moving.y === y)) return;
      if (update({ ...value, objects: value.objects.map((o) => o.id === source.id ? { ...o, x, y } : o),
        annotations: value.annotations.map((a) => a.itemId === source.id ? { ...a, x, y } : a), route: null }, true)) {
        setSelected(source.id); setCell({ x, y }); setMode("select");
        setMessage(`${moving.label} moved to row ${y + 1}, column ${x + 1}. Check the route again.`);
      }
    } else {
      if (value.objects.length >= 30) { setMessage("The plan can contain up to 30 items."); return; }
      const id = `item-${value.nextId}`;
      if (update({ ...value, nextId: value.nextId + 1, objects: [...value.objects, { id, type: source.type, label: LIBRARY.find(([t]) => t === source.type)[1], x, y, rotation: 0 }], route: null }, true)) {
        setSelected(id); setCell({ x, y }); setMode("select");
        setMessage(`Placed at row ${y + 1}, column ${x + 1}.`);
      }
    }
  }
  function onCell(x, y) {
    if (suppressClick.current) { suppressClick.current = false; return; }
    const existing = value.objects.find((o) => o.x === x && o.y === y);
    if (existing) { setCell({ x, y }); setSelected(existing.id); setMode("select"); return; }
    if (mode === "place") place({ type: library }, { x, y });
    else if (object) place({ id: object.id }, { x, y });
    else setCell({ x, y });
  }
  function targetAt(clientX, clientY) {
    const cells = gridRef.current?.querySelectorAll(".fs-class-cell") || [];
    for (const element of cells) {
      const rect = element.getBoundingClientRect();
      if (clientX >= rect.left && clientX < rect.right && clientY >= rect.top && clientY < rect.bottom) return { x: Number(element.dataset.x), y: Number(element.dataset.y) };
    }
    return null;
  }
  function beginDrag(e, source) {
    if (disabled || e.button !== 0 || !e.isPrimary) return;
    gesture.current = { ...source, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function moveDrag(e) {
    const g = gesture.current;
    if (!g || g.pointerId !== e.pointerId) return;
    if (!g.moved && Math.hypot(e.clientX - g.startX, e.clientY - g.startY) < 6) return;
    g.moved = true;
    setDrag({ ...g, target: targetAt(e.clientX, e.clientY), clientX: e.clientX, clientY: e.clientY });
  }
  function endDrag(e, cancelled = false) {
    const g = gesture.current;
    if (!g || g.pointerId !== e.pointerId) return;
    gesture.current = null; setDrag(null);
    if (g.moved) {
      suppressClick.current = true;
      setTimeout(() => { suppressClick.current = false; }, 0);
      if (cancelled) setMessage("Move cancelled.");
      else place(g, targetAt(e.clientX, e.clientY));
    }
  }
  if (artifact && !parsed) return <div><p>Your earlier written work is preserved and can still be edited and submitted.</p><label htmlFor="fs-artifact">Your written work</label><textarea id="fs-artifact" rows="8" maxLength={20000} value={artifact} disabled={disabled} onChange={(e) => onChange(e.target.value)} /></div>;
  return <div className="fs-classroom" onPointerMove={moveDrag} onPointerUp={(e) => endDrag(e)} onPointerCancel={(e) => endDrag(e, true)} onKeyDown={(e) => { if (e.key === "Escape" && gesture.current) { gesture.current = null; setDrag(null); setMessage("Move cancelled."); } }}>
    {drag && <div className="fs-class-drag-preview" aria-hidden="true" style={{ left: drag.clientX, top: drag.clientY }}>{drag.label}</div>}
    <nav aria-label="Classroom project stages"><ol>{STAGES.map((name, i) => <li key={name}><button type="button" aria-current={stage === i ? "step" : undefined} onClick={() => setStage(i)}>{i + 1}. {name}</button></li>)}</ol></nav>
    <p className="fs-class-kicker">STAGE {stage + 1} OF 4 · CLASSROOM DESIGN WORKSHOP</p>
    {message && <p role="status">{message}</p>}
    {stage === 0 && <section><h4>Discover different needs</h4><p>People may prefer different arrangements, even when their needs seem similar. Choose your own priorities.</p>
      <label>Classroom scenario or title<input value={value.scenario} maxLength={500} disabled={disabled} onChange={(e) => setField("scenario", e.target.value)} /></label>
      <fieldset disabled={disabled}><legend>Suggested considerations</legend><div className="fs-class-priorities">{SUGGESTIONS.map((p) => <label key={p}><input type="checkbox" checked={value.priorities.includes(p)} onChange={() => setField("priorities", value.priorities.includes(p) ? value.priorities.filter((x) => x !== p) : [...value.priorities, p])} />{p}</label>)}</div></fieldset>
      <label>Your own priority<input value={value.customPriority} maxLength={300} disabled={disabled} onChange={(e) => setField("customPriority", e.target.value)} /></label>
    </section>}
    {stage === 1 && <section><h4>Design your classroom</h4><p>Drag furniture to an empty cell, or select an item and then choose an empty cell. Use the library to add furniture. Cells are conceptual, not physical measurements.</p>
      <div className="fs-class-designer"><Plan value={value} selected={selected} activeCell={cell} gridRef={gridRef} drag={drag} onDragStart={disabled ? undefined : beginDrag} onCell={disabled ? undefined : onCell} />
        <div className="fs-class-editor">
          <label>Room size<select value={`${value.width}x${value.height}`} disabled={disabled} onChange={(e) => {
            const [width, height] = e.target.value.split("x").map(Number);
            if (value.objects.some((o) => o.x >= width || o.y >= height) || value.annotations.some((a) => a.x >= width || a.y >= height)) { setMessage("Move or remove items and annotations outside the smaller room first."); return; }
            update({ ...value, width, height, route: null }, true);
            setCell((current) => ({ x: Math.min(current.x, width - 1), y: Math.min(current.y, height - 1) }));
          }}><option value="8x6">8 × 6 cells</option><option value="6x4">6 × 4 cells</option></select></label>
          <label>Furniture library<select value={library} disabled={disabled} onChange={(e) => { setLibrary(e.target.value); setMode("place"); }}>{LIBRARY.map(([id, name]) => <option value={id} key={id}>{name}</option>)}</select></label>
          <button type="button" className="fs-class-library-drag" disabled={disabled} aria-pressed={mode === "place"} onPointerDown={(e) => beginDrag(e, { type: library, label: LIBRARY.find(([t]) => t === library)[1] })} onClick={() => { if (!suppressClick.current) { setSelected(null); setMode("place"); } }}>Drag or select library item</button>
          <p role="status">Selected cell: row {cell.y + 1}, column {cell.x + 1}. {mode === "place" ? "Choose an empty cell to place." : "Choose an empty cell to move the selected item."}</p>
          <p>For keyboard placement, choose target row and column, then press Enter on either control.</p>
          <label>Target row<select value={cell.y} disabled={disabled} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); place(mode === "place" ? { type: library } : { id: object?.id }, cell); } }} onChange={(e) => setCell({ ...cell, y: Number(e.target.value) })}>{Array.from({ length: value.height }, (_, i) => <option key={i} value={i}>{i + 1}</option>)}</select></label>
          <label>Target column<select value={cell.x} disabled={disabled} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); place(mode === "place" ? { type: library } : { id: object?.id }, cell); } }} onChange={(e) => setCell({ ...cell, x: Number(e.target.value) })}>{Array.from({ length: value.width }, (_, i) => <option key={i} value={i}>{i + 1}</option>)}</select></label>
          <button type="button" disabled={disabled} onClick={() => onCell(cell.x, cell.y)}>Use target cell</button>
          {object && <fieldset disabled={disabled}><legend>Selected item</legend><p>{LIBRARY.find(([t]) => t === object.type)[1]} · row {object.y + 1}, column {object.x + 1}</p>
            <label>Item label<input value={object.label} maxLength={120} onChange={(e) => update({ ...value, objects: value.objects.map((o) => o.id === object.id ? { ...o, label: e.target.value } : o) })} /></label>
            <button type="button" onClick={() => update({ ...value, objects: value.objects.map((o) => o.id === object.id ? { ...o, rotation: (o.rotation + 90) % 360 } : o) }, true)}>Rotate 90°</button>
            <button type="button" className="fs-secondary" onClick={() => { update({ ...value, objects: value.objects.filter((o) => o.id !== object.id), annotations: value.annotations.map((a) => a.itemId === object.id ? { ...a, itemId: null } : a), route: null }, true); setSelected(null); }}>Remove selected item</button>
          </fieldset>}
          <button type="button" className="fs-secondary" disabled={disabled || undo === null} onClick={() => { onChange(undo); setUndo(null); setSelected(null); setMode("select"); }}>Undo last plan action</button>
        </div>
      </div>
    </section>}
    {stage === 2 && <section><h4>Check & annotate</h4><p>Choose a cell, then add an annotation. Notes on furniture are attached to it; cell notes stay in place. You can change the attachment below. Multiple notes share a count badge.</p>
      <div className="fs-class-designer"><Plan value={value} selected={selected} activeCell={cell} onCell={disabled ? undefined : (x, y) => { setCell({ x, y }); setSelected(value.objects.find((o) => o.x === x && o.y === y)?.id || null); }} />
        <div className="fs-class-editor">
          <p>Annotation location: row {cell.y + 1}, column {cell.x + 1}</p>
          <button type="button" disabled={disabled || value.annotations.length >= 24} onClick={() => {
            const id = `note-${value.nextId}`;
            const item = value.objects.find((o) => o.x === cell.x && o.y === cell.y);
            update({ ...value, nextId: value.nextId + 1, annotations: [...value.annotations, { id, x: cell.x, y: cell.y, label: "", help: "", ...(item ? { itemId: item.id } : {}) }] });
            setAnnotation(id);
          }}>Add annotation at selected cell</button>
          <ol className="fs-class-note-list">{value.annotations.map((a, i) => <li key={a.id}><button type="button" aria-pressed={annotation === a.id} onClick={() => { setAnnotation(a.id); setCell({ x: a.x, y: a.y }); }}>{i + 1}. {a.label || "Unlabelled"} — row {a.y + 1}, column {a.x + 1}</button></li>)}</ol>
          {note && <fieldset disabled={disabled}><legend>Selected annotation</legend><label>Attach annotation<select value={note.itemId || ""} onChange={(e) => { const item = value.objects.find((o) => o.id === e.target.value); update({ ...value, annotations: value.annotations.map((a) => a.id === note.id ? { ...a, itemId: item?.id || null, ...(item ? { x: item.x, y: item.y } : {}) } : a) }); if (item) setCell({ x: item.x, y: item.y }); }}><option value="">Keep at this cell</option>{value.objects.map((o) => <option key={o.id} value={o.id}>{o.label || o.type} — row {o.y + 1}, column {o.x + 1}</option>)}</select></label><label>Annotation label<input value={note.label} maxLength={200} onChange={(e) => update({ ...value, annotations: value.annotations.map((a) => a.id === note.id ? { ...a, label: e.target.value } : a) })} /></label><label>Who does it help and why?<textarea rows="3" maxLength={800} value={note.help} onChange={(e) => update({ ...value, annotations: value.annotations.map((a) => a.id === note.id ? { ...a, help: e.target.value } : a) })} /></label><button type="button" className="fs-secondary" onClick={() => { update({ ...value, annotations: value.annotations.filter((a) => a.id !== note.id) }); setAnnotation(null); }}>Remove annotation</button></fieldset>}
          <h5>Conceptual path check</h5><p>This checks grid connectivity only, not physical dimensions or accessibility regulations.</p>
          <label>Entrance<select value={start} disabled={disabled} onChange={(e) => setStart(e.target.value)}><option value="">Choose a door</option>{value.objects.filter((o) => o.type === "door").map((o) => <option value={o.id} key={o.id}>{o.label} · row {o.y + 1}, column {o.x + 1}</option>)}</select></label>
          <label>Destination<select value={end} disabled={disabled} onChange={(e) => setEnd(e.target.value)}><option value="">Choose a destination</option>{value.objects.filter((o) => o.id !== start).map((o) => <option value={o.id} key={o.id}>{o.label} · row {o.y + 1}, column {o.x + 1}</option>)}</select></label>
          <button type="button" disabled={disabled || !start || !end} onClick={() => { const path = findClassroomRoute(value, start, end); if (!path) { setMessage("Choose a valid entrance and destination."); return; } update({ ...value, route: { start, end, path, signature: signature(value) } }); }}>Check conceptual route</button>
          <p role="status">{value.route?.signature === signature(value) ? value.route.path.length ? "Route found through the conceptual grid." : "No route found through the conceptual grid." : "No current route check."}</p>
        </div>
      </div>
    </section>}
    {stage === 3 && <section><h4>Improve & review</h4><p>Explain your design and consider a possible improvement. These prompts are guidance, not extra submission requirements.</p>
      <label>Design rationale<textarea rows="4" maxLength={2000} value={value.rationale} disabled={disabled} onChange={(e) => setField("rationale", e.target.value)} /></label>
      <label>Possible improvement<textarea rows="3" maxLength={1500} value={value.improvement} disabled={disabled} onChange={(e) => setField("improvement", e.target.value)} /></label>
      <ClassroomReview value={value} onEdit={setStage} />
      <h5>Success criteria</h5><ul>{challenge.success_criteria.map((c) => <li key={c}>{c}</li>)}</ul>
    </section>}
    <div className="fs-actions"><button type="button" className="fs-secondary" disabled={stage === 0} onClick={() => setStage(stage - 1)}>Previous stage</button><button type="button" disabled={stage === 3} onClick={() => setStage(stage + 1)}>Next stage</button></div>
  </div>;
}
