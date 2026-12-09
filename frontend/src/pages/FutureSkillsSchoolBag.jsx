import { useState } from "react";
import "./FutureSkillsSchoolBag.css";

const HEADER = "SCHOOL BAG DESIGN v1\n";
const places = [
  ["top", "Top / handle", 150, 53],
  ["front", "Front", 150, 165],
  ["left", "Left side", 78, 150],
  ["right", "Right side", 222, 150],
  ["bottom", "Bottom", 150, 240],
  ["strap", "Strap", 65, 95],
];
const zonePositions = {
  top: [50, 18], front: [50, 57], left: [26, 52],
  right: [74, 52], bottom: [50, 83], strap: [21, 30],
};

const blankConcept = () => ({ name: "", description: "", benefit: "", features: "" });
const blank = () => ({ who: "", problems: "", constraints: "", concepts: [blankConcept(), blankConcept(), blankConcept()], selected: "", annotations: [], sketch: "", revision: "" });

export function parseSchoolBag(artifact) {
  if (!artifact.startsWith(HEADER)) return null;
  try {
    const value = JSON.parse(artifact.slice(HEADER.length));
    const strings = (obj, keys) => obj && keys.every((key) => typeof obj[key] === "string");
    if (!strings(value, ["who", "problems", "constraints", "selected", "sketch", "revision"]) ||
        !["", "0", "1", "2"].includes(value.selected) ||
        !Array.isArray(value.concepts) || value.concepts.length !== 3 ||
        !value.concepts.every((c) => strings(c, ["name", "description", "benefit", "features"])) ||
        !Array.isArray(value.annotations) || !value.annotations.every((a) =>
          strings(a, ["label", "place", "help"]) && places.some(([id]) => id === a.place))) return null;
    return value;
  } catch {
    return null;
  }
}

export function serializeSchoolBag(value) {
  return HEADER + JSON.stringify(value, null, 2);
}

export function ConceptPreview({ concept, number }) {
  return <div className="fs-bag-concept-preview" role="region" aria-label={`Concept ${number} preview`}>
    <svg viewBox="0 0 120 130" aria-hidden="true">
      <path d="M42 28 C42 5 78 5 78 28" fill="none" stroke="#2563eb" strokeWidth="6" />
      <rect x="25" y="28" width="70" height="88" rx="18" fill="#dbeafe" stroke="#1e3a8a" strokeWidth="4" />
      <path d="M38 63 H82" stroke="#2563eb" strokeWidth="3" />
      {concept.name.trim() && <rect x="43" y="38" width="34" height="12" rx="6" fill="#2563eb" />}
      {concept.description.trim() && <rect x="36" y="72" width="48" height="29" rx="7" fill="#fff" stroke="#2563eb" strokeWidth="3" />}
      {concept.features.trim() && <path d="M25 71 H16 V94 H25 M95 71 H104 V94 H95" fill="none" stroke="#0891b2" strokeWidth="5" />}
      {concept.benefit.trim() && <path d="M49 109 L57 115 L73 103" fill="none" stroke="#059669" strokeWidth="4" />}
    </svg>
    <div><strong>{concept.name || `Concept ${number} — not named yet`}</strong>
      {concept.description && <p>{concept.description}</p>}
      {concept.features && <p><b>Features:</b> {concept.features}</p>}
      {concept.benefit && <p><b>Benefit:</b> {concept.benefit}</p>}
      {!concept.name && !concept.description && !concept.features && !concept.benefit && <p>Your idea will appear here as you write.</p>}
    </div>
  </div>;
}

export function BagDiagram({ annotations, activeIndex, onPlace, onSelect, selectedGroup, onGroupSelect, disabled, hideList = false, placing: controlledPlacing, onPlacingChange }) {
  const [reviewIndex, setReviewIndex] = useState(null);
  const [reviewPlacing, setReviewPlacing] = useState(false);
  const placing = onPlacingChange ? controlledPlacing : reviewPlacing;
  const setPlacing = onPlacingChange || setReviewPlacing;
  const [reviewZone, setReviewZone] = useState(null);
  const selectedZone = onGroupSelect ? selectedGroup : reviewZone;
  const setSelectedZone = onGroupSelect || setReviewZone;
  const selectedIndex = onSelect ? activeIndex : reviewIndex;
  const groups = places.map(([id, label]) => ({
    id, label, indices: annotations.flatMap((item, index) => item.place === id && item.label.trim() ? [index] : []),
  }));
  const selectFeature = (index) => {
    setPlacing(false);
    setSelectedZone(null);
    if (onSelect) onSelect(index);
    else setReviewIndex(index);
  };
  const selectZone = (group) => {
    setPlacing(false);
    setSelectedZone(group.id);
    if (onSelect) onSelect(group.indices[0]);
    else setReviewIndex(group.indices[0]);
  };
  return <div className="fs-bag-diagram">
    <p>Each badge shows the number of labelled features in that bag zone. Choose a badge to highlight its features below.</p>
    <div className="fs-bag-diagram-art">
    <svg viewBox="0 0 300 290" role="img" aria-label="Schoolbag diagram with the student's feature labels">
      <path d="M110 58 C110 20 190 20 190 58" fill="none" stroke="#2563eb" strokeWidth="10" />
      <path d="M82 76 C45 85 48 194 68 215 M218 76 C255 85 252 194 232 215" fill="none" stroke="#64748b" strokeWidth="13" />
      <rect x="78" y="58" width="144" height="198" rx="34" fill="#dbeafe" stroke="#1e3a8a" strokeWidth="5" />
      <rect x="99" y="145" width="102" height="78" rx="15" fill="#fff" stroke="#2563eb" strokeWidth="4" />
      <path d="M100 122 H200" stroke="#2563eb" strokeWidth="4" />
    </svg>
    {!placing && groups.filter((group) => group.indices.length > 0).map((group) => <button
      type="button"
      key={group.id}
      className="fs-bag-marker"
      style={{ left: `${zonePositions[group.id][0]}%`, top: `${zonePositions[group.id][1]}%` }}
      aria-label={`${group.label}: ${group.indices.length} labelled ${group.indices.length === 1 ? "feature" : "features"}`}
      aria-pressed={selectedZone === group.id || (selectedZone === null && group.indices.includes(selectedIndex))}
      onClick={() => selectZone(group)}
    >{group.indices.length}</button>)}
    {placing && onPlace && activeIndex != null && places.map(([id, label]) => <button
      type="button"
      key={id}
      className={`fs-bag-zone fs-bag-zone-${id}`}
      aria-label={`Place feature ${activeIndex + 1} on ${label}`}
      aria-pressed={annotations[activeIndex]?.place === id}
      disabled={disabled}
      onClick={() => { setSelectedZone(null); onPlace(activeIndex, id); }}
    ><span>{label}</span></button>)}
    </div>
    {onPlace && activeIndex != null && <div className="fs-bag-zone-controls" role="group" aria-label={`Choose location for feature ${activeIndex + 1}`}>
      <p>Place feature {activeIndex + 1}:</p>
      <button type="button" className="fs-secondary" disabled={disabled} aria-pressed={placing} onClick={() => setPlacing(!placing)}>{placing ? "Show zone counts" : "Choose location on bag"}</button>
      {places.map(([id, label]) => <button type="button" key={id} disabled={disabled} aria-pressed={annotations[activeIndex]?.place === id} onClick={() => { setSelectedZone(null); onPlace(activeIndex, id); }}>{label}</button>)}
    </div>}
    {!hideList && <ol className="fs-bag-feature-list">{annotations.map((a, i) => <li key={i} value={i + 1} className={a.label.trim() && (selectedZone === a.place || (selectedZone === null && i === selectedIndex)) ? "fs-bag-active-label" : undefined}>
      {a.label.trim() ? <button type="button" aria-pressed={selectedZone === a.place || (selectedZone === null && i === selectedIndex)} onClick={() => selectFeature(i)}><strong>{a.label}</strong> — {places.find(([id]) => id === a.place)[1]}{a.help && `: ${a.help}`}</button> : <span>Feature label not yet added (not yet shown on the diagram)</span>}
    </li>)}</ol>}
    {!annotations.length && <p>Add a feature to label the bag.</p>}
  </div>;
}

export function SchoolBagReview({ value, criteria = [], onEdit }) {
  const selected = value.selected === "" ? null : value.concepts[Number(value.selected)];
  return <div className="fs-bag-review">
    <h4>Your three concepts</h4>
    <div className="fs-bag-concepts">{value.concepts.map((c, i) => <article key={i}><ConceptPreview concept={c} number={i + 1} />{onEdit && <button type="button" className="fs-secondary" onClick={() => onEdit(1)}>Edit concept {i + 1}</button>}</article>)}</div>
    <h4>Selected design</h4><p>{selected ? selected.name || `Concept ${Number(value.selected) + 1}` : "Not yet selected"}</p>
    <BagDiagram annotations={value.annotations} />
    {onEdit && <button type="button" className="fs-secondary" onClick={() => onEdit(2)}>Edit selected design and labels</button>}
    {value.sketch && <p><strong>Written sketch:</strong> {value.sketch}</p>}
    <h4>Revision</h4><p>{value.revision || "Not yet added"}</p>
    {(!value.concepts.every((c) => c.name.trim() && c.description.trim()) || value.selected === "" || !value.annotations.some((a) => a.label.trim()) || !value.revision.trim()) && <p>Some project details are not yet added. Review the concepts, selected design, labels and revision before sharing. Written sketches remain valid.</p>}
    {onEdit && <button type="button" className="fs-secondary" onClick={() => onEdit(0)}>Edit the learner need</button>}
    {criteria.length > 0 && <><h4>Success criteria</h4><ul>{criteria.map((item) => <li key={item}>{item}</li>)}</ul></>}
  </div>;
}

export default function FutureSkillsSchoolBag({ artifact, onChange, disabled, challenge, savedArtifact = "", revision = 0 }) {
  const [stage, setStage] = useState(0);
  const [error, setError] = useState("");
  const [activeFeature, setActiveFeature] = useState(0);
  const [selectedGroup, setSelectedGroup] = useState(null);
  const [placing, setPlacing] = useState(false);
  const parsed = parseSchoolBag(artifact);
  const value = parsed || blank();
  const legacy = Boolean(artifact && !parsed);
  const activeIndex = value.annotations.length ? Math.min(activeFeature, value.annotations.length - 1) : null;

  function update(next) {
    const text = serializeSchoolBag(next);
    if (Array.from(text).length > 20000) {
      setError("Your draft is at the 20,000 character limit. Shorten an answer before adding more.");
      return;
    }
    setError("");
    onChange(text);
  }
  const change = (key, next) => update({ ...value, [key]: next });
  const changeConcept = (i, key, next) => update({ ...value, concepts: value.concepts.map((c, index) => index === i ? { ...c, [key]: next } : c) });
  const changeAnnotation = (i, key, next) => update({ ...value, annotations: value.annotations.map((a, index) => index === i ? { ...a, [key]: next } : a) });

  if (legacy) return <div>
    <p>Your earlier written work is preserved and can still be edited and submitted.</p>
    <label htmlFor="fs-artifact">Your written work</label>
    <textarea id="fs-artifact" rows="8" maxLength={20000} value={artifact} disabled={disabled} onChange={(event) => onChange(event.target.value)} />
  </div>;

  return <div className="fs-schoolbag">
    <nav aria-label="Schoolbag project stages"><ol>{["Discover", "Explore ideas", "Design & annotate", "Improve & review"].map((title, i) => <li key={title} aria-current={stage === i ? "step" : undefined}>{i + 1}. {title}</li>)}</ol></nav>
    <p>Stage {stage + 1} of 4</p>
    {error && <p role="alert">{error}</p>}
    {stage === 0 && <section><h4>Discover the need</h4><p>{challenge.scenario}</p>
      <label>Who needs the bag?<input value={value.who} maxLength={1000} disabled={disabled} onChange={(e) => change("who", e.target.value)} /></label>
      <label>What problems do existing bags have?<textarea value={value.problems} maxLength={1500} rows="3" disabled={disabled} onChange={(e) => change("problems", e.target.value)} /></label>
      <label>What constraints matter?<textarea value={value.constraints} maxLength={1500} rows="3" disabled={disabled} onChange={(e) => change("constraints", e.target.value)} /></label>
    </section>}
    {stage === 1 && <section><h4>Explore three ideas</h4><p>Make your own alternatives. You can list any features you imagine.</p><div className="fs-bag-concepts">{value.concepts.map((c, i) => <article key={i}><h5>Concept {i + 1}</h5><ConceptPreview concept={c} number={i + 1} />
      <label>Concept {i + 1} name<input value={c.name} maxLength={150} disabled={disabled} onChange={(e) => changeConcept(i, "name", e.target.value)} /></label>
      <label>Concept {i + 1} description<textarea rows="3" maxLength={1000} value={c.description} disabled={disabled} onChange={(e) => changeConcept(i, "description", e.target.value)} /></label>
      <label>Concept {i + 1} benefit<textarea rows="2" maxLength={600} value={c.benefit} disabled={disabled} onChange={(e) => changeConcept(i, "benefit", e.target.value)} /></label>
      <label>Concept {i + 1} features<input value={c.features} maxLength={600} disabled={disabled} onChange={(e) => changeConcept(i, "features", e.target.value)} /></label>
    </article>)}</div></section>}
    {stage === 2 && <section><h4>Design and annotate</h4><p>Choose a concept and label where its features belong. Zone counts update as you edit.</p>
      <label>Chosen concept<select value={value.selected} disabled={disabled} onChange={(e) => change("selected", e.target.value)}><option value="">Choose a concept</option>{value.concepts.map((c, i) => <option key={i} value={String(i)}>{c.name || `Concept ${i + 1}`}</option>)}</select></label>
      <div className="fs-bag-editor"><BagDiagram annotations={value.annotations} activeIndex={activeIndex} onSelect={setActiveFeature} selectedGroup={selectedGroup} onGroupSelect={setSelectedGroup} onPlace={(i, place) => changeAnnotation(i, "place", place)} disabled={disabled} hideList placing={placing} onPlacingChange={setPlacing} /><div className="fs-bag-workspace">
        <h5>Features ({value.annotations.length}/8)</h5>
        <p>Choose a feature to edit it. Badges show how many labelled features share a zone.</p>
        <ol className="fs-bag-feature-list">{value.annotations.map((a, i) => <li key={i} className={selectedGroup === a.place && a.label.trim() ? "fs-bag-group-member" : undefined}>
          <button type="button" aria-pressed={activeIndex === i} onClick={() => { setPlacing(false); setSelectedGroup(null); setActiveFeature(i); }}><strong>{a.label.trim() ? a.label : `Feature ${i + 1} — not yet labelled`}</strong>{a.label.trim() ? ` — ${places.find(([id]) => id === a.place)[1]}` : " (not yet shown on the diagram)"}</button>
        </li>)}</ol>
        <button type="button" disabled={disabled || value.annotations.length >= 8} onClick={() => { setPlacing(false); setSelectedGroup(null); setActiveFeature(value.annotations.length); change("annotations", [...value.annotations, { label: "", place: "front", help: "" }]); }}>Add labelled feature</button>
        {activeIndex !== null && (() => {
          const i = activeIndex;
          const a = value.annotations[i];
          return <fieldset className="fs-bag-selected-editor"><legend>Editing feature {i + 1}</legend>
            <label>Feature {i + 1} label<input value={a.label} maxLength={150} disabled={disabled} onChange={(e) => changeAnnotation(i, "label", e.target.value)} /></label>
            <label>Feature {i + 1} location<select value={a.place} disabled={disabled} onChange={(e) => { setSelectedGroup(null); changeAnnotation(i, "place", e.target.value); }}>{places.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
            <label>How feature {i + 1} helps<textarea rows="2" maxLength={500} value={a.help} disabled={disabled} onChange={(e) => changeAnnotation(i, "help", e.target.value)} /></label>
            <button type="button" className="fs-secondary" disabled={disabled} onClick={() => { setPlacing(false); setSelectedGroup(null); setActiveFeature(Math.max(0, Math.min(i, value.annotations.length - 2))); change("annotations", value.annotations.filter((_, index) => i !== index)); }}>Remove feature {i + 1}</button>
          </fieldset>;
        })()}
      </div></div>
      <label>Written sketch description (optional)<textarea rows="3" maxLength={2000} value={value.sketch} disabled={disabled} onChange={(e) => change("sketch", e.target.value)} /></label>
    </section>}
    {stage === 3 && <section><h4>Improve and review</h4>
      <p role="status">{artifact !== savedArtifact ? "Changes not yet saved. Save your draft before reviewing for submission." : revision && artifact.trim() ? "Draft saved. Ready to open the existing human-review submission screen." : "No saved draft yet."}</p>
      <p>Review prompts below are optional guidance, not additional submission requirements.</p>
      <label>What did you revise and why?<textarea rows="3" maxLength={2000} value={value.revision} disabled={disabled} onChange={(e) => change("revision", e.target.value)} /></label><SchoolBagReview value={value} criteria={challenge.success_criteria} onEdit={setStage} /></section>}
    <div className="fs-actions"><button type="button" className="fs-secondary" disabled={stage === 0} onClick={() => setStage(stage - 1)}>Previous stage</button><button type="button" disabled={stage === 3} onClick={() => setStage(stage + 1)}>Next stage</button></div>
  </div>;
}
