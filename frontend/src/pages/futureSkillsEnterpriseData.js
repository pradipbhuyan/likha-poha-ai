export const ENTERPRISE_PREFIX = "ENTERPRISE VILLAGE v1\n";

export const ENTERPRISE_QUESTS = {
  E01: ["Plan a Class Activity", "Organise a class reading circle with limited time and simple materials.", "Timeline, task list and role plan"],
  E02: ["Price a School-Fair Product", "Use fictional costs to price handmade bookmarks at a school fair.", "Cost table, proposed price and explanation"],
  E03: ["The Rs 500 Mini Business", "Design a fictional school-fair stall with a Rs 500 budget.", "Budget, simple plan, cost calculation and promotion idea"],
  E04: ["Discover a Community Need", "Choose an everyday community problem and design a low-cost service to help.", "Problem statement, user questions and mini project plan"],
};

export function isEnterpriseQuest(challenge) {
  const spec = ENTERPRISE_QUESTS[challenge?.id];
  return Boolean(spec && challenge.version === 1 && challenge.track === "enterprise" &&
    challenge.title === spec[0] && challenge.scenario === spec[1] &&
    challenge.deliverable === spec[2] && challenge.assessment_method !== "OBJECTIVE");
}

export function newEnterprise(id) {
  if (!ENTERPRISE_QUESTS[id]) return null;
  return { quest: id, rows: [], context: "", purpose: "", notes: "", price: "", quantity: "", promotion: "", risk: "", solution: "", questions: "" };
}

export function parseEnterprise(artifact, id) {
  if (typeof artifact !== "string" || !artifact.startsWith(ENTERPRISE_PREFIX)) return null;
  try {
    const value = JSON.parse(artifact.slice(ENTERPRISE_PREFIX.length));
    if (!ENTERPRISE_QUESTS[id] || value?.quest !== id || !Array.isArray(value.rows) || value.rows.length > 30) return null;
    const fields = ["context", "purpose", "notes", "price", "quantity", "promotion", "risk", "solution", "questions"];
    if (fields.some((key) => typeof value[key] !== "string" || value[key].length > 2000)) return null;
    if (value.rows.some((row) => !row || ["id", "name", "detail", "amount"].some((key) => typeof row[key] !== "string" || row[key].length > 1000))) return null;
    if (new Set(value.rows.map((row) => row.id)).size !== value.rows.length || value.rows.some((row) => !row.id)) return null;
    return value;
  } catch {
    return null;
  }
}

export function serializeEnterprise(value) {
  return ENTERPRISE_PREFIX + JSON.stringify(value);
}

// Parse a non-negative rupee amount as integer paise; incomplete/invalid is not zero.
export function paise(input) {
  if (typeof input !== "string" || !/^\d{1,6}(?:\.\d{1,2})?$/.test(input.trim())) return null;
  const [whole, fraction = ""] = input.trim().split(".");
  return Number(whole) * 100 + Number((fraction + "00").slice(0, 2));
}

export function money(value) {
  return `Rs ${(value / 100).toFixed(2)}`;
}
