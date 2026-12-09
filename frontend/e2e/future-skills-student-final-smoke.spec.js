import { mkdir } from "node:fs/promises";
import { test, expect } from "@playwright/test";
import { mockSupabaseLogin } from "./support/mockAuth.js";

test.use({ hasTouch: true });

test("one disposable student journey", async ({ page, request }) => {
  test.setTimeout(240000);
  page.setDefaultTimeout(15000);
  const output = "/tmp/future-skills-student-final-20261205";
  await mkdir(output, { recursive: true });
  page.on("dialog", (dialog) => dialog.accept());
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.hostname === "127.0.0.1" && url.port === "5217" ? route.continue() : route.abort();
  });
  await mockSupabaseLogin(page, {
    profile: { role: "student", grade: "Grade 8", username: "Synthetic student" },
    authProfile: { grade: "Grade 8" },
  });
  await page.route((url) => ["localhost", "127.0.0.1"].includes(url.hostname) &&
    ["8000", "8001", "8049"].includes(url.port) && url.pathname.startsWith("/api/future-skills"), (route) => {
    const url = new URL(route.request().url());
    url.hostname = "127.0.0.1";
    url.port = "8097";
    return route.continue({ url: url.toString(), headers: { ...route.request().headers(), authorization: "Bearer fixture-student-8" } });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("http://127.0.0.1:5217/");
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await page.locator("#login-username").fill("student@example.com");
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await page.getByRole("button", { name: "Start assessment" }).click();

  async function complete(preferred) {
    for (let i = 0; i < 25; i++) {
      await expect(page.getByText(`Question ${i + 1} of 25`, { exact: true })).toBeVisible();
      await page.getByRole("radio", { name: preferred.includes(i % 5) ? "Very interested" : "A little interested", exact: true }).check();
      const response = i === 24 ? page.waitForResponse((r) => r.url().includes("/assessment/complete") && r.request().method() === "POST") : null;
      await page.getByRole("button", { name: i === 24 ? "See my results" : "Next", exact: true }).click();
      if (response) {
        const completed = await response;
        expect(completed.ok()).toBeTruthy();
        return completed.json();
      }
    }
  }

  const first = await complete([0, 1]);
  await expect(page.getByRole("heading", { name: "My Interest Galaxy" })).toBeVisible();
  const assessmentResponse = await request.get("http://127.0.0.1:8097/api/future-skills/assessment", { headers: { authorization: "Bearer fixture-student-8" } });
  expect(assessmentResponse.ok()).toBeTruthy();
  const assessment = await assessmentResponse.json();
  await page.getByText("How interest labels work and exact scores").click();
  const band = (score) => score < 25 ? "Exploring" : score < 50 ? "Curious" : score < 75 ? "Growing interest" : "Strong interest";
  for (const category of assessment.questionnaire.categories) {
    const score = first.assessment.scores[category.key];
    const card = page.locator(`.fs-compass-interest.fs-compass-${category.key}`);
    await expect(card.locator(".fs-compass-meter-heading span")).toHaveText(band(score));
    const widths = await card.locator(".fs-compass-meter").evaluate((e) => ({ track: e.getBoundingClientRect().width, fill: e.firstElementChild.getBoundingClientRect().width }));
    expect(Math.abs(widths.fill - widths.track * score / 100)).toBeLessThan(1);
    await expect(page.locator(".fs-compass table tr").filter({ hasText: category.label }).locator("td")).toHaveText(String(score));
    await expect(card.locator(".fs-compass-meter-heading span")).toHaveCount(1);
  }
  await page.getByText("How interest labels work and exact scores").click();
  await page.getByText("See recommended quests").click();
  await expect(page.locator(".fs-compass-recommendations article").first()).toBeVisible();

  for (const [width, theme] of [[1440, "light"], [390, "light"], [390, "dark"], [1440, "dark"]]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    if (theme === "dark" && !(await page.locator("body").evaluate((e) => e.classList.contains("dark-mode")))) await page.getByRole("button", { name: "🌙 Dark" }).click();
    if (width === 390 && await page.locator("aside.sidebar").evaluate((e) => e.classList.contains("mobile-open"))) await page.getByRole("button", { name: "Close navigation menu" }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    for (const image of await page.locator(".fs-compass-world img").all()) {
      await image.scrollIntoViewIfNeeded();
      await expect.poll(() => image.evaluate((e) => e.complete && e.naturalWidth > 0)).toBe(true);
      const geometry = await image.evaluate((e) => ({ rendered: e.getBoundingClientRect().width / e.getBoundingClientRect().height, intrinsic: e.naturalWidth / e.naturalHeight }));
      expect(Math.abs(geometry.rendered - geometry.intrinsic)).toBeLessThan(0.02);
    }
    await page.screenshot({ path: `${output}/compass-${width}-${theme}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("button", { name: "Retake assessment" }).click();
  const second = await complete([4]);
  expect(second.requires_path_confirmation).toBe(true);
  await page.getByText("View and compare interest history").click();
  await expect(page.getByRole("heading", { name: /Check-in 1/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Check-in 2/ })).toBeVisible();
  await expect(page.locator(".fs-compass-history")).toContainText("current");
  await page.screenshot({ path: `${output}/history.png`, fullPage: true });
  await page.getByRole("button", { name: "Explore Skill Quests" }).click();
  await expect(page.locator(".fs-map-world").first()).toBeVisible();
  await page.screenshot({ path: `${output}/map.png`, fullPage: true });
  await page.locator(".fs-map-world.fs-scene-tech_ai").click();
  await page.getByRole("button", { name: "Explore AI City", exact: true }).click();
  await page.screenshot({ path: `${output}/ai-city.png`, fullPage: true });
  await page.getByRole("button", { name: /Select quest .*Spot the AI Mistake/ }).click();
  await page.locator(".fs-world-selected").getByRole("button", { name: /Start quest|Open quest/ }).click();
  await page.getByRole("radio", { name: "All 20 students use reusable bottles." }).check();
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Draft saved successfully.")).toBeVisible();
  await page.getByRole("button", { name: "← Back to world" }).click();
  await page.getByRole("button", { name: /Select quest .*Spot the AI Mistake/ }).click();
  await page.locator(".fs-world-selected").getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("radio", { name: "All 20 students use reusable bottles." })).toBeChecked();
  await page.screenshot({ path: `${output}/objective-draft.png`, fullPage: true });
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
  await page.screenshot({ path: `${output}/results.png`, fullPage: true });
  await page.getByRole("button", { name: "View My Passport" }).click();
  await expect(page.getByRole("heading", { name: "My Skills Passport" })).toBeVisible();
  await page.screenshot({ path: `${output}/passport.png`, fullPage: true });

  await page.getByRole("button", { name: "Skill Quests", exact: true }).click();
  await page.locator(".fs-map-world.fs-scene-tech_ai").click();
  await page.getByRole("button", { name: "Explore AI City", exact: true }).click();
  await page.getByRole("button", { name: /Select quest .*Design My Study Planner App/ }).click();
  await page.locator(".fs-world-selected").getByRole("button", { name: /Start quest|Open quest/ }).click();
  await page.getByRole("textbox", { name: "Your written work" }).fill("A synthetic study planner project.");
  await page.getByRole("button", { name: "Save draft" }).click();
  const submissionResponse = page.waitForResponse((r) => r.url().includes("/submit") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Submit saved draft" }).click();
  expect((await submissionResponse).ok()).toBeTruthy();
  await expect(page.getByText(/Pending human review/)).toBeVisible();
  const queueResponse = await request.get("http://127.0.0.1:8097/api/admin/future-skills/reviews?status=pending", { headers: { authorization: "Bearer fixture-admin" } });
  expect(queueResponse.ok()).toBeTruthy();
  const queue = await queueResponse.json();
  const item = queue.items.find((entry) => entry.submission.challenge.title === "Design My Study Planner App");
  expect(item).toBeTruthy();
  const criteria = item.submission.rubric.criteria.map((criterion, index) => ({ label: criterion.label, score: index === 0 ? 1 : null, evidence: index === 0 ? "Synthetic review evidence" : "" }));
  const review = await request.post(`http://127.0.0.1:8097/api/admin/future-skills/submissions/${item.submission.id}/review`, { headers: { authorization: "Bearer fixture-admin" }, data: { criteria, feedback: "Synthetic human review feedback." } });
  expect(review.ok()).toBeTruthy();
  await page.getByRole("button", { name: "My Passport", exact: true }).click();
  await expect(page.getByText("Reviewed", { exact: true }).first()).toBeVisible();
  await page.screenshot({ path: `${output}/reviewed-passport.png`, fullPage: true });
});
