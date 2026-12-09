import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { mockSupabaseLogin } from "../e2e/support/mockAuth.js";

const frontend = "http://127.0.0.1:5329";
const api = "http://127.0.0.1:58241";
const headers = { authorization: "Bearer fixture-student-8" };
async function work(id) {
  const response = await fetch(`${api}/api/future-skills/submissions/${id}?version=1`, { headers });
  assert.equal(response.status, 200);
  return response.json();
}
const before = await Promise.all(["E01", "E02", "E03", "E04"].map(work));
assert.ok(!before[3].draft && before[3].attempts.length === 0, "Refusing to overwrite E04 work");
const browser = await chromium.launch({ headless: false });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(30000);
  await page.route("**/*", (route) => new URL(route.request().url()).origin === frontend ? route.continue() : route.abort());
  await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8", username: "Synthetic Enterprise owner" }, authProfile: { grade: "Grade 8" } });
  await page.route((url) => ["localhost", "127.0.0.1"].includes(url.hostname) && ["8000", "8001", "8049"].includes(url.port) && url.pathname.startsWith("/api/future-skills"), (route) => {
    const url = new URL(route.request().url());
    url.hostname = "127.0.0.1";
    url.port = "58241";
    return route.continue({ url: url.toString(), headers: { ...route.request().headers(), authorization: headers.authorization } });
  });
  await page.goto(frontend);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await page.locator("#login-username").fill("student@example.com");
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await page.getByRole("button", { name: "Skill Quests", exact: true }).click();
  await page.getByRole("button", { name: "Explore Enterprise Village", exact: true }).click();
  const quest = page.getByRole("button", { name: /Open quest 4: Discover a Community Need/ }).first();
  await quest.click();
  await page.getByLabel("Community service design workspace").waitFor();
  await page.getByLabel("Community problem or need").fill("Some children in our community have limited access to books outside school. This needs checking without collecting private information.");
  await page.getByLabel("Questions you could ask users without private data").fill("What types of books would be useful? Where and when could a shared shelf be accessible?");
  await page.getByLabel("Low-cost service idea").fill("A supervised book-sharing shelf using donated books and a reused box, with permission.");
  for (const [name, detail, time] of [
    ["Ask for permission", "Ask a teacher about a safe accessible location", "First week"],
    ["Gather donated books", "Invite voluntary donations without recording names", "Second week"],
    ["Try and revise the shelf", "Ask anonymous general questions about access", "Third week"],
  ]) {
    await page.getByRole("button", { name: "Add project step" }).click();
    await page.getByLabel("Project step", { exact: true }).fill(name);
    await page.getByLabel("Resources or responsibility").fill(detail);
    await page.getByLabel("Timing", { exact: true }).fill(time);
  }
  await page.getByRole("button", { name: "Move Try and revise the shelf earlier" }).click();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await page.getByLabel("Ethics and privacy considerations").fill("Participation is voluntary; do not collect names or contact details. Ask adult permission.");
  await page.getByLabel("Feasibility and what you would revise").fill("Start small with a reused box; check whether the location is accessible before expanding.");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await page.getByText("Draft saved successfully.").waitFor();
  const saved = await work("E04");
  assert.equal(saved.attempts.length, 0);
  await page.getByRole("button", { name: "← Back to world" }).click();
  await quest.click();
  await page.getByLabel("Community service design workspace").waitFor();
  assert.equal((await work("E04")).draft.artifact, saved.draft.artifact);
  assert.equal(await page.getByLabel("Low-cost service idea").inputValue(), "A supervised book-sharing shelf using donated books and a reused box, with permission.");
  await page.getByRole("button", { name: "Review saved draft" }).click();
  assert.match(await page.getByLabel("Community service plan").textContent(), /Ask for permission/);
  for (let i = 0; i < 3; i++) assert.equal((await work(`E0${i + 1}`)).draft.artifact, before[i].draft.artifact);
  console.log("E04 SMOKE PASS: service design, reorder/undo, exact save/reopen and review; unsubmitted");
} finally {
  await browser.close();
}
