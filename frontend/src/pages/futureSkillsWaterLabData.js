export const PREFIX = "WATER LAB v1\n";
export const LIBRARY = [
  ["tap", "Tap", "🚰"], ["flow", "Water flow", "💧"], ["bucket", "Bucket", "🪣"],
  ["can", "Watering can", "🫗"], ["sign", "Sign / reminder", "🪧"], ["timer", "Timer", "⏱"],
  ["pipe", "Pipe / leak", "〰"], ["collection", "Collection container", "▣"], ["custom", "Custom element", "✦"],
];
const emptyIdea = () => ({ name: "", problem: "", works: "", materials: "", benefit: "", icon: "💡" });
export const blank = () => ({ title: "", context: "School", hotspot: "", where: "", who: "", why: "", ideas: [emptyIdea(), emptyIdea(), emptyIdea()], chosen: 0, rationale: "", before: [], after: [], nextId: 1, explanation: "", notes: ["", "", "", ""], limitations: "", feedbackKind: "Proposed or simulated test", feedback: "", revision: "" });

export function parseWaterLab(artifact) {
  if (!artifact?.startsWith(PREFIX)) return null;
  try {
    const v = JSON.parse(artifact.slice(PREFIX.length));
    if (!v || !Array.isArray(v.ideas) || v.ideas.length !== 3 || !Array.isArray(v.before) || !Array.isArray(v.after) || !Array.isArray(v.notes) || v.notes.length !== 4 || !Number.isInteger(v.nextId) || !Number.isInteger(v.chosen) || v.chosen < 0 || v.chosen > 2) return null;
    const fields = ["title", "context", "hotspot", "where", "who", "why", "rationale", "explanation", "limitations", "feedbackKind", "feedback", "revision"];
    if (fields.some((k) => typeof v[k] !== "string") || v.notes.some((n) => typeof n !== "string")) return null;
    if (v.ideas.some((idea) => !idea || ["name", "problem", "works", "materials", "benefit", "icon"].some((k) => typeof idea[k] !== "string"))) return null;
    if ([...v.before, ...v.after].some((o) => !o || typeof o.id !== "string" || !LIBRARY.some(([id]) => id === o.type) || typeof o.label !== "string" || !Number.isInteger(o.x) || !Number.isInteger(o.y) || o.x < 0 || o.x > 5 || o.y < 0 || o.y > 3 || !Number.isInteger(o.note) || o.note < 0 || o.note > 4)) return null;
    return v;
  } catch { return null; }
}
