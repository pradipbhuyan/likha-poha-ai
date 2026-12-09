import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { mockSupabaseLogin } from "./support/mockAuth.js";

const questionnaire = JSON.parse(readFileSync(new URL("../../backend/app/future_skills/content/assessment.v1.json", import.meta.url)));
const challenges = JSON.parse(readFileSync(new URL("../../backend/app/future_skills/content/challenges.v1.json", import.meta.url))).challenges;
const rubrics = JSON.parse(readFileSync(new URL("../../backend/app/future_skills/content/rubrics.v1.json", import.meta.url))).rubrics;
const scores = Object.fromEntries(questionnaire.categories.map((category) => [category.key, 50]));

for (const [device, viewport] of [
  ["desktop", { width: 1440, height: 900 }],
  ["mobile", { width: 390, height: 844 }],
]) {
  test(`${device}: mocked student compass in the real app shell`, async ({ page }, testInfo) => {
    await page.setViewportSize(viewport);
    let draft = null;
    let completed = null;
    let workDraft = null;
    const attempts = [];
    const challenge = { ...challenges.find((item) => item.id === "T01"), status: "published" };
    const rubric = rubrics.find((item) => item.id === challenge.rubric_id);

    // Deny all non-local traffic unless an explicit mock below handles it.
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (["localhost", "127.0.0.1"].includes(url.hostname) && url.port === "5185") return route.continue();
      return route.abort();
    });
    await mockSupabaseLogin(page, { profile: { role: "student", username: "Synthetic Student" } });
    await page.route("**/api/future-skills/**", async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      let body;
      if (path.endsWith("/assessment") && request.method() === "GET") {
        body = { questionnaire, draft, latest_completed: completed, path: completed ? { title: "Future Skills Explorer", challenge_ids: [] } : null, storage: "volatile_fixture" };
      } else if (path.endsWith("/assessment/draft")) {
        const payload = request.postDataJSON();
        draft = { answers: payload.answers, revision: (draft?.revision || 0) + 1 };
        body = draft;
      } else if (path.endsWith("/assessment/complete")) {
        completed = { scores, primary_category: "tech_ai", secondary_category: "creativity" };
        draft = null;
        body = { assessment: completed, path: { title: "Future Skills Explorer", challenge_ids: [] } };
      } else if (path.endsWith("/challenges")) {
        body = { challenges: [challenge], simulated_publication: true };
      } else if (path.endsWith("/submissions/T01") && request.method() === "GET") {
        body = { challenge, rubric, draft: workDraft, attempts };
      } else if (path.endsWith("/submissions/T01") && request.method() === "PUT") {
        const payload = request.postDataJSON();
        workDraft = { artifact: payload.artifact, revision: (workDraft?.revision || 0) + 1 };
        body = workDraft;
      } else if (path.endsWith("/submissions/T01/submit")) {
        body = {
          id: "mock-attempt", attempt: 1, status: "submitted", artifact: workDraft.artifact,
          challenge, rubric,
          feedback: { type: "pending_review", formal: false, criteria: rubric.criteria.map((item) => ({ label: item.label, score: null, status: "Not Assessed" })) },
        };
        attempts.push(body);
        workDraft = null;
      } else if (path.endsWith("/passport")) {
        body = { assessments: [{ ...completed, id: "mock-assessment" }], work: { T01: { draft: workDraft, attempts } }, storage: "volatile_fixture" };
      } else {
        return route.fulfill({ status: 404, json: { detail: "Fixture not implemented" } });
      }
      return route.fulfill({ status: 200, json: body });
    });

    await page.goto("http://127.0.0.1:5185/");
    await page.getByRole("button", { name: "Login", exact: true }).click();
    await page.locator("#login-username").fill("student@example.com");
    await page.locator("#login-password").fill("synthetic-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Dashboard", exact: true })).toBeVisible({ timeout: 15000 });
    if (device === "mobile") await page.getByRole("button", { name: "Open navigation menu" }).click();
    await page.getByRole("button", { name: "Skills for the Future" }).click();
    await expect(page.getByRole("button", { name: "Start assessment" })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`${device}-mocked-welcome.png`), fullPage: true });
    await page.getByRole("button", { name: "Start assessment" }).click();
    for (let index = 0; index < 25; index++) {
      await expect(page.getByText(`Question ${index + 1} of 25`)).toBeVisible();
      if (index === 24) await page.screenshot({ path: testInfo.outputPath(`${device}-mocked-question-25.png`), fullPage: true });
      await page.getByRole("radio", { name: "Not sure yet" }).check();
      await page.getByRole("button", { name: index === 24 ? "See my results" : "Next", exact: true }).click();
    }
    await expect(page.getByRole("table", { name: /interest scores/i })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`${device}-mocked-results.png`), fullPage: true });
    await page.getByRole("button", { name: "Explore my path" }).click();
    await expect(page.getByRole("heading", { name: "Continue My Path" })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`${device}-mocked-path.png`), fullPage: true });
    await page.getByRole("button", { name: "Explore challenges and Passport" }).click();
    await page.getByRole("button", { name: "Explore challenges", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Spot the AI Mistake" })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`${device}-mocked-catalog.png`), fullPage: true });
    await page.getByRole("button", { name: "Open challenge" }).click();
    await page.getByRole("textbox", { name: "Your written work" }).fill("A synthetic explanation of the evidence.");
    await page.screenshot({ path: testInfo.outputPath(`${device}-mocked-workspace.png`), fullPage: true });
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByRole("button", { name: "Submit saved draft" })).toBeEnabled();
    await page.getByRole("button", { name: "Submit saved draft" }).click();
    await expect(page.getByText(/Pending human review/)).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`${device}-mocked-feedback.png`), fullPage: true });
    await page.getByRole("button", { name: "Skills Passport" }).click();
    await expect(page.getByRole("heading", { name: "My private Skills Passport" })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`${device}-mocked-passport.png`), fullPage: true });
  });
}
