export const ADMIN_CONTROL_DESTINATIONS = [
  { tab: "overview", area: "overview", label: "Admin Dashboard", description: "Review administration activity and quick actions." },
  { tab: "analytics", area: "overview", label: "Analytics", description: "Review platform counts and reporting trends." },
  { tab: "accounts", area: "users", label: "Accounts", description: "Manage parent, teacher and student accounts." },
  { tab: "families", area: "users", label: "Families & Access", description: "Manage family membership, access and limits." },
  { tab: "associations", area: "users", label: "Associations", description: "Manage parent and teacher associations." },
  { tab: "support", area: "users", label: "Support & Approvals", description: "Review support requests and approvals." },
  { tab: "lessonlab", area: "content", label: "Lesson Lab", description: "Review and configure the lesson experience." },
  { tab: "logging", area: "issues", label: "Logging Settings", description: "Manage backend request and event logging." },
  { tab: "ai", area: "ai", label: "AI Configuration", description: "Manage AI settings and related configuration." },
  { tab: "offers", area: "commercial", label: "Offers", description: "Manage offer codes and influencer programs." },
  { tab: "operations", area: "settings", label: "Operations", description: "Review administrative operations and system health." },
  { tab: "bulk", area: "settings", label: "Bulk Tools", description: "Review and run supported bulk administration tools." },
];

export const ADMIN_CONTROL_BY_TAB = Object.assign(
  Object.create(null),
  Object.fromEntries(ADMIN_CONTROL_DESTINATIONS.map((destination) => [destination.tab, destination]))
);

export const ADMIN_PAGE_KEYS = new Set([
  "adminControl", "adminOperations", "adminIssues", "adminFeedback", "adminTechDebt",
  "cacheManagement", "ragUpload", "syllabusReview", "lessonRepair", "lessonExperience",
  "lessonCardStyle", "unansweredReview", "adminQACenter", "learningSimulation",
  "performanceTests", "aiStudio", "guideThemes", "subscriptionSettings",
  "pricingCalculator", "productCatalogue", "paymentLogs", "usage", "salesLeads",
  "salesIncentives", "adminSchoolOutreach", "salesDemo", "salesCollaterals",
  "adminChat", "examPrep", "leaderboard", "changePassword", "futureSkillsStudio",
]);

export function adminLocation(search) {
  const params = new URLSearchParams(search);
  const page = params.get("adminPage");
  if (page && ADMIN_PAGE_KEYS.has(page)) return page;
  if (ADMIN_CONTROL_BY_TAB[params.get("tab")]) return "adminControl";
  return null;
}

export function adminTab(search) {
  const tab = new URLSearchParams(search).get("tab");
  return ADMIN_CONTROL_BY_TAB[tab] ? tab : "overview";
}
