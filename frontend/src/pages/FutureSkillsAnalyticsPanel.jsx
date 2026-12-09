import { useCallback, useEffect, useRef, useState } from "react";
import { authFetch } from "../api/authClient";

const BASE = "/api/admin/future-skills";
const RATE_LABELS = {
  assessment_completion: "Assessment completion",
  challenge_participation: "Challenge participation",
  submission: "Starter-to-submitter conversion",
  review_completion: "Submission review completion",
};

function humanize(value) {
  return value.replaceAll("_", " ").replace(/^./, (letter) => letter.toUpperCase());
}

function Rate({ label, value }) {
  const display = value.denominator === 0 ? "Not available" : `${value.percent.toFixed(1)}%`;
  return <article className="fs-card">
    <h4>{label}</h4>
    <p><strong>{display}</strong></p>
    <p>{value.numerator} of {value.denominator}</p>
  </article>;
}

function RateText({ value }) {
  return value.denominator === 0
    ? `Not available (${value.numerator} of ${value.denominator})`
    : `${value.percent.toFixed(1)}% (${value.numerator} of ${value.denominator})`;
}

export default function FutureSkillsAnalyticsPanel() {
  const [view, setView] = useState("metrics");
  const [windowDays, setWindowDays] = useState(30);
  const [metrics, setMetrics] = useState(null);
  const [audit, setAudit] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const requestId = useRef(0);

  const load = useCallback(async () => {
    const current = ++requestId.current;
    setBusy(true);
    setError("");
    if (view === "metrics") setMetrics(null);
    else setAudit(null);
    try {
      const result = await authFetch(view === "metrics"
        ? `${BASE}/analytics?window_days=${windowDays}`
        : `${BASE}/audit?limit=50`);
      if (current !== requestId.current) return;
      if (view === "metrics") setMetrics(result);
      else setAudit(result);
    } catch {
      if (current !== requestId.current) return;
      setError(view === "metrics"
        ? "Analytics are unavailable right now. No results have been inferred."
        : "Audit history is unavailable right now.");
    } finally {
      if (current === requestId.current) setBusy(false);
    }
  }, [view, windowDays]);

  useEffect(() => {
    load();
    return () => { requestId.current += 1; };
  }, [load]);

  async function loadMore() {
    if (!audit?.next_cursor || busy) return;
    const current = ++requestId.current;
    setBusy(true);
    setError("");
    try {
      const next = await authFetch(`${BASE}/audit?limit=50&before=${encodeURIComponent(audit.next_cursor)}`);
      if (current === requestId.current) setAudit({ ...next, items: [...audit.items, ...next.items] });
    } catch {
      if (current === requestId.current) setError("More audit history could not be loaded.");
    } finally {
      if (current === requestId.current) setBusy(false);
    }
  }

  return <section aria-labelledby="future-skills-analytics-title">
    <h3 id="future-skills-analytics-title">Analytics and audit history</h3>
    <p>Aggregate program metrics only. Student identities, answers, work and review evidence are excluded.</p>
    <div className="fs-actions" role="group" aria-label="Analytics view">
      <button aria-pressed={view === "metrics"} onClick={() => setView("metrics")}>Metrics</button>
      <button aria-pressed={view === "audit"} onClick={() => setView("audit")}>Audit history</button>
    </div>
    {view === "metrics" && <label>Reporting window
      <select value={windowDays} disabled={busy} onChange={(event) => setWindowDays(Number(event.target.value))}>
        <option value={7}>Last 7 days</option>
        <option value={30}>Last 30 days</option>
        <option value={90}>Last 90 days</option>
      </select>
    </label>}
    {busy && <p role="status">Loading…</p>}
    {error && <p className="fs-error" role="alert">{error} <button onClick={load}>Retry</button></p>}

    {view === "metrics" && metrics && <>
      <p>Window: {metrics.window.start.slice(0, 10)} to {metrics.window.end.slice(0, 10)}</p>
      <div className="fs-grid">
        {Object.entries(metrics.rates).map(([key, value]) =>
          <Rate key={key} label={RATE_LABELS[key] || humanize(key)} value={value} />)}
      </div>
      <h4>Participation by grade</h4>
      <div style={{ overflowX: "auto" }}><table>
        <thead><tr><th scope="col">Grade</th><th scope="col">Assessment completion</th><th scope="col">Challenge participation</th><th scope="col">Starter-to-submitter conversion</th></tr></thead>
        <tbody>{Object.entries(metrics.grades).map(([grade, values]) => <tr key={grade}>
          <th scope="row">Grade {grade}</th>
          <td><RateText value={values.assessment_completion} /></td>
          <td><RateText value={values.challenge_participation} /></td>
          <td><RateText value={values.submission} /></td>
        </tr>)}</tbody>
      </table></div>
      <h4>Participation by track</h4>
      {!Object.keys(metrics.tracks).length ? <p>No activity during the selected period.</p> :
        <div style={{ overflowX: "auto" }}><table>
          <thead><tr><th scope="col">Track</th><th scope="col">Started</th><th scope="col">Submitted</th><th scope="col">Reviewed</th><th scope="col">Review rate</th></tr></thead>
          <tbody>{Object.entries(metrics.tracks).map(([track, counts]) => <tr key={track}>
            <th scope="row">{humanize(track)}</th><td>{counts.starters}</td><td>{counts.submitters}</td>
            <td>{counts.reviewed_submitters}</td>
            <td><RateText value={counts.review_rate} /></td>
          </tr>)}</tbody>
        </table></div>}
      <h4>Trends</h4>
      {!metrics.trends.length ? <p>No trend buckets during the selected period.</p> :
        <div style={{ overflowX: "auto" }}><table>
          <thead><tr><th scope="col">Period</th>{Object.values(RATE_LABELS).map((label) => <th scope="col" key={label}>{label}</th>)}</tr></thead>
          <tbody>{metrics.trends.map((bucket) => <tr key={`${bucket.start}-${bucket.end}`}>
            <th scope="row">{bucket.start.slice(0, 10)} to {bucket.end.slice(0, 10)}</th>
            {Object.keys(RATE_LABELS).map((key) => <td key={key}><RateText value={bucket.rates[key]} /></td>)}
          </tr>)}</tbody>
        </table></div>}
    </>}

    {view === "audit" && audit && <>
      {!audit.items.length ? <p>No audit events during the available period.</p> :
        <ol>{audit.items.map((item) => <li key={item.id}>
          <strong>{humanize(item.action)}</strong> — {humanize(item.entity_type)} {item.entity_key}
          {item.entity_version ? ` v${item.entity_version}` : ""} · by {item.actor.display_name} ({item.actor.id}) · <time dateTime={item.created_at}>{new Date(item.created_at).toLocaleString()}</time>
        </li>)}</ol>}
      {audit.next_cursor && <button disabled={busy} onClick={loadMore}>Load older events</button>}
    </>}
  </section>;
}
