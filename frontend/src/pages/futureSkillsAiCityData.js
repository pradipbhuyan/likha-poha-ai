export const AI_CITY_PREFIX = "AI CITY PROJECT v1\n";

const SPECS = {
  T01: ["Spot the AI Mistake", "An AI answer about a familiar school topic has three questionable claims. Check each claim against provided evidence.", "A corrected answer plus a short explanation of each correction"],
  T03: ["Teach a Robot a Route", "A robot must travel across a simple classroom grid and avoid obstacles.", "Step-by-step instructions, test case and corrected route"],
  T04: ["Build a Responsible AI Helper", "Design an AI homework helper that teaches instead of giving answers to copy.", "Feature plan, safety rules and example user interaction"],
};

export function isAiCityProject(challenge) {
  const spec = SPECS[challenge?.id];
  return Boolean(spec && challenge.version === 1 && challenge.track === "tech_ai" &&
    challenge.assessment_method !== "OBJECTIVE" && challenge.title === spec[0] &&
    challenge.scenario === spec[1] && challenge.deliverable === spec[2]);
}

export function newAiCityProject(id) {
  if (id === "T01") return { quest: id, verdicts: ["", "", ""], corrections: ["", "", ""], answer: "" };
  if (id === "T03") return { quest: id, route: [], failedRoute: "", improvement: "" };
  if (id === "T04") return { quest: id, features: [], rules: "", example: "", risks: "" };
  return null;
}

export function parseAiCityProject(artifact, id) {
  if (typeof artifact !== "string" || !artifact.startsWith(AI_CITY_PREFIX)) return null;
  try {
    const value = JSON.parse(artifact.slice(AI_CITY_PREFIX.length));
    const text = x => typeof x === "string" && x.length <= 2000;
    if (!value || value.quest !== id) return null;
    if (id === "T01") return Array.isArray(value.verdicts) && value.verdicts.length === 3 &&
      value.verdicts.every(x => ["", "supported", "unsupported"].includes(x)) &&
      Array.isArray(value.corrections) && value.corrections.length === 3 &&
      value.corrections.every(text) && text(value.answer) ? value : null;
    if (id === "T03") return Array.isArray(value.route) && value.route.length <= 30 &&
      value.route.every(x => ["up", "down", "left", "right"].includes(x)) &&
      text(value.failedRoute) && text(value.improvement) ? value : null;
    if (id === "T04") return Array.isArray(value.features) &&
      value.features.every(x => ["hints", "examples", "feedback", "privacy"].includes(x)) &&
      new Set(value.features).size === value.features.length &&
      text(value.rules) && text(value.example) && text(value.risks) ? value : null;
    return null;
  } catch {
    return null;
  }
}

export function serializeAiCityProject(value) {
  return AI_CITY_PREFIX + JSON.stringify(value);
}
