import { useRef, useState } from "react";
import { COMMUNICATION_PREFIX, COMMUNICATION_QUESTS, emptyCommunication, parseCommunication } from "./futureSkillsCommunicationData";
import "./FutureSkillsExplainSimply.css";

const labels = Object.fromEntries(COMMUNICATION_QUESTS.M01.cards);
const icons = { concept: "🔎", explanation: "💬", analogy: "🔗", check: "❓" };

export function ExplainSimplyReview({ value }) {
  return <section className="fs-explain-preview" aria-label="Explanation preview">
    <h4>Explain it simply</h4>
    <div className="fs-explain-bridge">
      {value.cards.map((card) => <article key={card.id}>
        <span aria-hidden="true">{icons[card.id]}</span>
        <h5>{labels[card.id]}</h5>
        <p>{card.text || "Not yet added"}</p>
      </article>)}
    </div>
    <p><strong>Audience and context:</strong> {value.context || "Not yet added"}</p>
    <p><strong>Key takeaway:</strong> {value.takeaway || "Not yet added"}</p>
    <p><strong>Reflection:</strong> {value.reflection || "Not yet added"}</p>
  </section>;
}

export default function FutureSkillsExplainSimply({ artifact, onChange, disabled }) {
  const [selected, setSelected] = useState("concept");
  const [message, setMessage] = useState("");
  const [undoOrder, setUndoOrder] = useState(null);
  const board = useRef(null), gesture = useRef(null), suppressClick = useRef(false);
  const parsed = parseCommunication(artifact, "M01");
  const value = parsed || emptyCommunication("M01");
  function update(next) {
    const text = COMMUNICATION_PREFIX + JSON.stringify(next);
    if (Array.from(text).length > 20000) {
      setMessage("Draft limit reached. Shorten your work before adding more.");
      return;
    }
    setMessage("");
    onChange(text);
  }
  function move(id, destination) {
    const from = value.cards.findIndex((item) => item.id === id);
    if (from < 0 || destination < 0 || destination >= value.cards.length || from === destination) return;
    const cards = [...value.cards];
    cards.splice(destination, 0, cards.splice(from, 1)[0]);
    setUndoOrder(value.cards.map((item) => item.id));
    update({ ...value, cards });
    setSelected(id);
    setMessage(`${labels[id]} moved to position ${destination + 1}.`);
  }
  function pointerDown(event, id) {
    if (disabled || event.button !== 0 || !event.isPrimary) return;
    gesture.current = { id, pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function pointerMove(event) {
    const current = gesture.current;
    if (current && current.pointerId === event.pointerId && Math.hypot(event.clientX - current.x, event.clientY - current.y) >= 6) current.moved = true;
  }
  function pointerEnd(event, cancelled = false) {
    const current = gesture.current;
    if (!current || current.pointerId !== event.pointerId) return;
    gesture.current = null;
    if (!current.moved) return;
    suppressClick.current = true;
    setTimeout(() => { suppressClick.current = false; }, 0);
    if (cancelled) { setMessage("Move cancelled."); return; }
    const target = [...(board.current?.querySelectorAll("[data-card-id]") || [])].find((el) => {
      const r = el.getBoundingClientRect();
      return event.clientX >= r.left && event.clientX < r.right && event.clientY >= r.top && event.clientY < r.bottom;
    });
    if (!target) { setMessage("Drop on an explanation step."); return; }
    move(current.id, value.cards.findIndex((item) => item.id === target.dataset.cardId));
  }
  if (artifact && !parsed) return <div>
    <p>Your earlier written work is preserved and can still be edited and submitted.</p>
    <label htmlFor="fs-explain-legacy">Your written work</label>
    <textarea id="fs-explain-legacy" rows="8" maxLength={20000} value={artifact} disabled={disabled} onChange={(event) => onChange(event.target.value)} />
  </div>;
  const card = value.cards.find((item) => item.id === selected);
  return <section className="fs-explain" aria-label="Explanation workshop" onPointerMove={pointerMove} onPointerUp={(event) => pointerEnd(event)} onPointerCancel={(event) => pointerEnd(event, true)} onKeyDown={(event) => { if (event.key === "Escape" && gesture.current) { gesture.current = null; setMessage("Move cancelled."); } }}>
    <h4>Build an explanation bridge</h4>
    <p>Select each step to edit it. Drag steps to change their order, or use the earlier and later controls. Use everyday words and add a question for your younger learner. Check your facts before sharing.</p>
    <div className="fs-explain-layout">
      <div className="fs-explain-bridge" aria-label="Explanation steps" ref={board}>
        {value.cards.map((item) => <button key={item.id} type="button" data-card-id={item.id} disabled={disabled} aria-pressed={selected === item.id} onPointerDown={(event) => pointerDown(event, item.id)} onClick={() => { if (!suppressClick.current) setSelected(item.id); }}>
          <span aria-hidden="true">{icons[item.id]}</span>
          <strong>{labels[item.id]}</strong>
          <span>{item.text || "Select to add your ideas"}</span>
        </button>)}
      </div>
      <fieldset disabled={disabled}>
        <legend>Edit: {labels[card.id]}</legend>
        <p>Position {value.cards.findIndex((item) => item.id === card.id) + 1} of {value.cards.length}</p>
        <button type="button" disabled={value.cards[0].id === card.id} onClick={() => move(card.id, value.cards.findIndex((item) => item.id === card.id) - 1)}>Move step earlier</button>
        <button type="button" disabled={value.cards.at(-1).id === card.id} onClick={() => move(card.id, value.cards.findIndex((item) => item.id === card.id) + 1)}>Move step later</button>
        <button type="button" disabled={!undoOrder} onClick={() => { update({ ...value, cards: undoOrder.map((id) => value.cards.find((item) => item.id === id)) }); setUndoOrder(null); setMessage("Previous order restored."); }}>Undo order change</button>
        <label htmlFor="fs-explain-card">Your words</label>
        <textarea id="fs-explain-card" rows="5" maxLength={1800} value={card.text} onChange={(event) => update({ ...value, cards: value.cards.map((item) => item.id === card.id ? { ...item, text: event.target.value } : item) })} />
        <label htmlFor="fs-explain-context">Who is your learner and what do they already know?</label>
        <textarea id="fs-explain-context" rows="2" maxLength={1000} value={value.context} onChange={(event) => update({ ...value, context: event.target.value })} />
        <label htmlFor="fs-explain-takeaway">Key takeaway for your learner</label>
        <textarea id="fs-explain-takeaway" rows="2" maxLength={1000} value={value.takeaway} onChange={(event) => update({ ...value, takeaway: event.target.value })} />
        <label htmlFor="fs-explain-reflection">What would you check or improve?</label>
        <textarea id="fs-explain-reflection" rows="2" maxLength={1000} value={value.reflection} onChange={(event) => update({ ...value, reflection: event.target.value })} />
      </fieldset>
    </div>
    {message && <p role="status">{message}</p>}
    <details><summary>Preview your complete explanation</summary><ExplainSimplyReview value={value} /></details>
  </section>;
}
