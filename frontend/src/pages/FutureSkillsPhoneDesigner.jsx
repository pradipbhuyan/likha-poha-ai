const DESIGN_HEADER = "STUDY PLANNER PHONE DESIGN v1\n";

export function readPhoneDesign(value) {
  if (value.startsWith(DESIGN_HEADER)) {
    try {
      const parsed = JSON.parse(value.slice(DESIGN_HEADER.length));
      if (typeof parsed.name === "string" && typeof parsed.purpose === "string" &&
          Array.isArray(parsed.elements) && parsed.elements.every((item) =>
            item && typeof item.label === "string" && ["card", "checklist", "button", "text"].includes(item.type))) {
        return parsed;
      }
    } catch {
      // Preserve unrecognized content as the original written annotation.
    }
  }
  return { name: "", purpose: value, elements: [] };
}

export function describePhoneDesign(value) {
  if (!value.startsWith(DESIGN_HEADER)) return value;
  const design = readPhoneDesign(value);
  if (design.purpose === value) return value;
  return [
    design.name && `Screen name: ${design.name}`,
    design.purpose && `Purpose: ${design.purpose}`,
    ...design.elements.map((item) => `${item.type}: ${item.label}`),
  ].filter(Boolean).join("\n");
}

export default function FutureSkillsPhoneDesigner({ number, value, onChange, disabled }) {
  const design = readPhoneDesign(value);
  const update = (next) => onChange(DESIGN_HEADER + JSON.stringify(next));
  const updateElement = (index, changes) => update({
    ...design,
    elements: design.elements.map((item, i) => i === index ? { ...item, ...changes } : item),
  });

  return <section className="fs-phone-designer" aria-labelledby={`phone-designer-${number}`}>
    <h5 id={`phone-designer-${number}`}>Screen {number}</h5>
    <label>Screen {number} name
      <input value={design.name} maxLength={100} placeholder={["Home", "Tasks", "Progress"][number - 1]} disabled={disabled}
        onChange={(event) => update({ ...design, name: event.target.value })} />
    </label>
    <label>Screen {number} purpose
      <textarea value={design.purpose} maxLength={2000} rows="3" disabled={disabled}
        onChange={(event) => update({ ...design, purpose: event.target.value })} />
    </label>
    <div className="fs-phone-preview" role="region" aria-label={`Screen ${number} preview`}>
      <span className="fs-phone-speaker" aria-hidden="true" />
      <div className="fs-phone-content">
        <span className="fs-phone-kicker">YOUR APP DESIGN</span>
        <h6>{design.name || "Screen name"}</h6>
        <p className="fs-phone-purpose">{design.purpose || "Your screen purpose will appear here."}</p>
        {design.elements.length === 0 && <p className="fs-phone-empty">Add an element to preview your design.</p>}
        {design.elements.map((item, index) => <div className={`fs-phone-element fs-phone-element--${item.type}`} key={index}>
          {item.type === "checklist" && <span aria-hidden="true">☐ </span>}
          {item.label || "Element label"}
        </div>)}
      </div>
    </div>
    <div className="fs-phone-elements">
      <h6>Interface elements</h6>
      {design.elements.map((item, index) => <fieldset key={index}>
        <legend>Element {index + 1}</legend>
        <label>Screen {number} element {index + 1} label
          <input value={item.label} maxLength={160} disabled={disabled}
            onChange={(event) => updateElement(index, { label: event.target.value })} />
        </label>
        <label>Screen {number} element {index + 1} type
          <select value={item.type} disabled={disabled} onChange={(event) => updateElement(index, { type: event.target.value })}>
            <option value="card">Card</option>
            <option value="checklist">Checklist</option>
            <option value="button">Button</option>
            <option value="text">Text</option>
          </select>
        </label>
        <button type="button" className="fs-secondary" disabled={disabled}
          onClick={() => update({ ...design, elements: design.elements.filter((_, i) => i !== index) })}>Remove screen {number} element {index + 1}</button>
      </fieldset>)}
      <button type="button" className="fs-secondary" disabled={disabled || design.elements.length >= 8}
        onClick={() => update({ ...design, elements: [...design.elements, { type: "card", label: "" }] })}>Add element to screen {number}</button>
      {design.elements.length >= 8 && <p>Maximum eight elements per screen.</p>}
    </div>
  </section>;
}
