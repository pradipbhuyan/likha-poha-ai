import { chromium } from "@playwright/test";
import { mockSupabaseLogin } from "../e2e/support/mockAuth.js";
import assert from "node:assert/strict";

const base = "http://127.0.0.1:57100";
const headers = { authorization: "Bearer fixture-student-8" };
const quests = [
  ["M01", "Explain It Simply", "Explanation steps"],
  ["M02", "Listen Before Recommending", "Interview cards"],
  ["M03", "One-Minute Idea Pitch", "Pitch cards"],
  ["M04", "Handle the Customer Objection", "Roleplay cards"],
];
async function draft(id) {
  const r = await fetch(`${base}/api/future-skills/submissions/${id}?version=1`, { headers });
  assert.equal(r.status, 200);
  return r.json();
}
const before = {};
for (const [id] of quests) before[id] = await draft(id);
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(30000);
const results = [];
try {
  await page.route("**/*", (route) => new URL(route.request().url()).origin === "http://127.0.0.1:5329" ? route.continue() : route.abort());
  await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8" }, authProfile: { grade: "Grade 8" } });
  await page.route((u) => ["localhost", "127.0.0.1"].includes(u.hostname) && ["8000", "8001", "8049"].includes(u.port) && u.pathname.startsWith("/api/future-skills"), (route) => {
    if (route.request().method() !== "GET") return route.abort();
    const u = new URL(route.request().url());
    u.hostname = "127.0.0.1"; u.port = "57100";
    return route.continue({ url: u.toString(), headers: { ...route.request().headers(), authorization: headers.authorization } });
  });
  await page.goto("http://127.0.0.1:5329/");
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await page.locator("#login-username").fill("student@example.com");
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await page.getByRole("button", { name: "Skill Quests", exact: true }).click();
  await page.getByRole("button", { name: "Explore Communication Bridge", exact: true }).click();
  for (const [id, title, board] of quests) {
    await page.getByRole("button", { name: new RegExp(`Open quest [1-4]: ${title}`) }).first().click();
    const card = page.getByLabel(board).getByRole("button").first();
    await card.waitFor();
    for (const dark of [false, true]) {
      await page.evaluate((v) => document.body.classList.toggle("dark-mode", v), dark);
      for (const state of ["selected", "hover", "focus"]) {
        if (state === "selected") await card.click();
        if (state === "hover") await card.hover();
        if (state === "focus") { await page.mouse.move(10, 10); await card.focus(); await page.keyboard.press("Tab"); await page.keyboard.press("Shift+Tab"); }
        const sample = await card.evaluate((el) => {
          const style = getComputedStyle(el);
          const child = el.querySelector("strong");
          let parent = el.parentElement;
          while (parent && getComputedStyle(parent).backgroundColor === "rgba(0, 0, 0, 0)") parent = parent.parentElement;
          return { fg: getComputedStyle(child || el).color, bg: style.backgroundColor, border: style.borderTopColor, outline: style.outlineColor, outlineWidth: style.outlineWidth, outside: parent ? getComputedStyle(parent).backgroundColor : "" };
        });
        const rgb = (v) => {
          const m = v.match(/[\d.]+/g)?.map(Number);
          return m && m.length >= 3 && (m.length === 3 || m[3] === 1) ? m.slice(0, 3) : null;
        };
        const contrast = (a, b) => {
          const x = rgb(a), y = rgb(b);
          if (!x || !y) return null;
          const lum = (c) => c.map((n) => { const v = n / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
          const l = lum(x), r = lum(y);
          return Number(((Math.max(l, r) + .05) / (Math.min(l, r) + .05)).toFixed(2));
        };
        results.push({ id, theme: dark ? "dark" : "light", state, ...sample, textRatio: contrast(sample.fg, sample.bg), borderRatio: contrast(sample.border, sample.outside), outlineRatio: state === "focus" ? contrast(sample.outline, sample.outside) : null });
      }
    }
    await page.getByRole("button", { name: "← Back to world" }).click();
  }
  for (const [id] of quests) {
    const after = await draft(id);
    assert.equal(after.draft.artifact, before[id].draft.artifact);
    assert.equal(after.draft.revision, before[id].draft.revision);
    assert.deepEqual(after.attempts, before[id].attempts);
  }
  console.log(JSON.stringify(results, null, 2));
  const failures = results.filter((r) => r.textRatio === null || r.textRatio < 4.5 || r.borderRatio === null || r.borderRatio < 3 || (r.state === "focus" && (r.outlineRatio === null || r.outlineRatio < 3 || parseFloat(r.outlineWidth) === 0)));
  console.log(`Measured ${results.length} representative states; flagged ${failures.length}. Fixture unchanged.`);
  if (failures.length) process.exitCode = 1;
} finally {
  await browser.close();
}
