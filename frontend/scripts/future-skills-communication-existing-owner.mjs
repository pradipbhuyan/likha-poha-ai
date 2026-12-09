/* Reuse the existing volatile local owner fixture; never submit or reset it. */
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { mockSupabaseLogin } from "../e2e/support/mockAuth.js";

const frontend = "http://127.0.0.1:5329";
const api = "http://127.0.0.1:57100";
const headers = { authorization: "Bearer fixture-student-8" };
async function workspace(id) {
  const response = await fetch(`${api}/api/future-skills/submissions/${id}?version=1`, { headers });
  assert.equal(response.status, 200);
  return response.json();
}
const health = await fetch(`${api}/health`);
assert.match((await health.json()).mode, /synthetic fixture/);
const initial = {};
for (const id of ["M01", "M02", "M03", "M04"]) {
  initial[id] = await workspace(id);
  assert.ok(initial[id].draft, `${id} draft missing`);
  assert.equal(initial[id].attempts.length, 0);
}
const browser = await chromium.launch({ headless: false });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(30000);
await page.route("**/*", (route) => {
  const url = new URL(route.request().url());
  return url.origin === frontend ? route.continue() : route.abort();
});
await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8", username: "Synthetic Communication owner" }, authProfile: { grade: "Grade 8" } });
await page.route((url) => ["localhost", "127.0.0.1"].includes(url.hostname) && ["8000", "8001", "8049"].includes(url.port) && url.pathname.startsWith("/api/future-skills"), (route) => {
  const url = new URL(route.request().url());
  url.hostname = "127.0.0.1";
  url.port = "57100";
  return route.continue({ url: url.toString(), headers: { ...route.request().headers(), authorization: headers.authorization } });
});
await page.goto(frontend);
await page.getByRole("button", { name: "Login", exact: true }).click();
await page.locator("#login-username").fill("student@example.com");
await page.locator("#login-password").fill("fixture-only");
await page.getByRole("button", { name: "Sign in", exact: true }).click();
async function openM01() {
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await page.getByRole("button", { name: "Skill Quests", exact: true }).click();
  await page.getByRole("button", { name: "Explore Communication Bridge", exact: true }).click();
  await page.getByRole("button", { name: /Open quest 1: Explain It Simply/ }).first().click();
  await page.getByLabel("Explanation steps").waitFor();
}
await openM01();
const board = page.getByLabel("Explanation steps");
await board.getByRole("button", { name: /Everyday analogy/ }).click();
const field = page.getByLabel("Your words", { exact: true });
assert.ok(await field.isEnabled());
const before = await field.inputValue();
const updated = `${before.trim()} Equal pieces make the comparison fair.`.trim();
assert.ok(updated.length <= 1800);
await field.fill(updated);
await page.getByRole("button", { name: "Save draft", exact: true }).click();
await page.getByText("Draft saved successfully.").waitFor();
const saved = await workspace("M01");
assert.ok(saved.draft.artifact.includes(updated));
await page.reload();
await openM01();
await board.getByRole("button", { name: /Everyday analogy/ }).click();
assert.equal(await field.inputValue(), updated);
assert.ok(await field.isEnabled());
assert.equal((await workspace("M01")).draft.artifact, saved.draft.artifact);
for (const id of ["M02", "M03", "M04"]) {
  const current = await workspace(id);
  assert.equal(current.draft.artifact, initial[id].draft.artifact);
  assert.equal(current.attempts.length, 0);
}
await page.getByRole("heading", { name: "Build an explanation bridge" }).scrollIntoViewIfNeeded();
console.log(`OWNER READY ${frontend}/ fixture=57100 four-drafts=yes edit-save-reload=verified`);
await new Promise((resolve) => page.once("close", resolve));
await browser.close();
