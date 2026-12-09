export const COMMUNICATION_PREFIX = "COMMUNICATION BRIDGE v1\n";

export const COMMUNICATION_QUESTS = {
  M01: {
    title: "Explain It Simply",
    scenario: "Explain a tricky school concept to a younger student using everyday words.",
    deliverable: "Short written or recorded explanation with an analogy",
    cards: [
      ["concept", "The concept"],
      ["explanation", "Explain it simply"],
      ["analogy", "Everyday analogy"],
      ["check", "Question to check understanding"],
    ],
  },
  M02: {
    title: "Listen Before Recommending",
    scenario: "A fictional classmate needs a useful stationery item with a small budget.",
    deliverable: "Five discovery questions and a justified recommendation",
    cards: [
      ["question-1", "Discovery question 1"],
      ["question-2", "Discovery question 2"],
      ["question-3", "Discovery question 3"],
      ["question-4", "Discovery question 4"],
      ["question-5", "Discovery question 5"],
      ["recommendation", "Justified recommendation"],
    ],
  },
  M03: {
    title: "One-Minute Idea Pitch",
    scenario: "Present a school improvement idea to a student council.",
    deliverable: "60-second script or recording and one revision",
    cards: [
      ["problem", "Problem"],
      ["solution", "Realistic solution"],
      ["invitation", "Invite feedback"],
      ["revision", "Revision"],
    ],
  },
  M04: {
    title: "Handle the Customer Objection",
    scenario: "A simulated customer says your school-fair product is too expensive.",
    deliverable: "Written roleplay with questions, alternatives and a fair response",
    cards: [
      ["objection", "Customer objection"],
      ["question", "Ask before replying"],
      ["answer", "Customer response"],
      ["alternatives", "Fair alternatives"],
      ["response", "Respectful response"],
    ],
  },
};

export function isCommunicationQuest(challenge) {
  const spec = COMMUNICATION_QUESTS[challenge?.id];
  return Boolean(spec && challenge.version === 1 && challenge.track === "communication" &&
    challenge.title === spec.title && challenge.scenario === spec.scenario &&
    challenge.deliverable === spec.deliverable &&
    challenge.assessment_method !== "OBJECTIVE");
}

export function emptyCommunication(id) {
  const spec = COMMUNICATION_QUESTS[id];
  if (!spec) return null;
  return {
    quest: id, cards: spec.cards.map(([key]) => ({ id: key, text: "" })), context: "", reflection: "",
    ...(id === "M01" ? { takeaway: "" } : {}),
    ...(id === "M02" ? { stakeholders: [{ id: "stakeholder-1", name: "", response: "", need: "", priority: "" }, { id: "stakeholder-2", name: "", response: "", need: "", priority: "" }], budget: "", choices: [{ id: "choice-1", name: "", cost: "", supported: "", unmet: "" }, { id: "choice-2", name: "", cost: "", supported: "", unmet: "" }], selectedChoice: "", tradeoff: "" } : {}),
    ...(id === "M04" ? { approaches: [{ id: "approach-1", response: "", consequence: "" }, { id: "approach-2", response: "", consequence: "" }], preferredApproach: "", rationale: "" } : {}),
  };
}

export function parseCommunication(artifact, id) {
  if (typeof artifact !== "string" || !artifact.startsWith(COMMUNICATION_PREFIX)) return null;
  try {
    const value = JSON.parse(artifact.slice(COMMUNICATION_PREFIX.length));
    const spec = COMMUNICATION_QUESTS[id];
    if (!spec || value?.quest !== id || !Array.isArray(value.cards) ||
      value.cards.length !== spec.cards.length || typeof value.context !== "string" ||
      typeof value.reflection !== "string") return null;
    const ids = value.cards.map((card) => card?.id);
    if (new Set(ids).size !== ids.length ||
      spec.cards.some(([key]) => !ids.includes(key)) ||
      value.cards.some((card) => !card || typeof card.text !== "string")) return null;
    const defaults = emptyCommunication(id);
    for (const key of ["takeaway", "budget", "selectedChoice", "tradeoff", "preferredApproach", "rationale"]) {
      if (key in value && typeof value[key] !== "string") return null;
    }
    for (const [key, fields] of [["stakeholders", ["id", "name", "response", "need", "priority"]], ["choices", ["id", "name", "cost", "supported", "unmet"]], ["approaches", ["id", "response", "consequence"]]]) {
      if (key in value && (!Array.isArray(value[key]) || value[key].length !== 2 ||
        value[key].some((entry, i) => !entry || entry.id !== defaults[key]?.[i]?.id || fields.some((field) => typeof entry[field] !== "string")))) return null;
    }
    return { ...defaults, ...value };
  } catch {
    return null;
  }
}
