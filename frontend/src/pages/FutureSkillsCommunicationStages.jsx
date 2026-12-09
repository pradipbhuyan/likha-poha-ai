import { useEffect, useRef, useState } from "react";
import { COMMUNICATION_PREFIX, COMMUNICATION_QUESTS, emptyCommunication, parseCommunication } from "./futureSkillsCommunicationData";
import "./FutureSkillsExplainSimply.css";

const SYMBOLS = {
  M03: { problem: "⚑", solution: "💡", invitation: "💬", revision: "✎" },
  M04: { objection: "🗣", question: "❔", answer: "💬", alternatives: "⚖", response: "🤝" },
};

export function CommunicationStagesReview({ value }) {
  const labels = Object.fromEntries(COMMUNICATION_QUESTS[value.quest].cards);
  return <section aria-label={value.quest === "M03" ? "Pitch storyboard preview" : "Roleplay preview"}>
    <h4>{value.quest === "M03" ? "Pitch storyboard" : "Fictional customer conversation"}</h4>
    <p><strong>{value.quest === "M03" ? "Audience and context" : "Product and context"}:</strong> {value.context || "Not yet added"}</p>
    <ol className="fs-communication-story">
      {value.cards.map((card) => <li key={card.id}><span aria-hidden="true">{SYMBOLS[value.quest][card.id]}</span><div><strong>{labels[card.id]}</strong><p>{card.text || "Not yet added"}</p></div></li>)}
    </ol>
    {value.quest === "M04" && <><h5>Student-created alternatives</h5><p>Possible imagined reactions, not predictions of actual behaviour.</p><div className="fs-compare-grid">{value.approaches.map((approach, i) => <article key={approach.id}><strong>Approach {i + 1}{value.preferredApproach === approach.id ? " · Preferred" : ""}</strong><p>Response: {approach.response || "Not yet added"}</p><p>Imagined consequence: {approach.consequence || "Not yet added"}</p></article>)}</div><p><strong>Why this response:</strong> {value.rationale || "Not yet added"}</p></>}
    <p><strong>Reflection:</strong> {value.reflection || "Not yet added"}</p>
  </section>;
}

function RehearsalClock() {
  const [running, setRunning] = useState(false), [seconds, setSeconds] = useState(60);
  const start = useRef(null), remaining = useRef(60000);
  useEffect(() => {
    if (!running) return undefined;
    const timer = window.setInterval(() => {
      const next = Math.max(0, remaining.current - (Date.now() - start.current));
      setSeconds(Math.ceil(next / 1000));
      if (next === 0) setRunning(false);
    }, 200);
    return () => window.clearInterval(timer);
  }, [running]);
  function toggle() {
    if (running) {
      const next = Math.max(0, remaining.current - (Date.now() - start.current));
      remaining.current = next; setSeconds(Math.ceil(next / 1000)); setRunning(false);
    }
    else { if (!seconds) { remaining.current = 60000; setSeconds(60); } start.current = Date.now(); setRunning(true); }
  }
  return <section aria-label="Optional rehearsal timer"><h5>Optional rehearsal timer</h5><p>Use this for your own rehearsal; it does not record or verify a presentation. Leaving the workshop resets the timer.</p><output aria-live="off">{seconds} seconds remaining · {60 - seconds} seconds elapsed</output><div className="fs-actions"><button type="button" onClick={toggle}>{running ? "Pause timer" : "Start timer"}</button><button type="button" onClick={() => { setRunning(false); remaining.current = 60000; setSeconds(60); }}>Reset timer</button></div></section>;
}

export default function FutureSkillsCommunicationStages({ quest, artifact, onChange, disabled }) {
  const spec = COMMUNICATION_QUESTS[quest];
  const labels = Object.fromEntries(spec.cards);
  const [selected, setSelected] = useState(spec.cards[0][0]);
  const [undoOrder, setUndoOrder] = useState(null), [message, setMessage] = useState("");
  const [approachId, setApproachId] = useState("approach-1");
  const board = useRef(null), gesture = useRef(null), suppress = useRef(false);
  const parsed = parseCommunication(artifact, quest), value = parsed || emptyCommunication(quest);
  function update(next) {
    const text = COMMUNICATION_PREFIX + JSON.stringify(next);
    if (Array.from(text).length > 20000) { setMessage("Draft limit reached. Shorten your work."); return false; }
    setMessage(""); onChange(text); return true;
  }
  function move(id, destination) {
    const from = value.cards.findIndex((card) => card.id === id);
    if (from < 0 || destination < 0 || destination >= value.cards.length || from === destination) return;
    const cards = [...value.cards];
    cards.splice(destination, 0, cards.splice(from, 1)[0]);
    if (update({ ...value, cards })) { setUndoOrder(value.cards.map((card) => card.id)); setSelected(id); setMessage(`${labels[id]} moved to position ${destination + 1}.`); }
  }
  function start(event, id) {
    if (disabled || event.button !== 0 || !event.isPrimary) return;
    gesture.current = { id, pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function motion(event) {
    const g = gesture.current;
    if (g && g.pointerId === event.pointerId && Math.hypot(event.clientX - g.x, event.clientY - g.y) >= 6) g.moved = true;
  }
  function end(event, cancelled = false) {
    const g = gesture.current;
    if (!g || g.pointerId !== event.pointerId) return;
    gesture.current = null;
    if (!g.moved) return;
    suppress.current = true; setTimeout(() => { suppress.current = false; }, 0);
    if (cancelled) { setMessage("Move cancelled."); return; }
    const target = [...(board.current?.querySelectorAll("[data-communication-card]") || [])].find((el) => {
      const r = el.getBoundingClientRect();
      return event.clientX >= r.left && event.clientX < r.right && event.clientY >= r.top && event.clientY < r.bottom;
    });
    if (!target) { setMessage("Drop on a card in the storyboard."); return; }
    move(g.id, value.cards.findIndex((card) => card.id === target.dataset.communicationCard));
  }
  if (artifact && !parsed) return <div><p>Your earlier written work is preserved and can still be edited and submitted.</p><label htmlFor="fs-communication-legacy">Your written work</label><textarea id="fs-communication-legacy" rows="8" maxLength={20000} value={artifact} disabled={disabled} onChange={(event) => onChange(event.target.value)} /></div>;
  const card = value.cards.find((item) => item.id === selected), position = value.cards.findIndex((item) => item.id === selected);
  return <section className="fs-explain" aria-label={quest === "M03" ? "Pitch workshop" : "Customer roleplay workshop"} onPointerMove={motion} onPointerUp={(event) => end(event)} onPointerCancel={(event) => end(event, true)} onKeyDown={(event) => { if (event.key === "Escape" && gesture.current) { gesture.current = null; setMessage("Move cancelled."); } }}>
    <h4>{quest === "M03" ? "Shape your one-minute pitch" : "Build a respectful conversation"}</h4>
    <p>{quest === "M03" ? "Write a script for the student council. Arrange the pitch cards and revise your words. The timer is optional; this is not a recording." : "This is a simulated school-fair conversation. Ask about the objection before offering honest, pressure-free alternatives."}</p>
    <p>Select a card to edit it. Drag cards to arrange them, or use the earlier and later controls.</p>
    <div className="fs-explain-layout">
      <div className="fs-explain-bridge" ref={board} aria-label={quest === "M03" ? "Pitch cards" : "Roleplay cards"}>
        {value.cards.map((item, i) => <button key={item.id} type="button" data-communication-card={item.id} disabled={disabled} aria-pressed={selected === item.id} onPointerDown={(event) => start(event, item.id)} onClick={() => { if (!suppress.current) setSelected(item.id); }}><span aria-hidden="true">{SYMBOLS[quest][item.id]}</span><strong>{i + 1}. {labels[item.id]}</strong><span>{item.text || "Select to add your words"}</span></button>)}
      </div>
      <fieldset disabled={disabled}><legend>Edit: {labels[card.id]}</legend>
        <p>Position {position + 1} of {value.cards.length}</p>
        <button type="button" disabled={position === 0} onClick={() => move(card.id, position - 1)}>Move card earlier</button>
        <button type="button" disabled={position === value.cards.length - 1} onClick={() => move(card.id, position + 1)}>Move card later</button>
        <button type="button" disabled={!undoOrder} onClick={() => { update({ ...value, cards: undoOrder.map((id) => value.cards.find((item) => item.id === id)) }); setUndoOrder(null); setMessage("Previous order restored."); }}>Undo order change</button>
        <label htmlFor="fs-communication-card">Your words</label><textarea id="fs-communication-card" rows="4" maxLength={1800} value={card.text} onChange={(event) => update({ ...value, cards: value.cards.map((item) => item.id === card.id ? { ...item, text: event.target.value } : item) })} />
        <label htmlFor="fs-communication-context">{quest === "M03" ? "Audience and school context" : "Fictional product and context"}</label><textarea id="fs-communication-context" rows="2" maxLength={1000} value={value.context} onChange={(event) => update({ ...value, context: event.target.value })} />
        <label htmlFor="fs-communication-reflection">What would you check or improve?</label><textarea id="fs-communication-reflection" rows="4" maxLength={1000} value={value.reflection} onChange={(event) => update({ ...value, reflection: event.target.value })} />
      </fieldset>
    </div>
    {quest === "M04" && <section aria-label="Compare simulated approaches"><h5>Explore two approaches</h5><p>Write your own possible responses and imagined consequences. These are simulations, not predictions of how anyone will react.</p>
      <p><strong>Starting point — customer says:</strong> {value.cards.find((item) => item.id === "objection")?.text || "Add the customer objection above."}</p>
      <div className="fs-compare-grid">{value.approaches.map((approach, i) => <article key={approach.id}><button type="button" disabled={disabled} aria-pressed={approachId === approach.id} onClick={() => setApproachId(approach.id)}>Approach {i + 1}</button><p><strong>Your response:</strong> {approach.response || "Not yet added"}</p><p aria-hidden="true">↓</p><p><strong>Possible imagined customer reaction:</strong> {approach.consequence || "Not yet added"}</p><button type="button" disabled={disabled} aria-pressed={value.preferredApproach === approach.id} onClick={() => update({ ...value, preferredApproach: approach.id })}>Prefer approach {i + 1}</button></article>)}</div>
      <fieldset disabled={disabled}><legend>Edit selected approach</legend><label>Alternative response<textarea value={value.approaches.find((item) => item.id === approachId).response} maxLength={1000} onChange={(event) => update({ ...value, approaches: value.approaches.map((item) => item.id === approachId ? { ...item, response: event.target.value } : item) })} /></label><label>Imagined consequence<textarea value={value.approaches.find((item) => item.id === approachId).consequence} maxLength={1000} onChange={(event) => update({ ...value, approaches: value.approaches.map((item) => item.id === approachId ? { ...item, consequence: event.target.value } : item) })} /></label><label>Why do you prefer this approach?<textarea value={value.rationale} maxLength={1000} onChange={(event) => update({ ...value, rationale: event.target.value })} /></label></fieldset>
    </section>}
    {message && <p role="status">{message}</p>}
    {quest === "M03" && <RehearsalClock />}
    <details><summary>Preview your complete {quest === "M03" ? "pitch" : "conversation"}</summary><CommunicationStagesReview value={value} /></details>
  </section>;
}
