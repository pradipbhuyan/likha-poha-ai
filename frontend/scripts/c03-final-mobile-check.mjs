import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mockSupabaseLogin } from "../e2e/support/mockAuth.js";

const dir = await mkdtemp(join(tmpdir(), "c03-final-mobile-"));
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
try {
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.hostname === "127.0.0.1" && url.port === "5319" ? route.continue() : route.abort();
  });
  await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8", username: "Synthetic mobile review" }, authProfile: { grade: "Grade 8" } });
  await page.route((url) => ["localhost", "127.0.0.1"].includes(url.hostname) && ["8000", "8001", "8049"].includes(url.port) && url.pathname.startsWith("/api/future-skills"), (route) => {
    if (route.request().method() !== "GET") return route.abort();
    const url = new URL(route.request().url());
    url.hostname = "127.0.0.1"; url.port = "61983";
    return route.continue({ url: url.toString(), headers: { ...route.request().headers(), authorization: "Bearer fixture-student-8" } });
  });
  await page.goto("http://127.0.0.1:5319/");
  await page.getByRole("button", { name: "Login", exact: true }).tap();
  await page.locator("#login-username").fill("student@example.com");
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).tap();
  await page.getByRole("button", { name: "Open navigation menu" }).tap();
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).tap();
  await page.getByRole("button", { name: "Skill Quests", exact: true }).tap();
  await page.getByRole("button", { name: "Explore Imagination Island", exact: true }).tap();
  await page.getByRole("button", { name: /Open quest 3: Design an Inclusive Classroom/ }).first().tap();
  await page.getByLabel("Classroom scenario or title").waitFor();
  await page.getByRole("button", { name: "Next stage", exact: true }).tap();
  await page.getByLabel("Room size").selectOption("8x6");
  await page.getByRole("button", { name: "Row 2, column 4: Student desk" }).tap();
  await page.getByLabel("Item label").fill("Full mobile label for selected desk");
  assert.equal(await page.getByLabel("Item label").inputValue(), "Full mobile label for selected desk");
  await page.locator(".fs-class-plan summary").click();
  assert.ok((await page.locator(".fs-class-plan details").innerText()).includes("Full mobile label for selected desk"));
  for (const theme of ["light", "dark"]) {
    await page.evaluate((dark) => document.body.classList.toggle("dark-mode", dark), theme === "dark");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    const labels = await page.locator(".fs-class-cell-short").evaluateAll((nodes) => nodes.map((node) => ({
      whiteSpace: getComputedStyle(node).whiteSpace,
      wrap: getComputedStyle(node).overflowWrap,
      height: node.getBoundingClientRect().height,
      lineHeight: parseFloat(getComputedStyle(node).lineHeight),
    })));
    assert.ok(labels.length > 0 && labels.every((v) => v.whiteSpace === "nowrap" && v.wrap === "normal" && v.height <= v.lineHeight + 1));
    await page.locator(".fs-classroom").screenshot({ path: `${dir}/designer-390-${theme}.png` });
  }
  await page.getByRole("button", { name: "4. Improve & review" }).tap();
  await page.locator(".fs-class-review summary").tap();
  assert.ok((await page.locator(".fs-class-review details").innerText()).includes("Full mobile label for selected desk"));
  for (const theme of ["light", "dark"]) {
    await page.evaluate((dark) => document.body.classList.toggle("dark-mode", dark), theme === "dark");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.locator(".fs-classroom").screenshot({ path: `${dir}/review-390-${theme}.png` });
  }
  console.log(`PASS 390px touch selection, in-memory label editing, single-line compact labels, full-label disclosures and no document horizontal overflow in both themes; evidence=${dir}. Visual overlap and readability remain unverified.`);
} catch (error) {
  await page.screenshot({ path: `${dir}/failure.png`, fullPage: true }).catch(() => {});
  console.error(`FAIL evidence=${dir}`, error);
  process.exitCode = 1;
} finally {
  await browser.close();
}
