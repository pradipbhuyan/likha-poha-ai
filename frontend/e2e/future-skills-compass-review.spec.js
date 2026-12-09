import { mkdir } from "node:fs/promises";
import { test, expect } from "@playwright/test";
import { mockSupabaseLogin } from "./support/mockAuth.js";

test.use({ hasTouch: true });

test("grade 8 Compass preserves interests, pathway consent and history", async ({ page }) => {
  test.setTimeout(180000);
  page.setDefaultTimeout(15000);
  const warnings = [];
  page.on("console", (message) => { if (/negative.*(width|height)|width.*-1|height.*-1/i.test(message.text())) warnings.push(message.text()); });
  await mkdir("/tmp/future-skills-compass-review", { recursive: true });
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.hostname === "127.0.0.1" && url.port === "5209" ? route.continue() : route.abort();
  });
  await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8", username: "Synthetic student" }, authProfile: { grade: "Grade 8" } });
  await page.route((url) => ["localhost", "127.0.0.1"].includes(url.hostname) && ["8000", "8001", "8049"].includes(url.port) && url.pathname.startsWith("/api/future-skills"), (route) => {
    const url = new URL(route.request().url());
    url.hostname = "127.0.0.1"; url.port = "8074";
    return route.continue({ url: url.toString(), headers: { ...route.request().headers(), authorization: "Bearer fixture-student-8" } });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("http://127.0.0.1:5209/");
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await page.locator("#login-username").fill("student@example.com");
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await page.getByRole("button", { name: "Start assessment" }).click();

  async function complete(preferred) {
    for (let i = 0; i < 25; i++) {
      await expect(page.getByText(`Question ${i + 1} of 25`, { exact: true })).toBeVisible();
      await page.getByRole("radio", { name: i % 5 === preferred ? "Very interested" : "A little interested", exact: true }).check();
      const response = i === 24 ? page.waitForResponse((r) => r.url().includes("/assessment/complete") && r.request().method() === "POST") : null;
      await page.getByRole("button", { name: i === 24 ? "See my results" : "Next", exact: true }).click();
      if (response) return (await response).json();
    }
  }
  const first = await complete(0);
  await expect(page.getByRole("heading", { name: "My Interest Galaxy" })).toBeVisible();
  await expect(page.locator(".fs-compass-meter")).toHaveCount(5);
  await expect(page.locator("#fs-compass-path-heading")).toHaveText(first.path.title);
  await page.getByText("How interest labels work and exact scores").focus();
  await page.keyboard.press("Enter");
  for (const score of Object.values(first.assessment.scores)) await expect(page.locator(".fs-compass table")).toContainText(String(score));
  await page.getByText("How interest labels work and exact scores").click();

  for (const [width, theme] of [[1440, "light"], [390, "light"], [390, "dark"], [1440, "dark"]]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    if (theme === "dark" && !(await page.locator("body").evaluate((e) => e.classList.contains("dark-mode")))) await page.getByRole("button", { name: "🌙 Dark" }).click();
    if (width === 390) {
      const sidebar = page.locator("aside.sidebar");
      if (await sidebar.evaluate((e) => e.classList.contains("mobile-open"))) await page.getByRole("button", { name: "Close navigation menu" }).click();
      await expect.poll(async () => {
        const box = await page.getByRole("button", { name: "Close navigation menu" }).boundingBox();
        return !box || box.x + box.width <= 0;
      }).toBe(true);
    }
    if (theme === "dark") await expect(page.locator(".fs-compass-interest .fs-world-icon svg").first()).toHaveCSS("color", "rgb(29, 78, 216)");
    await page.locator(".fs-compass-path").scrollIntoViewIfNeeded();
    for (const image of await page.locator(".fs-compass-world img").all()) await expect.poll(() => image.evaluate((e) => e.complete && e.naturalWidth > 0)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `/tmp/future-skills-compass-review/compass-${width}-${theme}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("button", { name: "Retake assessment" }).click();
  const second = await complete(4);
  expect(second.requires_path_confirmation).toBe(true);
  expect(second.path.title).toBe(first.path.title);
  await expect(page.locator("#fs-compass-path-heading")).toHaveText(first.path.title);
  await expect(page.getByText(`New suggested path: ${second.suggested_path.title}`)).toBeVisible();
  await page.getByText("View and compare interest history").click();
  await expect(page.getByRole("heading", { name: /Check-in 1/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Check-in 2/ })).toBeVisible();
  await expect(page.locator(".fs-compass-history")).toContainText("current");
  await page.getByRole("button", { name: "Use suggested path" }).click();
  await expect(page.locator("#fs-compass-path-heading")).toHaveText(second.suggested_path.title);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Explore Skill Quests" }).tap();
  await expect(page.locator(".fs-map-world").first()).toBeVisible();
  expect(warnings).toEqual([]);
});
