import { useEffect, useState } from "react";
import { authFetch } from "../api/authClient";

const BASE = "/api/admin/future-skills";

export default function FutureSkillsRubricPanel({ rubrics, onRefresh, storage }) {
  const [rubric, setRubric] = useState(null);
  const [criteria, setCriteria] = useState([]);
  const [history, setHistory] = useState(null);
  const [validation, setValidation] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const dirty = Boolean(rubric?.status === "draft" &&
    JSON.stringify(criteria) !== JSON.stringify(rubric.criteria));
  const selected = rubric ? `${rubric.id}:${rubric.version}` : "";

  useEffect(() => {
    if (!dirty && !busy) return undefined;
    const beforeNavigation = (event) => {
      if (!window.confirm("Your rubric changes are unsaved or a request is still processing. Leave anyway?")) {
        event.preventDefault();
      }
    };
    const beforeUnload = (event) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("likhapoha-before-navigation", beforeNavigation);
    window.addEventListener("future-skills-before-studio-tab", beforeNavigation);
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      window.removeEventListener("likhapoha-before-navigation", beforeNavigation);
      window.removeEventListener("future-skills-before-studio-tab", beforeNavigation);
      window.removeEventListener("beforeunload", beforeUnload);
    };
  }, [dirty, busy]);

  function apply(item) {
    setRubric(item);
    setCriteria(item.criteria.map((criterion) => ({ ...criterion })));
    setHistory(null);
    setValidation("");
  }

  async function validate() {
    setBusy(true);
    setError("");
    setValidation("");
    try {
      await authFetch(`${BASE}/rubrics/${encodeURIComponent(rubric.id)}/validate`, {
        method: "POST", body: JSON.stringify({ criteria: rubric.criteria }),
      });
      setValidation("Saved rubric criteria are valid. Publication also requires positive weights.");
    } catch (err) {
      setError(err.message || "Could not validate the rubric.");
    } finally {
      setBusy(false);
    }
  }

  async function choose(value) {
    if ((dirty || busy) && !window.confirm("Your rubric changes are unsaved or a request is still processing. Discard them?")) return;
    if (!value) { setRubric(null); setCriteria([]); setHistory(null); return; }
    const item = rubrics.find((entry) => `${entry.id}:${entry.version}` === value);
    if (!item) return;
    setBusy(true);
    setError("");
    try {
      apply(await authFetch(`${BASE}/rubrics/${encodeURIComponent(item.id)}/versions/${item.version}`));
    } catch (err) {
      setError(err.message || "Could not open the rubric.");
    } finally {
      setBusy(false);
    }
  }

  async function save(create) {
    setBusy(true);
    setError("");
    try {
      const payload = { criteria: criteria.map(({ label, weight }) => ({
        label, weight: weight === "" ? null : Number(weight),
      })) };
      if (!create) Object.assign(payload, { version: rubric.version, revision: rubric.revision });
      const result = await authFetch(`${BASE}/rubrics/${encodeURIComponent(rubric.id)}/versions`, {
        method: create ? "POST" : "PUT", body: JSON.stringify(payload),
      });
      apply(result);
      await onRefresh();
    } catch (err) {
      setError(err.status === 409
        ? "This rubric changed on the server. Your edits are still here; copy them before reopening the draft."
        : err.message || "Could not save the rubric draft.");
    } finally {
      setBusy(false);
    }
  }

  async function clone() {
    setBusy(true);
    setError("");
    try {
      const result = await authFetch(`${BASE}/rubrics/${encodeURIComponent(rubric.id)}/clone`, {
        method: "POST", body: JSON.stringify({ version: rubric.version }),
      });
      apply(result);
      await onRefresh();
    } catch (err) {
      setError(err.message || "Could not create a replacement draft.");
    } finally {
      setBusy(false);
    }
  }

  async function publish() {
    const active = rubrics.find((item) => item.id === rubric.id && item.status === "published");
    const confirmation = active
      ? `Publish ${rubric.id} version ${rubric.version} and retire version ${active.version} from new authoring?`
      : `${storage === "volatile_fixture" ? "Simulate publishing" : "Publish"} ${rubric.id} version ${rubric.version}?`;
    if (!window.confirm(confirmation)) return;
    setBusy(true);
    setError("");
    try {
      await authFetch(`${BASE}/rubrics/${encodeURIComponent(rubric.id)}/validate`, {
        method: "POST", body: JSON.stringify({ criteria: rubric.criteria }),
      });
      const result = await authFetch(`${BASE}/rubrics/${encodeURIComponent(rubric.id)}/publish`, {
        method: "POST", body: JSON.stringify({ version: rubric.version, revision: rubric.revision, expected_active: active?.version ?? null }),
      });
      apply(result);
      await onRefresh();
    } catch (err) {
      setError(err.status === 409 ? "The rubric changed or was already published. Reopen it to review the latest version." : err.message);
    } finally {
      setBusy(false);
    }
  }

  async function loadHistory() {
    setBusy(true);
    setError("");
    try {
      const result = await authFetch(`${BASE}/rubrics/${encodeURIComponent(rubric.id)}/versions/${rubric.version}/history`);
      setHistory(result.items);
    } catch (err) {
      setError(err.message || "Could not load revision history.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="fs-card">
    <h3>Rubric Management</h3>
    <p>Rubric scores describe challenge evidence, not Compass interests. Published versions remain linked to existing work.</p>
    {error && <p role="alert">{error}</p>}
    {validation && !dirty && <p role="status">{validation}</p>}
    {busy && <p role="status">Loading…</p>}
    {!rubrics.length ? <p>No rubrics available.</p> : <label className="fs-challenge-select">
      Choose a rubric
      <select disabled={busy} value={selected} onChange={(event) => choose(event.target.value)}>
        <option value="">Select…</option>
        {rubrics.map((item) => <option key={`${item.id}:${item.version}`} value={`${item.id}:${item.version}`}>
          {item.id} · v{item.version} · {item.status}
        </option>)}
      </select>
    </label>}
    {rubric && <>
      <h4>{rubric.id} · version {rubric.version} · {rubric.status}</h4>
      <p>{rubric.status === "draft" ? `Draft revision ${rubric.revision}` : "This version is read-only."}</p>
      <div className="fs-rubric-criteria">{criteria.map((criterion, index) => <fieldset key={index} disabled={busy || rubric.status !== "draft"}>
        <legend>Criterion {index + 1}</legend>
        {rubric.status === "draft"
          ? <label>Label
            <input value={criterion.label} maxLength={200}
              onChange={(event) => setCriteria(criteria.map((entry, i) => i === index ? { ...entry, label: event.target.value } : entry))} />
          </label>
          : <div className="fs-rubric-readonly"><strong>Label</strong><p>{criterion.label}</p></div>}
        <label>Weight (points)
          <input type="number" min="0" max="100" step="1" value={criterion.weight}
            onChange={(event) => setCriteria(criteria.map((entry, i) => i === index ? { ...entry, weight: event.target.value } : entry))} />
        </label>
      </fieldset>)}</div>
      <p>Weights total: {criteria.reduce((sum, criterion) => sum + (Number(criterion.weight) || 0), 0)} / 100</p>
      {rubric.status === "reference" && <button disabled={busy} onClick={() => save(true)}>Create rubric draft</button>}
      {["published", "archived"].includes(rubric.status) && <button disabled={busy} onClick={clone}>Create replacement draft</button>}
      {rubric.status === "draft" && <>
        <button disabled={busy} onClick={() => save(false)}>Save rubric draft</button>
        <button disabled={busy || dirty} onClick={validate}>Validate saved rubric</button>
        <button disabled={busy || dirty} onClick={publish}>{storage === "volatile_fixture" ? "Simulate publish rubric" : "Publish rubric"}</button>
        <button disabled={busy} onClick={loadHistory}>View revision history</button>
      </>}
      {history && <section aria-label="Rubric revision history">
        <h5>Revision history</h5>
        {history.length === 0 ? <p>No revisions available.</p> : <ol>{history.map((entry) =>
          <li key={entry.content.revision}>
            Revision {entry.content.revision} · {entry.created_at} · {entry.actor_id}
            <ul>{entry.content.criteria.map((criterion) => <li key={criterion.label}>{criterion.label}: {criterion.weight}</li>)}</ul>
          </li>)}</ol>}
      </section>}
    </>}
  </section>;
}
