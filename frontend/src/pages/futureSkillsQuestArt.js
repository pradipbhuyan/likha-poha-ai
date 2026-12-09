// Decorative world-scene crops, guarded against mismatched catalog identities.
// Objective fixture versions 2 are explicitly included; no answer content is stored here.
const ART = {
  T01: ["tech_ai", "Spot the AI Mistake", "ai-city", "04", [1, 2]],
  T02: ["tech_ai", "Design My Study Planner App", "ai-city", "01", [1]],
  T03: ["tech_ai", "Teach a Robot a Route", "ai-city", "02", [1]],
  T04: ["tech_ai", "Build a Responsible AI Helper", "ai-city", "03", [1]],
  C01: ["creativity", "Redesign the School Bag", "imagination-island", "01", [1]],
  C02: ["creativity", "Invent a Learning Game", "imagination-island", "02", [1]],
  C03: ["creativity", "Design an Inclusive Classroom", "imagination-island", "03", [1]],
  C04: ["creativity", "Three Ways to Save Water", "imagination-island", "04", [1]],
  M01: ["communication", "Explain It Simply", "communication-bridge", "01", [1]],
  M02: ["communication", "Listen Before Recommending", "communication-bridge", "02", [1]],
  M03: ["communication", "One-Minute Idea Pitch", "communication-bridge", "03", [1]],
  M04: ["communication", "Handle the Customer Objection", "communication-bridge", "04", [1]],
  E01: ["enterprise", "Plan a Class Activity", "enterprise-village", "01", [1]],
  E02: ["enterprise", "Price a School-Fair Product", "enterprise-village", "02", [1]],
  E03: ["enterprise", "The Rs 500 Mini Business", "enterprise-village", "03", [1]],
  E04: ["enterprise", "Discover a Community Need", "enterprise-village", "04", [1]],
  P01: ["analysis", "The Water Leak Detective", "discovery-observatory", "04", [1, 2]],
  P02: ["analysis", "Fix the Timetable", "discovery-observatory", "01", [1]],
  P03: ["analysis", "Compare Travel Options", "discovery-observatory", "02", [1]],
  P04: ["analysis", "Tell a Story with Data", "discovery-observatory", "03", [1]],
  L01: ["collaboration", "Two Teammates Disagree", "teamwork-base", "01", [1]],
  L02: ["collaboration", "Make a Team Plan", "teamwork-base", "02", [1]],
  L03: ["collaboration", "Lead a Project Retrospective", "teamwork-base", "03", [1]],
  L04: ["collaboration", "Make an Inclusive Decision", "teamwork-base", "04", [1]],
};

export function questArt(challenge) {
  const entry = ART[challenge?.id];
  if (!entry || entry[0] !== challenge.track || entry[1] !== challenge.title || !entry[4].includes(challenge.version)) return null;
  if (["C01", "C02", "C03", "C04"].includes(challenge.id)) {
    const path = `/future-skills/art/quests/imagination-island/${challenge.id}-hero.webp`;
    return { desktop: path, mobile: path };
  }
  const base = `/future-skills/art/quest-visuals/${entry[2]}/quest-${entry[3]}`;
  return { desktop: `${base}.webp`, mobile: `${base}-mobile.webp` };
}
