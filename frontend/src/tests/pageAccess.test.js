import { afterEach, describe, expect, test, vi } from "vitest";

import { ADMIN_ONLY_PAGES, isPageBlockedForRole } from "../utils/pageAccess";

// Independent baseline: iterating only ADMIN_ONLY_PAGES would miss a key
// accidentally removed from the policy during a navigation refactor.
const GUARDED_ADMIN_KEYS = [
  "adminControl", "adminOperations", "adminIssues", "adminFeedback",
  "adminTechDebt", "cacheManagement", "ragUpload", "syllabusReview",
  "lessonRepair", "lessonExperience", "lessonCardStyle", "unansweredReview",
  "adminQACenter", "learningSimulation", "performanceTests", "aiStudio",
  "guideThemes", "subscriptionSettings", "pricingCalculator",
  "productCatalogue", "paymentLogs", "usage", "salesIncentives", "adminChat",
  "adminSchoolOutreach", "futureSkillsStudio",
];

describe("isPageBlockedForRole()", () => {
  afterEach(() => vi.unstubAllEnvs());

  test("blocks Future Skills unless visibility is explicitly enabled", () => {
    for (const value of ["", "false", "TRUE"]) {
      vi.stubEnv("VITE_FUTURE_SKILLS_STUDENT_VISIBLE", value);
      expect(isPageBlockedForRole("futureSkills", "student", "Grade 8")).toBe(true);
    }
  });
  test.each(GUARDED_ADMIN_KEYS)("preserves the existing admin-only guard for %s", (page) => {
    expect(ADMIN_ONLY_PAGES.has(page)).toBe(true);
    expect(isPageBlockedForRole(page, "admin")).toBe(false);
    for (const role of ["student", "parent", "teacher", "principal", "sales", undefined, null]) {
      expect(isPageBlockedForRole(page, role)).toBe(true);
    }
  });

  test.each([
    ["salesLeads", "sales"],
    ["salesDemo", "sales"],
    ["salesCollaterals", "sales"],
    ["examPrep", "student"],
    ["leaderboard", "student"],
    ["changePassword", "student"],
  ])("does not block shared page %s for admin or %s", (page, otherRole) => {
    expect(isPageBlockedForRole(page, "admin")).toBe(false);
    expect(isPageBlockedForRole(page, otherRole)).toBe(false);
  });

  test("restricts Future Skills to eligible student and child profiles", () => {
    vi.stubEnv("VITE_FUTURE_SKILLS_STUDENT_VISIBLE", "true");
    for (const role of ["student", "child"]) {
      for (let grade = 5; grade <= 12; grade++) {
        expect(isPageBlockedForRole("futureSkills", role, grade)).toBe(false);
        expect(isPageBlockedForRole("futureSkills", role, `Grade ${grade}`)).toBe(false);
      }
      for (const grade of [undefined, null, 4, 13, "Grade 4", "Grade 13", "8.0", true]) {
        expect(isPageBlockedForRole("futureSkills", role, grade)).toBe(true);
      }
    }
    for (const role of ["admin", "parent", "teacher", "principal", "sales", undefined, null]) {
      expect(isPageBlockedForRole("futureSkills", role, "Grade 8")).toBe(true);
    }
  });

  test("preserves the student-only Voice Tutor render guard", () => {
    expect(isPageBlockedForRole("likhaVoiceTutor", "student")).toBe(false);
    for (const role of ["admin", "parent", "teacher", "principal", "sales", undefined, null]) {
      expect(isPageBlockedForRole("likhaVoiceTutor", role)).toBe(true);
    }
  });

  test("REGRESSION: a non-admin role is blocked from every admin-only page", () => {
    // Before this fix, App.jsx's renderPage() switch statement mounted
    // admin-only pages (AdminPaymentsPage, AdminSubscriptionSettingsPage,
    // etc.) for ANY role — the nav sidebar hid the links, but activePage
    // could be forced via localStorage ("tutor_active_page") to reach them
    // directly. Every page in ADMIN_ONLY_PAGES must now be blocked for
    // every non-admin role.
    for (const page of ADMIN_ONLY_PAGES) {
      for (const role of ["student", "parent", "teacher", "principal", "sales", undefined, null]) {
        expect(isPageBlockedForRole(page, role)).toBe(true);
      }
    }
  });

  test("admin role is never blocked from an admin-only page", () => {
    for (const page of ADMIN_ONLY_PAGES) {
      expect(isPageBlockedForRole(page, "admin")).toBe(false);
    }
  });

  test("a non-restricted page is never blocked, regardless of role", () => {
    for (const role of ["student", "parent", "teacher", "sales", "admin", undefined]) {
      expect(isPageBlockedForRole("dashboard", role)).toBe(false);
      expect(isPageBlockedForRole("lessons", role)).toBe(false);
    }
  });

  for (const role of ["student", "parent", "teacher", "principal", "sales"]) {
    test(`blocks School Outreach rendering for ${role}`, () => {
      expect(isPageBlockedForRole("adminSchoolOutreach", role)).toBe(true);
    });
  }

  test("keeps School Outreach available to admin", () => {
    expect(isPageBlockedForRole("adminSchoolOutreach", "admin")).toBe(false);
  });

  test("specific named examples from the audit finding are covered", () => {
    expect(ADMIN_ONLY_PAGES.has("paymentLogs")).toBe(true); // AdminPaymentsPage
    expect(ADMIN_ONLY_PAGES.has("subscriptionSettings")).toBe(true); // AdminSubscriptionSettingsPage
    expect(isPageBlockedForRole("paymentLogs", "student")).toBe(true);
    expect(isPageBlockedForRole("subscriptionSettings", "parent")).toBe(true);
  });
});
