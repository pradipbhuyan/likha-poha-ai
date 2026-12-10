import { useEffect, useMemo, useRef, useState } from "react";
import { authFetch } from "../api/authClient";
import { readPending, savePending, clearPending } from "../utils/futureSkillsPending";
import FutureSkillsObjective from "./FutureSkillsObjective";
import FutureSkillsQuestBriefing from "./FutureSkillsQuestBriefing";
import FutureSkillsStudyPlanner, { parsePlanner } from "./FutureSkillsStudyPlanner";
import FutureSkillsSchoolBag, { parseSchoolBag, SchoolBagReview } from "./FutureSkillsSchoolBag";
import FutureSkillsLearningGame, { parseLearningGame, LearningGameReview } from "./FutureSkillsLearningGame";
import FutureSkillsClassroom, { ClassroomReview } from "./FutureSkillsClassroom";
import { parseClassroom } from "./futureSkillsClassroomData";
import FutureSkillsWaterLab, { WaterLabReview } from "./FutureSkillsWaterLab";
import { parseWaterLab } from "./futureSkillsWaterLabData";
import FutureSkillsExplainSimply, { ExplainSimplyReview } from "./FutureSkillsExplainSimply";
import FutureSkillsListeningBoard, { ListeningBoardReview } from "./FutureSkillsListeningBoard";
import FutureSkillsCommunicationStages, { CommunicationStagesReview } from "./FutureSkillsCommunicationStages";
import { isCommunicationQuest, parseCommunication } from "./futureSkillsCommunicationData";
import FutureSkillsEnterpriseTimeline, { EnterpriseTimelineReview } from "./FutureSkillsEnterpriseTimeline";
import FutureSkillsEnterprisePricing, { EnterprisePricingReview } from "./FutureSkillsEnterprisePricing";
import FutureSkillsEnterpriseBudget, { EnterpriseBudgetReview } from "./FutureSkillsEnterpriseBudget";
import FutureSkillsEnterpriseCommunity, { EnterpriseCommunityReview } from "./FutureSkillsEnterpriseCommunity";
import { isEnterpriseQuest, parseEnterprise } from "./futureSkillsEnterpriseData";
import FutureSkillsDiscoveryWater, { DiscoveryWaterReview } from "./FutureSkillsDiscoveryWater";
import FutureSkillsDiscoveryActivities, { DiscoveryActivityReview } from "./FutureSkillsDiscoveryActivities";
import { isDiscoveryQuest, parseDiscovery } from "./futureSkillsDiscoveryData";
import FutureSkillsAiCity, { AiCityReview } from "./FutureSkillsAiCity";
import { isAiCityProject, parseAiCityProject } from "./futureSkillsAiCityData";
import FutureSkillsTeamwork, { TeamworkReview } from "./FutureSkillsTeamwork";
import { isTeamworkQuest, parseTeamwork } from "./futureSkillsTeamworkData";
import { describePhoneDesign } from "./FutureSkillsPhoneDesigner";
import { PassportAdventure, WorldIcon, WORLDS, questState, deriveAchievements, scoreLabel, interestBand } from "./FutureSkillsAdventure";
import FutureSkillsQuestMap, { MAP_WORLDS, WorldScene, matchingWork, questAction } from "./FutureSkillsQuestMap";
import FutureSkillsWorldAdventure from "./FutureSkillsWorldAdventure";

const BASE = "/api/future-skills";
const TRACK_LABELS = {
  tech_ai: "Technology & AI", creativity: "Creativity", communication: "Communication",
  enterprise: "Enterprise", analysis: "Analysis", collaboration: "Collaboration",
};

function evidenceTitle(item, work) {
  if (item.submission_id && item.challenge_id) {
    for (const entry of Object.values(work || {})) {
      const attempt = entry?.attempts?.find((candidate) => candidate.id === item.submission_id);
      if (!attempt || (attempt.challenge?.id && attempt.challenge.id !== item.challenge_id)) continue;
      if (attempt.challenge?.id === item.challenge_id && typeof attempt.challenge.title === "string" && attempt.challenge.title.trim()) return attempt.challenge.title;
      if (entry.challenge?.id === item.challenge_id && typeof entry.challenge.title === "string" && entry.challenge.title.trim()) return entry.challenge.title;
    }
  }
  return item.challenge_id ? `Challenge ${item.challenge_id}` : "Challenge title unavailable";
}

function questAchievementHint(quest, entry) {
  let id;
  let hint;
  if (quest.assessment_method === "OBJECTIVE" && quest.id === "T01") {
    id = "fact-checker"; hint = "Complete this quest to earn AI Fact-Checker.";
  } else if (quest.assessment_method === "OBJECTIVE" && quest.id === "P01") {
    id = "detective"; hint = "Complete this quest to earn Problem Detective.";
  } else if (quest.track === "creativity" && quest.assessment_method === "OBJECTIVE") {
    id = "creative"; hint = "Complete this quest to earn Creative Explorer.";
  } else if (quest.track === "creativity" && quest.assessment_method === "HUMAN_REVIEWED_PROJECT") {
    id = "creative"; hint = "A reviewed project can earn Creative Explorer.";
  } else return null;
  const badge = entry && deriveAchievements({ current: entry }).find((item) => item.id === id && item.earned);
  return badge ? `Achievement earned: ${badge.title}` : hint;
}

function isStudyPlanner(challenge) {
  return challenge?.id === "T02" && challenge.version === 1 && challenge.track === "tech_ai" &&
    challenge.title === "Design My Study Planner App" &&
    challenge.scenario === "Students forget assignments. Imagine an easy-to-use digital planner that protects privacy." &&
    challenge.deliverable === "Three annotated app screen sketches and one user story";
}

function isSchoolBag(challenge) {
  return challenge?.id === "C01" && challenge.version === 1 && challenge.track === "creativity" &&
    challenge.title === "Redesign the School Bag" &&
    challenge.scenario === "Students need a comfortable bag for books, water and lunch." &&
    challenge.deliverable === "Three concepts, one labelled sketch and one revision";
}

function isLearningGame(challenge) {
  return challenge?.id === "C02" && challenge.version === 1 && challenge.track === "creativity" &&
    challenge.title === "Invent a Learning Game" &&
    challenge.scenario === "Create a simple game that teaches a school concept without expensive equipment." &&
    challenge.deliverable === "Rules, game elements and a short play-test report";
}

function isClassroom(challenge) {
  return challenge?.id === "C03" && challenge.version === 1 && challenge.track === "creativity" &&
    challenge.title === "Design an Inclusive Classroom" &&
    challenge.scenario === "Imagine how classroom furniture and signs can work better for students with different needs." &&
    challenge.deliverable === "Annotated layout and a short rationale";
}

function isWaterLab(challenge) {
  return challenge?.id === "C04" && challenge.version === 1 && challenge.track === "creativity" &&
    challenge.title === "Three Ways to Save Water" &&
    challenge.scenario === "Your school wants ideas to reduce water waste." &&
    challenge.deliverable === "Three ideas, chosen prototype and revision note";
}

const PLANNER_LABELS = {
  need: "Learner's need", features: "Useful features", screen1: "Screen 1 annotations",
  screen2: "Screen 2 annotations", screen3: "Screen 3 annotations",
  story: "User story", privacy: "Privacy review",
};

function workStatus(work) {
  if (!work) return "Not started";
  if (work.draft) return "In progress";
  const latest = work.attempts?.at(-1);
  if (latest?.status === "completed") return "Completed";
  if (latest?.status === "reviewed") return "Reviewed";
  if (latest?.status === "submitted") return "Submitted";
  return "In progress";
}

export default function FutureSkillsJourney({ studentId, onBack, categories = [], initialChallenge = null, initialVersion = null, initialDestination = null, readOnly = false, path = null }) {
  const [view, setView] = useState("menu");
  const [catalog, setCatalog] = useState([]);
  const [catalogWork, setCatalogWork] = useState(null);
  const [workspace, setWorkspace] = useState(null);
  const [selectedAttemptId, setSelectedAttemptId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [passport, setPassport] = useState(null);
  const [artifact, setArtifact] = useState("");
  const [savedArtifact, setSavedArtifact] = useState("");
  const [saveMessage, setSaveMessage] = useState("");
  const [projectReview, setProjectReview] = useState(false);
  const [revision, setRevision] = useState(0);
  const [pending, setPending] = useState(null);
  const [retryReady, setRetryReady] = useState(false);
  const [resolutionReady, setResolutionReady] = useState(false);
  const inFlight = useRef(false);
  const [track, setTrack] = useState("");
  const [difficulty, setDifficulty] = useState("");
  const [search, setSearch] = useState("");
  const [browsing, setBrowsing] = useState(false);
  const [worldAdventure, setWorldAdventure] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [loading, setLoading] = useState(false);

  const identityHeaders = useMemo(() => studentId ? { "X-Future-Skills-Student": studentId } : {}, [studentId]);

  async function run(action) {
    setLoading(true);
    setError("");
    try { await action(); }
    catch (err) {
      if (err.status === 409) setConflict(true);
      setError(err.message || "Unable to load. Please retry.");
    }
    finally { setLoading(false); }
  }

  useEffect(() => {
    if (view !== "workspace" || (!pending && !loading && artifact === savedArtifact)) return undefined;
    function beforeNavigation(event) {
      if (!window.confirm("Your work is unsaved or a request may still be processing. Leave anyway?")) {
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
  }, [view, pending, loading, artifact, savedArtifact]);

  function canLeave() {
    if (pending) return window.confirm("A submission may still be processing. Leave without retrying?");
    if (view === "workspace" && artifact !== savedArtifact) {
      return window.confirm("You have unsaved work. Leave without saving?");
    }
    return true;
  }

  function openCatalog(world = null) {
    if (!canLeave()) return;
    setBrowsing(typeof world === "string");
    setWorldAdventure(typeof world === "string");
    setTrack(typeof world === "string" ? world : "");
    setDifficulty("");
    setSearch("");
    run(async () => {
      const response = await authFetch(`${BASE}/challenges`);
      setCatalog(response.challenges);
      setCatalogWork(null);
      if (!readOnly) {
        try {
          const result = await authFetch(`${BASE}/passport`);
          if (result.work && typeof result.work === "object" && !Array.isArray(result.work)) setCatalogWork(result.work);
        } catch {
          // The catalog remains available when progress cannot be loaded.
        }
      }
      setView("catalog");
    });
  }

  function openWorkspace(id, version = null, attemptId = null) {
    if (!canLeave()) return;
    run(async () => {
      if (readOnly) {
        const suffix = version == null ? "" : `?version=${encodeURIComponent(version)}`;
        setDetail(await authFetch(`${BASE}/challenges/${encodeURIComponent(id)}${suffix}`));
        setView("detail");
        return;
      }
      const suffix = version == null ? "" : `?version=${encodeURIComponent(version)}`;
      const response = await authFetch(`${BASE}/submissions/${encodeURIComponent(id)}${suffix}`, { headers: identityHeaders });
      if (attemptId && !response.attempts?.some((attempt) => attempt.id === attemptId)) {
        throw new Error("The selected historical attempt is unavailable.");
      }
      setWorkspace(response);
      setProjectReview(false);
      setSelectedAttemptId(attemptId);
      setArtifact(response.draft?.artifact || "");
      setSavedArtifact(response.draft?.artifact || "");
      setSaveMessage("");
      setRevision(response.draft?.revision ?? response.revision ?? 0);
      try {
        setPending(studentId ? readPending(studentId) : null);
      } catch {
        setError("Submission recovery storage is unavailable. You can inspect history, but cannot submit.");
      }
      setRetryReady(false);
      setConflict(false);
      setView(attemptId || (!response.draft && response.attempts.length) ? "feedback" : "workspace");
    });
  }

  useEffect(() => {
    if (!initialChallenge) return;
    let active = true;
    setLoading(true);
    const suffix = initialVersion != null ? `?version=${encodeURIComponent(initialVersion)}` : "";
    authFetch(`${BASE}/${readOnly ? "challenges" : "submissions"}/${encodeURIComponent(initialChallenge)}${suffix}`, readOnly ? undefined : { headers: identityHeaders })
      .then((response) => {
        if (!active) return;
        if (readOnly) {
          setDetail(response);
          setView("detail");
          return;
        }
        setWorkspace(response);
        setProjectReview(false);
        setSelectedAttemptId(null);
        setArtifact(response.draft?.artifact || "");
        setSavedArtifact(response.draft?.artifact || "");
        setSaveMessage("");
        setRevision(response.draft?.revision ?? response.revision ?? 0);
        try {
          setPending(studentId ? readPending(studentId) : null);
        } catch {
          setError("Submission recovery storage is unavailable. You can inspect history, but cannot submit.");
        }
        setRetryReady(false);
        setView(!response.draft && response.attempts.length ? "feedback" : "workspace");
      })
      .catch((err) => { if (active) setError(err.message || "Unable to load challenge."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [initialChallenge, initialVersion, readOnly, studentId, identityHeaders]);

  useEffect(() => {
    if (initialChallenge || !["catalog", "passport"].includes(initialDestination) || (readOnly && initialDestination === "passport")) return undefined;
    let active = true;
    setLoading(true);
    authFetch(`${BASE}/${initialDestination === "catalog" ? "challenges" : "passport"}`)
      .then((response) => {
        if (!active) return;
        if (initialDestination === "catalog") setCatalog(response.challenges);
        else {
          setPassport(response);
          authFetch(`${BASE}/challenges`).then((available) => {
            if (active) setCatalog(available.challenges);
          }).catch(() => { if (active) setCatalog([]); });
        }
        setView(initialDestination);
        if (initialDestination === "catalog" && !readOnly) {
          authFetch(`${BASE}/passport`).then((result) => {
            if (active && result.work && typeof result.work === "object" && !Array.isArray(result.work)) setCatalogWork(result.work);
          }).catch(() => { if (active) setCatalogWork(null); });
        }
      })
      .catch((err) => { if (active) setError(err.message || "Unable to load. Please retry."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [initialChallenge, initialDestination, readOnly]);

  function openPassport() {
    if (!canLeave()) return;
    run(async () => {
      const response = await authFetch(`${BASE}/passport`);
      setPassport(response);
      setView("passport");
      try {
        const available = await authFetch(`${BASE}/challenges`);
        setCatalog(available.challenges);
      } catch {
        setCatalog([]);
      }
    });
  }

  function exploreWorld(world) {
    openCatalog(world);
  }

  function reloadConflictedWorkspace() {
    run(async () => {
      const response = await authFetch(`${BASE}/submissions/${encodeURIComponent(workspace.challenge.id)}?version=${encodeURIComponent(workspace.challenge.version)}`, { headers: identityHeaders });
      setWorkspace(response);
      setSelectedAttemptId(null);
      setSavedArtifact(response.draft?.artifact || "");
      setRevision(response.draft?.revision ?? response.revision ?? 0);
      setPending(null);
      setConflict(false);
    });
  }

  function updateEnterpriseArtifact(value) {
    if (value.length > 20000) {
      setSaveMessage("This change would exceed the 20,000-character draft limit. Shorten your work before adding more.");
      return;
    }
    setArtifact(value);
    setSaveMessage("");
  }

  function save() {
    setSaveMessage("");
    run(async () => {
      const response = await authFetch(`${BASE}/submissions/${encodeURIComponent(workspace.challenge.id)}`, {
        method: "PUT", headers: identityHeaders, body: JSON.stringify({ artifact, expected_revision: revision, version: workspace.challenge.version }),
      });
      setRevision(response.revision);
      setSavedArtifact(artifact);
      setWorkspace((current) => ({ ...current, draft: { ...current.draft, artifact, revision: response.revision } }));
      setSaveMessage("Draft saved successfully.");
    });
  }

  async function reconcile(operation) {
    setResolutionReady(false);
    setRetryReady(false);
    const response = await authFetch(`${BASE}/submissions/${encodeURIComponent(operation.challenge)}?version=${encodeURIComponent(operation.version)}`, { headers: identityHeaders });
    const match = response.attempts.find((item) =>
      item.request_id === operation.request_id && item.draft_revision === operation.expected_revision);
    const changedWorkspace = workspace?.challenge?.id !== response.challenge?.id ||
      workspace?.challenge?.version !== response.challenge?.version;
    setWorkspace(response);
    setRevision(response.draft?.revision ?? response.revision ?? 0);
    if (changedWorkspace) {
      setArtifact(response.draft?.artifact || "");
      setSavedArtifact(response.draft?.artifact || "");
      setSelectedAttemptId(null);
    }
    if (match) {
      setArtifact(response.draft?.artifact || "");
      setSavedArtifact(response.draft?.artifact || "");
      setSaveMessage("");
      clearPending(studentId);
      setPending(null);
      setRetryReady(false);
      setSelectedAttemptId(match.id);
      setView("feedback");
      return;
    }
    setRetryReady(response.draft?.revision === operation.expected_revision);
    if (response.draft?.revision !== operation.expected_revision) {
      setResolutionReady(true);
      setConflict(true);
      throw new Error("The workspace changed. Review its submission history before resolving this conflict.");
    }
  }

  function checkSubmission() {
    if (!pending || inFlight.current) return;
    inFlight.current = true;
    run(async () => {
      try { await reconcile(pending); }
      finally { inFlight.current = false; }
    });
  }

  function submit() {
    if (inFlight.current) return;
    inFlight.current = true;
    run(async () => {
      try {
        const stored = readPending(studentId);
        if (!pending && stored) {
          setPending(stored);
          throw new Error("A previous submission needs a status check.");
        }
        const operation = pending || {
          challenge: workspace.challenge.id, version: workspace.challenge.version,
          expected_revision: revision, request_id: crypto.randomUUID(),
        };
        if (!pending) {
          if (!Number.isInteger(operation.version) || operation.version < 1) throw new Error("Challenge version unavailable.");
          savePending(studentId, operation);
          setPending(operation);
        }
        setRetryReady(false);
        try {
          await authFetch(`${BASE}/submissions/${encodeURIComponent(operation.challenge)}/submit`, {
            method: "POST", headers: identityHeaders,
            body: JSON.stringify({ expected_revision: operation.expected_revision, request_id: operation.request_id, version: operation.version }),
          });
        } catch (err) {
          if (err.status === 422 && workspace.challenge.assessment_method === "OBJECTIVE") {
            clearPending(studentId);
            setPending(null);
          }
          throw err;
        }
        await reconcile(operation);
      } finally {
        inFlight.current = false;
      }
    });
  }

  const plannerReview = isStudyPlanner(workspace?.challenge) ? parsePlanner(savedArtifact) : null;
  const bagReview = isSchoolBag(workspace?.challenge) ? parseSchoolBag(savedArtifact) : null;
  const gameReview = isLearningGame(workspace?.challenge) ? parseLearningGame(savedArtifact) : null;
  const classroomReview = isClassroom(workspace?.challenge) ? parseClassroom(savedArtifact) : null;
  const waterReview = isWaterLab(workspace?.challenge) ? parseWaterLab(savedArtifact) : null;
  const isExplainSimply = isCommunicationQuest(workspace?.challenge) && workspace.challenge.id === "M01";
  const explainReview = isExplainSimply ? parseCommunication(savedArtifact, "M01") : null;
  const isListeningBoard = isCommunicationQuest(workspace?.challenge) && workspace.challenge.id === "M02";
  const listeningReview = isListeningBoard ? parseCommunication(savedArtifact, "M02") : null;
  const isCommunicationStages = isCommunicationQuest(workspace?.challenge) && ["M03", "M04"].includes(workspace.challenge.id);
  const stagesReview = isCommunicationStages ? parseCommunication(savedArtifact, workspace.challenge.id) : null;
  const isEnterpriseTimeline = isEnterpriseQuest(workspace?.challenge) && workspace.challenge.id === "E01";
  const isEnterprisePricing = isEnterpriseQuest(workspace?.challenge) && workspace.challenge.id === "E02";
  const isEnterpriseBudget = isEnterpriseQuest(workspace?.challenge) && workspace.challenge.id === "E03";
  const isEnterpriseCommunity = isEnterpriseQuest(workspace?.challenge) && workspace.challenge.id === "E04";
  const enterpriseReview = isEnterpriseTimeline || isEnterprisePricing || isEnterpriseBudget || isEnterpriseCommunity ? parseEnterprise(savedArtifact, workspace.challenge.id) : null;
  const isDiscoveryWater = isDiscoveryQuest(workspace?.challenge) && workspace.challenge.id === "P01";
  const discoveryWaterReview = isDiscoveryWater ? parseDiscovery(savedArtifact, "P01") : null;
  const isDiscoveryActivity = isDiscoveryQuest(workspace?.challenge) && ["P02", "P03", "P04"].includes(workspace.challenge.id);
  const discoveryActivityReview = isDiscoveryActivity ? parseDiscovery(savedArtifact, workspace.challenge.id) : null;
  const isAiProject = isAiCityProject(workspace?.challenge);
  const aiReview = isAiProject ? parseAiCityProject(savedArtifact, workspace.challenge.id) : null;
  const isTeamwork = isTeamworkQuest(workspace?.challenge);
  const teamworkReview = isTeamwork ? parseTeamwork(savedArtifact, workspace.challenge.id) : null;
  const WorkspaceGuide = isStudyPlanner(workspace?.challenge) || isSchoolBag(workspace?.challenge) || isLearningGame(workspace?.challenge) || isClassroom(workspace?.challenge) || isWaterLab(workspace?.challenge) || isExplainSimply || isListeningBoard || isCommunicationStages || isEnterpriseTimeline || isEnterprisePricing || isEnterpriseBudget || isEnterpriseCommunity ? "details" : "div";
  const latest = selectedAttemptId
    ? workspace?.attempts?.find((attempt) => attempt.id === selectedAttemptId)
    : workspace?.attempts?.at(-1);
  return <section className={`fs-card${view === "catalog" && browsing && worldAdventure ? " fs-world-journey" : ""}`}>
    <nav className="fs-actions fs-journey-nav" aria-label="Future Skills destinations">
      <button aria-pressed="false" onClick={() => { if (canLeave()) onBack(); }}>My Compass</button>
      <button aria-pressed={["menu", "catalog", "workspace", "detail", "feedback"].includes(view)} onClick={() => openCatalog()}>Skill Quests</button>
      {!readOnly && <button aria-pressed={view === "passport"} onClick={openPassport}>My Passport</button>}
    </nav>
    {loading && <p role="status">Loading…</p>}
    {pending && <div role="status">
      <p>Your submission may have been received. We're checking its status. Please don't submit it again yet.</p>
      <button disabled={loading} onClick={checkSubmission}>Check submission status</button>
      {retryReady && <button disabled={loading} onClick={submit}>Retry original submission</button>}
    </div>}
    {error && <div role="alert">
      <p>{error} Your current text remains here. Try the action again.</p>
      {initialChallenge && view === "menu" && <button disabled={loading} onClick={() => openWorkspace(initialChallenge, initialVersion)}>Retry challenge</button>}
      {conflict && !pending && view === "workspace" && <button disabled={loading} onClick={reloadConflictedWorkspace}>Reload latest workspace</button>}
      {resolutionReady && pending && view === "workspace" && <button disabled={loading} onClick={() => {
        if (!window.confirm("Resolve this conflict using the latest submission history?")) return;
        clearPending(studentId);
        setPending(null);
        setConflict(false);
        setResolutionReady(false);
      }}>Resolve submission conflict</button>}
    </div>}
    {view === "menu" && <p>{readOnly ? "Explore published challenges for your grade." : "Choose a challenge or view your private Skills Passport."}</p>}
    {view === "catalog" && !browsing && <FutureSkillsQuestMap catalog={catalog} work={catalogWork} path={path} readOnly={readOnly}
      onWorld={(world) => { setTrack(world); setDifficulty(""); setSearch(""); setWorldAdventure(true); setBrowsing(true); }}
      onBrowse={() => { setTrack(""); setDifficulty(""); setSearch(""); setWorldAdventure(false); setBrowsing(true); }}
      onQuest={(quest) => openWorkspace(quest.id, quest.version)} />}
    {view === "catalog" && browsing && worldAdventure && MAP_WORLDS.some((world) => world.key === track) && <FutureSkillsWorldAdventure
      key={track} world={MAP_WORLDS.find((world) => world.key === track)}
      quests={catalog.filter((quest) => quest.track === track)} work={catalogWork} readOnly={readOnly} loading={loading}
      achievementHint={questAchievementHint} onBack={() => { setBrowsing(false); setWorldAdventure(false); }}
      onQuest={(quest) => openWorkspace(quest.id, quest.version)} />}
    {view === "catalog" && browsing && !worldAdventure && <>
      <button type="button" className="fs-secondary fs-map-back" onClick={() => setBrowsing(false)}>← Adventure Map</button>
      <div className={`fs-world-header fs-scene-${track || "tech_ai"}`}><div><p className="fs-eyebrow">QUEST BROWSER</p><h3>{MAP_WORLDS.find((world) => world.key === track)?.title || "All skill quests"}</h3><p>{MAP_WORLDS.find((world) => world.key === track)?.description || "Find an adventure in any world."}</p>
        {track && <p>{catalogWork ? `${catalog.filter((item) => item.track === track && matchingWork(catalogWork, item)?.attempts?.some((attempt) => ["completed", "reviewed"].includes(attempt.status))).length} of ${catalog.filter((item) => item.track === track).length} quests completed` : "Progress unavailable"}</p>}</div><WorldScene world={track || "tech_ai"} /></div>
      <div className="fs-filters">
        <label>Search quests <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a quest" /></label>
        <label>Filter by track <select value={track} onChange={(event) => setTrack(event.target.value)}>
          <option value="">All tracks</option>
          {WORLDS.map((world) => <option key={world.key} value={world.key}>{world.name}</option>)}
        </select></label>
        <label>Filter by difficulty <select value={difficulty} onChange={(event) => setDifficulty(event.target.value)}>
          <option value="">All difficulties</option>
          {[...new Set(catalog.map((item) => item.level))].map((value) => <option key={value} value={value}>{value}</option>)}
        </select></label>
      </div>
      {!catalog.length && <p>No published challenges are available yet.</p>}
      <div className="fs-quest-grid">
        {catalog.filter((item) => (!track || item.track === track) && (!difficulty || item.level === difficulty) && `${item.title} ${item.scenario}`.toLowerCase().includes(search.trim().toLowerCase()))
          .sort((a, b) => Number((path?.challenge_versions || []).some((q) => q.id === b.id && q.version === b.version)) - Number((path?.challenge_versions || []).some((q) => q.id === a.id && q.version === a.version)))
          .map((item) => {
            const entry = matchingWork(catalogWork, item);
            const recommended = (path?.challenge_versions || []).some((q) => q.id === item.id && q.version === item.version);
            const status = catalogWork ? questState(entry) : "Progress unavailable";
            const lastAttempt = entry?.attempts?.at(-1);
            const action = questAction(entry, !!catalogWork, readOnly);
            return <article className={`fs-quest-card fs-world-${item.track}`} key={`${item.id}:${item.version}`}>
              <div className="fs-quest-art"><WorldIcon world={item.track} size={42} /><span aria-hidden="true">✦ · ✧</span></div>
              <div className="fs-quest-body"><p className="fs-eyebrow">{recommended ? "RECOMMENDED QUEST" : "SKILL QUEST"} · {TRACK_LABELS[item.track] || item.track}</p>
                <h4>{item.title}</h4><p>{item.scenario}</p><p className="fs-quest-meta">{item.level} · {item.estimated_minutes} min</p><p className="fs-state">{status}</p>
                {questAchievementHint(item, entry) && <p>{questAchievementHint(item, entry)}</p>}
                {lastAttempt?.feedback?.type === "objective" && <p>Quest result: {scoreLabel(lastAttempt.feedback.score, lastAttempt.feedback.max_score)}</p>}
                <button disabled={loading} onClick={() => openWorkspace(item.id, item.version)}>{action}</button>
              </div>
            </article>;
          })}
      </div>
      {catalog.length > 0 && !catalog.some((item) => (!track || item.track === track) && (!difficulty || item.level === difficulty) && `${item.title} ${item.scenario}`.toLowerCase().includes(search.trim().toLowerCase())) && <p>No challenges match these filters.</p>}
    </>}
    {worldAdventure && ["workspace", "detail", "feedback"].includes(view) && <button type="button" className="fs-secondary fs-map-back" onClick={() => openCatalog(track)}>← Back to world</button>}
    {view === "detail" && detail && <>
      <h3>{detail.title}</h3>
      <p>{detail.scenario}</p>
      <p><strong>Deliverable:</strong> {detail.deliverable}</p>
      <h4>Steps</h4><ol>{detail.student_steps.map((step) => <li key={step}>{step}</li>)}</ol>
      <h4>Success criteria</h4><ul>{detail.success_criteria.map((item) => <li key={item}>{item}</li>)}</ul>
      <p>Challenge submissions are not available in this preview.</p>
    </>}
    {view === "workspace" && workspace && <>
      <FutureSkillsQuestBriefing challenge={workspace.challenge} status={workspace.challenge.assessment_method === "OBJECTIVE" ? "In progress" : workStatus(workspace)} />
      {workspace.challenge.assessment_method === "OBJECTIVE" ? <FutureSkillsObjective
        key={`${workspace.challenge.id}:${workspace.challenge.version}`}
        questions={workspace.questions || []} artifact={artifact}
        onChange={(value) => { setArtifact(value); setSaveMessage(""); }}
        disabled={loading || !!pending || conflict}
        onSave={save} onSubmit={submit}
        saveDisabled={loading || !!pending || conflict || !artifact.trim()}
        submitDisabled={loading || !!pending || conflict || !revision || !artifact.trim() || artifact !== savedArtifact}
        submitReason={pending ? "Check the pending submission status before submitting." :
          conflict ? "Resolve the workspace conflict before submitting." :
          loading ? "Please wait for the current request to finish." :
          !revision || !artifact.trim() || artifact !== savedArtifact ? "Save your latest changes before submitting." : ""}
        saveStatus={artifact !== savedArtifact ? "Changes not yet saved." : saveMessage || (savedArtifact ? "Draft saved." : "Select an answer to save a draft.")} /> : <>
      {!projectReview && <><WorkspaceGuide className="fs-workspace-guide">
        {(isStudyPlanner(workspace.challenge) || isSchoolBag(workspace.challenge) || isLearningGame(workspace.challenge) || isClassroom(workspace.challenge) || isWaterLab(workspace.challenge) || isExplainSimply || isListeningBoard || isCommunicationStages || isEnterpriseTimeline || isEnterprisePricing || isEnterpriseBudget || isEnterpriseCommunity) && <summary>Mission Guide: steps, success criteria and rubric</summary>}
        <section><h4>Steps</h4><ol>{workspace.challenge.student_steps.map((step) => <li key={step}>{step}</li>)}</ol></section>
        <section><h4>Success criteria</h4><ul>{workspace.challenge.success_criteria.map((item) => <li key={item}>{item}</li>)}</ul>
          <h4>Rubric</h4><ul>{workspace.rubric.criteria.map((item) => <li key={item.label}>{item.label}: {item.weight}%</li>)}</ul></section>
      </WorkspaceGuide>
      {isStudyPlanner(workspace.challenge)
        ? <FutureSkillsStudyPlanner key={`${workspace.challenge.id}:${workspace.challenge.version}`} artifact={artifact} disabled={loading || !!pending || conflict} onChange={setArtifact} />
        : isSchoolBag(workspace.challenge)
          ? <FutureSkillsSchoolBag key={`${workspace.challenge.id}:${workspace.challenge.version}`} challenge={workspace.challenge} artifact={artifact} disabled={loading || !!pending || conflict} onChange={setArtifact} />
        : isLearningGame(workspace.challenge)
          ? <FutureSkillsLearningGame key={`${workspace.challenge.id}:${workspace.challenge.version}`} challenge={workspace.challenge} artifact={artifact} disabled={loading || !!pending || conflict} onChange={setArtifact} />
        : isClassroom(workspace.challenge)
          ? <FutureSkillsClassroom key={`${workspace.challenge.id}:${workspace.challenge.version}`} challenge={workspace.challenge} artifact={artifact} disabled={loading || !!pending || conflict} onChange={setArtifact} />
        : isWaterLab(workspace.challenge)
          ? <FutureSkillsWaterLab key={`${workspace.challenge.id}:${workspace.challenge.version}`} challenge={workspace.challenge} artifact={artifact} disabled={loading || !!pending || conflict} onChange={setArtifact} />
        : isExplainSimply
          ? <FutureSkillsExplainSimply key={`${workspace.challenge.id}:${workspace.challenge.version}`} artifact={artifact} disabled={loading || !!pending || conflict} onChange={setArtifact} />
        : isListeningBoard
          ? <FutureSkillsListeningBoard key={`${workspace.challenge.id}:${workspace.challenge.version}`} artifact={artifact} disabled={loading || !!pending || conflict} onChange={setArtifact} />
        : isCommunicationStages
          ? <FutureSkillsCommunicationStages key={`${workspace.challenge.id}:${workspace.challenge.version}`} quest={workspace.challenge.id} artifact={artifact} disabled={loading || !!pending || conflict} onChange={setArtifact} />
        : isEnterpriseTimeline
          ? <FutureSkillsEnterpriseTimeline key={`${workspace.challenge.id}:${workspace.challenge.version}`} artifact={artifact} disabled={loading || !!pending || conflict} onChange={updateEnterpriseArtifact} />
        : isEnterprisePricing
          ? <FutureSkillsEnterprisePricing key={`${workspace.challenge.id}:${workspace.challenge.version}`} artifact={artifact} disabled={loading || !!pending || conflict} onChange={updateEnterpriseArtifact} />
        : isEnterpriseBudget
          ? <FutureSkillsEnterpriseBudget key={`${workspace.challenge.id}:${workspace.challenge.version}`} artifact={artifact} disabled={loading || !!pending || conflict} onChange={updateEnterpriseArtifact} />
        : isEnterpriseCommunity
          ? <FutureSkillsEnterpriseCommunity key={`${workspace.challenge.id}:${workspace.challenge.version}`} artifact={artifact} disabled={loading || !!pending || conflict} onChange={updateEnterpriseArtifact} />
        : isDiscoveryWater
          ? <FutureSkillsDiscoveryWater key={`${workspace.challenge.id}:${workspace.challenge.version}`} artifact={artifact} disabled={loading || !!pending || conflict} onChange={updateEnterpriseArtifact} />
        : isDiscoveryActivity
          ? <FutureSkillsDiscoveryActivities key={`${workspace.challenge.id}:${workspace.challenge.version}`} quest={workspace.challenge.id} artifact={artifact} disabled={loading || !!pending || conflict} onChange={updateEnterpriseArtifact} />
        : isAiProject
          ? <FutureSkillsAiCity key={`${workspace.challenge.id}:${workspace.challenge.version}`} quest={workspace.challenge.id} artifact={artifact} disabled={loading || !!pending || conflict} onChange={setArtifact} />
        : isTeamwork
          ? <FutureSkillsTeamwork key={`${workspace.challenge.id}:${workspace.challenge.version}`} quest={workspace.challenge.id} artifact={artifact} disabled={loading || !!pending || conflict} onChange={setArtifact} />
        : <>
          <p>Describe sketches or recordings in writing. Please do not include personal information.</p>
          <label htmlFor="fs-artifact">Your written work</label>
          <textarea id="fs-artifact" rows="8" maxLength={20000} value={artifact} disabled={loading || !!pending} onChange={(event) => setArtifact(event.target.value)} />
        </>}</>}
      {projectReview && <section className="fs-workspace-guide" aria-labelledby="fs-project-review-title">
        <div>
          <h4 id="fs-project-review-title">Review your saved work</h4>
          <p><strong>Deliverable:</strong> {workspace.challenge.deliverable}</p>
          {teamworkReview ? <TeamworkReview value={teamworkReview} /> : aiReview ? <AiCityReview value={aiReview} /> : discoveryWaterReview ? <DiscoveryWaterReview value={discoveryWaterReview} /> : discoveryActivityReview ? <DiscoveryActivityReview value={discoveryActivityReview} /> : enterpriseReview ? (isEnterpriseTimeline ? <EnterpriseTimelineReview value={enterpriseReview} /> : isEnterprisePricing ? <EnterprisePricingReview value={enterpriseReview} /> : isEnterpriseBudget ? <EnterpriseBudgetReview value={enterpriseReview} /> : <EnterpriseCommunityReview value={enterpriseReview} />) : stagesReview ? <CommunicationStagesReview value={stagesReview} /> : listeningReview ? <ListeningBoardReview value={listeningReview} /> : explainReview ? <ExplainSimplyReview value={explainReview} /> : waterReview ? <WaterLabReview value={waterReview} /> : classroomReview ? <ClassroomReview value={classroomReview} /> : gameReview ? <LearningGameReview value={gameReview} /> : bagReview ? <SchoolBagReview value={bagReview} /> : plannerReview ? <div className="fs-planner-review">
            <div className="fs-planner-review-context"><p><strong>{PLANNER_LABELS.need}:</strong> {plannerReview.need || "Not yet added"}</p><p><strong>{PLANNER_LABELS.features}:</strong> {plannerReview.features || "Not yet added"}</p></div>
            <h5>Three app-screen concepts</h5>
            <p>Each description can include the screen's purpose and annotations.</p>
            <div className="fs-planner-review-screens">{["screen1", "screen2", "screen3"].map((key, index) =>
              <article className="fs-planner-review-phone" key={key}><span className="fs-planner-review-speaker" aria-hidden="true" /><h5>Screen {index + 1}</h5><strong>Purpose and annotations</strong><p>{describePhoneDesign(plannerReview[key]) || "Not yet added"}</p></article>)}</div>
            <div className="fs-planner-review-story"><h5>User story</h5><p>{plannerReview.story || "Not yet added"}</p><h5>Privacy review</h5><p>{plannerReview.privacy || "Not yet added"}</p></div>
          </div>
            : <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{savedArtifact}</p>}
        </div>
        <div><h4>Success criteria</h4><ul>{workspace.challenge.success_criteria.map((item) => <li key={item}>{item}</li>)}</ul>
          <h4>Human-review rubric</h4><ul>{workspace.rubric.criteria.map((item) => <li key={item.label}>{item.label}: {item.weight}%</li>)}</ul></div>
      </section>}
      </>}
      {workspace.challenge.assessment_method !== "OBJECTIVE" && <>
        {artifact !== savedArtifact && <p role="status">Changes not yet saved.</p>}
        {saveMessage && <p role="status">{saveMessage}</p>}
        <div className="fs-actions fs-workspace-actions">
          {projectReview ? <>
            <button type="button" className="fs-secondary" onClick={() => setProjectReview(false)}>Back to editing</button>
            <button disabled={loading || !!pending || conflict || !revision || !artifact.trim() || artifact !== savedArtifact} onClick={submit}>Submit saved draft</button>
          </> : <>
            <button disabled={loading || !!pending || conflict} onClick={save}>Save draft</button>
            <button disabled={loading || !!pending || conflict || !revision || !artifact.trim() || artifact !== savedArtifact} onClick={() => setProjectReview(true)}>Review saved draft</button>
          </>}
        </div>
      </>}
      {workspace.attempts.length > 0 && <details>
        <summary>Submission history</summary>
        {workspace.attempts.map((attempt) => <button key={attempt.id}
          onClick={() => { if (canLeave()) { setSelectedAttemptId(attempt.id); setView("feedback"); } }}>
          View attempt {attempt.attempt} · {attempt.status}
        </button>)}
      </details>}
      {latest && <button onClick={() => { if (canLeave()) { setSelectedAttemptId(null); setView("feedback"); } }}>View feedback</button>}
    </>}
    {view === "feedback" && latest && <>
      {latest.feedback.type === "objective" ? <div className="fs-result-hero">
        <div className="fs-result-emblem" aria-hidden="true">✦</div>
        <div className="fs-result-copy"><p className="fs-eyebrow">QUEST COMPLETE</p><h3>Adventure complete!</h3><p>You explored {workspace.challenge.title}. Every attempt is a chance to learn.</p>
        <p className="fs-result-score"><span>Your score</span><strong>{scoreLabel(latest.feedback.score, latest.feedback.max_score)}</strong></p>
        {deriveAchievements({ current: { challenge: workspace.challenge, attempts: [latest] } }).filter((badge) => badge.earned).map((badge) => <p className="fs-result-earned" key={badge.id}>✦ Achievement earned: {badge.title}</p>)}
        {latest.feedback.question_results?.[0]?.explanation && <p><strong>Takeaway:</strong> {latest.feedback.question_results[0].explanation}</p>}
        <div className="fs-actions"><button onClick={openCatalog}>Explore next quest</button><button className="fs-secondary" onClick={openPassport}>View My Passport</button></div></div>
      </div> : <><h3>Feedback and improve</h3><p>{latest.feedback.type === "human_review" ? "Human-reviewed challenge feedback." : "Pending human review. This is not a certified assessment."}</p></>}
      {latest.feedback.type === "objective" && <details><summary>View detailed feedback</summary><ol>{latest.feedback.question_results.map((item) => <li key={item.question_id}>
        {item.correct ? "Correct" : "Keep exploring"} · {scoreLabel(item.score, item.max_score)}<p>{item.explanation}</p>
      </li>)}</ol></details>}
      <ul>{latest.feedback.criteria.map((item) => <li key={item.label}>
        {item.label}: {item.status === "Assessed" ? scoreLabel(item.score, item.weight) : "Not Assessed"}
        {item.evidence && <p>Evidence: {item.evidence}</p>}
      </li>)}</ul>
      {latest.feedback.feedback && <p>{latest.feedback.feedback}</p>}
      {workspace.challenge.assessment_method !== "OBJECTIVE" && <section aria-label="Submitted work">
        <h4>Submitted work</h4>
        {isTeamwork && parseTeamwork(latest.artifact, workspace.challenge.id)
          ? <TeamworkReview value={parseTeamwork(latest.artifact, workspace.challenge.id)} />
          : isAiProject && parseAiCityProject(latest.artifact, workspace.challenge.id)
          ? <AiCityReview value={parseAiCityProject(latest.artifact, workspace.challenge.id)} />
          : isDiscoveryWater && parseDiscovery(latest.artifact, "P01")
          ? <DiscoveryWaterReview value={parseDiscovery(latest.artifact, "P01")} />
          : isDiscoveryActivity && parseDiscovery(latest.artifact, workspace.challenge.id)
          ? <DiscoveryActivityReview value={parseDiscovery(latest.artifact, workspace.challenge.id)} />
          : isEnterpriseTimeline && parseEnterprise(latest.artifact, "E01")
          ? <EnterpriseTimelineReview value={parseEnterprise(latest.artifact, "E01")} />
          : isEnterprisePricing && parseEnterprise(latest.artifact, "E02")
          ? <EnterprisePricingReview value={parseEnterprise(latest.artifact, "E02")} />
          : isEnterpriseBudget && parseEnterprise(latest.artifact, "E03")
          ? <EnterpriseBudgetReview value={parseEnterprise(latest.artifact, "E03")} />
          : isEnterpriseCommunity && parseEnterprise(latest.artifact, "E04")
          ? <EnterpriseCommunityReview value={parseEnterprise(latest.artifact, "E04")} />
          : isCommunicationStages && parseCommunication(latest.artifact, workspace.challenge.id)
          ? <CommunicationStagesReview value={parseCommunication(latest.artifact, workspace.challenge.id)} />
          : isListeningBoard && parseCommunication(latest.artifact, "M02")
          ? <ListeningBoardReview value={parseCommunication(latest.artifact, "M02")} />
          : isExplainSimply && parseCommunication(latest.artifact, "M01")
          ? <ExplainSimplyReview value={parseCommunication(latest.artifact, "M01")} />
          : isWaterLab(workspace.challenge) && parseWaterLab(latest.artifact)
          ? <WaterLabReview value={parseWaterLab(latest.artifact)} />
          : isClassroom(workspace.challenge) && parseClassroom(latest.artifact)
          ? <ClassroomReview value={parseClassroom(latest.artifact)} />
          : isLearningGame(workspace.challenge) && parseLearningGame(latest.artifact)
            ? <LearningGameReview value={parseLearningGame(latest.artifact)} />
            : <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{latest.artifact || "Submitted work is unavailable."}</p>}
      </section>}
      {workspace.challenge.assessment_method === "OBJECTIVE" ? <>
        <div className="fs-actions">
          <button type="button" onClick={() => {
            if (workspace.draft) {
              setArtifact(workspace.draft.artifact);
              setSavedArtifact(workspace.draft.artifact);
              setRevision(workspace.draft.revision);
            } else {
              setArtifact("");
              setSavedArtifact("");
            }
            setSaveMessage("");
            setView("workspace");
          }}>{workspace.draft ? "Resume draft" : "Start a new attempt"}</button>
          <button type="button" className="fs-secondary" onClick={openCatalog}>Back to Challenges</button>
        </div>
        <details><summary>Submission history</summary>
          {workspace.attempts.map((attempt) => <button type="button" className="fs-secondary" key={attempt.id}
            onClick={() => setSelectedAttemptId(attempt.id)}>View attempt {attempt.attempt} · {attempt.status}</button>)}
        </details>
      </> : <>
        <button onClick={() => { setArtifact(latest.artifact); setSavedArtifact(""); setProjectReview(false); setView("workspace"); }}>Revise your work</button>
        <details><summary>Submission history</summary>
          {workspace.attempts.map((attempt) => <button type="button" className="fs-secondary" key={attempt.id}
            onClick={() => setSelectedAttemptId(attempt.id)}>View attempt {attempt.attempt} · {attempt.status}</button>)}
        </details>
      </>}
    </>}
      {view === "passport" && passport && <PassportAdventure passport={passport} categories={categories} catalog={catalog}
        onWorld={exploreWorld} onQuest={(quest) => openWorkspace(quest.id, quest.version)}
        onAttempt={(challenge, attempt) => openWorkspace(challenge.id, challenge.version, attempt.id)} />}
      {view === "passport" && passport && <details>
      <summary>Detailed challenge and interest history</summary>
      <h3>My private Skills Passport</h3>
      <p>{passport.assessments.length} interest assessment(s). Interest scores are not challenge scores.</p>
      <h4>Interest assessment history</h4>
      {passport.assessments.map((assessment, index) => <article key={assessment.id}>
        <h5>Assessment {index + 1}{assessment.completed_at ? ` · ${new Date(assessment.completed_at).toLocaleDateString()}` : ""}</h5>
        <ul>{categories.map((category) => <li key={category.key}>{category.label}: {interestBand(assessment.scores?.[category.key]) ? `${assessment.scores[category.key]} / 100 interest scale` : "Interest unavailable"}</li>)}</ul>
      </article>)}
      {passport.path && <><h4>Active learning path</h4><p>{passport.path.title}</p></>}
      {passport.track_progress && <>
        <h4>Progress across skill tracks</h4>
        <div className="fs-metrics">
          {Object.entries(passport.track_progress).map(([name, counts]) => <article key={name}>
            <h5>{TRACK_LABELS[name] || name}</h5>
            <p>{counts.started} started · {counts.submitted} submitted · {counts.reviewed} reviewed</p>
          </article>)}
        </div>
      </>}
      {passport.reviewed_evidence && <>
        <h4>Human-reviewed evidence</h4>
        {!passport.reviewed_evidence.length && <p>No evidence has been reviewed yet.</p>}
        {passport.reviewed_evidence.map((item, index) => <p key={`${item.submission_id}-${index}`}>
          {evidenceTitle(item, passport.work)} · {item.criterion}: {item.evidence}
        </p>)}
      </>}
      <h4>Challenge work</h4>
      {!Object.keys(passport.work).length && <p>No challenge work yet.</p>}
      {Object.entries(passport.work).map(([id, work]) => <article key={id}>
        <h4>{work.challenge?.title || work.challenge?.id || id}{work.challenge?.version ? ` · Version ${work.challenge.version}` : ""}</h4>
        <p>{TRACK_LABELS[work.challenge?.track] || work.challenge?.track} · {work.challenge?.assessment_method === "OBJECTIVE" ? "Automatic objective assessment" : "Human-reviewed project"}</p>
        <p>{work.attempts.length} submitted attempt(s){work.draft ? " · draft in progress" : ""}</p>
        {work.challenge?.id && work.challenge?.version && <button disabled={loading}
          onClick={() => openWorkspace(work.challenge.id, work.challenge.version)}>Open this version</button>}
        {work.attempts.map((attempt) => <div key={attempt.id}>
          <p>{attempt.challenge.title} · attempt {attempt.attempt} — {attempt.status}{attempt.question_bank_version ? ` · Question bank version ${attempt.question_bank_version}` : ""}</p>
          {attempt.feedback.type !== "objective" && <p>{attempt.artifact}</p>}
          <p>{attempt.feedback.type === "objective" ? `Automatically scored: ${scoreLabel(attempt.feedback.score, attempt.feedback.max_score)}` : attempt.feedback.type === "human_review" ? "Human-reviewed feedback" : "Pending review"}</p>
          {attempt.feedback.type === "objective" && <ol>{attempt.feedback.question_results.map((item) => <li key={item.question_id}>
            {item.correct ? "Correct" : "Not correct"}<p>{item.explanation}</p>
          </li>)}</ol>}
          <ul>{attempt.feedback.criteria.map((criterion) => <li key={criterion.label}>
            {criterion.label}: {criterion.status === "Assessed" ? scoreLabel(criterion.score, criterion.weight) : "Not Assessed"}
          </li>)}</ul>
          {attempt.feedback.feedback && <p>{attempt.feedback.feedback}</p>}
        </div>)}
      </article>)}
    </details>}
  </section>;
}
