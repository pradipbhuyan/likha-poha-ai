import { chromium } from "@playwright/test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { mockSupabaseLogin } from "../e2e/support/mockAuth.js";

const front = "http://127.0.0.1:5329";
const api = "http://127.0.0.1:58241";
const headers = { authorization: "Bearer fixture-student-8" };
const specs = [
  ["E01", "Plan a Class Activity", "Reading circle timeline editor"],
  ["E02", "Price a School-Fair Product", "Bookmark price studio"],
  ["E03", "The Rs 500 Mini Business", "Mini business budget workspace"],
  ["E04", "Discover a Community Need", "Community service design workspace"],
];
async function work(id) {
  const response = await fetch(`${api}/api/future-skills/submissions/${id}?version=1`, { headers });
  assert.equal(response.status, 200);
  return response.json();
}
const before = await Promise.all(specs.map(([id]) => work(id)));
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const results = [];
try {
  await page.route("**/*", (r) => new URL(r.request().url()).origin === front ? r.continue() : r.abort());
  await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8" }, authProfile: { grade: "Grade 8" } });
  await page.route((u) => ["localhost", "127.0.0.1"].includes(u.hostname) && ["8000", "8001", "8049"].includes(u.port) && u.pathname.startsWith("/api/future-skills"), (r) => {
    if (r.request().method() !== "GET") return r.abort();
    const u = new URL(r.request().url()); u.hostname = "127.0.0.1"; u.port = "58241";
    return r.continue({ url: u.toString(), headers: { ...r.request().headers(), authorization: headers.authorization } });
  });
  await page.goto(front);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await page.locator("#login-username").fill("student@example.com");
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await page.getByRole("button", { name: "Skill Quests", exact: true }).click();
  await page.getByRole("button", { name: "Explore Enterprise Village", exact: true }).click();
  const cdp = await page.context().newCDPSession(page);
  for (const [id, title, label] of specs) {
    await page.getByRole("button", { name: new RegExp(`Open quest [1-4]: ${title}`) }).first().click();
    const region = page.getByLabel(label);
    await region.waitFor();
    const card = region.locator(".ev-select").first();
    await page.evaluate(() => document.activeElement?.blur());
    let reached = false;
    for (let n = 0; n < 150; n++) {
      await page.keyboard.press("Tab");
      if (await card.evaluate((el) => el === document.activeElement)) { reached = true; break; }
    }
    assert.ok(reached, `${id}: card not reachable by Tab`);
    await page.keyboard.press("Enter");
    const selected = await card.getAttribute("aria-pressed");
    const focusStyle = await card.evaluate((el) => ({ focused: el === document.activeElement, visible: el.matches(":focus-visible"), outline: getComputedStyle(el).outlineWidth }));
    assert.equal(selected, "true", `${id}: keyboard selection failed`);
    const fieldLabel = { E01: "Task", E02: "Cost item", E03: "Expense", E04: "Project step" }[id];
    const field = region.getByLabel(fieldLabel, { exact: true });
    let fieldReached = false;
    for (let n = 0; n < 150; n++) {
      await page.keyboard.press("Tab");
      if (await field.evaluate((el) => el === document.activeElement)) { fieldReached = true; break; }
    }
    assert.ok(fieldReached, `${id}: editor field not reachable by Tab`);
    await page.keyboard.press("Meta+A");
    await page.keyboard.type("Revised synthetic entry");
    assert.equal(await field.inputValue(), "Revised synthetic entry", `${id}: keyboard editing failed`);
    const ax = await cdp.send("Accessibility.getFullAXTree");
    const unnamed = ax.nodes.filter((n) => !n.ignored && ["button", "textbox"].includes(n.role?.value) && !n.name?.value).map((n) => ({ role: n.role.value, backendDOMNodeId: n.backendDOMNodeId }));
    const geometries = [];
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      geometries.push(await page.evaluate(() => ({
        innerWidth: window.innerWidth, clientWidth: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth, pageHeight: document.documentElement.scrollHeight,
        workspace: (() => { const r = document.querySelector(".ev-workspace").getBoundingClientRect(); return { left: r.left, right: r.right, width: r.width }; })(),
        oversized: [...document.querySelectorAll(".ev-workspace button")].filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent.trim()),
      })));
    }
    results.push({ id, selected, focusStyle, keyboardEdited: true, unnamed, geometries });
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "← Back to world" }).click();
  }
  for (let i = 0; i < specs.length; i++) assert.deepEqual(await work(specs[i][0]), before[i]);
  const outputDir = process.env.FUTURE_SKILLS_REPORT_DIR || await mkdtemp(join(tmpdir(), "enterprise-accessibility-"));
  const outputPath = join(outputDir, "accessibility-geometry.json");
  await writeFile(outputPath, JSON.stringify(results, null, 2), { flag: "wx" });
  console.log(`Accessibility report: ${outputPath}`);
  console.log(JSON.stringify(results, null, 2));
} finally { await browser.close(); }
