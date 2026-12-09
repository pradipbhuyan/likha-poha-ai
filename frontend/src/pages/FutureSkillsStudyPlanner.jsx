import { useState } from "react";
import FutureSkillsPhoneDesigner from "./FutureSkillsPhoneDesigner";
import "./FutureSkillsStudyPlanner.css";

const HEADER = "STUDY PLANNER GUIDED WORK v1\n";
const FIELDS = [
  ["need", "Learner's need"],
  ["features", "Useful features"],
  ["screen1", "Screen 1 annotations"],
  ["screen2", "Screen 2 annotations"],
  ["screen3", "Screen 3 annotations"],
  ["story", "User story"],
  ["privacy", "Privacy review"],
];

export function parsePlanner(artifact) {
  if (!artifact.startsWith(HEADER)) return null;
  try {
    const lines = artifact.slice(HEADER.length).split("\n");
    if (lines.length !== FIELDS.length) return null;
    const values = {};
    FIELDS.forEach(([key, label], index) => {
      const prefix = `${label}: `;
      if (!lines[index].startsWith(prefix)) throw new Error("Invalid guided artifact");
      const value = JSON.parse(lines[index].slice(prefix.length));
      if (typeof value !== "string") throw new Error("Invalid guided artifact");
      values[key] = value;
    });
    return values;
  } catch {
    return null;
  }
}

export function serializePlanner(values) {
  if (!FIELDS.some(([key]) => (values[key] || "").trim())) return "";
  return HEADER + FIELDS.map(([key, label]) => `${label}: ${JSON.stringify(values[key] || "")}`).join("\n");
}

export default function FutureSkillsStudyPlanner({ artifact, onChange, disabled }) {
  const [stage, setStage] = useState(0);
  const [freeText, setFreeText] = useState(Boolean(artifact && !parsePlanner(artifact)));
  const [sizeError, setSizeError] = useState(false);
  const values = parsePlanner(artifact) || Object.fromEntries(FIELDS.map(([key]) => [key, ""]));
  const stages = [
    { title: "Understand the learner's need", instruction: "Students forget assignments. What would make remembering their work easier?", fields: ["need"] },
    { title: "Plan useful features", instruction: "Choose useful features and explain how they help. Avoid collecting personal information.", fields: ["features"] },
    { title: "Design three screens", instruction: "For each screen, describe its purpose, what the learner sees and can do, and your annotations.", fields: ["screen1", "screen2", "screen3"] },
    { title: "User story and privacy", instruction: "Explain what the learner wants to do and why. Consider how your idea protects privacy.", fields: ["story", "privacy"] },
  ];
  function change(key, value) {
    const next = serializePlanner({ ...values, [key]: value });
    if (Array.from(next).length > 20000) {
      setSizeError(true);
      return;
    }
    setSizeError(false);
    onChange(next);
  }
  if (freeText || (artifact && !parsePlanner(artifact))) return <div>
    <p>Your existing written work is preserved. Describe sketches in words; no drawing upload is available.</p>
    <label htmlFor="fs-artifact">Your written work</label>
    <textarea id="fs-artifact" rows="8" maxLength={20000} value={artifact} disabled={disabled} onChange={(event) => onChange(event.target.value)} />
    {(!artifact || parsePlanner(artifact)) && <button type="button" onClick={() => setFreeText(false)}>Use guided editor</button>}
  </div>;
  return <div className="fs-planner">
    <nav aria-label="Project stages"><ol>{stages.map((item, i) => <li key={item.title} aria-current={i === stage ? "step" : undefined}>{item.title}</li>)}</ol></nav>
    <p>Stage {stage + 1} of {stages.length}</p>
    <progress value={stage + 1} max={stages.length} aria-label="Project stage progress" />
    {stage === 0 && <img className="fs-planner-art" src="/future-skills/art/quests/study-planner/discover-the-problem.webp" alt="A student considers how a calendar and checklist could help with homework" loading="lazy" />}
    {stage === 1 && <img className="fs-planner-art" src="/future-skills/art/quests/study-planner/plan-useful-features.webp" alt="Students brainstorm study planner features together" loading="lazy" />}
    <h4>{stages[stage].title}</h4>
    <p>{stages[stage].instruction}</p>
    <p>Describe sketches in writing. No drawing upload is available. Avoid personal information.</p>
    {sizeError && <p role="alert">This draft has reached the 20,000 character limit. Shorten your work before adding more.</p>}
    {stage === 2 ? <div className="fs-planner-screens">{stages[stage].fields.map((key, index) =>
      <FutureSkillsPhoneDesigner key={key} number={index + 1} value={values[key]} disabled={disabled} onChange={(value) => change(key, value)} />
    )}</div> : <div>{stages[stage].fields.map((key) => {
      const label = FIELDS.find((field) => field[0] === key)[1];
      return <label key={key} className={key.startsWith("screen") ? "fs-planner-screen" : undefined}>
        {key.startsWith("screen") && <span className="fs-planner-phone-top" aria-hidden="true"><span /></span>}
        {label}
        <textarea rows="4" maxLength={2000} value={values[key]} disabled={disabled} onChange={(event) => change(key, event.target.value)} />
        {key.startsWith("screen") && <span className="fs-planner-phone-bottom" aria-hidden="true" />}
      </label>;
    })}</div>}
    <div className="fs-actions">
      <button type="button" className="fs-secondary" disabled={stage === 0} onClick={() => setStage(stage - 1)}>Previous stage</button>
      <button type="button" disabled={stage === stages.length - 1} onClick={() => setStage(stage + 1)}>Next stage</button>
      <button type="button" className="fs-secondary" onClick={() => setFreeText(true)}>Edit as written work</button>
    </div>
  </div>;
}
