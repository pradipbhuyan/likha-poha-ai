import { useEffect, useState } from "react";
import { authFetch } from "../api/authClient";
import FutureSkillsReviewPanel from "./FutureSkillsReviewPanel";
import FutureSkillsAnalyticsPanel from "./FutureSkillsAnalyticsPanel";
import FutureSkillsRubricPanel from "./FutureSkillsRubricPanel";
import FutureSkillsQuestionBankPanel from "./FutureSkillsQuestionBankPanel";
import "./FutureSkillsPage.css";

const BASE = "/api/admin/future-skills";
const TABS = ["Dashboard", "Challenge Management", "Rubric Management", "Review Queue", "Analytics"];

export default function AdminFutureSkillsPage() {
  const [tab, setTab] = useState("Dashboard");
  const [data, setData] = useState(null);
  const [selected, setSelected] = useState(null);
  const [creating, setCreating] = useState(false);
  const [definition, setDefinition] = useState("");
  const [bankDirty, setBankDirty] = useState(false);
  const [validation, setValidation] = useState("");
  const [importSummary, setImportSummary] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [trackFilter, setTrackFilter] = useState("");
  const [challengePage, setChallengePage] = useState(0);
  const filteredChallenges = (data?.challenges || []).filter((item) =>
    `${item.title} ${item.id}`.toLowerCase().includes(search.trim().toLowerCase()) &&
    (!trackFilter || item.track === trackFilter) && (!statusFilter || item.status === statusFilter));
  const pageSize = 6;
  const currentPage = Math.min(challengePage, Math.max(0, Math.ceil(filteredChallenges.length / pageSize) - 1));
  const challengeDirty = !!selected && (creating || definition !== JSON.stringify(selected, null, 2));
  const dirty = challengeDirty || bankDirty;

  useEffect(() => {
    if (!dirty) return undefined;
    const beforeNavigation = (event) => {
      if (!window.confirm("Your challenge changes are unsaved. Leave without saving?")) {
        event.preventDefault();
      }
    };
    const beforeUnload = (event) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("likhapoha-before-navigation", beforeNavigation);
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      window.removeEventListener("likhapoha-before-navigation", beforeNavigation);
      window.removeEventListener("beforeunload", beforeUnload);
    };
  }, [dirty]);

  function canDiscardChanges() {
    return !dirty || window.confirm("Your challenge changes are unsaved. Discard them?");
  }

  async function load() {
    setBusy(true);
    setError("");
    try {
      setData(await authFetch(BASE));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => { load(); }, []);

  function select(challenge) {
    setCreating(false);
    setSelected(challenge);
    setDefinition(JSON.stringify(challenge, null, 2));
    setValidation("");
    setError("");
  }

  async function openChallenge(challenge) {
    if (challenge.status !== "draft") { select(challenge); return; }
    setBusy(true);
    setError("");
    try {
      select(await authFetch(`${BASE}/challenges/${encodeURIComponent(challenge.id)}?version=${challenge.version}`));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function updateField(field, value) {
    try {
      const current = JSON.parse(definition);
      const next = { ...current, [field]: value };
      if (field === "track") {
        next.rubric_id = value;
        const available = data?.rubrics?.filter((item) => item.id === value && ["draft", "reference", "published"].includes(item.status)) || [];
        const reference = available.find((item) => item.status === "published") || available.find((item) => item.status === "reference") || available.find((item) => item.status === "draft");
        next.rubric_version = reference?.version ?? null;
      }
      setDefinition(JSON.stringify(next, null, 2));
    } catch {
      setError("Fix the JSON definition before editing fields.");
    }
  }

  let fields = null;
  try { fields = JSON.parse(definition); } catch { /* JSON editor reports errors on save. */ }

  async function importCurated() {
    if (!canDiscardChanges() || !window.confirm("Import 24 challenges and six rubrics as unpublished drafts? Existing content will not be overwritten.")) return;
    setBusy(true);
    setError("");
    setImportSummary(null);
    try {
      const result = await authFetch(`${BASE}/content/import`, {
        method: "POST", body: JSON.stringify({ confirm: true }),
      });
      setImportSummary(result);
      setSelected(null);
      setCreating(false);
      setDefinition("");
      try {
        setData(await authFetch(BASE));
      } catch {
        setError("Import completed, but the Studio could not refresh. Retry to load the latest drafts.");
      }
    } catch (err) {
      setError(err.message || "Content import failed. Check status before retrying.");
    } finally {
      setBusy(false);
    }
  }

  async function validateSavedChallenge() {
    setBusy(true);
    setError("");
    setValidation("");
    try {
      await authFetch(`${BASE}/challenges/validate`, {
        method: "POST", body: JSON.stringify({ definition: selected }),
      });
      setValidation("Saved challenge content is valid. Publication also requires a published rubric.");
    } catch (err) {
      setError(err.message || "Could not validate the challenge.");
    } finally {
      setBusy(false);
    }
  }

  async function action(operation) {
    setBusy(true);
    setError("");
    try {
      let result;
      if (operation === "save") {
        let parsed;
        try { parsed = JSON.parse(definition); }
        catch { throw new Error("The challenge definition must be valid JSON."); }
        if (!creating && (parsed.id !== selected.id || parsed.version !== selected.version || parsed.revision !== selected.revision)) {
          throw new Error("Challenge ID, version and revision cannot be edited. Reopen the draft to refresh its revision.");
        }
        result = await authFetch(creating ? `${BASE}/challenges` : `${BASE}/challenges/${encodeURIComponent(selected.id)}`, {
          method: creating ? "POST" : "PUT", body: JSON.stringify({ definition: parsed }),
        });
      } else {
        const active = data.challenges.find((item) => item.id === selected.id && item.status === "published");
        const replacement = operation === "publish" && active;
        const confirmation = replacement
          ? `Publish ${selected.id} version ${selected.version} and retire active version ${active.version} from new assignments?`
          : `${operation === "publish" ? (data.storage === "volatile_fixture" ? "Simulate publication of" : "Publish") : "Retire"} ${selected.id} version ${selected.version}?`;
        if (["publish", "retire"].includes(operation) && !window.confirm(confirmation)) return;
        if (operation === "publish") {
          await authFetch(`${BASE}/challenges/validate`, {
            method: "POST", body: JSON.stringify({ definition: selected }),
          });
        }
        result = await authFetch(`${BASE}/challenges/${encodeURIComponent(selected.id)}/${operation}`, {
          method: "POST", body: JSON.stringify({ version: selected.version, ...(operation === "publish" ? { revision: selected.revision, expected_active: active?.version ?? null } : {}) }),
        });
      }
      select(result);
      setData(await authFetch(BASE));
    } catch (err) {
      setError(err.status === 409 ? "This draft changed on the server. Your edits are still here; copy them before reopening the draft." : err.message);
    } finally {
      setBusy(false);
    }
  }

  if (data?.storage === "supabase" && !data.capabilities?.includes("drafts") && data.capabilities?.includes("review")) {
    return <section className="future-skills">
      <p className="fs-intro">Review submitted work.</p>
      <FutureSkillsReviewPanel mode="review" />
    </section>;
  }

  return <section className="future-skills">
    <p className="fs-intro">Manage learning content and review its readiness.</p>
    {busy && <p role="status">Loading…</p>}
    {error && <div className="fs-error" role="alert">{error} <button onClick={load}>Retry</button></div>}
    {data && <>
      {data.storage === "volatile_fixture" && <p className="fs-notice">Local fixture only. Changes and publication are simulated, temporary, and not database records.</p>}
      <nav className="fs-actions" aria-label="Studio areas">
        {TABS.map((item) => <button key={item} disabled={busy} aria-pressed={tab === item} onClick={() => {
          if (item === tab || (canDiscardChanges() && window.dispatchEvent(new Event("future-skills-before-studio-tab", { cancelable: true })))) {
            if (item !== tab) { setSelected(null); setCreating(false); setDefinition(""); }
            setTab(item);
          }
        }}>{item}</button>)}
      </nav>
      {tab === "Dashboard" && <div className="fs-card"><h3>Dashboard</h3>
        <div className="fs-metrics">
          <article><strong>{data.challenges.filter((item) => item.status === "published").length}</strong><p>Active challenges</p></article>
          <article><strong>{data.challenges.filter((item) => item.status === "draft").length}</strong><p>Draft challenge versions</p></article>
          <article><strong>{data.challenges.filter((item) => item.status === "archived").length}</strong><p>Retired versions</p></article>
          <article><strong>{data.rubrics.filter((item) => item.status === "published").length}</strong><p>Published rubrics</p></article>
        </div>
        <p>Student participation, pathways and review totals are unavailable in this snapshot.</p>
        <p>Content requires editorial, safety and educator review before release.</p>
      </div>}
      {tab === "Challenge Management" && <div className="fs-card"><h3>Challenge Management</h3>
        {data.storage === "supabase" && data.capabilities?.includes("drafts") && <>
          <button disabled={busy} onClick={importCurated}>Import curated drafts</button>
          {importSummary && <p role="status">{importSummary.outcome === "already_imported" ? "Already imported" : "Imported"}: {importSummary.challenge_count} challenges, {importSummary.rubric_count} rubrics. Manifest SHA-256: {importSummary.digest}. Import does not publish content.</p>}
        </>}
        <button disabled={busy} onClick={() => {
          if (!canDiscardChanges()) return;
          const available = data.rubrics.filter((item) => item.id === "tech_ai" && ["draft", "reference", "published"].includes(item.status));
          const initialRubric = available.find((item) => item.status === "published") || available.find((item) => item.status === "reference") || available.find((item) => item.status === "draft");
          const draft = {
            id: "", version: 1, revision: 0, rubric_version: initialRubric?.version ?? null, status: "draft", title: "", track: "tech_ai",
            secondary_categories: [], grade_min: 5, grade_max: 12, level: "starter",
            estimated_minutes: 15, scenario: "", deliverable: "", student_steps: [],
            success_criteria: [], rubric_id: "tech_ai",
          };
          setSelected(draft);
          setCreating(true);
          setDefinition(JSON.stringify(draft, null, 2));
          setError("");
        }}>Create draft challenge</button>
        <div className="fs-filters" aria-label="Challenge filters">
          <label>Search challenges <input value={search} onChange={(event) => { setSearch(event.target.value); setChallengePage(0); }} placeholder="Title or ID" /></label>
          <label>Track <select value={trackFilter} onChange={(event) => { setTrackFilter(event.target.value); setChallengePage(0); }}>
            <option value="">All tracks</option>
            {[...new Set(data.challenges.map((item) => item.track))].sort().map((track) => <option key={track} value={track}>{track.replaceAll("_", " ")}</option>)}
          </select></label>
          <label>Publication status <select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setChallengePage(0); }}>
            <option value="">All statuses</option><option value="draft">Draft</option><option value="published">Active</option><option value="archived">Retired</option>
          </select></label>
        </div>
        {!filteredChallenges.length && <p role="status">No challenge versions match these filters.</p>}
        <div className="fs-challenge-list">
          {filteredChallenges.slice(currentPage * pageSize, (currentPage + 1) * pageSize).map((item) => <article key={`${item.id}:${item.version}`}>
            <h4>{item.title}</h4>
            <p>{item.track.replaceAll("_", " ")} · {item.level} · Grades {item.grade_min}–{item.grade_max}</p>
            <p>Version {item.version} · {item.status === "published" ? "Active" : item.status === "archived" ? "Retired" : "Draft"}</p>
            <button disabled={busy} onClick={() => { if (canDiscardChanges()) openChallenge(item); }}>{item.status === "draft" ? "Edit draft" : "View version"}</button>
          </article>)}
        </div>
        {filteredChallenges.length > pageSize && <nav className="fs-actions" aria-label="Challenge result pages">
          <button disabled={busy || currentPage === 0} onClick={() => setChallengePage(currentPage - 1)}>Previous challenges</button>
          <span>Showing {currentPage * pageSize + 1}–{Math.min((currentPage + 1) * pageSize, filteredChallenges.length)} of {filteredChallenges.length}</span>
          <button disabled={busy || (currentPage + 1) * pageSize >= filteredChallenges.length} onClick={() => setChallengePage(currentPage + 1)}>Next challenges</button>
        </nav>}
        <label className="fs-challenge-select">Choose a challenge <select disabled={busy} value={selected && !creating ? `${selected.id}:${selected.version}` : ""} onChange={(event) => {
          if (!canDiscardChanges()) return;
          const [id, version] = event.target.value.split(":");
          const item = data.challenges.find((c) => c.id === id && c.version === Number(version));
          if (item) openChallenge(item);
        }}>
          <option value="">Select…</option>
          {data.challenges.map((item) => <option key={`${item.id}:${item.version}`} value={`${item.id}:${item.version}`}>{item.title} · v{item.version} · {item.status}</option>)}
        </select></label>
        {selected && <>
          <h4>{creating ? "New draft challenge" : `${selected.title} · v${selected.version}`}</h4>
          {!creating && <><p>Status: {selected.status === "published" ? "Active" : selected.status === "archived" ? "Retired" : "Draft"}</p>
            <h5>Version history</h5>
            <ul>{data.challenges.filter((item) => item.id === selected.id).map((item) =>
              <li key={item.version}>Version {item.version} · {item.status === "published" ? "Active" : item.status === "archived" ? "Retired" : "Draft"}</li>)}</ul></>}
          <p>Preview: {selected.scenario}</p><p>Deliverable: {selected.deliverable}</p>
          {fields && selected.status === "draft" && <fieldset className="fs-card fs-editor-grid" disabled={busy}>
            <label>Challenge ID <input value={fields.id ?? ""} readOnly={!creating} onChange={(e) => updateField("id", e.target.value)} /></label>
            <label>Title <input value={fields.title ?? ""} onChange={(e) => updateField("title", e.target.value)} /></label>
            <label>Skills track <select value={fields.track ?? ""} onChange={(e) => updateField("track", e.target.value)}>
              {["tech_ai", "creativity", "communication", "enterprise", "analysis", "collaboration"].map((track) => <option key={track} value={track}>{track}</option>)}
            </select></label>
            {data.rubrics.length > 0 && <label>Rubric version <select value={fields.rubric_version ?? ""} onChange={(e) => updateField("rubric_version", Number(e.target.value))}>
              <option value="">Choose a rubric…</option>
              {data.rubrics.filter((item) => item.id === fields.track && ["draft", "reference", "published"].includes(item.status))
                .map((item) => <option key={item.version} value={item.version}>v{item.version} · {item.status}</option>)}
            </select></label>}
            <label>Minimum grade <select value={fields.grade_min ?? ""} onChange={(e) => updateField("grade_min", Number(e.target.value))}>
              {[5, 6, 7, 8, 9, 10, 11, 12].map((grade) => <option key={grade}>{grade}</option>)}
            </select></label>
            <label>Maximum grade <select value={fields.grade_max ?? ""} onChange={(e) => updateField("grade_max", Number(e.target.value))}>
              {[5, 6, 7, 8, 9, 10, 11, 12].map((grade) => <option key={grade}>{grade}</option>)}
            </select></label>
            <label>Difficulty <select value={fields.level ?? ""} onChange={(e) => updateField("level", e.target.value)}>
              <option value="starter">Starter</option><option value="builder">Builder</option>
            </select></label>
            <label>Estimated minutes <input type="number" min="1" max="180" value={fields.estimated_minutes ?? ""} onChange={(e) => updateField("estimated_minutes", Number(e.target.value))} /></label>
            <label>Scenario <textarea value={fields.scenario ?? ""} onChange={(e) => updateField("scenario", e.target.value)} /></label>
            <label>Deliverable <textarea value={fields.deliverable ?? ""} onChange={(e) => updateField("deliverable", e.target.value)} /></label>
            <label>Objectives (one per line) <textarea value={Array.isArray(fields.success_criteria) ? fields.success_criteria.join("\n") : ""} onChange={(e) => updateField("success_criteria", e.target.value.split("\n"))} /></label>
            <label>Steps (one per line) <textarea value={Array.isArray(fields.student_steps) ? fields.student_steps.join("\n") : ""} onChange={(e) => updateField("student_steps", e.target.value.split("\n"))} /></label>
            {!creating && <p>Revision {selected.revision}</p>}
          </fieldset>}
          {!creating && selected.status === "draft" && data.storage === "volatile_fixture" && <FutureSkillsQuestionBankPanel
            key={`${selected.id}:${selected.version}`}
            challenge={selected}
            challengeDirty={challengeDirty}
            activeVersion={data.challenges.find((item) => item.id === selected.id && item.status === "published")?.version}
            onDirtyChange={setBankDirty}
            onPublished={() => { setSelected(null); setDefinition(""); load(); }}
          />}
          <details>
            <summary>Advanced: challenge definition (JSON)</summary>
            <label htmlFor="fs-definition">Challenge definition (JSON)</label>
            <textarea id="fs-definition" rows="18" value={definition} disabled={busy} readOnly={selected.status !== "draft"} onChange={(event) => setDefinition(event.target.value)} />
          </details>
          {validation && !dirty && <p role="status">{validation}</p>}
          {selected.status === "draft" && definition !== JSON.stringify(selected, null, 2) && <p role="status">Save your changes before publishing.</p>}
          <div className="fs-actions">
            {selected.status === "draft" && <><button disabled={busy} onClick={() => action("save")}>Save draft</button>{!creating && <><button disabled={busy || dirty} onClick={validateSavedChallenge}>Validate saved challenge</button><button disabled={busy || dirty} onClick={() => action("publish")}>{data.storage === "volatile_fixture" ? "Simulate publish" : "Publish challenge"}</button></>}</>}
            {selected.status === "published" && <><button disabled={busy} onClick={() => action("clone")}>Create new draft version</button><button disabled={busy} onClick={() => action("retire")}>Retire</button></>}
            {selected.status === "archived" && <button disabled={busy} onClick={() => action("clone")}>Create new draft version</button>}
          </div>
        </>}
      </div>}
      {tab === "Rubric Management" && <FutureSkillsRubricPanel rubrics={data.rubrics} onRefresh={load} storage={data.storage} />}
      {tab === "Review Queue" && <FutureSkillsReviewPanel mode="review" />}
      {tab === "Analytics" && (data.storage === "supabase"
        ? <FutureSkillsAnalyticsPanel />
        : <FutureSkillsReviewPanel mode="analytics" />)}
    </>}
  </section>;
}
