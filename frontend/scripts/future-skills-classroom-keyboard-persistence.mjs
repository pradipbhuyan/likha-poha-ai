import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdtemp } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { mockSupabaseLogin } from "../e2e/support/mockAuth.js";

const backend = fileURLToPath(new URL("../../backend", import.meta.url));
const dir = await mkdtemp(join(tmpdir(), "c03-keyboard-persist-"));
const socket = createServer();
await new Promise((resolve, reject) => socket.once("error", reject).listen(0, "127.0.0.1", resolve));
const port = socket.address().port;
await new Promise((resolve) => socket.close(resolve));
const child = spawn("python3", ["-m", "uvicorn", "scripts.future_skills_fixture_server:app", "--host", "127.0.0.1", "--port", String(port)], {
  env: { ...process.env, PYTHONPATH: backend, FUTURE_SKILLS_FRONTEND_PORT: "5319" }, stdio: "ignore",
});
const api = `http://127.0.0.1:${port}`;
const headers = { authorization: "Bearer fixture-student-8", "content-type": "application/json" };
let browser, page;
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    try {
      const response = await fetch(`${api}/health`);
      if (response.ok && (await response.json()).mode.includes("synthetic fixture")) { ready = true; break; }
    } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  assert.ok(ready, "isolated fixture unavailable");
  const model = {
    scenario: "Synthetic grouped classroom", priorities: ["Clear movement routes"], customPriority: "", width: 6, height: 4, nextId: 9,
    objects: [
      { id: "item-1", type: "door", label: "Door / entrance", x: 0, y: 0, rotation: 0 },
      { id: "item-2", type: "desk", label: "Student desk", x: 1, y: 1, rotation: 0 },
      { id: "item-3", type: "reading", label: "Reading corner", x: 0, y: 3, rotation: 0 },
    ],
    annotations: [
      { id: "note-4", x: 0, y: 3, label: "Reading note", help: "Quiet place" },
      { id: "note-5", x: 1, y: 1, label: "Desk note one", help: "First explanation" },
      { id: "note-6", x: 1, y: 1, label: "Desk note two", help: "Second explanation" },
      { id: "note-7", x: 1, y: 1, label: "Desk note three", help: "Third explanation" },
      { id: "note-8", x: 3, y: 2, label: "Empty note", help: "Empty location" },
    ],
    route: null, rationale: "", improvement: "",
  };
  browser = await chromium.launch({ headless: true });
  const mobile = process.env.C03_MOBILE === "1";
  page = await browser.newPage({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }, isMobile: mobile, hasTouch: mobile });
  await page.route("**/*", (route) => {
    const u = new URL(route.request().url());
    return u.hostname === "127.0.0.1" && u.port === "5319" ? route.continue() : route.abort();
  });
  await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8", username: "Synthetic keyboard learner" }, authProfile: { grade: "Grade 8" } });
  await page.route((u) => ["localhost", "127.0.0.1"].includes(u.hostname) && ["8000", "8001", "8049"].includes(u.port) && u.pathname.startsWith("/api/future-skills"), (route) => {
    const u = new URL(route.request().url()); u.hostname = "127.0.0.1"; u.port = String(port);
    return route.continue({ url: u.toString(), headers: { ...route.request().headers(), authorization: headers.authorization } });
  });
  await page.goto("http://127.0.0.1:5319/");
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await page.locator("#login-username").fill("student@example.com");
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  if (mobile) await page.getByRole("button", { name: "Open navigation menu" }).click();
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await page.getByRole("button", { name: "Start assessment" }).click();
  for (let i = 0; i < 25; i++) {
    await page.getByText(`Question ${i + 1} of 25`, { exact: true }).waitFor();
    await page.getByRole("radio", { name: "Not sure yet", exact: true }).check();
    await page.getByRole("button", { name: i === 24 ? "See my results" : "Next", exact: true }).click();
  }
  await page.getByRole("button", { name: "Explore Skill Quests" }).waitFor();
  const seed = await fetch(`${api}/api/future-skills/submissions/C03`, { method: "PUT", headers, body: JSON.stringify({ artifact: `CLASSROOM DESIGN v1\n${JSON.stringify(model)}`, expected_revision: 0, version: 1 }) });
  assert.ok(seed.ok, `seed failed: ${seed.status} ${await seed.text()}`);
  await page.getByRole("button", { name: "Explore Skill Quests" }).click();
  await page.getByRole("button", { name: "Explore Imagination Island", exact: true }).click();
  await page.getByRole("button", { name: /Open quest 3: Design an Inclusive Classroom/ }).first().click();
  await page.getByLabel("Classroom scenario or title").waitFor();
  await page.addStyleTag({ content: "* { pointer-events: none !important; }" });
  async function tabTo(locator) {
    for (let i = 0; i < 250; i++) {
      if (await locator.evaluate((e) => e === document.activeElement).catch(() => false)) return;
      await page.keyboard.press("Tab");
    }
    throw new Error(`Control not reachable by Tab: ${locator}`);
  }
  async function activate(name, key = "Enter") {
    await tabTo(page.getByRole("button", { name, exact: true }));
    await page.keyboard.press(key);
  }
  await activate("Next stage");
  await activate("Row 2, column 2: Student desk, 3 annotations");
  await activate("Move selected item", "Space");
  await activate("Row 2, column 3: empty");
  assert.ok(await page.getByText(/Annotations stay at their original location: row 2, column 2/).count());
  await activate("Next stage");
  const group = page.getByRole("button", { name: "Row 2, column 2: empty, 3 annotations" });
  assert.equal(await group.locator(".fs-class-note-count").innerText(), "3×");
  await page.locator(".fs-class-plan").screenshot({ path: `${dir}/grouped-desktop.png` });
  await activate("3. Desk note two — row 2, column 2");
  const help = page.getByLabel("Who does it help and why?");
  await tabTo(help);
  await page.keyboard.press("Meta+A");
  await page.keyboard.type("Updated by keyboard");
  await activate("4. Desk note three — row 2, column 2");
  await activate("Remove annotation", "Space");
  assert.equal(await page.getByRole("button", { name: "Row 2, column 2: empty, 2 annotations" }).locator(".fs-class-note-count").innerText(), "2×");
  await activate("Save draft");
  await page.getByText("Draft saved successfully.").waitFor();
  const saved = await (await fetch(`${api}/api/future-skills/submissions/C03?version=1`, { headers })).json();
  const parsed = JSON.parse(saved.draft.artifact.split("\n", 2)[1]);
  assert.equal(parsed.annotations.length, 4);
  assert.equal(parsed.annotations.find((a) => a.id === "note-6").help, "Updated by keyboard");
  assert.deepEqual(parsed.annotations.find((a) => a.id === "note-8"), model.annotations[4]);
  await activate("← Back to world");
  await tabTo(page.getByRole("button", { name: /Open quest 3: Design an Inclusive Classroom/ }).first());
  await page.keyboard.press("Enter");
  await page.getByLabel("Classroom scenario or title").waitFor();
  await activate("Next stage");
  await activate("Next stage");
  assert.equal(await page.getByRole("button", { name: "Row 2, column 2: empty, 2 annotations" }).count(), 1);
  const resumed = await (await fetch(`${api}/api/future-skills/submissions/C03?version=1`, { headers })).json();
  assert.equal(resumed.draft.artifact, saved.draft.artifact);
  console.log(`PASS keyboard grouped selection, move warning, edit/remove, exact draft save/resume; evidence=${dir}; fixture=${port}`);
} catch (error) {
  await page?.screenshot({ path: `${dir}/failure.png`, fullPage: true }).catch(() => {});
  console.error(`FAIL evidence=${dir}`, error);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  child.kill();
}
