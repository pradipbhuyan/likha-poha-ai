export const DISCOVERY_PREFIX = "DISCOVERY OBSERVATORY v1\n";

export const DISCOVERY_QUESTS = {
  P01: ["The Water Leak Detective", "A fictional school water bill increased. Examine a simple table of daily readings.", "Explanation of likely causes and next checks"],
  P02: ["Fix the Timetable", "A class event timetable contains resource clashes and missing breaks.", "Corrected schedule and explanation"],
  P03: ["Compare Travel Options", "Compare fictional travel options by cost, time and environmental impact.", "Decision matrix and a justified recommendation"],
  P04: ["Tell a Story with Data", "Interpret an anonymised fictional survey of study habits.", "Chart, two findings and one limitation"],
};

export function isDiscoveryQuest(challenge) {
  const spec = DISCOVERY_QUESTS[challenge?.id];
  return Boolean(spec && challenge.version === 1 && challenge.track === "analysis" &&
    challenge.title === spec[0] && challenge.scenario === spec[1] &&
    challenge.deliverable === spec[2] && challenge.assessment_method !== "OBJECTIVE");
}

export function newDiscovery(id) {
  if (id === "P01") return {
    quest: id,
    readings: [
      { id: "mon", day: "Monday", amount: 100 },
      { id: "tue", day: "Tuesday", amount: 102 },
      { id: "wed", day: "Wednesday", amount: 104 },
      { id: "thu", day: "Thursday", amount: 145 },
      { id: "fri", day: "Friday", amount: 147 },
    ],
    classifications: {},
    hypothesis: "",
    nextCheck: "",
  };
  if (id === "P02") return { quest: id, slots: [0, 0, 2], explanation: "" };
  if (id === "P03") return { quest: id, weights: [1, 1, 1], recommendation: "", uncertainty: "" };
  if (id === "P04") return { quest: id, title: "Fictional study habits", unit: "Students", counts: [4, 7, 3, 2], finding1: "", finding2: "", limitation: "" };
  return null;
}

export function parseDiscovery(artifact, id) {
  if (typeof artifact !== "string" || !artifact.startsWith(DISCOVERY_PREFIX)) return null;
  try {
    const value = JSON.parse(artifact.slice(DISCOVERY_PREFIX.length));
    if (value?.quest !== id) return null;
    const text = (v, max = 2000) => typeof v === "string" && v.length <= max;
    const integers = (v, length, max) => Array.isArray(v) && v.length === length &&
      v.every((n) => Number.isInteger(n) && n >= 0 && n <= max);
    if (id === "P02") return integers(value.slots, 3, 3) && text(value.explanation) ? value : null;
    if (id === "P03") return integers(value.weights, 3, 5) && text(value.recommendation) && text(value.uncertainty) ? value : null;
    if (id === "P04") return integers(value.counts, 4, 100) && text(value.title, 120) && text(value.unit, 80) &&
      text(value.finding1) && text(value.finding2) && text(value.limitation) ? value : null;
    if (id !== "P01" || !Array.isArray(value.readings) || value.readings.length !== 5 ||
      value.readings.some((r) => !r || typeof r.id !== "string" || typeof r.day !== "string" ||
        !Number.isFinite(r.amount) || r.amount < 0 || r.amount > 10000) ||
      new Set(value.readings.map((r) => r.id)).size !== value.readings.length ||
      !value.classifications || typeof value.classifications !== "object" || Array.isArray(value.classifications) ||
      Object.values(value.classifications).some((v) => !["observation", "inference"].includes(v)) ||
      typeof value.hypothesis !== "string" || value.hypothesis.length > 2000 ||
      typeof value.nextCheck !== "string" || value.nextCheck.length > 2000) return null;
    return value;
  } catch {
    return null;
  }
}

export function serializeDiscovery(value) {
  return DISCOVERY_PREFIX + JSON.stringify(value);
}
