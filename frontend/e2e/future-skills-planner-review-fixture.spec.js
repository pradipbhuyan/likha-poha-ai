import process from "node:process";
import { mkdir } from "node:fs/promises";
import { test, expect } from "@playwright/test";
import { mockSupabaseLogin } from "./support/mockAuth.js";

test.use({ hasTouch: true });

test("three quests preserve drafts and submitted results", async ({ page, request }) => {
  test.setTimeout(240000);
  const frontend = process.env.FUTURE_SKILLS_FRONTEND_PORT;
  const fixture = process.env.FUTURE_SKILLS_FIXTURE_PORT;
  const output = process.env.FUTURE_SKILLS_EVIDENCE_DIR;
  const mobile = process.env.FUTURE_SKILLS_MOBILE === "true";
  if (!frontend || !fixture || !output) throw new Error("Explicit isolated frontend, fixture and evidence paths are required.");
  await mkdir(output, { recursive: true });
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.hostname === "127.0.0.1" && url.port === frontend ? route.continue() : route.abort();
  });
  await mockSupabaseLogin(page, {
    profile: { role: "student", grade: "Grade 8", username: "Synthetic student" },
    authProfile: { grade: "Grade 8" },
  });
  await page.route((url) => ["localhost", "127.0.0.1"].includes(url.hostname) &&
    ["8000", "8001", "8049"].includes(url.port) && url.pathname.startsWith("/api/future-skills"), (route) => {
    const url = new URL(route.request().url());
    url.hostname = "127.0.0.1";
    url.port = fixture;
    return route.continue({ url: url.toString(), headers: { ...route.request().headers(), authorization: "Bearer fixture-student-8" } });
  });
  const headers = { authorization: "Bearer fixture-student-8" };
  const workspaceUrl = `http://127.0.0.1:${fixture}/api/future-skills/submissions/T02?version=1`;
  async function capture(name, selector) {
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      for (const dark of [false, true]) {
        await page.evaluate((enabled) => document.body.classList.toggle("dark-mode", enabled), dark);
        const element = page.locator(selector).first();
        await expect(element).toBeVisible();
        await element.screenshot({ path: `${output}/${name}-${width}-${dark ? "dark" : "light"}.png` });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      }
    }
    await page.setViewportSize({ width: mobile ? 390 : 1440, height: 900 });
    await page.evaluate((enabled) => document.body.classList.toggle("dark-mode", enabled), mobile);
  }
  await page.setViewportSize({ width: mobile ? 390 : 1440, height: 900 });
  await page.goto(`http://127.0.0.1:${frontend}/`);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await page.locator("#login-username").fill("student@example.com");
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  if (mobile) await page.getByRole("button", { name: "Open navigation menu" }).click();
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  if (mobile) await page.evaluate(() => document.body.classList.add("dark-mode"));
  await page.getByRole("button", { name: "Start assessment" }).click();
  for (let i = 0; i < 25; i++) {
    await expect(page.getByText(`Question ${i + 1} of 25`, { exact: true })).toBeVisible();
    await page.getByRole("radio", { name: "Not sure yet", exact: true }).check();
    await page.getByRole("button", { name: i === 24 ? "See my results" : "Next", exact: true }).click();
  }
  await page.getByRole("button", { name: "Explore Skill Quests" }).click();
  await page.getByRole("button", { name: "Explore AI City", exact: true }).click();
  await page.getByRole("button", { name: /Open quest 1: Design My Study Planner App/ }).first().click();
  async function verifyCover(path) {
    const image = page.locator(".fs-quest-briefing img");
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true);
    expect(await image.getAttribute("src")).toContain(path);
  }
  await verifyCover("/ai-city/quest-01.webp");
  await capture("planner-briefing", ".fs-quest-briefing");
  await page.getByLabel("Learner's need").fill("Remember assignments without sharing personal details.");
  await capture("planner-need", ".fs-planner");
  await page.getByRole("button", { name: "Next stage" }).focus();
  await page.keyboard.press("Enter");
  await page.getByLabel("Useful features").fill("A simple task list and reminders.");
  await capture("planner-features", ".fs-planner");
  await page.getByRole("button", { name: "Next stage" }).click();
  for (const label of ["Screen 1 annotations", "Screen 2 annotations", "Screen 3 annotations"]) {
    await page.getByLabel(label).fill(`Written sketch: ${label}`);
  }
  await capture("planner-screens", ".fs-planner");
  await page.getByRole("button", { name: "Next stage" }).click();
  await page.getByLabel("User story").fill("As a learner I want to remember tasks so I can plan my work.");
  await page.getByLabel("Privacy review").fill("Avoid unnecessary personal information.");
  await capture("planner-story", ".fs-planner");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("button", { name: "Review saved draft" })).toBeEnabled();
  const before = await (await request.get(workspaceUrl, { headers })).json();
  expect(before.attempts).toHaveLength(0);
  expect(before.draft.artifact).toContain("Written sketch: Screen 3 annotations");
  await page.getByRole("button", { name: "← Back to world" }).click();
  await page.getByRole("button", { name: /Open quest 1: Design My Study Planner App/ }).first().click();
  await expect(page.getByLabel("Learner's need")).toHaveValue("Remember assignments without sharing personal details.");
  const resumed = await (await request.get(workspaceUrl, { headers })).json();
  expect(resumed.attempts).toHaveLength(0);
  expect(resumed.draft.revision).toBe(before.draft.revision);
  await page.getByRole("button", { name: "Review saved draft" }).click();
  await expect(page.getByRole("heading", { name: "Review your saved work" })).toBeVisible();
  await expect(page.getByText("Written sketch: Screen 3 annotations")).toBeVisible();
  await capture("planner-review", ".fs-workspace-guide");
  await page.getByRole("button", { name: "Submit saved draft" }).click();
  await expect(page.getByText(/Pending human review/)).toBeVisible();
  const submitted = await (await request.get(workspaceUrl, { headers })).json();
  expect(submitted.attempts).toHaveLength(1);
  expect(submitted.attempts[0].artifact).toBe(before.draft.artifact);
  await expect(page.getByRole("region", { name: "Submitted work" })).toContainText("Written sketch: Screen 3 annotations");
  await page.getByRole("button", { name: "← Back to world" }).click();
  await page.getByRole("button", { name: /Open quest 1: Design My Study Planner App/ }).first().click();
  await expect(page.getByText(/Pending human review/)).toBeVisible();
  expect((await (await request.get(workspaceUrl, { headers })).json()).attempts).toHaveLength(1);
  await page.getByRole("button", { name: "My Passport", exact: true }).click();
  await expect(page.getByText("Design My Study Planner App").first()).toBeVisible();
  await page.getByRole("button", { name: "Skill Quests", exact: true }).click();
  await page.getByRole("button", { name: "Explore AI City", exact: true }).click();

  async function workspace(id) {
    const response = await request.get(`http://127.0.0.1:${fixture}/api/future-skills/submissions/${id}?version=2`, { headers });
    expect(response.ok()).toBeTruthy();
    return response.json();
  }
  async function next() {
    await page.getByRole("button", { name: "Next question" }).click();
  }
  async function saveAndResume(id, marker) {
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText("Draft saved successfully.")).toBeVisible();
    const saved = await workspace(id);
    expect(saved.attempts).toHaveLength(0);
    expect(JSON.stringify(saved.questions)).not.toContain("answer_key");
    await page.getByRole("button", { name: "← Back to world" }).click();
    await page.getByRole("button", { name: marker }).first().click();
    const reopened = await workspace(id);
    expect(reopened.draft.revision).toBe(saved.draft.revision);
    expect(reopened.attempts).toHaveLength(0);
  }
  async function finishObjective(id, marker) {
    await page.getByRole("button", { name: "Review answers" }).click();
    await capture(`${id}-review`, ".fs-objective");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByRole("button", { name: "Submit", exact: true })).toBeEnabled();
    await page.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Adventure complete!" })).toBeVisible();
    await capture(`${id}-results`, ".fs-result-hero");
    const completed = await workspace(id);
    expect(completed.attempts).toHaveLength(1);
    expect(completed.attempts[0].feedback.score).toBe(4);
    expect(completed.attempts[0].feedback.question_results).toHaveLength(4);
    await page.getByText("View detailed feedback").click();
    await expect(page.getByText(/Correct/).first()).toBeVisible();
    await page.getByRole("button", { name: "← Back to world" }).click();
    await page.getByRole("button", { name: marker }).first().click();
    await expect(page.getByRole("heading", { name: "Adventure complete!" })).toBeVisible();
    expect((await workspace(id)).attempts).toHaveLength(1);
    await page.getByRole("button", { name: "← Back to world" }).click();
  }

  const aiMarker = /Open quest 4: Spot the AI Mistake/;
  await page.getByRole("button", { name: aiMarker }).first().click();
  await verifyCover("/ai-city/quest-04.webp");
  await capture("ai-briefing", ".fs-quest-briefing");
  await expect(page.locator(".fs-scenario-evidence")).toContainText("20 students");
  await expect(page.locator(".fs-scenario-claim")).toContainText("All 20 students");
  await capture("ai-question-1", ".fs-objective");
  if (mobile) await page.getByText("All 20 students use reusable bottles.", { exact: true }).tap();
  else await page.getByRole("radio", { name: "All 20 students use reusable bottles." }).check();
  await saveAndResume("T01", aiMarker);
  await expect(page.getByRole("radio", { name: "All 20 students use reusable bottles." })).toBeChecked();
  await next();
  await page.getByRole("checkbox", { name: "12 of the 20 surveyed students bring reusable bottles." }).check();
  await page.getByRole("checkbox", { name: "8 surveyed students do not bring reusable bottles." }).check();
  await capture("ai-question-2", ".fs-objective");
  await next();
  await page.getByRole("radio", { name: "12 of 20 surveyed students bring reusable bottles; the survey does not measure waste." }).check();
  await capture("ai-question-3", ".fs-objective");
  await next();
  await page.getByRole("button", { name: "Identify the claims" }).click();
  await page.getByRole("button", { name: "Compare claims with the evidence" }).click();
  await page.getByRole("button", { name: "Correct unsupported claims before sharing" }).click();
  await capture("ai-question-4", ".fs-objective");
  await finishObjective("T01", aiMarker);
  await page.getByRole("button", { name: "← Adventure Map" }).click();
  await page.getByRole("button", { name: "Explore Discovery Observatory", exact: true }).click();

  const waterMarker = /Open quest 4: The Water Leak Detective/;
  await page.getByRole("button", { name: waterMarker }).first().click();
  await verifyCover("/discovery-observatory/quest-04.webp");
  await capture("water-briefing", ".fs-quest-briefing");
  await expect(page.getByRole("table", { name: "Recorded meter readings" })).toContainText("160");
  await capture("water-question-1", ".fs-objective");
  await page.getByRole("radio", { name: "Wednesday's recorded use was 60 litres higher than Tuesday's." }).check();
  await saveAndResume("P01", waterMarker);
  await expect(page.getByRole("radio", { name: "Wednesday's recorded use was 60 litres higher than Tuesday's." })).toBeChecked();
  await next();
  await page.getByRole("checkbox", { name: "Check the meter when all taps are closed." }).check();
  await page.getByRole("checkbox", { name: "Compare readings on similar days and record cleaning." }).check();
  await capture("water-question-2", ".fs-objective");
  await next();
  await page.getByLabel("Wednesday's meter reading was 160 litres.").selectOption("observation");
  await page.getByLabel("A leak may explain the higher reading.").selectOption("inference");
  await capture("water-question-3", ".fs-objective");
  await next();
  await page.getByRole("textbox", { name: "Answer" }).fill("60");
  await capture("water-question-4", ".fs-objective");
  await finishObjective("P01", waterMarker);
  await page.getByRole("button", { name: "My Passport", exact: true }).click();
  await expect(page.getByText("Spot the AI Mistake").first()).toBeVisible();
  await expect(page.getByText("The Water Leak Detective").first()).toBeVisible();
});
