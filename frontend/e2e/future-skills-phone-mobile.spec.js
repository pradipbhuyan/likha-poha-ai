import { mkdir } from "node:fs/promises";
import { test, expect } from "@playwright/test";
import { mockSupabaseLogin } from "./support/mockAuth.js";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

test("mobile phone designers support touch and draft resume", async ({ page }) => {
  test.setTimeout(120000);
  const output = "/tmp/fs-stage3-mobile-owner-review";
  await mkdir(output, { recursive: true });
  await page.route("**/*", (route) => {
    const u = new URL(route.request().url());
    return u.hostname === "127.0.0.1" && u.port === "5299" ? route.continue() : route.abort();
  });
  await mockSupabaseLogin(page, {
    profile: { role: "student", grade: "Grade 8", username: "Synthetic student" },
    authProfile: { grade: "Grade 8" },
  });
  await page.route((u) => ["localhost", "127.0.0.1"].includes(u.hostname) &&
    ["8000", "8001", "8049"].includes(u.port) && u.pathname.startsWith("/api/future-skills"), (route) => {
    const u = new URL(route.request().url());
    u.hostname = "127.0.0.1";
    u.port = "8109";
    return route.continue({ url: u.toString(), headers: { ...route.request().headers(), authorization: "Bearer fixture-student-8" } });
  });
  await page.goto("http://127.0.0.1:5299/");
  await page.getByRole("button", { name: "Login", exact: true }).tap();
  await page.locator("#login-username").fill("student@example.com");
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).tap();
  const open = page.getByRole("button", { name: "Open navigation menu" });
  const close = page.getByRole("button", { name: "Close navigation menu" });
  await open.tap();
  await close.tap();
  await expect.poll(async () => (await close.boundingBox())?.x).toBeLessThan(0);
  await open.tap();
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).tap();
  await expect.poll(async () => (await close.boundingBox())?.x).toBeLessThan(0);
  await page.getByRole("button", { name: "Start assessment" }).tap();
  for (let i = 0; i < 25; i++) {
    await expect(page.getByText(`Question ${i + 1} of 25`, { exact: true })).toBeVisible();
    await page.getByRole("radio", { name: "Not sure yet", exact: true }).check();
    await page.getByRole("button", { name: i === 24 ? "See my results" : "Next", exact: true }).tap();
  }
  await page.getByRole("button", { name: "Explore Skill Quests" }).tap();
  await page.getByRole("button", { name: "Explore AI City", exact: true }).tap();
  const quest = page.getByRole("button", { name: /Open quest 1: Design My Study Planner App/ }).first();
  await quest.tap();
  await page.getByRole("button", { name: "Next stage" }).tap();
  await page.getByRole("button", { name: "Next stage" }).tap();
  await expect(page.locator(".fs-phone-designer")).toHaveCount(3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const n of [1, 2, 3]) {
    const name = page.getByLabel(`Screen ${n} name`);
    await name.tap();
    await name.fill(`Review screen ${n}`);
    const purpose = page.getByLabel(`Screen ${n} purpose`);
    await purpose.tap();
    await purpose.fill(`Purpose ${n}`);
    await page.getByRole("button", { name: `Add element to screen ${n}` }).tap();
    const element = page.getByLabel(`Screen ${n} element 1 label`);
    await element.tap();
    await element.fill(`Task ${n}`);
    await expect(page.getByRole("region", { name: `Screen ${n} preview` })).toContainText(`Task ${n}`);
    await element.fill(`Edited task ${n}`);
    await expect(page.getByRole("region", { name: `Screen ${n} preview` })).toContainText(`Edited task ${n}`);
  }
  await page.getByRole("button", { name: "Remove screen 1 element 1" }).tap();
  await expect(page.getByRole("region", { name: "Screen 1 preview" })).not.toContainText("Edited task 1");
  await page.getByRole("button", { name: "Add element to screen 1" }).tap();
  await page.getByLabel("Screen 1 element 1 label").fill("Restored element");
  for (const n of [1, 2, 3]) {
    await page.locator(".fs-phone-designer").nth(n - 1).screenshot({ path: `${output}/mobile-screen-${n}.png` });
  }
  await page.getByRole("button", { name: "Next stage" }).tap();
  await page.getByRole("button", { name: "Previous stage" }).tap();
  await page.getByRole("button", { name: "Save draft" }).tap();
  await expect(page.getByText("Draft saved successfully.")).toBeVisible();
  await page.getByRole("button", { name: "← Back to world" }).tap();
  await quest.tap();
  await page.getByRole("button", { name: "Next stage" }).tap();
  await page.getByRole("button", { name: "Next stage" }).tap();
  for (const n of [1, 2, 3]) {
    await expect(page.getByLabel(`Screen ${n} name`)).toHaveValue(`Review screen ${n}`);
    await expect(page.getByLabel(`Screen ${n} purpose`)).toHaveValue(`Purpose ${n}`);
    await expect(page.getByLabel(`Screen ${n} element 1 label`)).toHaveValue(n === 1 ? "Restored element" : `Edited task ${n}`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator(".fs-planner-screens").screenshot({ path: `${output}/desktop-reopened.png` });
});
