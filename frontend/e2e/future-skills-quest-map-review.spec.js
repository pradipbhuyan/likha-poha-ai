import { mkdir } from "node:fs/promises";
import { test, expect } from "@playwright/test";
import { mockSupabaseLogin } from "./support/mockAuth.js";

test.use({ hasTouch: true });

test("illustrated quest map on disposable fixture", async ({ page }) => {
  test.setTimeout(120000);
  page.setDefaultTimeout(15000);
  const output = "/tmp/future-skills-map-review";
  await mkdir(output, { recursive: true });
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
  page.on("dialog", (dialog) => dialog.accept());
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("http://127.0.0.1:5199/");
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await page.locator("#login-username").fill("student@example.com");
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await page.getByRole("button", { name: "Skill Quests", exact: true }).click();
  await expect(page.locator(".fs-map-world")).toHaveCount(6);
  await expect(page.locator(".fs-quest-card")).toHaveCount(0);
  await page.screenshot({ path: `${output}/overview-desktop-light.png`, fullPage: true });
  await page.locator(".fs-map-next").screenshot({ path: `${output}/recommended.png` });
  for (const key of ["tech_ai", "creativity", "communication", "enterprise", "analysis", "collaboration"]) {
    await page.locator(`.fs-map-world.fs-scene-${key}`).screenshot({ path: `${output}/world-${key}.png` });
  }
  const city = page.getByRole("button", { name: /AI City/ });
  await city.focus();
  await expect(city).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "AI City" })).toBeVisible();
  const ai = page.locator(".fs-quest-card").filter({ has: page.getByRole("heading", { name: "Spot the AI Mistake" }) });
  await expect(ai).toBeVisible();
  await page.screenshot({ path: `${output}/selected-world-desktop.png`, fullPage: true });
  await page.getByRole("button", { name: "🌙 Dark" }).click();
  await page.screenshot({ path: `${output}/selected-world-desktop-dark.png`, fullPage: true });
  await page.getByRole("button", { name: "☀️ Light" }).click();
  await ai.getByRole("button", { name: "View Results" }).click();
  await expect(page.getByRole("heading", { name: "Adventure complete!" })).toBeVisible();
  await page.getByRole("button", { name: "Skill Quests", exact: true }).click();
  await page.getByRole("button", { name: /Discovery Observatory/ }).click();
  const water = page.locator(".fs-quest-card").filter({ has: page.getByRole("heading", { name: "The Water Leak Detective" }) });
  await expect(water).toBeVisible();
  await water.getByRole("button", { name: /Start quest|Continue|View Results/ }).click();
  await expect(page.getByRole("heading", { name: /The Water Leak Detective|Adventure complete!/ })).toBeVisible();
  await page.getByRole("button", { name: "My Passport", exact: true }).click();
  await expect(page.getByRole("heading", { name: "My Skills Passport" })).toBeVisible();
  await page.getByRole("button", { name: "Skill Quests", exact: true }).click();
  await page.getByRole("button", { name: "🌙 Dark" }).click();
  await page.screenshot({ path: `${output}/overview-desktop-dark.png`, fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  const sidebar = page.locator("aside.sidebar");
  if (await sidebar.evaluate((element) => element.classList.contains("mobile-open"))) {
    await page.getByRole("button", { name: "Close navigation menu" }).click();
  }
  await expect(sidebar).not.toHaveClass(/mobile-open/);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: `${output}/overview-mobile-dark.png`, fullPage: true });
  await page.getByRole("button", { name: "☀️ Light" }).click();
  await page.evaluate(() => window.scrollTo(0, 0));
  const nextBox = await page.locator(".fs-map-next").boundingBox();
  const nextText = await page.locator(".fs-map-next > div:nth-child(2)").boundingBox();
  expect(nextText.width).toBeGreaterThan(150);
  expect(nextBox.y).toBeLessThan(844);
  await page.screenshot({ path: `${output}/mobile-first-screen.png` });
  await page.screenshot({ path: `${output}/overview-mobile-light.png`, fullPage: true });
  await page.getByRole("button", { name: /AI City/ }).tap();
  await expect(page.getByRole("heading", { name: "AI City" })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: `${output}/selected-world-mobile-light.png`, fullPage: true });
  await page.getByRole("button", { name: "🌙 Dark" }).click();
  await page.screenshot({ path: `${output}/selected-world-mobile-dark.png`, fullPage: true });
  await ai.scrollIntoViewIfNeeded();
  await ai.screenshot({ path: `${output}/quest-card-mobile-dark.png` });
});
