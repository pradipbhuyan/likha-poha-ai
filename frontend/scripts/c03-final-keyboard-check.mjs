import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mockSupabaseLogin } from "../e2e/support/mockAuth.js";

const dir = await mkdtemp(join(tmpdir(), "c03-final-keyboard-"));
const api = "http://127.0.0.1:61984";
const headers = { authorization: "Bearer fixture-student-8" };
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
let step = "setup";
try {
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.hostname === "127.0.0.1" && url.port === "5319" ? route.continue() : route.abort();
  });
  await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8", username: "Synthetic keyboard learner" }, authProfile: { grade: "Grade 8" } });
  await page.route((url) => ["localhost", "127.0.0.1"].includes(url.hostname) && ["8000", "8001", "8049"].includes(url.port) && url.pathname.startsWith("/api/future-skills"), (route) => {
    const url = new URL(route.request().url());
    url.hostname = "127.0.0.1"; url.port = "61984";
    return route.continue({ url: url.toString(), headers: { ...route.request().headers(), authorization: headers.authorization } });
  });
  await page.addInitScript(() => {
    const style = document.createElement("style");
    style.textContent = "* { pointer-events: none !important; }";
    document.documentElement.appendChild(style);
  });
  await page.goto("http://127.0.0.1:5319/");
  async function tabTo(locator) {
    await locator.waitFor({ state: "visible" });
    for (let i = 0; i < 500; i++) {
      if (await locator.evaluate((element) => element === document.activeElement)) return;
      await page.keyboard.press("Tab");
    }
    throw new Error(`Not reachable with Tab: ${locator}`);
  }
  async function button(name) {
    await tabTo(page.getByRole("button", { name, exact: true }));
    await page.keyboard.press("Enter");
  }
  async function input(locator, text) {
    await tabTo(locator);
    await page.keyboard.press("Meta+A");
    await page.keyboard.type(text);
  }
  step = "keyboard login and assessment";
  await button("Login");
  await input(page.locator("#login-username"), "student@example.com");
  await input(page.locator("#login-password"), "fixture-only");
  await button("Sign in");
  await button("Skills for the Future");
  const startAssessment = page.getByRole("button", { name: "Start assessment", exact: true });
  const skillQuests = page.getByRole("button", { name: "Skill Quests", exact: true });
  await Promise.race([startAssessment.waitFor({ state: "visible" }), skillQuests.waitFor({ state: "visible" })]);
  let completedNow = false;
  if (await startAssessment.isVisible()) {
    await button("Start assessment");
    for (let i = 0; i < 25; i++) {
      await page.getByText(`Question ${i + 1} of 25`, { exact: true }).waitFor();
      await tabTo(page.getByRole("radio").first());
      await page.keyboard.press("Space");
      await button(i === 24 ? "See my results" : "Next");
    }
    await page.getByRole("button", { name: "Explore Skill Quests", exact: true }).waitFor();
    completedNow = true;
  }
  const initialResponse = await fetch(`${api}/api/future-skills/submissions/C03?version=1`, { headers });
  assert.equal(initialResponse.status, 200);
  const initial = await initialResponse.json();
  assert.ok(!initial.draft && !initial.attempts.length, "fixture must start empty");
  await button(completedNow ? "Explore Skill Quests" : "Skill Quests");
  await button("Explore Imagination Island");
  await tabTo(page.getByRole("button", { name: /Open quest 3: Design an Inclusive Classroom/ }).first());
  await page.keyboard.press("Enter");
  await page.getByLabel("Classroom scenario or title").waitFor();
  await input(page.getByLabel("Classroom scenario or title"), "Keyboard classroom");
  step = "empty classroom furniture placement and editing";
  await button("Next stage");
  assert.equal(await page.locator(".fs-class-cell-short").count(), 0);
  await tabTo(page.getByLabel("Furniture library"));
  await page.keyboard.press("d");
  await page.keyboard.press("Enter");
  assert.equal(await page.getByLabel("Furniture library").inputValue(), "door");
  await button("Place selected library item");
  await button("Row 2, column 2: empty");
  await button("Row 2, column 2: Door / entrance");
  await input(page.getByLabel("Item label"), "Keyboard desk");
  await page.getByRole("group", { name: "Selected item" }).screenshot({ path: `${dir}/focus.png` });
  await button("Move selected item");
  await button("Row 2, column 3: empty");
  assert.equal(await page.getByRole("button", { name: "Row 2, column 3: Keyboard desk" }).count(), 1);
  await button("Rotate 90°");
  await button("Remove selected item");
  assert.equal(await page.getByRole("button", { name: "Row 2, column 3: empty" }).count(), 1);
  await button("Undo last plan action");
  step = "annotation creation and grouping";
  await button("Next stage");
  await button("Row 2, column 3: Keyboard desk");
  for (const text of ["First keyboard note", "Second keyboard note"]) {
    await button("Add annotation at selected cell");
    await input(page.getByLabel("Annotation label"), text);
    await input(page.getByLabel("Who does it help and why?"), `${text} explanation`);
  }
  const group = page.getByRole("button", { name: "Row 2, column 3: Keyboard desk, 2 annotations" });
  assert.equal(await group.locator(".fs-class-note-count").innerText(), "2×");
  await button("1. First keyboard note — row 2, column 3");
  await input(page.getByLabel("Who does it help and why?"), "Edited keyboard explanation");
  step = "save and reopen";
  await button("Save draft");
  await page.getByText("Draft saved successfully.").waitFor();
  const saved = await (await fetch(`${api}/api/future-skills/submissions/C03?version=1`, { headers })).json();
  assert.ok(saved.draft.artifact.includes("Edited keyboard explanation"));
  await button("← Back to world");
  await tabTo(page.getByRole("button", { name: /Open quest 3: Design an Inclusive Classroom/ }).first());
  await page.keyboard.press("Enter");
  await page.getByLabel("Classroom scenario or title").waitFor();
  await button("Next stage");
  await button("Next stage");
  assert.equal(await group.count(), 1);
  const reopened = await (await fetch(`${api}/api/future-skills/submissions/C03?version=1`, { headers })).json();
  assert.equal(reopened.draft.artifact, saved.draft.artifact);
  console.log(`PASS keyboard-only empty-classroom journey, grouped annotations and exact draft reopen; focus evidence=${dir}/focus.png; fixture=61984`);
} catch (error) {
  await page.screenshot({ path: `${dir}/failure.png`, fullPage: true }).catch(() => {});
  console.error(`FAIL step=${step} evidence=${dir}`, error);
  process.exitCode = 1;
} finally {
  await browser.close();
}
