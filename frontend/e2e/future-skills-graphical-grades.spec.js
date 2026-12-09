import { test, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import process from "node:process";
import { mockSupabaseLogin } from "./support/mockAuth.js";

const frontendPort = process.env.FUTURE_SKILLS_FRONTEND_PORT || "5247";
const fixturePort = process.env.FUTURE_SKILLS_FIXTURE_PORT || "8117";
const worlds = [
  ["tech_ai", "AI City", ["T02", "T03", "T04", "T01"]],
  ["creativity", "Imagination Island", ["C01", "C02", "C03", "C04"]],
  ["communication", "Communication Bridge", ["M01", "M02", "M03", "M04"]],
  ["enterprise", "Enterprise Village", ["E01", "E02", "E03", "E04"]],
  ["analysis", "Discovery Observatory", ["P02", "P03", "P04", "P01"]],
  ["collaboration", "Teamwork Base", ["L01", "L02", "L03", "L04"]],
];

for (const grade of [5, 8, 12]) {
  test(`grade ${grade}: eligible worlds and markers`, async ({ page, request }) => {
    test.setTimeout(240000);
    page.setDefaultTimeout(15000);
    const output = process.env.FUTURE_SKILLS_EVIDENCE_DIR || "/tmp/future-skills-graphical-grade-review-20261205";
    await mkdir(output, { recursive: true });
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      return url.hostname === "127.0.0.1" && url.port === frontendPort ? route.continue() : route.abort();
    });
    await mockSupabaseLogin(page, {
      profile: { role: "student", grade: `Grade ${grade}`, username: `Synthetic grade ${grade}` },
      authProfile: { grade: `Grade ${grade}` },
    });
    await page.route((url) => ["localhost", "127.0.0.1"].includes(url.hostname) &&
      ["8000", "8001", "8049"].includes(url.port) && url.pathname.startsWith("/api/future-skills"), (route) => {
      const url = new URL(route.request().url());
      url.hostname = "127.0.0.1";
      url.port = fixturePort;
      return route.continue({ url: url.toString(), headers: { ...route.request().headers(), authorization: `Bearer fixture-student-${grade}` } });
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`http://127.0.0.1:${frontendPort}/`);
    await page.getByRole("button", { name: "Login", exact: true }).click();
    await page.locator("#login-username").fill("student@example.com");
    await page.locator("#login-password").fill("fixture-only");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
    await page.getByRole("button", { name: "Start assessment" }).click();
    for (let index = 0; index < 25; index++) {
      await expect(page.getByText(`Question ${index + 1} of 25`, { exact: true })).toBeVisible();
      await page.getByRole("radio", { name: "Not sure yet", exact: true }).check();
      await page.getByRole("button", { name: index === 24 ? "See my results" : "Next", exact: true }).click();
    }
    await expect(page.getByRole("heading", { name: "Your Interest Web" })).toBeVisible();
    await page.screenshot({ path: `${output}/grade-${grade}-1440-light.png`, fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    if (await page.locator("aside.sidebar").evaluate((element) => element.classList.contains("mobile-open"))) {
      await page.getByRole("button", { name: "Close navigation menu" }).click();
    }
    await page.getByRole("button", { name: "🌙 Dark" }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `${output}/grade-${grade}-390-dark.png`, fullPage: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole("button", { name: "Explore Skill Quests" }).click();
    const response = await request.get(`http://127.0.0.1:${fixturePort}/api/future-skills/challenges`, {
      headers: { authorization: `Bearer fixture-student-${grade}` },
    });
    expect(response.ok()).toBeTruthy();
    const catalog = (await response.json()).challenges;
    expect(catalog.every((quest) => quest.grade_min <= grade && quest.grade_max >= grade)).toBe(true);
    for (const [key, title, ids] of worlds) {
      await page.getByRole("button", { name: `Explore ${title}`, exact: true }).click();
      await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
      const quests = catalog.filter((quest) => quest.track === key);
      const markers = page.locator(".fs-world-environment .fs-world-stop");
      await expect(markers).toHaveCount(4);
      for (let index = 0; index < 4; index++) {
        const quest = quests.find((item) => item.id === ids[index]);
        await markers.nth(index).click();
        if (!quest) {
          await expect(page.getByRole("status").filter({ hasText: `Quest ${index + 1} is unavailable` })).toBeVisible();
          continue;
        }
        await expect(page.getByRole("region", { name: "Mission briefing" }).getByRole("heading", { name: quest.title, exact: true })).toBeVisible();
        await page.getByRole("button", { name: "← Back to world" }).click();
        await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
      }
      await page.getByRole("button", { name: "← Adventure Map" }).click();
    }
  });
}
