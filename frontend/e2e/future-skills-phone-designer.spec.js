import { mkdir } from "node:fs/promises";
import { test, expect } from "@playwright/test";
import { mockSupabaseLogin } from "./support/mockAuth.js";

test("phone designs persist in a disposable fixture", async ({ page }) => {
  test.setTimeout(180000);
  const output = "/tmp/fs-stage3-evidence";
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
    url.port = "8099";
    return route.continue({ url: url.toString(), headers: { ...route.request().headers(), authorization: "Bearer fixture-student-8" } });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("http://127.0.0.1:5299/");
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await page.locator("#login-username").fill("student@example.com");
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await page.getByRole("button", { name: "Start assessment" }).click();
  for (let i = 0; i < 25; i++) {
    await expect(page.getByText(`Question ${i + 1} of 25`, { exact: true })).toBeVisible();
    await page.getByRole("radio", { name: "Not sure yet", exact: true }).check();
    await page.getByRole("button", { name: i === 24 ? "See my results" : "Next", exact: true }).click();
  }
  await page.getByRole("button", { name: "Explore Skill Quests" }).click();
  await page.getByRole("button", { name: "Explore AI City", exact: true }).click();
  const quest = page.getByRole("button", { name: /Open quest 1: Design My Study Planner App/ }).first();
  await quest.click();
  await page.getByRole("button", { name: "Next stage" }).click();
  await page.getByRole("button", { name: "Next stage" }).click();
  await expect(page.locator(".fs-phone-designer")).toHaveCount(3);
  await page.locator(".fs-planner-screens").screenshot({ path: `${output}/desktop.png` });
  for (const n of [1, 2, 3]) {
    await page.getByLabel(`Screen ${n} name`).fill(`Screen name ${n}`);
    await page.getByLabel(`Screen ${n} purpose`).fill(`Screen purpose ${n}`);
    await page.getByRole("button", { name: `Add element to screen ${n}` }).click();
    await page.getByLabel(`Screen ${n} element 1 label`).fill(`Element ${n}`);
    await expect(page.getByRole("region", { name: `Screen ${n} preview` })).toContainText(`Screen name ${n}`);
    await expect(page.getByRole("region", { name: `Screen ${n} preview` })).toContainText(`Screen purpose ${n}`);
    await expect(page.getByRole("region", { name: `Screen ${n} preview` })).toContainText(`Element ${n}`);
  }
  await page.getByLabel("Screen 1 element 1 type").selectOption("checklist");
  await page.locator(".fs-planner-screens").screenshot({ path: `${output}/edited-desktop.png` });
  await page.setViewportSize({ width: 390, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.locator(".fs-planner-screens").screenshot({ path: `${output}/mobile.png` });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Draft saved successfully.")).toBeVisible();
  await page.getByRole("button", { name: "← Back to world" }).click();
  await quest.click();
  await page.getByRole("button", { name: "Next stage" }).click();
  await page.getByRole("button", { name: "Next stage" }).click();
  for (const n of [1, 2, 3]) {
    await expect(page.getByLabel(`Screen ${n} name`)).toHaveValue(`Screen name ${n}`);
    await expect(page.getByLabel(`Screen ${n} purpose`)).toHaveValue(`Screen purpose ${n}`);
    await expect(page.getByLabel(`Screen ${n} element 1 label`)).toHaveValue(`Element ${n}`);
  }
  await expect(page.getByLabel("Screen 1 element 1 type")).toHaveValue("checklist");
  await page.locator(".fs-planner-screens").screenshot({ path: `${output}/reopened.png` });
});
