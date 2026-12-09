import { useState } from "react";
import "./FutureSkillsObjective.css";

function Scenario({ text }) {
  const readings = /^Fictional school meter readings: Monday (\d+) litres, Tuesday (\d+) litres, Wednesday (\d+) litres\.(?: Wednesday included extra cleaning\. No pipe inspection has yet been done\.)?$/.exec(text);
  if (readings) return <section className="fs-objective-scenario" aria-label="Scenario">
    <h4>Look at the situation</h4>
    <p>{text}</p>
    <table className="fs-scenario-readings">
      <caption>Recorded meter readings</caption>
      <thead><tr><th scope="col">Day</th><th scope="col">Reading (litres)</th></tr></thead>
      <tbody>{["Monday", "Tuesday", "Wednesday"].map((day, index) => <tr key={day}><th scope="row">{day}</th><td>{readings[index + 1]}</td></tr>)}</tbody>
    </table>
  </section>;
  const delimiter = " An AI says: ";
  const index = text.indexOf(delimiter);
  if (!text.startsWith("Fictional classroom evidence: ") || index < 0) return <section className="fs-objective-scenario" aria-label="Scenario"><h4>Look at the situation</h4><p>{text}</p></section>;
  return <section className="fs-objective-scenario" aria-label="Scenario">
    <h4>Look at the situation</h4>
    <div className="fs-scenario-evidence"><strong>Evidence</strong><p>{text.slice(0, index)}</p></div>
    <div className="fs-scenario-claim"><strong>An AI says:</strong><p>{text.slice(index + delimiter.length)}</p></div>
  </section>;
}

function describeAnswer(question, answer) {
  const label = (items, id) => items.find((item) => item.id === id)?.label || id;
  if (answer == null || answer === "") return null;
  switch (question.type) {
    case "SINGLE_CHOICE":
    case "SCENARIO_CHOICE":
      return typeof answer === "string" && question.options.some((item) => item.id === answer) ? label(question.options, answer) : null;
    case "MULTIPLE_CHOICE":
      return Array.isArray(answer) && answer.length ? answer.map((id) => label(question.options, id)).join("; ") : null;
    case "SEQUENCING":
      return Array.isArray(answer) && answer.length === question.items.length
        ? answer.map((id) => label(question.items, id)).join(" → ") : null;
    case "MATCHING":
      return typeof answer === "object" && question.left.every((item) => answer[item.id])
        ? question.left.map((item) => `${item.label}: ${label(question.right, answer[item.id])}`).join("; ") : null;
    case "OBJECTIVE_SHORT_TEXT":
      return typeof answer === "string" && answer.replace(/[\p{P}\s]/gu, "") ? answer.trim() : null;
    default:
      return null;
  }
}

export default function FutureSkillsObjective({ questions, artifact, onChange, disabled, onSave, onSubmit, saveDisabled, submitDisabled, submitReason, saveStatus }) {
  const [index, setIndex] = useState(0);
  const [review, setReview] = useState(false);
  let answers = {};
  try {
    const parsed = JSON.parse(artifact || "{}");
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) answers = parsed;
  } catch { /* Invalid saved data is left untouched. */ }
  const question = questions[index];
  if (!question) return <p role="alert">Objective questions are unavailable. Please reload the challenge.</p>;
  const value = answers[question.id];
  const incomplete = questions.filter((item) => !describeAnswer(item, answers[item.id])).length;
  function update(next) {
    const updated = { ...answers };
    if (next === "" || next === undefined) delete updated[question.id];
    else updated[question.id] = next;
    onChange(JSON.stringify(updated));
  }
  const saveButton = onSave && <button type="button" className="fs-secondary" disabled={saveDisabled} onClick={onSave}>Save draft</button>;
  return <div className="fs-objective">
    <nav aria-label="Quest activity stages"><ol className="fs-activity-steps">
      <li aria-current={!review ? "step" : undefined}>Activity</li>
      <li aria-current={review ? "step" : undefined}>Review and submit</li>
    </ol></nav>
    {review ? <>
      <h4>Review answers</h4>
      <p>Answer every question and save your draft before submitting. You can return to any question to make changes.</p>
      <ol className="fs-review-list">{questions.map((item, i) => {
        const answer = describeAnswer(item, answers[item.id]);
        return <li key={item.id}>
          <div><strong>Question {i + 1}: {answer ? "Answered" : "Unanswered"}</strong><p>{item.prompt}</p>
            {answer && <p>{answer}</p>}</div>
          <button type="button" className="fs-secondary" onClick={() => { setIndex(i); setReview(false); }}>Edit question {i + 1}</button>
        </li>;
      })}</ol>
      <div className="fs-actions fs-objective-actions">
        <button type="button" className="fs-secondary" onClick={() => { setIndex(questions.length - 1); setReview(false); }}>Previous question</button>
        {saveButton}
        {onSubmit && <button type="button" disabled={submitDisabled || incomplete > 0} onClick={onSubmit}>Submit</button>}
      </div>
      {onSubmit && <p>{incomplete ? `${incomplete} question${incomplete === 1 ? " still needs" : "s still need"} an answer before submission.` : submitReason || "All questions answered and saved. Ready to submit."}</p>}
    </> : <>
      <p>Question {index + 1} of {questions.length}</p>
      <progress max={questions.length} value={index + 1} aria-label="Challenge progress" />
      {question.scenario && <Scenario text={question.scenario} />}
      <fieldset disabled={disabled}>
        <legend>{question.prompt}</legend>
        {question.type === "MULTIPLE_CHOICE" && <p>Choose all answers you think apply. You may select more than one.</p>}
        {question.type === "OBJECTIVE_SHORT_TEXT" && <p>Type a short answer.</p>}
        {["SINGLE_CHOICE", "SCENARIO_CHOICE", "MULTIPLE_CHOICE"].includes(question.type) && question.options.map((option) => {
          const multi = question.type === "MULTIPLE_CHOICE";
          const selected = multi ? (Array.isArray(value) && value.includes(option.id)) : value === option.id;
          return <label className="fs-option" key={option.id}>
            <input type={multi ? "checkbox" : "radio"} name={question.id} checked={selected}
              onChange={() => update(multi ? (selected ? value.filter((id) => id !== option.id) : [...(Array.isArray(value) ? value : []), option.id]) : option.id)} />
            <span>{option.label}</span>
          </label>;
        })}
        {question.type === "MATCHING" && <div className="fs-matching">
          <p>Choose a match for each item.</p>
          {question.left.map((item) => <label className="fs-match-row" key={item.id}>
            <span>{item.label}</span>
            <select value={value?.[item.id] || ""} onChange={(event) => {
              const next = { ...(value || {}) };
              if (event.target.value) next[item.id] = event.target.value;
              else delete next[item.id];
              update(next);
            }}>
              <option value="">Choose a match</option>
              {question.right.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
            </select>
          </label>)}
        </div>}
        {question.type === "SEQUENCING" && <>
          <p>Select the available steps in order. Remove a selected step to change the sequence.</p>
          <div className="fs-sequence">
            <section><h4>Selected order</h4>
              {(value || []).length ? <ol>{(value || []).map((id) => <li key={id}>
                <span>{question.items.find((item) => item.id === id)?.label}</span>
                <button type="button" className="fs-secondary" onClick={() => update(value.filter((selected) => selected !== id))} aria-label={`Remove ${question.items.find((item) => item.id === id)?.label} from order`}>Remove</button>
              </li>)}</ol> : <p>No steps selected yet.</p>}
            </section>
            <section><h4>Available steps</h4>
              <div className="fs-sequence-available">{question.items.filter((item) => !(value || []).includes(item.id)).map((item) =>
                <button type="button" className="fs-secondary" key={item.id} onClick={() => update([...(value || []), item.id])}>{item.label}</button>)}</div>
              {(value || []).length === question.items.length && <p>All steps selected.</p>}
            </section>
          </div>
          <button type="button" className="fs-secondary fs-reset-order" disabled={!(value || []).length} onClick={() => update([])}>Reset order</button>
        </>}
        {question.type === "OBJECTIVE_SHORT_TEXT" && <label className="fs-short-answer">Answer
          <input type="text" maxLength={500} value={value || ""} onChange={(event) => update(event.target.value)} />
        </label>}
      </fieldset>
      <p role="status">{describeAnswer(question, value) ? "Answer added. You can change it before submitting." : "Not answered yet."}</p>
      <div className="fs-actions fs-objective-actions">
        <button type="button" className="fs-secondary" disabled={index === 0} onClick={() => setIndex(index - 1)}>Previous question</button>
        {saveButton}
        {index === questions.length - 1
          ? <button type="button" onClick={() => setReview(true)}>Review answers</button>
          : <button type="button" onClick={() => setIndex(index + 1)}>Next question</button>}
      </div>
    </>}
    {saveStatus && <p role="status">{saveStatus}</p>}
  </div>;
}
