import { useState } from "react";
import { COMMUNICATION_PREFIX, COMMUNICATION_QUESTS, emptyCommunication, parseCommunication } from "./futureSkillsCommunicationData";
import "./FutureSkillsExplainSimply.css";

const labels = Object.fromEntries(COMMUNICATION_QUESTS.M02.cards);

export function ListeningBoardReview({ value }) {
  const recommendation = value.cards.find((card) => card.id === "recommendation");
  return <section aria-label="Interview and recommendation preview">
    <h4>Listening plan</h4>
    <p><strong>Fictional classmate's needs and budget:</strong> {value.context || "Not yet added"}</p>
    <ol>{value.cards.filter((card) => card.id.startsWith("question-")).map((card) => <li key={card.id}>{card.text || "Question not yet added"}</li>)}</ol>
    <h5>Stakeholder responses</h5>
    <div className="fs-compare-grid">{value.stakeholders.map((person, i) => <article key={person.id}><strong>{person.name || `Stakeholder ${i + 1}`}</strong><p>Response: {person.response || "Not yet added"}</p><p>Need: {person.need || "Not yet added"} · Priority: {person.priority || "Not yet added"}</p></article>)}</div>
    <p><strong>Budget / resources:</strong> {value.budget || "Not yet added"}</p>
    <h5>Compare alternatives</h5><div className="fs-compare-grid">{value.choices.map((choice, i) => <article key={choice.id}><strong>{choice.name || `Choice ${i + 1}`}{value.selectedChoice === choice.id ? " · Selected" : ""}</strong><p>Student-entered cost / resources: {choice.cost || "Not yet added"}</p><p>Supported needs: {choice.supported || "Not yet added"}</p><p>Unmet needs: {choice.unmet || "Not yet added"}</p></article>)}</div>
    <p><strong>Trade-off:</strong> {value.tradeoff || "Not yet added"}</p>
    <h5>Recommendation and reasons</h5><p>{recommendation?.text || "Not yet added"}</p>
    <p><strong>What I still need to check:</strong> {value.reflection || "Not yet added"}</p>
  </section>;
}

export default function FutureSkillsListeningBoard({ artifact, onChange, disabled }) {
  const [selected, setSelected] = useState("question-1");
  const [message, setMessage] = useState("");
  const [comparison, setComparison] = useState("stakeholder-1");
  const parsed = parseCommunication(artifact, "M02");
  const value = parsed || emptyCommunication("M02");
  function update(next) {
    const text = COMMUNICATION_PREFIX + JSON.stringify(next);
    if (Array.from(text).length > 20000) { setMessage("Draft limit reached. Shorten your work."); return; }
    setMessage("");
    onChange(text);
  }
  if (artifact && !parsed) return <div><p>Your earlier written work is preserved and can still be edited and submitted.</p><label htmlFor="fs-listening-legacy">Your written work</label><textarea id="fs-listening-legacy" rows="8" maxLength={20000} value={artifact} disabled={disabled} onChange={(event) => onChange(event.target.value)} /></div>;
  const card = value.cards.find((item) => item.id === selected);
  return <section className="fs-explain" aria-label="Listening workshop">
    <h4>Listen before recommending</h4>
    <p>Imagine a classmate choosing stationery on a small budget. Create five open-ended questions, then recommend an item using the needs and budget you record. Do not invent facts about a real person.</p>
    <div className="fs-explain-layout">
      <div className="fs-explain-bridge" aria-label="Interview cards">
        {value.cards.map((item) => <button type="button" key={item.id} disabled={disabled} aria-pressed={selected === item.id} onClick={() => setSelected(item.id)}>
          <span aria-hidden="true">{item.id === "recommendation" ? "✏️" : "💬"}</span><strong>{labels[item.id]}</strong><span>{item.text || "Select to write"}</span>
        </button>)}
      </div>
      <fieldset disabled={disabled}><legend>Edit: {labels[card.id]}</legend>
        <label htmlFor="fs-listen-card">Your words</label><textarea id="fs-listen-card" rows="4" maxLength={1800} value={card.text} onChange={(event) => update({ ...value, cards: value.cards.map((item) => item.id === card.id ? { ...item, text: event.target.value } : item) })} />
        <label htmlFor="fs-listen-context">Fictional needs and stated budget</label><textarea id="fs-listen-context" rows="3" maxLength={1000} value={value.context} onChange={(event) => update({ ...value, context: event.target.value })} />
        <label htmlFor="fs-listen-reflection">What do you still need to check?</label><textarea id="fs-listen-reflection" rows="2" maxLength={1000} value={value.reflection} onChange={(event) => update({ ...value, reflection: event.target.value })} />
      </fieldset>
    </div>
    <section aria-label="Needs and budget comparison">
      <h5>Compare needs and choices</h5>
      <p>Enter fictional responses, needs and resources. Compare what each choice supports or leaves unmet; this board does not calculate an optimal answer.</p>
      <h6>Stakeholders and priorities</h6>
      <div className="fs-compare-grid">{value.stakeholders.map((person, i) => <article key={person.id}><button type="button" disabled={disabled} aria-pressed={comparison === person.id} onClick={() => setComparison(person.id)}>👤 {person.name || `Stakeholder ${i + 1}`}</button><p>Response: {person.response || "Not yet added"}</p><p>Need or preference: {person.need || "Not yet added"}</p><p>Priority: {person.priority || "Not yet added"}</p></article>)}</div>
      <p><strong>Student-entered budget or resource constraint:</strong> {value.budget || "Not yet added"}</p>
      <h6>Compare candidate choices</h6>
      <div className="fs-compare-grid">{value.choices.map((choice, i) => <article key={choice.id}><button type="button" disabled={disabled} aria-pressed={comparison === choice.id} onClick={() => setComparison(choice.id)}>✏️ {choice.name || `Choice ${i + 1}`}</button><p>Resources: {choice.cost || "Not yet added"}</p><p>Supports: {choice.supported || "Not yet added"}</p><p>Unmet: {choice.unmet || "Not yet added"}</p><button type="button" disabled={disabled} aria-pressed={value.selectedChoice === choice.id} onClick={() => update({ ...value, selectedChoice: choice.id })}>Select this choice</button></article>)}</div>
      <p><strong>Trade-off:</strong> {value.tradeoff || "Not yet added"}</p>
      <fieldset disabled={disabled}><legend>Edit selected comparison card</legend>
        {(comparison.startsWith("stakeholder") ? [["name", "Stakeholder name"], ["response", "Fictional response"], ["need", "Need or preference"], ["priority", "Priority"]] : [["name", "Choice name"], ["cost", "Cost or resources"], ["supported", "Supported needs"], ["unmet", "Unmet needs"]]).map(([key, label]) => {
          const collection = comparison.startsWith("stakeholder") ? "stakeholders" : "choices";
          const entry = value[collection].find((item) => item.id === comparison);
          return <label key={key}>{label}<input value={entry[key]} maxLength={250} onChange={(event) => update({ ...value, [collection]: value[collection].map((item) => item.id === comparison ? { ...item, [key]: event.target.value } : item) })} /></label>;
        })}
        <label>Budget or resource constraint<input value={value.budget} maxLength={250} onChange={(event) => update({ ...value, budget: event.target.value })} /></label>
        <label>Trade-off<textarea value={value.tradeoff} maxLength={1000} onChange={(event) => update({ ...value, tradeoff: event.target.value })} /></label>
      </fieldset>
    </section>
    {message && <p role="status">{message}</p>}
    <details><summary>Preview all five questions and recommendation</summary><ListeningBoardReview value={value} /></details>
  </section>;
}
