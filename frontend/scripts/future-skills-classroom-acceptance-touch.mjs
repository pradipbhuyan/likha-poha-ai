import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mockSupabaseLogin } from "../e2e/support/mockAuth.js";

const api = "http://127.0.0.1:61525";
const headers = { authorization: "Bearer fixture-student-8" };
const dir = await mkdtemp(join(tmpdir(), "c03-touch-review-"));
const before = await (await fetch(`${api}/api/future-skills/submissions/C03?version=1`, { headers })).json();
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
try {
  await page.route("**/*", (route) => {
    const u = new URL(route.request().url());
    return u.hostname === "127.0.0.1" && u.port === "5319" ? route.continue() : route.abort();
  });
  await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8", username: "Synthetic C03 learner" }, authProfile: { grade: "Grade 8" } });
  await page.route((u) => ["localhost", "127.0.0.1"].includes(u.hostname) && ["8000", "8001", "8049"].includes(u.port) && u.pathname.startsWith("/api/future-skills"), (route) => {
    if (route.request().method() !== "GET") return route.abort();
    const u = new URL(route.request().url()); u.hostname = "127.0.0.1"; u.port = "61525";
    return route.continue({ url: u.toString(), headers: { ...route.request().headers(), authorization: headers.authorization } });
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
  await page.getByText(/Pending human review/).waitFor();
  await page.getByRole("button", { name: "Revise your work" }).tap();
  await page.getByRole("button", { name: "Next stage" }).tap();
  await page.getByLabel("Room size").selectOption("8x6");
  await page.getByLabel("Furniture library").selectOption("seat");
  await page.getByLabel("Target row").selectOption({ value: "4" });
  await page.getByLabel("Target column").selectOption({ value: "6" });
  await page.getByRole("button", { name: "Use target cell" }).tap();
  assert.equal(await page.getByRole("button", { name: "Row 5, column 7: Student seat" }).count(), 1);
  await page.getByRole("button", { name: "Use target cell" }).tap();
  await page.getByLabel("Item label").fill("Touch test seat");
  await page.getByRole("button", { name: "Move selected item", exact: true }).tap();
  await page.getByLabel("Target row").selectOption({ value: "5" });
  await page.getByLabel("Target column").selectOption({ value: "7" });
  await page.getByRole("button", { name: "Use target cell" }).tap();
  assert.equal(await page.getByRole("button", { name: "Row 6, column 8: Touch test seat" }).count(), 1);
  await page.getByRole("button", { name: "Rotate 90°" }).tap();
  await page.screenshot({ path: `${dir}/mobile-editing.png`, fullPage: true });
  await page.getByRole("button", { name: "Remove selected item" }).tap();
  assert.equal(await page.getByRole("button", { name: "Row 6, column 8: empty" }).count(), 1);
  await page.getByRole("button", { name: "Undo last plan action" }).tap();
  assert.equal(await page.getByRole("button", { name: "Row 6, column 8: Touch test seat" }).count(), 1);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  console.log("PASS touch coordinate placement, selection, label, move, rotate activation, remove and undo; no horizontal document overflow");
  await page.getByRole("button", { name: "Next stage" }).tap();
  await page.getByRole("button", { name: "Row 2, column 5: Flexible desk" }).tap();
  for (let i = 1; i <= 3; i++) {
    await page.getByRole("button", { name: "Add annotation at selected cell" }).tap();
    await page.getByLabel("Annotation label").fill(`Desk note ${i}`);
    await page.getByLabel("Who does it help and why?").fill(`Explanation ${i}`);
  }
  const desk = page.getByRole("button", { name: "Row 2, column 5: Flexible desk, 3 annotations" });
  assert.equal(await desk.count(), 1);
  assert.equal(await desk.locator(".fs-class-note-count").innerText(), "3×");
  await page.screenshot({ path: `${dir}/mobile-grouped.png`, fullPage: true });
  await page.getByRole("button", { name: /Desk note 2/ }).tap();
  assert.equal(await page.getByLabel("Who does it help and why?").inputValue(), "Explanation 2");
  await page.getByLabel("Annotation label").fill("Edited desk note 2");
  await page.getByRole("button", { name: /Desk note 1/ }).tap();
  assert.equal(await page.getByLabel("Who does it help and why?").inputValue(), "Explanation 1");
  await page.getByRole("button", { name: /Desk note 3/ }).tap();
  await page.getByRole("button", { name: "Remove annotation" }).tap();
  const remaining = page.getByRole("button", { name: "Row 2, column 5: Flexible desk, 2 annotations" });
  assert.equal(await remaining.count(), 1);
  assert.equal(await remaining.locator(".fs-class-note-count").innerText(), "2×");
  console.log("PASS mobile grouped annotation selection, edit preservation and removal count");
  const after = await (await fetch(`${api}/api/future-skills/submissions/C03?version=1`, { headers })).json();
  assert.deepEqual(after, before);
  await writeFile(`${dir}/result.txt`, "Touch coordinate workflow and grouped-note selection/edit/remove passed automated assertions. Screenshot review and full keyboard/accessibility testing remain outstanding.\n");
  console.log(`Evidence: ${dir}`);
} catch (error) {
  await page.screenshot({ path: `${dir}/failure.png`, fullPage: true }).catch(() => {});
  console.error(`FAIL evidence=${dir}`, error);
  process.exitCode = 1;
} finally {
  await browser.close();
}
