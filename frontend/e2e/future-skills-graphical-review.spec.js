import { mkdir } from "node:fs/promises";
import { test, expect } from "@playwright/test";
import { mockSupabaseLogin } from "./support/mockAuth.js";
const MAP_WORLDS = [
  { key: "tech_ai", title: "AI City" },
  { key: "creativity", title: "Imagination Island" },
  { key: "communication", title: "Communication Bridge" },
  { key: "enterprise", title: "Enterprise Village" },
  { key: "analysis", title: "Discovery Observatory" },
  { key: "collaboration", title: "Teamwork Base" },
];

test.use({ hasTouch: true });

test("grade eight direct world and quest navigation with saved interest web", async ({ page, request }) => {
  test.setTimeout(240000);
  page.setDefaultTimeout(15000);
  const output = "/tmp/future-skills-graphical-review-20261205";
  await mkdir(output, { recursive: true });
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.hostname === "127.0.0.1" && url.port === "5247" ? route.continue() : route.abort();
  });
  await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8", username: "Synthetic student" }, authProfile: { grade: "Grade 8" } });
  await page.route((url) => ["localhost", "127.0.0.1"].includes(url.hostname) && ["8000", "8001", "8049"].includes(url.port) && url.pathname.startsWith("/api/future-skills"), (route) => {
    const url = new URL(route.request().url());
    url.hostname = "127.0.0.1";
    url.port = "8117";
    return route.continue({ url: url.toString(), headers: { ...route.request().headers(), authorization: "Bearer fixture-student-8" } });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("http://127.0.0.1:5247/");
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await page.locator("#login-username").fill("student@example.com");
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await page.getByRole("button", { name: "Start assessment" }).click();
  let completed;
  for (let index = 0; index < 25; index++) {
    await expect(page.getByText(`Question ${index + 1} of 25`, { exact: true })).toBeVisible();
    await page.getByRole("radio", { name: index % 5 === 0 ? "Very interested" : "A little interested", exact: true }).check();
    const response = index === 24 ? page.waitForResponse((r) => r.url().includes("/assessment/complete") && r.request().method() === "POST") : null;
    await page.getByRole("button", { name: index === 24 ? "See my results" : "Next", exact: true }).click();
    if (response) completed = await (await response).json();
  }
  await expect(page.getByRole("heading", { name: "Your Interest Web" })).toBeVisible();
  const snapshot = await request.get("http://127.0.0.1:8117/api/future-skills/assessment", { headers: { authorization: "Bearer fixture-student-8" } });
  expect(snapshot.ok()).toBeTruthy();
  const data = await snapshot.json();
  const expected = data.questionnaire.categories.map((category, index) => {
    const angle = -Math.PI / 2 + index * 2 * Math.PI / 5;
    const score = completed.assessment.scores[category.key];
    return [150 + Math.cos(angle) * score, 150 + Math.sin(angle) * score].join(",");
  }).join(" ");
  await expect(page.locator(".fs-interest-web svg polygon").nth(4)).toHaveAttribute("points", expected);
  await page.screenshot({ path: `${output}/compass-1440-light.png`, fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: `${output}/compass-390-light.png`, fullPage: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("button", { name: "Explore Skill Quests" }).click();
  const catalogResponse = await request.get("http://127.0.0.1:8117/api/future-skills/challenges", { headers: { authorization: "Bearer fixture-student-8" } });
  expect(catalogResponse.ok()).toBeTruthy();
  const catalog = (await catalogResponse.json()).challenges;
  for (const world of MAP_WORLDS) {
    await page.getByRole("button", { name: `Explore ${world.title}`, exact: true }).click();
    await expect(page.getByRole("heading", { name: world.title, exact: true })).toBeVisible();
    const quests = catalog.filter((quest) => quest.track === world.key);
    const markers = page.locator(".fs-world-environment .fs-world-stop");
    await expect(markers).toHaveCount(Math.min(quests.length, 4));
    for (let index = 0; index < Math.min(quests.length, 4); index++) {
      await markers.nth(index).click();
      const briefing = page.getByRole("region", { name: "Mission briefing" });
      await expect(briefing.getByRole("heading", { name: quests[index].title, exact: true })).toBeVisible();
      await expect(briefing.locator("img")).toHaveCount(1);
      await briefing.screenshot({ path: `${output}/${quests[index].id}-briefing.png` });
      await page.getByRole("button", { name: "← Back to world" }).click();
      await expect(page.getByRole("heading", { name: world.title, exact: true })).toBeVisible();
    }
    await page.getByRole("button", { name: "← Adventure Map" }).click();
  }
});
