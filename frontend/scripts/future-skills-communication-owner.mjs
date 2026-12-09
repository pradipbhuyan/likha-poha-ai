/* Owner-only session: fresh volatile fixture, mocked Grade 8, no hosted access. */
import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { mockSupabaseLogin } from "../e2e/support/mockAuth.js";

const frontend = "http://127.0.0.1:5329";
const backend = fileURLToPath(new URL("../../backend", import.meta.url));
const headers = { authorization: "Bearer fixture-student-8" };
const socket = createServer();
await new Promise((resolve, reject) => socket.once("error", reject).listen(0, "127.0.0.1", resolve));
const port = socket.address().port;
await new Promise((resolve) => socket.close(resolve));
const fixture = spawn("python3", ["-m", "uvicorn", "scripts.future_skills_fixture_server:app", "--host", "127.0.0.1", "--port", String(port)], { env: { ...process.env, PYTHONPATH: backend, FUTURE_SKILLS_FRONTEND_PORT: "5329" }, stdio: "inherit" });
const api = `http://127.0.0.1:${port}`;
const scenarios = [
  { id: "M01", title: "Explain It Simply", board: "Explanation steps", cards: [["The concept", "Fractions show equal parts of a whole."], ["Explain it simply", "The bottom number tells how many equal pieces there are."], ["Everyday analogy", "Think of a pizza cut into four equal slices."], ["Question to check understanding", "If you take one slice, what fraction is that?"]] },
  { id: "M02", title: "Listen Before Recommending", board: "Interview cards", cards: [["Discovery question 1", "What do you need to write or draw?"], ["Discovery question 2", "How will you carry it?"], ["Discovery question 3", "What worked for you before?"], ["Discovery question 4", "What budget works for you?"], ["Discovery question 5", "Which feature matters most?"], ["Justified recommendation", "Consider a notebook if its actual price fits the budget."]] },
  { id: "M03", title: "One-Minute Idea Pitch", board: "Pitch cards", cards: [["Problem", "Some students need a quiet reading space."], ["Realistic solution", "Create a reading corner with permission and donated books."], ["Invite feedback", "What would make it welcoming?"], ["Revision", "I added a plan for shared access."]] },
  { id: "M04", title: "Handle the Customer Objection", board: "Roleplay cards", cards: [["Customer objection", "This bookmark costs more than I expected."], ["Ask before replying", "What price range works for you?"], ["Customer response", "I can spend a little less."], ["Fair alternatives", "Consider a simpler bookmark if available."], ["Respectful response", "Thank you; there is no pressure to buy."]] },
];
let browser;
async function workspace(id) {
  const response = await fetch(`${api}/api/future-skills/submissions/${id}?version=1`, { headers });
  assert.equal(response.status, 200);
  return response.json();
}
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(`${api}/health`); if (r.ok && (await r.json()).mode.includes("synthetic fixture")) { ready = true; break; } } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  assert.ok(ready, "isolated fixture unavailable");
  browser = await chromium.launch({ headless: false });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(30000);
  await page.route("**/*", (route) => {
    const u = new URL(route.request().url());
    return u.hostname === "127.0.0.1" && u.port === "5329" ? route.continue() : route.abort();
  });
  await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8", username: "Synthetic Communication owner" }, authProfile: { grade: "Grade 8" } });
  await page.route((u) => ["localhost", "127.0.0.1"].includes(u.hostname) && ["8000", "8001", "8049"].includes(u.port) && u.pathname.startsWith("/api/future-skills"), (route) => {
    const u = new URL(route.request().url()); u.hostname = "127.0.0.1"; u.port = String(port);
    return route.continue({ url: u.toString(), headers: { ...route.request().headers(), authorization: headers.authorization } });
  });
  await page.goto(frontend);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await page.locator("#login-username").fill("student@example.com");
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await page.getByRole("button", { name: "Start assessment" }).click();
  for (let i = 0; i < 25; i++) {
    await page.getByText(`Question ${i + 1} of 25`, { exact: true }).waitFor();
    await page.getByRole("radio", { name: "Not sure yet", exact: true }).check();
    await page.getByRole("button", { name: i === 24 ? "See my results" : "Next", exact: true }).click();
  }
  await page.getByRole("button", { name: "Explore Skill Quests" }).click();
  await page.getByRole("button", { name: "Explore Communication Bridge", exact: true }).click();
  for (const spec of scenarios) {
    const quest = page.getByRole("button", { name: new RegExp(`Open quest [1-4]: ${spec.title}`) }).first();
    await quest.click();
    const board = page.getByLabel(spec.board);
    await board.waitFor();
    for (const [label, text] of spec.cards) {
      await board.getByRole("button", { name: new RegExp(label) }).click();
      await page.getByLabel("Your words", { exact: true }).fill(text);
    }
    await page.getByRole("button", { name: "Save draft", exact: true }).click();
    await page.getByText("Draft saved successfully.").waitFor();
    const saved = await workspace(spec.id);
    assert.equal(saved.attempts.length, 0);
    assert.ok(saved.draft.artifact.includes(spec.cards[0][1]));
    await page.getByRole("button", { name: "← Back to world" }).click();
  }
  const quest = page.getByRole("button", { name: /Open quest 1: Explain It Simply/ }).first();
  await quest.click();
  const board = page.getByLabel("Explanation steps");
  await board.getByRole("button", { name: /Everyday analogy/ }).click();
  const field = page.getByLabel("Your words", { exact: true });
  assert.ok(await field.isEnabled());
  await field.fill("A pizza divided into four equal slices shows quarters.");
  assert.ok(await board.getByRole("button", { name: /pizza divided into four equal slices/ }).count());
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await page.getByText("Draft saved successfully.").waitFor();
  const saved = await workspace("M01");
  await page.reload();
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await page.getByRole("button", { name: "Skill Quests", exact: true }).click();
  await page.getByRole("button", { name: "Explore Communication Bridge", exact: true }).click();
  await quest.click();
  await board.getByRole("button", { name: /Everyday analogy/ }).click();
  assert.equal(await field.inputValue(), "A pizza divided into four equal slices shows quarters.");
  assert.ok(await field.isEnabled());
  assert.equal((await workspace("M01")).draft.artifact, saved.draft.artifact);
  for (const spec of scenarios) assert.ok((await workspace(spec.id)).draft);
  await page.getByRole("heading", { name: "Build an explanation bridge" }).scrollIntoViewIfNeeded();
  console.log(`COMMUNICATION OWNER READY frontend=${frontend}/ fixture=${port} four-drafts=yes edit-save-reload=verified writable=yes`);
  await new Promise((resolve) => page.once("close", resolve));
} finally {
  await browser?.close();
  fixture.kill();
}
