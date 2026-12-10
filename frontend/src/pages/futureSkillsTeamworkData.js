export const TEAMWORK_PREFIX = "TEAMWORK BASE v1\n";

const SPECS = {
  L01: ["Two Teammates Disagree", "Two fictional teammates disagree about how to finish a project.", "Fair conversation script and shared decision steps"],
  L02: ["Make a Team Plan", "Four classmates must finish a model before a school showcase.", "Role chart, timeline and backup plan"],
  L03: ["Lead a Project Retrospective", "A school project ran late. Help the team learn without blaming individuals.", "Reflection notes, three improvements and next roles"],
  L04: ["Make an Inclusive Decision", "Your team must choose one proposal when students disagree and one is not being heard.", "Decision method, fairness rationale and action plan"],
};

export function isTeamworkQuest(challenge) {
  const spec = SPECS[challenge?.id];
  return Boolean(spec && challenge.version === 1 && challenge.track === "collaboration" &&
    challenge.assessment_method !== "OBJECTIVE" && challenge.title === spec[0] &&
    challenge.scenario === spec[1] && challenge.deliverable === spec[2]);
}

export function newTeamwork(quest) {
  if (quest === "L01") return { quest, turns: [], steps: "" };
  if (quest === "L02") return { quest, assignments: ["", "", "", ""], timeline: ["", "", ""], backup: "" };
  if (quest === "L03") return { quest, notes: ["", "", ""], improvements: ["", "", ""], roles: "" };
  if (quest === "L04") return { quest, criteria: ["", "", ""], proposals: ["", ""], choice: "", method: "", rationale: "", action: "" };
  return null;
}

export function parseTeamwork(artifact, quest) {
  if (typeof artifact !== "string" || !artifact.startsWith(TEAMWORK_PREFIX)) return null;
  try {
    const value = JSON.parse(artifact.slice(TEAMWORK_PREFIX.length));
    const text = v => typeof v === "string" && v.length <= 2000;
    const texts = (v, n) => Array.isArray(v) && v.length === n && v.every(text);
    if (!value || value.quest !== quest) return null;
    if (quest === "L01") return Array.isArray(value.turns) && value.turns.length <= 8 &&
      value.turns.every(t => t && ["A", "B", "Facilitator"].includes(t.speaker) && text(t.text)) &&
      text(value.steps) ? value : null;
    if (quest === "L02") return texts(value.assignments, 4) && texts(value.timeline, 3) && text(value.backup) ? value : null;
    if (quest === "L03") return texts(value.notes, 3) && texts(value.improvements, 3) && text(value.roles) ? value : null;
    if (quest === "L04") return texts(value.criteria, 3) && texts(value.proposals, 2) &&
      ["", "A", "B"].includes(value.choice) && text(value.method) && text(value.rationale) && text(value.action) ? value : null;
    return null;
  } catch {
    return null;
  }
}

export function serializeTeamwork(value) {
  return TEAMWORK_PREFIX + JSON.stringify(value);
}
