import { mkdir } from "node:fs/promises";
import { test, expect } from "@playwright/test";
import { mockSupabaseLogin } from "./support/mockAuth.js";

test("student adventure journey against disposable fixture", async ({ page }) => {
  test.setTimeout(180000);
  page.setDefaultTimeout(15000);
  const evidence = "/tmp/future-skills-adventure-review";
  await mkdir(evidence, { recursive: true });
  page.on("dialog", (dialog) => dialog.accept());
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.hostname === "127.0.0.1" && url.port === "5199" ? route.continue() : route.abort();
  });
  await mockSupabaseLogin(page, {
    profile: { role: "student", grade: "Grade 8", username: "Synthetic student" },
    authProfile: { grade: "Grade 8" },
  });
  await page.route((url) => ["localhost", "127.0.0.1"].includes(url.hostname) && ["8000", "8001", "8049"].includes(url.port) && url.pathname.startsWith("/api/future-skills"), (route) => {
    const url = new URL(route.request().url());
    url.hostname = "127.0.0.1";
    url.port = "8064";
    return route.continue({ url: url.toString(), headers: { ...route.request().headers(), authorization: "Bearer fixture-student-8" } });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("http://127.0.0.1:5199/");
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await page.locator("#login-username").fill("student@example.com");
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("heading", { name: "Dashboard", exact: true }).waitFor();
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await page.getByRole("button", { name: "Start assessment" }).click();
  for (let i = 0; i < 25; i++) {
    await expect(page.getByText(`Question ${i + 1} of 25`, { exact: true })).toBeVisible();
    await page.getByRole("radio", { name: "Not sure yet" }).check();
    await page.getByRole("button", { name: i === 24 ? "See my results" : "Next", exact: true }).click();
  }
  await page.getByRole("button", { name: "Explore Skill Quests" }).waitFor();
  await page.screenshot({ path: `${evidence}/01-compass-light.png`, fullPage: true });
  await page.getByRole("button", { name: "Explore Skill Quests" }).click();
  const track = page.getByLabel("Filter by track");
  await expect(track).toBeVisible();
  for (const value of ["tech_ai", "creativity", "communication", "enterprise", "analysis", "collaboration"]) {
    await track.selectOption(value);
    await expect(track).toHaveValue(value);
    await expect(page.locator(".fs-quest-card:not(.fs-world-" + value + ")")).toHaveCount(0);
  }
  await track.selectOption("");
  await page.screenshot({ path: `${evidence}/02-quest-map-light.png`, fullPage: true });
  const quest = page.locator("article").filter({ has: page.getByRole("heading", { name: "Spot the AI Mistake", exact: true }) });
  await quest.getByRole("button", { name: "Start quest" }).click();
  await page.getByRole("radio", { name: "All 20 students use reusable bottles." }).check();
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Draft saved successfully.")).toBeVisible();
  await page.screenshot({ path: `${evidence}/03-workspace-light.png`, fullPage: true });
  await page.getByRole("button", { name: "Skill Quests", exact: true }).click();
  await quest.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("radio", { name: "All 20 students use reusable bottles." })).toBeChecked();
  await page.getByRole("button", { name: "Next question" }).click();
  await page.getByRole("checkbox", { name: "12 of the 20 surveyed students bring reusable bottles." }).check();
  await page.getByRole("checkbox", { name: "8 surveyed students do not bring reusable bottles." }).check();
  await page.getByRole("button", { name: "Next question" }).click();
  await page.getByRole("radio", { name: "12 of 20 surveyed students bring reusable bottles; the survey does not measure waste." }).check();
  await page.getByRole("button", { name: "Next question" }).click();
  await page.getByRole("button", { name: "Identify the claims" }).click();
  await page.getByRole("button", { name: "Compare claims with the evidence" }).click();
  await page.getByRole("button", { name: "Correct unsupported claims before sharing" }).click();
  await page.getByRole("button", { name: "Review answers" }).click();
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("button", { name: "Submit", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Submit", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Adventure complete!" })).toBeVisible();
  await expect(page.getByText("Automatically scored: 4 / 4")).toBeVisible();
  await page.screenshot({ path: `${evidence}/04-results-light.png`, fullPage: true });
  await page.getByRole("button", { name: "Skill Quests", exact: true }).click();
  await quest.getByRole("button", { name: "View Results" }).click();
  await expect(page.getByText("Automatically scored: 4 / 4")).toBeVisible();
  await page.getByRole("button", { name: "View My Passport" }).click();
  await expect(page.getByRole("heading", { name: "My interest galaxy" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "My achievements" })).toBeVisible();
  await page.screenshot({ path: `${evidence}/05-passport-light.png`, fullPage: true });
  await page.locator(".fs-badge-grid").screenshot({ path: `${evidence}/06-achievements-light.png` });
  await page.getByText("Detailed challenge and interest history").click();
  await expect(page.getByText("Automatically scored: 4 / 4")).toBeVisible();
  await page.getByRole("button", { name: "🌙 Dark" }).click();
  await page.screenshot({ path: `${evidence}/07-passport-dark.png`, fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: `${evidence}/08-passport-mobile-dark.png`, fullPage: true });
  await page.getByRole("button", { name: "☀️ Light" }).click();
  await page.screenshot({ path: `${evidence}/09-passport-mobile-light.png`, fullPage: true });
});

test("reviewed project, badge evidence and mobile navigation", async ({ page }) => {
  test.setTimeout(90000);
  page.setDefaultTimeout(15000);
  page.on("dialog", (dialog) => dialog.accept());
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.hostname === "127.0.0.1" && url.port === "5199" ? route.continue() : route.abort();
  });
  await mockSupabaseLogin(page, {
    profile: { role: "student", grade: "Grade 8", username: "Synthetic student" },
    authProfile: { grade: "Grade 8" },
  });
  await page.route((url) => ["localhost", "127.0.0.1"].includes(url.hostname) && ["8000", "8001", "8049"].includes(url.port) && url.pathname.startsWith("/api/future-skills"), (route) => {
    const url = new URL(route.request().url());
    url.hostname = "127.0.0.1";
    url.port = "8064";
    return route.continue({ url: url.toString(), headers: { ...route.request().headers(), authorization: "Bearer fixture-student-8" } });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("http://127.0.0.1:5199/");
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await page.locator("#login-username").fill("student@example.com");
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await page.getByRole("button", { name: "My Passport", exact: true }).click();
  const earned = page.locator(".fs-badge-card.earned").filter({ has: page.getByRole("heading", { name: "AI Fact-Checker" }) });
  await expect(earned).toBeVisible();
  await expect(page.locator(".fs-badge-card.locked")).not.toHaveCount(0);
  await earned.getByRole("button", { name: "View supporting adventure" }).click();
  await expect(page.getByText("Automatically scored: 4 / 4")).toBeVisible();
  await page.getByRole("button", { name: "Skill Quests", exact: true }).click();
  const project = page.locator("article").filter({ has: page.getByRole("heading", { name: "Design My Study Planner App", exact: true }) });
  const projectAction = project.getByRole("button", { name: /Start quest|View Feedback|Continue/ });
  const actionLabel = await projectAction.textContent();
  await projectAction.click();
  if (actionLabel === "View Feedback") await page.getByRole("button", { name: "Revise your work" }).click();
  await page.getByRole("textbox", { name: "Your written work" }).fill("A synthetic study planner project.");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("button", { name: "Submit saved draft" })).toBeEnabled();
  const submitted = page.waitForResponse((response) => response.url().includes("/submit") && response.request().method() === "POST");
  await page.getByRole("button", { name: "Submit saved draft" }).click();
  const submission = await (await submitted).json();
  await expect(page.getByText(/Pending human review/)).toBeVisible();
  const review = await page.request.post(`http://127.0.0.1:8064/api/admin/future-skills/submissions/${submission.id}/review`, {
    headers: { authorization: "Bearer fixture-admin" },
    data: {
      criteria: submission.rubric.criteria.map((criterion, index) => ({
        label: criterion.label, score: index === 0 ? 1 : null,
        evidence: index === 0 ? "Synthetic reviewed evidence" : "",
      })),
      feedback: "Synthetic human feedback",
    },
  });
  expect(review.status()).toBe(200);
  await page.getByRole("button", { name: "My Passport", exact: true }).click();
  const historySummary = page.getByText("Detailed challenge and interest history");
  await historySummary.click();
  const history = page.locator("details").filter({ has: historySummary });
  await expect(history.getByText("Synthetic human feedback").first()).toBeVisible();
  await expect(history.getByText("Human-reviewed feedback").first()).toBeVisible();
  await page.screenshot({ path: "/tmp/future-skills-adventure-review/10-reviewed-project.png", fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Open navigation menu" }).click();
  await expect(page.getByRole("navigation", { name: "Main navigation" })).toBeVisible();
  await page.getByRole("button", { name: "Close navigation menu" }).click();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: "/tmp/future-skills-adventure-review/11-mobile-navigation.png", fullPage: true });
});

test("responsive adventure views in light and dark", async ({ page }) => {
  test.setTimeout(120000);
  page.setDefaultTimeout(15000);
  page.on("dialog", (dialog) => dialog.accept());
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.hostname === "127.0.0.1" && url.port === "5199" ? route.continue() : route.abort();
  });
  await mockSupabaseLogin(page, {
    profile: { role: "student", grade: "Grade 8", username: "Synthetic student" },
    authProfile: { grade: "Grade 8" },
  });
  await page.route((url) => ["localhost", "127.0.0.1"].includes(url.hostname) && url.port === "8000" && url.pathname.startsWith("/api/future-skills"), (route) => {
    const url = new URL(route.request().url());
    url.hostname = "127.0.0.1";
    url.port = "8064";
    return route.continue({ url: url.toString(), headers: { ...route.request().headers(), authorization: "Bearer fixture-student-8" } });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("http://127.0.0.1:5199/");
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await page.locator("#login-username").fill("student@example.com");
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();

  async function capture(name) {
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      if (width === 390) {
        const sidebar = page.locator("aside.sidebar");
        if (await sidebar.evaluate((element) => element.classList.contains("mobile-open"))) {
          await page.getByRole("button", { name: "Close navigation menu" }).click();
        }
        await expect(sidebar).not.toHaveClass(/mobile-open/);
        await expect.poll(async () => {
          const box = await page.getByRole("button", { name: "Close navigation menu" }).boundingBox();
          return !box || box.x + box.width <= 0;
        }).toBe(true);
      }
      for (const theme of ["light", "dark"]) {
        const toggle = page.getByRole("button", { name: theme === "light" ? "☀️ Light" : "🌙 Dark" });
        if (await toggle.isVisible()) await toggle.click();
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await page.screenshot({ path: `/tmp/future-skills-adventure-review/matrix-${name}-${width}-${theme}.png`, fullPage: true });
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    const light = page.getByRole("button", { name: "☀️ Light" });
    if (await light.isVisible()) await light.click();
  }

  await expect(page.getByRole("button", { name: "Skill Quests", exact: true })).toBeVisible();
  await capture("compass");
  await page.getByRole("button", { name: "Skill Quests", exact: true }).click();
  await expect(page.getByLabel("Filter by track")).toBeVisible();
  await capture("quest-map");
  const quest = page.locator("article").filter({ has: page.getByRole("heading", { name: "Spot the AI Mistake", exact: true }) });
  await quest.getByRole("button", { name: "View Results" }).click();
  await expect(page.getByRole("heading", { name: "Adventure complete!" })).toBeVisible();
  await capture("results");
  await page.getByRole("button", { name: "Start a new attempt" }).click();
  await expect(page.getByRole("radio", { name: "All 20 students use reusable bottles." })).toBeVisible();
  await capture("workspace");
  await page.getByRole("button", { name: "My Passport", exact: true }).click();
  await expect(page.getByRole("heading", { name: "My interest galaxy" })).toBeVisible();
  await capture("passport");
});
