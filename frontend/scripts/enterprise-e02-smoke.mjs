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
const e01 = await work("E01");
const initial = await work("E02");
assert.ok(!initial.draft && initial.attempts.length === 0, "Refusing to overwrite E02 work");
const browser = await chromium.launch({ headless: false });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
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
  await page.goto(frontend);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await page.locator("#login-username").fill("student@example.com");
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await page.getByRole("button", { name: "Skill Quests", exact: true }).click();
  await page.getByRole("button", { name: "Explore Enterprise Village", exact: true }).click();
  const quest = page.getByRole("button", { name: /Open quest 2: Price a School-Fair Product/ }).first();
  await quest.click();
  await page.getByLabel("Bookmark price studio").waitFor();
  for (const [name, description, amount] of [
    ["Card paper", "Fictional paper for a batch", "40.50"],
    ["Ribbon", "Fictional ribbon for the batch", "19.50"],
  ]) {
    await page.getByRole("button", { name: "Add batch cost" }).click();
    await page.getByLabel("Cost item").fill(name);
    await page.getByLabel("What does this cover?").fill(description);
    await page.getByLabel("Batch cost in rupees").fill(amount);
  }
  await page.getByLabel("Proposed price per bookmark in rupees").fill("10");
  await page.getByLabel("Assumed number of bookmarks sold").fill("12");
  await page.getByLabel("Explain your price and value").fill("A Rs 10 price gives readers an affordable handmade bookmark. Assuming 12 sales, revenue covers the fictional batch costs; sales are not guaranteed.");
  const model = page.getByLabel("Bookmark pricing model");
  assert.match(await model.textContent(), /Batch cost:\s*Rs 60\.00/);
  assert.match(await model.textContent(), /Projected revenue:\s*Rs 120\.00/);
  assert.match(await model.textContent(), /Projected profit or loss:\s*Rs 60\.00/);
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await page.getByText("Draft saved successfully.").waitFor();
  const saved = await work("E02");
  assert.equal(saved.attempts.length, 0);
  await page.getByRole("button", { name: "← Back to world" }).click();
  await quest.click();
  await page.getByLabel("Bookmark price studio").waitFor();
  assert.equal((await work("E02")).draft.artifact, saved.draft.artifact);
  assert.equal(await page.getByLabel("Proposed price per bookmark in rupees").inputValue(), "10");
  await page.getByRole("button", { name: "Review saved draft" }).click();
  assert.match(await page.getByLabel("Bookmark pricing model").textContent(), /Card paper/);
  assert.equal((await work("E01")).draft.artifact, e01.draft.artifact);
  console.log("E02 SMOKE PASS: student-entered costs, calculation, save/reopen and graphical review; unsubmitted");
} finally {
  await browser.close();
}
