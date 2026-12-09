import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { mockSupabaseLogin } from "./support/mockAuth.js";

const challenges = JSON.parse(readFileSync(new URL("../../backend/app/future_skills/content/challenges.v1.json", import.meta.url)));
const rubrics = JSON.parse(readFileSync(new URL("../../backend/app/future_skills/content/rubrics.v1.json", import.meta.url)));

for (const [device, viewport] of [
  ["desktop", { width: 1440, height: 900 }],
  ["mobile", { width: 390, height: 844 }],
]) {
  test(`${device}: mocked Admin Studio in the real app shell`, async ({ page }, testInfo) => {
    await page.setViewportSize(viewport);
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (["localhost", "127.0.0.1"].includes(url.hostname) && url.port === "5185") return route.continue();
      return route.abort();
    });
    await mockSupabaseLogin(page, { profile: { role: "admin", username: "Synthetic Admin" } });
    await page.route("**/api/admin/future-skills", (route) => route.fulfill({
      status: 200,
      json: {
        challenges: challenges.challenges, rubrics: rubrics.rubrics,
        audit: [], storage: "volatile_fixture", publication: "simulated",
      },
    }));

    await page.goto("http://127.0.0.1:5185/");
    await page.getByRole("button", { name: "Login", exact: true }).click();
    await page.locator("#login-username").fill("admin@example.com");
    await page.locator("#login-password").fill("synthetic-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Admin Dashboard", exact: true })).toBeVisible({ timeout: 15000 });
    if (device === "mobile") await page.getByRole("button", { name: "Open navigation menu" }).click();
    const content = page.getByRole("button", { name: "Content & Learning", exact: true });
    if (await content.getAttribute("aria-expanded") === "false") await content.click();
    await page.getByRole("button", { name: "Future Skills Studio", exact: true }).click();
    await expect(page.getByText(/Changes and publication are simulated/)).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`${device}-mocked-studio-dashboard.png`), fullPage: true });
    await page.getByRole("button", { name: "Challenge Management", exact: true }).click();
    await page.getByRole("combobox", { name: /Choose a challenge/ }).selectOption("T01:1");
    await expect(page.getByRole("textbox", { name: "Challenge definition (JSON)" })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`${device}-mocked-studio-challenge.png`), fullPage: true });
  });
}
