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
const before = await Promise.all(["E01", "E02", "E03"].map(work));
assert.ok(!before[2].draft && before[2].attempts.length === 0, "Refusing to overwrite E03 work");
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
  const quest = page.getByRole("button", { name: /Open quest 3: The Rs 500 Mini Business/ }).first();
  await quest.click();
  await page.getByLabel("Mini business budget workspace").waitFor();
  await page.getByLabel("Who will use your stall and what value will it offer?").fill("Classmates who enjoy reading can buy affordable handmade bookmarks.");
  await page.getByLabel("Simple stall plan").fill("Make a small batch of bookmarks and display them at the school fair with teacher permission.");
  for (const [name, detail, amount] of [
    ["Card and paper", "Materials for bookmarks", "220"],
    ["Ribbon", "Decorate bookmarks", "80"],
    ["Display", "Reuse a box and add a sign", "60"],
  ]) {
    await page.getByRole("button", { name: "Add expense" }).click();
    await page.getByLabel("Expense", { exact: true }).fill(name);
    await page.getByLabel("Why is it needed?").fill(detail);
    await page.getByLabel("Estimated cost in rupees").fill(amount);
  }
  await page.getByLabel("Estimated cost in rupees").fill("45");
  await page.getByLabel("Promotion idea").fill("Put a clear, honest sign near the stall.");
  await page.getByLabel("Risks and practical choices").fill("Sales may be low; reuse materials and avoid making too many.");
  await page.getByLabel("What would you revise?").fill("Reduce the display estimate by using a recycled box.");
  const review = page.getByLabel("Mini business budget plan");
  assert.match(await review.textContent(), /Total expenses:\s*Rs 345\.00/);
  assert.match(await review.textContent(), /Remaining:\s*Rs 155\.00/);
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await page.getByText("Draft saved successfully.").waitFor();
  const saved = await work("E03");
  assert.equal(saved.attempts.length, 0);
  await page.getByRole("button", { name: "← Back to world" }).click();
  await quest.click();
  await page.getByLabel("Mini business budget workspace").waitFor();
  assert.equal((await work("E03")).draft.artifact, saved.draft.artifact);
  assert.equal(await page.getByLabel("Promotion idea").inputValue(), "Put a clear, honest sign near the stall.");
  await page.getByRole("button", { name: "Review saved draft" }).click();
  assert.match(await page.getByLabel("Mini business budget plan").textContent(), /Rs 345\.00/);
  for (let i = 0; i < 2; i++) assert.equal((await work(`E0${i + 1}`)).draft.artifact, before[i].draft.artifact);
  console.log("E03 SMOKE PASS: budget allocation, revision, exact save/reopen and graphical review; unsubmitted");
} finally {
  await browser.close();
}
