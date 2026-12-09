import { chromium } from "@playwright/test";
import { mockSupabaseLogin } from "../e2e/support/mockAuth.js";
import assert from "node:assert/strict";

const origin = "http://127.0.0.1:5329";
const api = "http://127.0.0.1:57100";
const headers = { authorization: "Bearer fixture-student-8" };
const quests = [
  ["M01", "Explain It Simply", "Explanation steps", "Move step later"],
  ["M02", "Listen Before Recommending", "Interview cards", null],
  ["M03", "One-Minute Idea Pitch", "Pitch cards", "Move card later"],
  ["M04", "Handle the Customer Objection", "Roleplay cards", "Move card later"],
];
async function getDraft(id) {
  const r = await fetch(`${api}/api/future-skills/submissions/${id}?version=1`, { headers });
  assert.equal(r.status, 200);
  return r.json();
}
const initial = {};
for (const [id] of quests) initial[id] = await getDraft(id);
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(30000);
async function tabTo(locator) {
  const target = await locator.elementHandle();
  assert.ok(target);
  for (let i = 0; i < 160; i++) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  throw new Error("Target was not reachable by Tab");
}
try {
  await page.route("**/*", (r) => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
  await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8" }, authProfile: { grade: "Grade 8" } });
  await page.route((u) => ["localhost", "127.0.0.1"].includes(u.hostname) && ["8000", "8001", "8049"].includes(u.port) && u.pathname.startsWith("/api/future-skills"), (r) => {
    if (r.request().method() !== "GET") return r.abort();
    const u = new URL(r.request().url()); u.hostname = "127.0.0.1"; u.port = "57100";
    return r.continue({ url: u.toString(), headers: { ...r.request().headers(), authorization: headers.authorization } });
  });
  await page.goto(origin);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await page.locator("#login-username").fill("student@example.com");
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await page.getByRole("button", { name: "Skill Quests", exact: true }).click();
  await page.getByRole("button", { name: "Explore Communication Bridge", exact: true }).click();
  for (const [id, title, boardName, moveName] of quests) {
    await page.getByRole("button", { name: new RegExp(`Open quest [1-4]: ${title}`) }).first().click();
    const board = page.getByLabel(boardName);
    await board.waitFor();
    const first = board.getByRole("button").first();
    const second = board.getByRole("button").nth(1);
    await page.evaluate(() => document.activeElement.blur());
    await tabTo(second);
    await page.keyboard.press("Enter");
    assert.equal(await second.getAttribute("aria-pressed"), "true");
    const field = page.getByLabel("Your words", { exact: true });
    await tabTo(field);
    const original = await field.inputValue();
    await page.keyboard.press("End");
    await page.keyboard.type(" Keyboard revision.");
    assert.equal(await field.inputValue(), original + " Keyboard revision.");
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type(original);
    assert.equal(await field.inputValue(), original);
    if (moveName) {
      await tabTo(first);
      await page.keyboard.press("Enter");
      const before = await board.locator("button").evaluateAll((items) => items.map((el) => el.dataset.cardId || el.dataset.communicationCard));
      await tabTo(page.getByRole("button", { name: moveName }));
      await page.keyboard.press("Enter");
      const moved = await board.locator("button").evaluateAll((items) => items.map((el) => el.dataset.cardId || el.dataset.communicationCard));
      assert.deepEqual(moved.slice(0, 2), [before[1], before[0]]);
      await tabTo(page.getByRole("button", { name: "Undo order change" }));
      await page.keyboard.press("Enter");
      assert.deepEqual(await board.locator("button").evaluateAll((items) => items.map((el) => el.dataset.cardId || el.dataset.communicationCard)), before);
    }
    console.log(`${id} scoped keyboard card selection, editing${moveName ? ", move and undo" : ""}: PASS`);
    await page.reload();
    await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
    await page.getByRole("button", { name: "Skill Quests", exact: true }).click();
    await page.getByRole("button", { name: "Explore Communication Bridge", exact: true }).click();
  }
  for (const [id] of quests) {
    const after = await getDraft(id);
    assert.equal(after.draft.artifact, initial[id].draft.artifact);
    assert.equal(after.draft.revision, initial[id].draft.revision);
    assert.deepEqual(after.attempts, initial[id].attempts);
  }
  console.log("Owner fixture unchanged; setup and navigation used mouse. No screen-reader test.");
} finally {
  await browser.close();
}
