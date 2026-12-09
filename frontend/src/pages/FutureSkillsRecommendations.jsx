import { useEffect, useState } from "react";
import { authFetch } from "../api/authClient";

export default function FutureSkillsRecommendations({ challengeIds, challengeVersions = [], progress = {}, progressAvailable = true, onExplore }) {
  const [catalog, setCatalog] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function load() {
    setLoading(true);
    setError("");
    try {
      const response = await authFetch("/api/future-skills/challenges");
      setCatalog(response.challenges);
    } catch (err) {
      setError(err.message || "Unable to load challenges.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  if (loading && !catalog) return <p role="status">Loading recommended challenges…</p>;
  if (error) return <div role="alert"><p>{error}</p><button onClick={load}>Retry challenges</button></div>;
  if (!catalog) return null;

  const byId = new Map(catalog.map((challenge) => [challenge.id, challenge]));
  const versions = new Map(challengeVersions.map((item) => [item.id, item.version]));
  const recommended = challengeIds.map((id) => {
    const item = byId.get(id);
    const version = versions.get(id);
    if (item && (version == null || version === item.version)) return item;
    if (version != null) return { id, version, historical: true, unavailable: !progress[id] };
    return null;
  }).filter(Boolean);
  return <section>
    <h4>Recommended challenges</h4>
    {!recommended.length && <p>No saved recommendations are currently available.</p>}
    {recommended.map((challenge) => <article key={challenge.id}>
      <h5>{challenge.historical ? `${challenge.id} · Version ${challenge.version} (retired)` : challenge.title}</h5>
      {!challenge.historical && <><p>{challenge.level} · Grades {challenge.grade_min}–{challenge.grade_max} · {challenge.estimated_minutes} minutes</p>
      <p>{challenge.deliverable}</p></>}
      <p>{progressAvailable ? ({ started: "Started", draft: "In progress", submitted: "Submitted · pending review", reviewed: "Human reviewed" })[progress[challenge.id]] || "Not started" : "Quest progress is unavailable right now."}</p>
      {!challenge.unavailable && <button onClick={() => versions.has(challenge.id) ? onExplore(challenge.id, versions.get(challenge.id)) : onExplore(challenge.id)}>Open challenge</button>}
    </article>)}
    {(recommended.length < challengeIds.length || recommended.some((item) => item.unavailable)) && <p>Some recommended challenges are no longer available. Explore the catalog for alternatives.</p>}
  </section>;
}
