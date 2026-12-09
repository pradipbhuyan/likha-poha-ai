import { useEffect, useState } from "react";
import { authFetch } from "../api/authClient";
import FutureSkillsObjective from "./FutureSkillsObjective";

const BASE = "/api/admin/future-skills";
const TYPES = ["SINGLE_CHOICE", "MULTIPLE_CHOICE", "SCENARIO_CHOICE", "MATCHING", "SEQUENCING", "OBJECTIVE_SHORT_TEXT"];

function newQuestion(challenge, type = "SINGLE_CHOICE") {
  const question = {
    id: `${challenge.id}-Q-${crypto.randomUUID()}`,
    question_version: 1, challenge_id: challenge.id, challenge_version: challenge.version,
    grade_min: challenge.grade_min, grade_max: challenge.grade_max, status: "draft",
    type, prompt: "", explanation: "", scoring_rule: "ALL_OR_NOTHING",
  };
  const options = [{ id: "a", label: "" }, { id: "b", label: "" }];
  if (type === "MATCHING") return { ...question, left: options, right: [{ id: "x", label: "" }, { id: "y", label: "" }], answer_key: {} };
  if (type === "SEQUENCING") return { ...question, items: options, answer_key: [] };
  if (type === "OBJECTIVE_SHORT_TEXT") return { ...question, answer_key: [""] };
  return { ...question, ...(type === "SCENARIO_CHOICE" ? { scenario: "" } : {}), options, answer_key: type === "MULTIPLE_CHOICE" ? [] : "" };
}

export default function FutureSkillsQuestionBankPanel({ challenge, activeVersion, onPublished, onDirtyChange, challengeDirty = false }) {
  const [bank, setBank] = useState(null);
  const [revision, setRevision] = useState(0);
  const [saved, setSaved] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [preview, setPreview] = useState(null);
  const [previewAnswers, setPreviewAnswers] = useState("{}");
  const [history, setHistory] = useState([]);
  const [busy, setBusy] = useState(false);
  const dirty = !!bank && JSON.stringify(bank) !== saved;
  useEffect(() => {
    onDirtyChange(dirty);
    return () => onDirtyChange(false);
  }, [dirty, onDirtyChange]);
  const path = `${BASE}/question-banks/${encodeURIComponent(challenge.id)}/${challenge.version}/1`;
  async function run(action) {
    setError(""); setMessage(""); setBusy(true);
    try { await action(); } catch (err) { setError(err.message || "Unable to complete request."); }
    finally { setBusy(false); }
  }
  function updateQuestion(index, update) {
    setBank((current) => ({ ...current, questions: current.questions.map((q, i) => i === index ? { ...q, ...update } : q) }));
    setPreview(null);
  }
  function updateItems(index, field, items) { updateQuestion(index, { [field]: items }); }
  function moveQuestion(index, delta) {
    setPreview(null);
    setBank((current) => {
      const questions = [...current.questions];
      const target = index + delta;
      [questions[index], questions[target]] = [questions[target], questions[index]];
      return { ...current, questions };
    });
  }
  function openDraft() {
    run(async () => {
      try {
        const response = await authFetch(path);
        setBank(response.definition); setRevision(response.revision); setSaved(JSON.stringify(response.definition));
      } catch (err) {
        if (err.status !== 404) throw err;
        const draft = { id: challenge.id, version: challenge.version, question_bank_version: 1,
          grade_min: challenge.grade_min, grade_max: challenge.grade_max, status: "draft", questions: [] };
        setBank(draft); setRevision(0); setSaved(JSON.stringify(draft));
      }
      setPreview(null);
    });
  }
  function save() {
    run(async () => {
      await authFetch(`${BASE}/question-banks/validate`, { method: "POST", body: JSON.stringify({ definition: bank }) });
      const result = await authFetch(`${BASE}/question-banks`, { method: "PUT", body: JSON.stringify({ definition: bank, expected_revision: revision }) });
      setBank(result.definition); setSaved(JSON.stringify(result.definition)); setRevision(result.revision);
      setMessage("Question bank saved as an unpublished draft.");
    });
  }
  function showPreview() {
    run(async () => {
      const result = await authFetch(`${BASE}/question-banks/preview`, {
        method: "POST", body: JSON.stringify({ definition: bank, grade: challenge.grade_min }),
      });
      setPreview(result); setPreviewAnswers("{}");
    });
  }
  function publish() {
    if (challengeDirty || dirty || !revision || busy) return;
    if (!window.confirm("Simulate publishing this challenge and its saved question bank?")) return;
    run(async () => {
      await authFetch(`${BASE}/challenges/${encodeURIComponent(challenge.id)}/publish`, {
        method: "POST",
        body: JSON.stringify({ version: challenge.version, revision: challenge.revision,
          expected_active: activeVersion ?? null, bank_version: bank.question_bank_version, bank_revision: revision }),
      });
      setMessage("Simulated publication completed."); onPublished();
    });
  }
  return <section className="fs-card">
    <h4>Objective question bank</h4>
    <p>Private answers are available only to authorised editors. Publication is simulated in the local fixture.</p>
    {!bank && <button disabled={busy} onClick={openDraft}>Create or reopen question bank</button>}
    {error && <p role="alert">{error} Your local changes remain available.</p>}
    {message && <p role="status">{message}</p>}
    {bank && <>
      <p>Challenge version {challenge.version} · Bank version {bank.question_bank_version} · Revision {revision} {dirty ? "· Unsaved changes" : ""}</p>
      {bank.questions.map((q, index) => <fieldset key={q.id} disabled={busy}>
        <legend>Question {index + 1}</legend>
        <label>Question ID <input value={q.id} readOnly /></label>
        <label>Question type <select value={q.type} onChange={(e) => {
          setPreview(null);
          const replacement = newQuestion(challenge, e.target.value);
          setBank((current) => ({ ...current, questions: current.questions.map((item, i) => i === index ? { ...replacement, id: q.id, prompt: q.prompt, explanation: q.explanation } : item) }));
        }}>{TYPES.map((type) => <option key={type}>{type}</option>)}</select></label>
        <label>Prompt <textarea value={q.prompt} onChange={(e) => updateQuestion(index, { prompt: e.target.value })} /></label>
        <label>Scenario or evidence <textarea value={q.scenario || ""} onChange={(e) => {
          const questions = bank.questions.map((item, i) => {
            if (i !== index) return item;
            const copy = { ...item };
            if (e.target.value || item.type === "SCENARIO_CHOICE") copy.scenario = e.target.value; else delete copy.scenario;
            return copy;
          });
          setBank({ ...bank, questions }); setPreview(null);
        }} /></label>
        <label>Explanation <textarea value={q.explanation} onChange={(e) => updateQuestion(index, { explanation: e.target.value })} /></label>
        <p>Scoring: all-or-nothing, one point.</p>
        {["options", "left", "right", "items"].filter((field) => q[field]).map((field) => <section key={field}>
          <h5>{field}</h5>
          {q[field].map((item, itemIndex) => <div key={itemIndex}>
            <label>{field} ID <input value={item.id} onChange={(e) => updateItems(index, field, q[field].map((v, i) => i === itemIndex ? { ...v, id: e.target.value } : v))} /></label>
            <label>{field} label <input value={item.label} onChange={(e) => updateItems(index, field, q[field].map((v, i) => i === itemIndex ? { ...v, label: e.target.value } : v))} /></label>
            <button type="button" disabled={itemIndex === 0} onClick={() => {
              const list = [...q[field]]; [list[itemIndex - 1], list[itemIndex]] = [list[itemIndex], list[itemIndex - 1]];
              updateItems(index, field, list);
            }}>Move option up</button>
            <button type="button" onClick={() => updateItems(index, field, q[field].filter((_, i) => i !== itemIndex))}>Remove option</button>
          </div>)}
          <button type="button" onClick={() => updateItems(index, field, [...q[field], { id: crypto.randomUUID(), label: "" }])}>Add option</button>
        </section>)}
        {["SINGLE_CHOICE", "SCENARIO_CHOICE"].includes(q.type) && <label>Correct option <select value={q.answer_key} onChange={(e) => updateQuestion(index, { answer_key: e.target.value })}><option value="">Select</option>{q.options.map((item) => <option key={item.id} value={item.id}>{item.label || item.id}</option>)}</select></label>}
        {q.type === "MULTIPLE_CHOICE" && <fieldset><legend>Correct options</legend>{q.options.map((item) => <label key={item.id}><input type="checkbox" checked={q.answer_key.includes(item.id)} onChange={(e) => updateQuestion(index, { answer_key: e.target.checked ? [...q.answer_key, item.id] : q.answer_key.filter((id) => id !== item.id) })} />{item.label || item.id}</label>)}</fieldset>}
        {q.type === "MATCHING" && q.left.map((item) => <label key={item.id}>Correct match for {item.label || item.id}<select value={q.answer_key[item.id] || ""} onChange={(e) => updateQuestion(index, { answer_key: { ...q.answer_key, [item.id]: e.target.value } })}><option value="">Select</option>{q.right.map((right) => <option key={right.id} value={right.id}>{right.label || right.id}</option>)}</select></label>)}
        {q.type === "SEQUENCING" && <><p>Select items in the correct order:</p><ol>{q.answer_key.map((id) => <li key={id}>{q.items.find((item) => item.id === id)?.label || id}</li>)}</ol>{q.items.filter((item) => !q.answer_key.includes(item.id)).map((item) => <button type="button" key={item.id} onClick={() => updateQuestion(index, { answer_key: [...q.answer_key, item.id] })}>{item.label || item.id}</button>)}<button type="button" onClick={() => updateQuestion(index, { answer_key: [] })}>Reset correct order</button></>}
        {q.type === "OBJECTIVE_SHORT_TEXT" && <label>Approved answers, one per line <textarea value={q.answer_key.join("\n")} onChange={(e) => updateQuestion(index, { answer_key: e.target.value.split("\n") })} /></label>}
        <button type="button" disabled={index === 0} onClick={() => moveQuestion(index, -1)}>Move question up</button>
        <button type="button" disabled={index === bank.questions.length - 1} onClick={() => moveQuestion(index, 1)}>Move question down</button>
        <button type="button" onClick={() => { setPreview(null); setBank({ ...bank, questions: bank.questions.filter((_, i) => i !== index) }); }}>Delete question</button>
      </fieldset>)}
      <div className="fs-actions">
        <button disabled={busy} onClick={() => { setPreview(null); setBank({ ...bank, questions: [...bank.questions, newQuestion(challenge)] }); }}>Add question</button>
        <button disabled={busy} onClick={save}>Validate and save bank</button>
        <button disabled={busy} onClick={showPreview}>Preview student questions</button>
        <button disabled={busy || !revision || dirty} onClick={() => run(async () => setHistory((await authFetch(`${path}/history`)).items))}>View bank history</button>
        <button disabled={busy || !revision || dirty || challengeDirty} onClick={publish}>Simulate publish objective challenge</button>
      </div>
      {history.length > 0 && <p>Saved revisions: {history.map((item) => item.revision).join(", ")}</p>}
      {preview && <section><h5>Student preview — no answers or explanations</h5><FutureSkillsObjective questions={preview.questions} artifact={previewAnswers} onChange={setPreviewAnswers} disabled={false} /></section>}
    </>}
  </section>;
}
