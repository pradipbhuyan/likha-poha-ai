import { useEffect, useState } from "react";
import { authFetch } from "../api/authClient";

const BASE = "/api/admin/future-skills";
const TRACKS = ["tech_ai", "creativity", "communication", "enterprise", "analysis", "collaboration"];
const TRACK_LABELS = {
  tech_ai: "Technology & AI", creativity: "Creativity", communication: "Communication",
  enterprise: "Enterprise", analysis: "Analysis", collaboration: "Collaboration",
};

const PAGE_SIZE = 25;

function reviewQuery(filters, offset = 0) {
  const query = new URLSearchParams({ status: filters.status, limit: String(PAGE_SIZE), offset: String(offset) });
  if (filters.track) query.set("track", filters.track);
  if (filters.challenge) query.set("challenge_key", filters.challenge.trim());
  if (filters.student) query.set("student_id", filters.student.trim());
  if (filters.grade) query.set("grade", filters.grade);
  if (filters.submittedFrom) query.set("submitted_from", filters.submittedFrom);
  if (filters.submittedTo) query.set("submitted_to", filters.submittedTo);
  return query.toString();
}

function pinnedLabel(submission) {
  return `${submission.challenge.id} v${submission.challenge.version} · ${submission.rubric.id} v${submission.rubric.version}`;
}

export default function FutureSkillsReviewPanel({ mode }) {
  const [data, setData] = useState(null);
  const [filters, setFilters] = useState({ status: "pending", track: "", challenge: "", student: "", grade: "", submittedFrom: "", submittedTo: "" });
  const [appliedFilters, setAppliedFilters] = useState(filters);
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState(null);
  const [criteria, setCriteria] = useState([]);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function load(nextFilters = appliedFilters, nextOffset = offset) {
    setBusy(true);
    setError("");
    try {
      const path = mode === "review" ? `reviews?${reviewQuery(nextFilters, nextOffset)}` : "analytics";
      setData(await authFetch(`${BASE}/${path}`));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    const initial = { status: "pending", track: "", challenge: "", student: "", grade: "", submittedFrom: "", submittedTo: "" };
    setData(null);
    setSelected(null);
    setFilters(initial);
    setAppliedFilters(initial);
    setOffset(0);
    load(initial, 0);
  }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps

  async function applyFilters(event) {
    event.preventDefault();
    setSelected(null);
    setAppliedFilters(filters);
    setOffset(0);
    await load(filters, 0);
  }

  async function changePage(nextOffset) {
    setSelected(null);
    setOffset(nextOffset);
    await load(appliedFilters, nextOffset);
  }

  async function select(item) {
    setBusy(true);
    setError("");
    try {
      const detail = await authFetch(`${BASE}/submissions/${encodeURIComponent(item.submission.id)}/review-detail`);
      setSelected(detail);
      setCriteria(detail.submission.rubric.criteria.map((criterion) => ({
        label: criterion.label, score: "", evidence: "", weight: criterion.weight,
      })));
      setFeedback("");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const reviewReady = criteria.some((criterion) => criterion.score !== "") && criteria.every((criterion) => (
    criterion.score === "" ? !criterion.evidence.trim() : criterion.evidence.trim()
  ));

  async function submit() {
    if (!selected || !reviewReady) return;
    setBusy(true);
    setError("");
    try {
      await authFetch(`${BASE}/submissions/${encodeURIComponent(selected.submission.id)}/review`, {
        method: "POST",
        body: JSON.stringify({
          criteria: criteria.map(({ label, score, evidence }) => ({
            label, score: score === "" ? null : Number(score), evidence,
          })),
          feedback,
        }),
      });
      setSelected(null);
      await load(appliedFilters, offset);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return <section className="fs-card">
    <h3>{mode === "review" ? "Review Queue" : "Analytics"}</h3>
    {busy && <p role="status">Loading…</p>}
    {error && <p role="alert">{error} <button onClick={() => load()}>Retry</button></p>}
    {data && mode === "analytics" && <>
      {!Object.keys(data.tracks).length && <p>No participation recorded yet.</p>}
      <div className="fs-metrics">{Object.entries(data.tracks).map(([track, counts]) => <article key={track}>
        <h4>{TRACK_LABELS[track] || track}</h4>
        <p>{counts.submitted} submitted · {counts.reviewed} reviewed</p>
      </article>)}</div>
    </>}
    {mode === "review" && <>
      <form onSubmit={applyFilters}>
        <label>Status <select value={filters.status} onChange={(event) => setFilters({ ...filters, status: event.target.value })}>
          <option value="pending">Awaiting review</option><option value="reviewed">Reviewed history</option><option value="all">All</option>
        </select></label>
        <label>Track <select value={filters.track} onChange={(event) => setFilters({ ...filters, track: event.target.value })}>
          <option value="">All tracks</option>{TRACKS.map((track) => <option key={track} value={track}>{TRACK_LABELS[track]}</option>)}
        </select></label>
        <label>Challenge ID <input value={filters.challenge} maxLength={64} onChange={(event) => setFilters({ ...filters, challenge: event.target.value })} /></label>
        <label>Student profile ID <input value={filters.student} onChange={(event) => setFilters({ ...filters, student: event.target.value })} /></label>
        <label>Grade <select value={filters.grade} onChange={(event) => setFilters({ ...filters, grade: event.target.value })}>
          <option value="">All grades</option>{Array.from({ length: 8 }, (_, index) => index + 5).map((grade) => <option key={grade} value={grade}>{grade}</option>)}
        </select></label>
        <label>Submitted from <input type="date" value={filters.submittedFrom} onChange={(event) => setFilters({ ...filters, submittedFrom: event.target.value })} /></label>
        <label>Submitted to <input type="date" min={filters.submittedFrom || undefined} value={filters.submittedTo} onChange={(event) => setFilters({ ...filters, submittedTo: event.target.value })} /></label>
        <button disabled={busy} type="submit">Apply review filters</button>
        <button disabled={busy} type="button" onClick={() => {
          const initial = { status: "pending", track: "", challenge: "", student: "", grade: "", submittedFrom: "", submittedTo: "" };
          setFilters(initial);
          setAppliedFilters(initial);
          setOffset(0);
          setSelected(null);
          load(initial, 0);
        }}>Clear filters</button>
      </form>
      {data && <>
        <p>{data.total} matching submission{data.total === 1 ? "" : "s"}</p>
        {!data.items.length && <p>No submissions match these filters.</p>}
        {data.items.map((item) => <article key={item.submission.id}>
          <h4>{item.submission.challenge.title} · attempt {item.submission.attempt}</h4>
          <p>{item.status === "reviewed" ? "Reviewed" : "Awaiting review"} · pinned {pinnedLabel(item.submission)}</p>
          <button disabled={busy} onClick={() => select(item)}>View review detail</button>
        </article>)}
        <nav className="fs-review-pagination" aria-label="Review result pages">
          <button disabled={busy || offset === 0} onClick={() => changePage(Math.max(0, offset - PAGE_SIZE))}>Previous page</button>
          <span>Showing {data.total === 0 ? 0 : offset + 1}–{Math.min(offset + data.items.length, data.total)} of {data.total}</span>
          <button disabled={busy || offset + data.items.length >= data.total} onClick={() => changePage(offset + PAGE_SIZE)}>Next page</button>
        </nav>
      </>}
      {selected && <div>
        <h4>Submitted work</h4>
        <p>Pinned challenge and rubric: {pinnedLabel(selected.submission)}</p>
        <p>{selected.submission.artifact}</p>
        {selected.history.length > 0 && <section aria-label="Review history">
          <h4>Review history</h4>
          {selected.history.map((review, index) => <article key={review.id || `${review.reviewed_at}-${index}`}>
            <p>Reviewed {review.reviewed_at}</p>
            {review.criteria.map((criterion) => <p key={criterion.label}>{criterion.label}: {criterion.status}{criterion.evidence ? ` — ${criterion.evidence}` : ""}</p>)}
            {review.feedback && <p>Feedback: {review.feedback}</p>}
          </article>)}
        </section>}
        {selected.status === "pending" && <>
          {criteria.map((criterion, index) => <fieldset key={criterion.label}>
            <legend>{criterion.label} · maximum {criterion.weight}</legend>
            <label>Score (leave blank for Not Assessed)
              <input type="number" min="0" max={criterion.weight} step="1" value={criterion.score}
                onChange={(event) => setCriteria(criteria.map((item, itemIndex) => itemIndex === index ? { ...item, score: event.target.value } : item))} />
            </label>
            <label>Evidence
              <textarea value={criterion.evidence} maxLength={2000}
                onChange={(event) => setCriteria(criteria.map((item, itemIndex) => itemIndex === index ? { ...item, evidence: event.target.value } : item))} />
            </label>
          </fieldset>)}
          {!reviewReady && <p>Assess at least one criterion with evidence. Leave both score and evidence blank for Not Assessed.</p>}
          <label>Feedback <textarea value={feedback} maxLength={5000} onChange={(event) => setFeedback(event.target.value)} /></label>
          <button disabled={busy || !reviewReady} onClick={submit}>Submit human review</button>
        </>}
      </div>}
    </>}
  </section>;
}
