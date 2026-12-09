import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mockSupabaseLogin } from "../e2e/support/mockAuth.js";

const frontend = "http://127.0.0.1:5329";
const api = "http://127.0.0.1:58241";
const headers = { authorization: "Bearer fixture-student-8" };
const quests = [
  ["E01", "Plan a Class Activity", "Reading circle timeline editor"],
  ["E02", "Price a School-Fair Product", "Bookmark price studio"],
  ["E03", "The Rs 500 Mini Business", "Mini business budget workspace"],
  ["E04", "Discover a Community Need", "Community service design workspace"],
];
async function work(id) {
  const r = await fetch(`${api}/api/future-skills/submissions/${id}?version=1`, { headers });
  assert.equal(r.status, 200);
  return r.json();
}
const before = await Promise.all(quests.map(([id]) => work(id)));
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(30000);
const results = [];
function rgb(value) {
  const parts = value.match(/[\d.]+/g)?.map(Number);
  return parts && parts.length >= 3 && (parts.length === 3 || parts[3] === 1) ? parts.slice(0, 3) : null;
}
function contrast(a, b) {
  const x = rgb(a), y = rgb(b);
  if (!x || !y) return null;
  const luminance = (c) => c.map((n) => { const v = n / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const l = luminance(x), r = luminance(y);
  return Number(((Math.max(l, r) + 0.05) / (Math.min(l, r) + 0.05)).toFixed(2));
}
try {
  await page.route("**/*", (route) => new URL(route.request().url()).origin === frontend ? route.continue() : route.abort());
  await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8" }, authProfile: { grade: "Grade 8" } });
  await page.route((url) => ["localhost", "127.0.0.1"].includes(url.hostname) && ["8000", "8001", "8049"].includes(url.port) && url.pathname.startsWith("/api/future-skills"), (route) => {
    if (route.request().method() !== "GET") return route.abort();
    const url = new URL(route.request().url()); url.hostname = "127.0.0.1"; url.port = "58241";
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
  for (const [id, title, workspace] of quests) {
    await page.getByRole("button", { name: new RegExp(`Open quest [1-4]: ${title}`) }).first().click();
    const region = page.getByLabel(workspace);
    const card = region.locator(".ev-select").first();
    await card.waitFor();
    for (const dark of [false, true]) {
      await page.evaluate((v) => document.body.classList.toggle("dark-mode", v), dark);
      await card.click();
      for (const state of ["selected", "hover", "focus"]) {
        if (state === "hover") await card.hover();
        if (state === "focus") { await page.mouse.move(0, 0); await card.focus(); await page.keyboard.press("Tab"); await page.keyboard.press("Shift+Tab"); }
        const sample = await card.evaluate((el) => {
          const s = getComputedStyle(el);
          let parent = el.parentElement;
          while (parent && getComputedStyle(parent).backgroundColor === "rgba(0, 0, 0, 0)") parent = parent.parentElement;
          return { fg: s.color, bg: s.backgroundColor, border: s.borderTopColor, outline: s.outlineColor, outlineWidth: s.outlineWidth, outside: parent ? getComputedStyle(parent).backgroundColor : "" };
        });
        results.push({ id, theme: dark ? "dark" : "light", state, ...sample, textRatio: contrast(sample.fg, sample.bg), borderRatio: contrast(sample.border, sample.outside), outlineRatio: state === "focus" ? contrast(sample.outline, sample.outside) : null });
      }
      const label = region.locator("label").first();
      const sample = await label.evaluate((el) => ({ fg: getComputedStyle(el).color, bg: getComputedStyle(el.closest(".ev-workspace")).backgroundColor }));
      results.push({ id, theme: dark ? "dark" : "light", state: "label", ...sample, textRatio: contrast(sample.fg, sample.bg) });
    }
    await page.getByRole("button", { name: "← Back to world" }).click();
  }
  for (let i = 0; i < quests.length; i++) assert.deepEqual(await work(quests[i][0]), before[i], "Owner fixture changed");
  const failures = results.filter((r) => r.textRatio === null || r.textRatio < 4.5 || (r.state === "focus" && (r.outlineRatio === null || r.outlineRatio < 3 || parseFloat(r.outlineWidth) === 0)));
  const outputDir = process.env.FUTURE_SKILLS_REPORT_DIR || await mkdtemp(join(tmpdir(), "enterprise-contrast-"));
  const outputPath = join(outputDir, "contrast.json");
  await writeFile(outputPath, JSON.stringify({ results, failures }, null, 2), { flag: "wx" });
  console.log(`Contrast report: ${outputPath}`);
  console.log(JSON.stringify({ results, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
} finally {
  await browser.close();
}
