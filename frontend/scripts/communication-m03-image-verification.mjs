/* M03 hero verification on a fresh, disposable local fixture. */
import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { mockSupabaseLogin } from "../e2e/support/mockAuth.js";

const frontend = "http://127.0.0.1:5329";
const backend = fileURLToPath(new URL("../../backend", import.meta.url));
const dir = await mkdtemp(join(tmpdir(), "communication-m03-image-"));
const socket = createServer();
await new Promise((resolve, reject) => socket.once("error", reject).listen(0, "127.0.0.1", resolve));
const port = socket.address().port;
await new Promise((resolve) => socket.close(resolve));
const api = `http://127.0.0.1:${port}`;
const fixture = spawn("python3", ["-m", "uvicorn", "scripts.future_skills_fixture_server:app", "--host", "127.0.0.1", "--port", String(port)], {
  env: { ...process.env, PYTHONPATH: backend, FUTURE_SKILLS_FRONTEND_PORT: "5329" },
  stdio: "ignore",
});
let browser;
const measurements = [];
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    try {
      const response = await fetch(`${api}/health`);
      if (response.ok && (await response.json()).mode.includes("synthetic fixture")) { ready = true; break; }
    } catch { /* fixture is starting */ }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  assert.ok(ready, "Disposable synthetic fixture unavailable");
  browser = await chromium.launch({ headless: false });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(30000);
  await page.route("**/*", (route) => new URL(route.request().url()).origin === frontend ? route.continue() : route.abort());
  await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8", username: "Synthetic M03 image check" }, authProfile: { grade: "Grade 8" } });
  await page.route((url) => ["localhost", "127.0.0.1"].includes(url.hostname) && ["8000", "8001", "8049"].includes(url.port) && url.pathname.startsWith("/api/future-skills"), (route) => {
    const url = new URL(route.request().url());
    url.hostname = "127.0.0.1";
    url.port = String(port);
    return route.continue({ url: url.toString(), headers: { ...route.request().headers(), authorization: "Bearer fixture-student-8" } });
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
  await page.getByRole("button", { name: /Open quest 3: One-Minute Idea Pitch/ }).first().click();
  const board = page.getByLabel("Pitch cards");
  await board.waitFor();
  for (const [label, text] of [
    ["Problem", "Some students need a quiet place to read during breaks."],
    ["Realistic solution", "Create a shared reading corner with permission and donated books."],
    ["Invite feedback", "What would make the corner welcoming for everyone?"],
    ["Revision", "I added a timetable so groups can share the space."],
  ]) {
    await board.getByRole("button", { name: new RegExp(label) }).click();
    await page.getByLabel("Your words", { exact: true }).fill(text);
  }
  await page.getByLabel("Audience and school context").fill("A student council considering a reading corner.");
  await page.getByLabel("What would you check or improve?").fill("Slow down after the problem and shorten the solution.");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await page.getByText("Draft saved successfully.").waitFor();

  async function verifyHero(label) {
    const image = page.locator(".fs-quest-briefing img").first();
    await image.scrollIntoViewIfNeeded();
    const result = await image.evaluate(async (img) => {
      await img.decode();
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const rect = img.getBoundingClientRect();
      const style = getComputedStyle(img);
      return { src: img.getAttribute("src"), currentSrc: img.currentSrc, complete: img.complete, naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight, width: rect.width, height: rect.height, visibility: style.visibility, display: style.display, opacity: style.opacity };
    });
    assert.ok(result.complete && result.naturalWidth > 0 && result.naturalHeight > 0 && result.width > 0 && result.height > 0, `${label}: image is not loaded and visible`);
    assert.equal(result.visibility, "visible");
    assert.notEqual(result.display, "none");
    assert.ok(Number(result.opacity) > 0);
    measurements.push({ label, ...result, decode: "resolved" });
    await image.screenshot({ path: join(dir, `${label}-hero.png`), animations: "disabled" });
    return result;
  }
  await verifyHero("workspace-light");
  await page.getByRole("button", { name: "Review saved draft" }).click();
  await page.getByRole("heading", { name: "Review your saved work" }).waitFor();
  await page.evaluate(() => document.body.classList.remove("dark-mode"));
  const light = await verifyHero("review-light");
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: join(dir, "M03-review-1440-light-corrected.png"), fullPage: true, animations: "disabled" });
  await page.evaluate(() => document.body.classList.add("dark-mode"));
  const dark = await verifyHero("review-dark");
  assert.equal(light.currentSrc, dark.currentSrc);
  assert.equal(measurements[0].currentSrc, light.currentSrc);
  await writeFile(join(dir, "measurements.json"), JSON.stringify({ fixture: port, measurements }, null, 2));
  console.log(`M03 IMAGE CHECK evidence=${dir} fixture=${port}\n${JSON.stringify(measurements, null, 2)}`);
} catch (error) {
  console.error(`M03 IMAGE CHECK FAILED evidence=${dir} fixture=${port}`, error);
  process.exitCode = 1;
} finally {
  await browser?.close();
  fixture.kill();
}
