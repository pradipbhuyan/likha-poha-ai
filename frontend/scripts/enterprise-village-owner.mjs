/* Isolated local Grade 8 owner session. Never submit or reset drafts. */
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { mockSupabaseLogin } from "../e2e/support/mockAuth.js";

const frontend = "http://127.0.0.1:5329";
const api = "http://127.0.0.1:58241";
const headers = { authorization: "Bearer fixture-student-8" };
const health = await fetch(`${api}/health`);
assert.match((await health.json()).mode, /synthetic fixture/);
async function workspace() {
  const response = await fetch(`${api}/api/future-skills/submissions/E01?version=1`, { headers });
  assert.equal(response.status, 200);
  return response.json();
}

const browser = await chromium.launch({ headless: false });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
page.setDefaultTimeout(30000);
await page.route("**/*", (route) => {
  const url = new URL(route.request().url());
  return url.origin === frontend ? route.continue() : route.abort();
});
await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8", username: "Synthetic Enterprise owner" }, authProfile: { grade: "Grade 8" } });
await page.route((url) => ["localhost", "127.0.0.1"].includes(url.hostname) && ["8000", "8001", "8049"].includes(url.port) && url.pathname.startsWith("/api/future-skills"), (route) => {
  const url = new URL(route.request().url());
  url.hostname = "127.0.0.1";
  url.port = "58241";
  return route.continue({ url: url.toString(), headers: { ...route.request().headers(), authorization: headers.authorization } });
});
async function openE01() {
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await page.getByRole("button", { name: "Skill Quests", exact: true }).click();
  await page.getByRole("button", { name: "Explore Enterprise Village", exact: true }).click();
  await page.getByRole("button", { name: /Open quest 1: Plan a Class Activity/ }).first().click();
  await page.getByLabel("Reading circle timeline editor").waitFor();
}
await page.goto(frontend);
await page.getByRole("button", { name: "Login", exact: true }).click();
await page.locator("#login-username").fill("student@example.com");
await page.locator("#login-password").fill("fixture-only");
await page.getByRole("button", { name: "Sign in", exact: true }).click();
await openE01();
const catalogResponse = await fetch(`${api}/api/future-skills/challenges`, { headers });
assert.equal(catalogResponse.status, 200);
const catalog = await catalogResponse.json();
for (const id of ["E01", "E02", "E03", "E04"]) {
  const quest = catalog.challenges.find((item) => item.id === id && item.version === 1);
  assert.ok(quest && quest.grade_min <= 8 && quest.grade_max >= 8, `${id} unavailable for Grade 8`);
}
const initial = await workspace();
assert.equal(initial.attempts.length, 0);
assert.ok(initial.draft && initial.draft.artifact.includes("Choose accessible books"), "Expected E01 draft unavailable");
await page.getByRole("button", { name: "1. Choose accessible books", exact: true }).click();
await page.getByLabel("Time or materials", { exact: true }).fill("Five minutes and borrowed books; include large print.");
await page.getByRole("button", { name: "Save draft", exact: true }).click();
await page.getByText("Draft saved successfully.").waitFor();
const saved = await workspace();
assert.ok(saved.draft.artifact.includes("Choose accessible books"));
assert.equal(saved.attempts.length, 0);
await page.reload();
await openE01();
const restored = await workspace();
assert.equal(restored.draft.artifact, saved.draft.artifact);
assert.equal(await page.getByLabel("Available time and materials").inputValue(), "Thirty minutes, borrowed books and a classroom board.");
await page.getByRole("button", { name: "1. Choose accessible books", exact: true }).click();
assert.equal(await page.getByLabel("Role or responsibility").inputValue(), "Two volunteers select books with different reading levels");
assert.equal(await page.getByLabel("Time or materials", { exact: true }).inputValue(), "Five minutes and borrowed books; include large print.");
assert.ok(await page.getByLabel("Task", { exact: true }).isEnabled());
await page.getByRole("heading", { name: "Build your reading-circle plan" }).scrollIntoViewIfNeeded();
console.log(`ENTERPRISE OWNER E01 READY frontend=${frontend} fixture=58241 edit-save-reload=PASS draft-unsubmitted=yes`);
await new Promise((resolve) => page.once("close", resolve));
await browser.close();
