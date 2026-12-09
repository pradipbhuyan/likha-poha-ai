import { mkdir } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { mockSupabaseLogin } from "./support/mockAuth.js";

test("Imagination Island introductions load matching art on desktop and mobile", async ({ page }) => {
  test.setTimeout(90000);
  const output = "/tmp/imagination-island-review";
  await mkdir(output, { recursive: true });
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.hostname === "127.0.0.1" && url.port === "5299" ? route.continue() : route.abort();
  });
  await mockSupabaseLogin(page, {
    profile: { role: "student", grade: "Grade 8", username: "Synthetic student" },
    authProfile: { grade: "Grade 8" },
  });
  await page.route((url) => ["localhost", "127.0.0.1"].includes(url.hostname) &&
    ["8000", "8001", "8049"].includes(url.port) && url.pathname.startsWith("/api/future-skills"), (route) => {
    const url = new URL(route.request().url());
    url.hostname = "127.0.0.1";
    url.port = "8109";
    return route.continue({ url: url.toString(), headers: { ...route.request().headers(), authorization: "Bearer fixture-student-8" } });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("http://127.0.0.1:5299/");
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await page.locator("#login-username").fill("student@example.com");
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Continue My Path" })).toBeVisible();
  await page.getByRole("button", { name: "Skill Quests", exact: true }).click();
  await page.getByRole("button", { name: "Explore Imagination Island", exact: true }).click();
  const titles = ["Redesign the School Bag", "Invent a Learning Game", "Design an Inclusive Classroom", "Three Ways to Save Water"];
  for (let index = 0; index < titles.length; index++) {
    const id = `C0${index + 1}`;
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole("button", { name: new RegExp(`Open quest ${index + 1}: ${titles[index]}`) }).first().click();
    const briefing = page.locator(".fs-quest-briefing");
    await expect(briefing.getByRole("heading", { name: titles[index] })).toBeVisible();
    const image = briefing.locator("img");
    await expect(image).toHaveAttribute("src", `/future-skills/art/quests/imagination-island/${id}-hero.webp`);
    await expect.poll(() => image.evaluate((img) => img.complete && img.naturalWidth === 1280 && img.naturalHeight === 720)).toBe(true);
    await briefing.screenshot({ path: `${output}/${id}-desktop.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    const close = page.getByRole("button", { name: "Close navigation menu" });
    await page.waitForTimeout(700);
    const box = await close.boundingBox();
    if (box && box.x >= 0 && box.x < 390) await close.click();
    await expect.poll(async () => (await close.boundingBox())?.x).toBeLessThan(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await briefing.screenshot({ path: `${output}/${id}-mobile.png` });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole("button", { name: "← Back to world" }).click();
  }
});
