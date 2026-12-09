import { useEffect, useState } from "react";
import { authFetch } from "../api/authClient";
import { readPending } from "../utils/futureSkillsPending";
import FutureSkillsJourney from "./FutureSkillsJourney";
import FutureSkillsRecommendations from "./FutureSkillsRecommendations";
import FutureSkillsCompass from "./FutureSkillsCompass";
import "./FutureSkillsPage.css";
import "./FutureSkillsAdventure.css";

const BASE = "/api/future-skills";

export default function FutureSkillsPage({ grade }) {
  const [data, setData] = useState(null);
  const [view, setView] = useState("loading");
  const [answers, setAnswers] = useState({});
  const [revision, setRevision] = useState(0);
  const [index, setIndex] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pendingCompletion, setPendingCompletion] = useState(null);
  const [selectedChallenge, setSelectedChallenge] = useState(null);
  const [selectedVersion, setSelectedVersion] = useState(null);
  const [initialDestination, setInitialDestination] = useState(null);

  async function load(destination = "path") {
    setView("loading");
    setError("");
    try {
      const result = await authFetch(`${BASE}/assessment`);
      setData(result);
      setAnswers(result.draft?.answers || {});
      setRevision(result.draft?.revision || 0);
      const firstUnanswered = result.questionnaire.questions.findIndex((q) => !result.draft?.answers?.[q.id]);
      setIndex(firstUnanswered < 0 ? result.questionnaire.questions.length - 1 : firstUnanswered);
      let pending = null;
      try {
        pending = result.student_id ? readPending(result.student_id) : null;
      } catch {
        setError("Submission recovery storage is unavailable. You can still inspect your submission history.");
      }
      if (pending && result.latest_completed && result.work_enabled !== false) {
        setSelectedChallenge(pending.challenge);
        setSelectedVersion(pending.version);
        setView("journey");
      } else {
        setView(result.latest_completed ? destination : result.draft ? "assessment" : "welcome");
      }
    } catch (err) {
      setError(err.message);
      setView("error");
    }
  }

  useEffect(() => { load(); }, []);

  useEffect(() => {
    const savedAnswers = data?.draft?.answers || {};
    const dirty = Object.keys(answers).length !== Object.keys(savedAnswers).length ||
      Object.keys(answers).some((key) => answers[key] !== savedAnswers[key]);
    if (view !== "assessment" || (!dirty && !busy && !pendingCompletion)) return undefined;

    function beforeNavigation(event) {
      if (!window.confirm("Your assessment answer is unsaved or a request is still processing. Leave anyway?")) {
        event.preventDefault();
      }
    }
    function beforeUnload(event) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("likhapoha-before-navigation", beforeNavigation);
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      window.removeEventListener("likhapoha-before-navigation", beforeNavigation);
      window.removeEventListener("beforeunload", beforeUnload);
    };
  }, [view, answers, data, busy, pendingCompletion]);

  async function save() {
    const draft = await authFetch(`${BASE}/assessment/draft`, {
      method: "PUT",
      body: JSON.stringify({ answers, expected_revision: revision }),
    });
    setRevision(draft.revision);
    setData((current) => ({ ...current, draft }));
    return draft.revision;
  }

  async function next() {
    const question = data.questionnaire.questions[index];
    if (!answers[question.id]) {
      setError(question.response_scale === "AGREEMENT" ? "Choose an agreement level before continuing." : "Choose an interest level before continuing.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (index < data.questionnaire.questions.length - 1) {
        await save();
        setIndex(index + 1);
      } else {
        if (data.questionnaire.questions.some((q) => !answers[q.id])) {
          setError("Please answer all 25 questions.");
          return;
        }
        let completion = pendingCompletion;
        if (!completion) {
          const savedRevision = await save();
          completion = {
            answers, expected_revision: savedRevision, request_id: crypto.randomUUID(),
          };
          setPendingCompletion(completion);
        }
        const result = await authFetch(`${BASE}/assessment/complete`, {
          method: "POST",
          body: JSON.stringify(completion),
        });
        setData((current) => ({
          ...current, draft: null, latest_completed: result.assessment, path: result.path,
          pending_path: result.requires_path_confirmation ? result.suggested_path : null,
        }));
        setPendingCompletion(null);
        setRevision(0);
        setView("results");
      }
    } catch (err) {
      setError(`${err.message} Your answers remain on this screen; please retry.`);
    } finally {
      setBusy(false);
    }
  }

  async function activateSuggestedPath() {
    setBusy(true);
    setError("");
    try {
      const response = await authFetch(`${BASE}/path/activate`, {
        method: "POST",
        body: JSON.stringify({ assessment_id: data.latest_completed.id }),
      });
      setData((current) => ({ ...current, path: response.path, pending_path: null }));
    } catch (err) {
      setError(`${err.message} The path update may have completed. Retry to confirm its status.`);
    } finally {
      setBusy(false);
    }
  }

  if (view === "loading") return <p role="status">Loading Skills for the Future…</p>;
  if (view === "error") return <section className="future-skills"><h2>Skills for the Future</h2><p role="alert">{error}</p><button onClick={() => load()}>Retry</button></section>;

  const { questionnaire, latest_completed: result, path } = data;
  const categories = questionnaire.categories;
  const question = questionnaire.questions[index];
  function retakeAssessment() {
    const draftAnswers = data.draft?.answers || {};
    const firstUnanswered = questionnaire.questions.findIndex((q) => !draftAnswers[q.id]);
    setAnswers(draftAnswers);
    setRevision(data.draft?.revision || 0);
    setIndex(firstUnanswered < 0 ? questionnaire.questions.length - 1 : firstUnanswered);
    setError("");
    setView("assessment");
  }

  return (
    <section className={`future-skills fs-student ${Number(String(grade || "").match(/\d+/)?.[0]) >= 9 ? "fs-older" : "fs-younger"}`}>
      <p className="fs-intro">Discover your interests, explore skill worlds and grow your adventure.</p>
      {data.storage === "volatile_fixture" && <p className="fs-notice" role="status">Local fixture only: progress is temporary and simulated publication is not real publication.</p>}
      {error && <p className="fs-error" role="alert">{error}</p>}
      {result && ["path", "results"].includes(view) && <nav className="fs-actions fs-journey-nav" aria-label="Future Skills destinations">
        <button aria-pressed="true" onClick={() => setView("results")}>My Compass</button>
        <button aria-pressed="false" onClick={() => { setSelectedChallenge(null); setSelectedVersion(null); setInitialDestination("catalog"); setView("journey"); }}>Skill Quests</button>
        {!(data.storage === "supabase" && data.work_enabled !== true) && <button aria-pressed="false" onClick={() => { setSelectedChallenge(null); setSelectedVersion(null); setInitialDestination("passport"); setView("journey"); }}>My Passport</button>}
      </nav>}
      {view === "welcome" && <div className="fs-card">
        <h3>Future Skills Compass</h3>
        <p>Answer 25 questions about activities you might enjoy. There are no right or wrong answers.</p>
        <ul>{categories.map((category) => <li key={category.key}><strong>{category.label}</strong> — {category.description}</li>)}</ul>
        <p>{questionnaire.disclaimer}</p>
        <button onClick={() => setView("assessment")}>Start assessment</button>
      </div>}
      {view === "assessment" && <div className="fs-card">
        <h3>Explore your interests</h3>
        <p>Question {index + 1} of {questionnaire.questions.length}</p>
        <progress max={questionnaire.questions.length} value={index + 1} aria-label="Assessment progress" />
        <fieldset>
          <legend>{question.prompt}</legend>
          {questionnaire.response_scales && !questionnaire.response_scales[question.response_scale] && <p role="alert">This question's response scale is unavailable.</p>}
          {(questionnaire.response_scales ? (questionnaire.response_scales[question.response_scale] || []) : questionnaire.options).map((option) => <label className="fs-option" key={option.value}>
            <input type="radio" name={question.id} disabled={busy || !!pendingCompletion} checked={answers[question.id] === option.value}
              onChange={() => setAnswers({ ...answers, [question.id]: option.value })} />
            {option.label}
          </label>)}
        </fieldset>
        <div className="fs-actions">
          <button disabled={busy || !!pendingCompletion || index === 0} onClick={() => { setError(""); setIndex(index - 1); }}>Previous</button>
          <button disabled={busy} onClick={next}>{busy ? "Saving…" : index === 24 ? "See my results" : "Next"}</button>
        </div>
        <p>Your draft is saved when you continue. If saving fails, your current answers remain on this screen.</p>
      </div>}
      {(view === "results" || view === "path") && data.pending_path && <div className="fs-card">
        <h3>New suggested path: {data.pending_path.title}</h3>
        <p>Your current path remains active until you choose the new suggestion. Your work and progress are kept.</p>
        <button disabled={busy} onClick={activateSuggestedPath}>{busy ? "Updating…" : "Use suggested path"}</button>
      </div>}
      {view === "results" && result && <FutureSkillsCompass questionnaire={questionnaire} result={result} path={path} progress={data.progress}
        onExplore={() => { setSelectedChallenge(null); setSelectedVersion(null); setInitialDestination("catalog"); setView("journey"); }}
        onChallenge={(id, version) => { setSelectedChallenge(id); setSelectedVersion(version ?? null); setInitialDestination(null); setView("journey"); }}
        onRetake={retakeAssessment} hasDraft={!!data.draft} />}
      {view === "path" && <div className="fs-card">
        <h3>Continue My Path</h3>
        <p>{path?.title || "Your learning path"}</p>
        <p>Explore beyond your strongest interests; these scores are not a measure of ability.</p>
        <p>{(path?.challenge_ids || []).filter((id) => ["submitted", "reviewed"].includes(data.progress?.[id])).length} of {path?.challenge_ids?.length || 0} recommended challenges submitted or reviewed.</p>
        {path?.catalog_status === "insufficient_published_content" && <p role="status">Fewer than six published challenges are available for your grade.</p>}
        <FutureSkillsRecommendations challengeIds={path?.challenge_ids || []} challengeVersions={path?.challenge_versions || []} progress={data.progress || {}} onExplore={(id, version) => { setSelectedChallenge(id); setSelectedVersion(version ?? null); setInitialDestination(null); setView("journey"); }} />
        <div className="fs-actions">
          <button onClick={() => setView("results")}>View my compass</button>
          <button onClick={() => { setSelectedChallenge(null); setSelectedVersion(null); setInitialDestination(null); setView("journey"); }}>{data.storage === "supabase" && data.work_enabled !== true ? "Explore challenges" : "Explore challenges and Passport"}</button>
          <button onClick={retakeAssessment}>{data.draft ? "Resume reassessment" : "Retake assessment"}</button>
        </div>
      </div>}
      {view === "journey" && result && <FutureSkillsJourney studentId={data.student_id} categories={categories} path={path} initialChallenge={selectedChallenge} initialVersion={selectedVersion} initialDestination={initialDestination} onBack={() => load("results")} readOnly={data.storage === "supabase" && data.work_enabled !== true} />}
    </section>
  );
}
