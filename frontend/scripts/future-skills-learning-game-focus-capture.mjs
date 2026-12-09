/* Read-only C02 focus evidence using a local synthetic submission. */
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { mockSupabaseLogin } from "../e2e/support/mockAuth.js";

const dir = "/tmp/c02-visual-closure-captures";
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.hostname === "127.0.0.1" && url.port === "5319" ? route.continue() : route.abort();
  });
  await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8", username: "Synthetic student" }, authProfile: { grade: "Grade 8" } });
  await page.route((url) => ["localhost", "127.0.0.1"].includes(url.hostname) && ["8000", "8001", "8049"].includes(url.port) && url.pathname.startsWith("/api/future-skills"), (route) => {
    if (route.request().method() !== "GET") throw new Error("Read-only capture must not write fixture data");
    const url = new URL(route.request().url()); url.hostname = "127.0.0.1"; url.port = "8189";
    return route.continue({ url: url.toString(), headers: { ...route.request().headers(), authorization: "Bearer fixture-student-8" } });
  });
  await page.goto("http://127.0.0.1:5319/");
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await page.locator("#login-username").fill("student@example.com");
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await page.getByRole("button", { name: "Skill Quests", exact: true }).click();
  await page.getByRole("button", { name: "Explore Imagination Island", exact: true }).click();
  await page.getByRole("button", { name: /Open quest 2: Invent a Learning Game/ }).first().click();
  await page.getByText(/Pending human review/).waitFor();
  await page.getByRole("button", { name: "Revise your work" }).click();
  const board = page.getByRole("button", { name: "Board game", exact: true });
  assert.equal(await board.getAttribute("aria-pressed"), "true");
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(700);
    const close = page.getByRole("button", { name: "Close navigation menu" });
    const box = await close.count() ? await close.boundingBox() : null;
    if (box && box.x >= 0 && box.x < width) await close.click();
    for (const dark of [false, true]) {
      await page.evaluate((v) => document.body.classList.toggle("dark-mode", v), dark);
      await page.getByLabel("Learning goal").focus();
      await page.keyboard.press("Tab");
      assert.equal(await board.evaluate((el) => el === document.activeElement && el.matches(":focus-visible")), true);
      await board.scrollIntoViewIfNeeded();
      await page.locator(".fs-game-discover fieldset").screenshot({ path: `${dir}/focus-board-context-${width}-${dark ? "dark" : "light"}.png` });
      const nav = page.getByRole("navigation", { name: "Game project stages" });
      await nav.getByRole("button").nth(0).focus();
      await page.keyboard.press("Tab");
      assert.equal(await nav.getByRole("button").nth(1).evaluate((el) => el === document.activeElement && el.matches(":focus-visible")), true);
      await nav.scrollIntoViewIfNeeded();
      await page.locator(".fs-game-workshop").screenshot({ path: `${dir}/focus-stage-context-${width}-${dark ? "dark" : "light"}.png` });
      if (width === 1440) await page.locator(".fs-game-discover").screenshot({ path: `${dir}/discover-context-${width}-${dark ? "dark" : "light"}.png` });
    }
  }
  console.log("PASS: keyboard focus context screenshots captured; no fixture writes");
} finally {
  await browser.close();
}
