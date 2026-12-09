/* Headed C04 journey: local volatile fixture only. */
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
const headers = { authorization: "Bearer fixture-student-8" };
const dir = await mkdtemp(join(tmpdir(), "c04-water-journey-"));
const socket = createServer();
await new Promise((resolve, reject) => socket.once("error", reject).listen(0, "127.0.0.1", resolve));
const port = socket.address().port;
await new Promise((resolve) => socket.close(resolve));
const child = spawn("python3", ["-m", "uvicorn", "scripts.future_skills_fixture_server:app", "--host", "127.0.0.1", "--port", String(port)], { env: { ...process.env, PYTHONPATH: backend, FUTURE_SKILLS_FRONTEND_PORT: "5329" }, stdio: "inherit" });
const api = `http://127.0.0.1:${port}`;
let browser, context, page;
const shots = [];
async function workspace() {
  const r = await fetch(`${api}/api/future-skills/submissions/C04?version=1`, { headers });
  assert.equal(r.status, 200);
  return r.json();
}
async function shot(name, locator = ".fs-water") {
  const file = `${name}.png`;
  await page.locator(locator).first().screenshot({ path: join(dir, file) });
  shots.push(file);
}
async function fullCapture(stage, views) {
  for (const [width, height, dark] of views) {
    await page.setViewportSize({ width, height });
    await page.evaluate((value) => document.body.classList.toggle("dark-mode", value), dark);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(500);
    const name = `${stage}-${width}-${dark ? "dark" : "light"}-full.png`;
    await page.screenshot({ path: join(dir, name), fullPage: true, animations: "disabled" });
    shots.push(name);
    const geometry = await page.evaluate(() => {
      const bounds = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, width: r.width, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }; };
      return { viewport: innerWidth, document: document.documentElement.scrollWidth, lab: bounds(document.querySelector(".fs-water")), scenes: [...document.querySelectorAll(".fs-water-scene")].map(bounds) };
    });
    await writeFile(join(dir, `${name}.json`), JSON.stringify(geometry, null, 2));
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => document.body.classList.remove("dark-mode"));
}
const twoViews = [[1440, 900, false], [390, 844, true]];
const fourViews = [[1440, 900, false], [1440, 900, true], [390, 844, false], [390, 844, true]];
async function drag(source, dest) {
  await source.scrollIntoViewIfNeeded();
  const a = await source.boundingBox(), b = await dest.boundingBox();
  assert.ok(a && b);
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 12 });
  await page.mouse.up();
}
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(`${api}/health`); if (r.ok && (await r.json()).mode.includes("synthetic fixture")) { ready = true; break; } } catch { /* wait */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  assert.ok(ready, "fixture did not start");
  browser = await chromium.launch({ headless: false });
  context = await browser.newContext({ viewport: { width: 1440, height: 900 }, hasTouch: true, recordVideo: { dir: join(dir, "video"), size: { width: 1440, height: 900 } } });
  page = await context.newPage();
  await page.route("**/*", (route) => {
    const u = new URL(route.request().url());
    return u.hostname === "127.0.0.1" && u.port === "5329" ? route.continue() : route.abort();
  });
  await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8", username: "Synthetic C04 learner" }, authProfile: { grade: "Grade 8" } });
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
  await page.getByRole("button", { name: "Explore Imagination Island", exact: true }).click();
  const quest = page.getByRole("button", { name: /Open quest 4: Three Ways to Save Water/ }).first();
  await quest.click();
  await page.getByLabel("Project title").fill("Save Every Drop");
  const hero = page.locator('.fs-quest-briefing img[src*="C04-hero.webp"]');
  await hero.waitFor();
  assert.ok(await hero.evaluate((img) => img.complete && img.naturalWidth > 0), "C04 hero did not load");
  await page.getByRole("button", { name: "Explore: Tap left running" }).click();
  await page.getByLabel("Where is water used or wasted?").fill("At school handwashing taps, water runs while students soap their hands.");
  await page.getByLabel("Who is affected?").fill("Students and the school community");
  await page.getByLabel("Why does it matter?").fill("Water may be used unnecessarily.");
  await shot("discover");
  await fullCapture("discover", twoViews);
  await page.getByRole("button", { name: "2. Invent three ideas" }).click();
  const ideas = [
    ["Tap reminder sign", "Running tap", "A clear sign shows when to turn off the tap while soaping.", "Card and a supervised display", "May remind students to stop unnecessary flow."],
    ["Handwashing timer reminder", "Running tap", "A simple timer prompts the handwashing sequence.", "Timer and instructions", "May help students remember the sequence."],
    ["Tap-maintenance reporting system", "Leaks", "Students report leaks to staff who arrange maintenance.", "Reporting chart and adult supervision", "May help staff notice leaks sooner."],
  ];
  for (let i = 0; i < 3; i++) {
    if (i) await page.getByRole("button", { name: `💡 Idea ${i + 1}` }).click();
    for (const [label, value] of [["Idea name", ideas[i][0]], ["Problem addressed", ideas[i][1]], ["How the solution works", ideas[i][2]], ["Materials or actions needed", ideas[i][3]], ["Expected benefit", ideas[i][4]]]) await page.getByLabel(label, { exact: true }).fill(value);
  }
  await page.getByRole("button", { name: "💡 Tap reminder sign" }).click();
  assert.equal(await page.getByLabel("Idea name").inputValue(), ideas[0][0]);
  await page.getByLabel("Why choose this idea?").fill("A clear sign is simple to make and can be placed where students see it.");
  await shot("ideas");
  await fullCapture("ideas", twoViews);
  await page.getByRole("button", { name: "3. Build a prototype" }).click();
  const cell = (name) => page.getByRole("button", { name, exact: true });
  async function add(type, scene, row, col, label, note) {
    await page.getByLabel("Element library").selectOption(type);
    await cell(`${scene} row ${row}, column ${col}: empty`).click();
    await page.getByLabel("Element label").fill(label);
    if (note) await page.getByLabel("Numbered callout").selectOption(String(note));
  }
  await add("tap", "Before", 1, 2, "Running tap", 1);
  await add("flow", "Before", 2, 2, "Water flowing", 0);
  await shot("before", 'section[aria-label="Before scene"]');
  await add("tap", "After", 1, 2, "Tap off while soaping", 3);
  await add("sign", "After", 1, 4, "Turn tap off while soaping", 2);
  await add("custom", "After", 2, 4, "Wash sequence", 4);
  await drag(cell("After row 1, column 4: Turn tap off while soaping, callout 2"), cell("After row 2, column 3: empty"));
  await cell("After row 2, column 3: Turn tap off while soaping, callout 2").waitFor();
  await drag(cell("After row 2, column 3: Turn tap off while soaping, callout 2"), cell("After row 1, column 2: Tap off while soaping, callout 3"));
  await page.getByText("That cell is occupied. Choose an empty cell.").waitFor();
  await cell("After row 2, column 3: Turn tap off while soaping, callout 2").focus();
  await page.keyboard.press("Enter");
  await cell("After row 3, column 3: empty").focus();
  await page.keyboard.press("Enter");
  await cell("After row 3, column 3: Turn tap off while soaping, callout 2").waitFor();
  await page.getByRole("button", { name: "Undo last scene change" }).click();
  await cell("After row 2, column 3: Turn tap off while soaping, callout 2").waitFor();
  await page.setViewportSize({ width: 390, height: 900 });
  const touchSource = cell("After row 2, column 3: Turn tap off while soaping, callout 2");
  const touchTarget = cell("After row 3, column 3: empty");
  await page.locator('section[aria-label="After scene"]').evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  await page.waitForTimeout(300);
  const touch = await context.newCDPSession(page);
  const a = await touchSource.boundingBox(), b = await touchTarget.boundingBox();
  assert.ok(a && b && a.y >= 0 && b.y + b.height <= 900, "touch source and target must be in viewport");
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: a.x + a.width / 2, y: a.y + a.height / 2 }] });
  for (let step = 1; step <= 5; step++) {
    await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: a.x + a.width / 2 + (b.x - a.x) * step / 5, y: a.y + a.height / 2 + (b.y - a.y) * step / 5 }] });
  }
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cell("After row 3, column 3: Turn tap off while soaping, callout 2").waitFor();
  await cell("After row 3, column 3: Turn tap off while soaping, callout 2").tap();
  await cell("After row 2, column 3: empty").tap();
  await cell("After row 2, column 3: Turn tap off while soaping, callout 2").waitFor();
  await touch.detach();
  const geometry = await page.locator(".fs-water-builder").evaluate((builder) => {
    const rect = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, width: r.width }; };
    return { viewport: innerWidth, builder: rect(builder), scenes: [...builder.querySelectorAll(".fs-water-scene")].map((scene) => ({ scene: rect(scene), grid: rect(scene.querySelector(".fs-water-grid")), cells: [...scene.querySelectorAll(".fs-water-grid button")].map(rect) })) };
  });
  console.log("C04 MOBILE GEOMETRY", JSON.stringify(geometry));
  for (const { scene, grid, cells } of geometry.scenes) {
    assert.ok(scene.left >= 0 && scene.right <= geometry.viewport + 1, "scene outside mobile viewport");
    assert.ok(grid.left >= scene.left && grid.right <= scene.right + 1, "grid outside scene");
    assert.ok(cells.every((c) => c.left >= grid.left - 1 && c.right <= grid.right + 1), "cell outside grid");
  }
  for (const dark of [false, true]) {
    await page.evaluate((v) => document.body.classList.toggle("dark-mode", v), dark);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "mobile horizontal overflow");
    await shot(`mobile-${dark ? "dark" : "light"}`, ".fs-water-builder");
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const dark of [false, true]) {
    await page.evaluate((v) => document.body.classList.toggle("dark-mode", v), dark);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "desktop horizontal overflow");
    await shot(`desktop-${dark ? "dark" : "light"}`, ".fs-water-builder");
  }
  await page.evaluate(() => document.body.classList.remove("dark-mode"));
  await shot("after", 'section[aria-label="After scene"]');
  await shot("selected-editor", ".fs-water-builder");
  for (const [label, text] of [["1. Problem", "The tap is left running during soaping."], ["2. Intervention", "A clear sign reminds students to turn it off."], ["3. What changes", "The tap is off while hands are being soaped."], ["4. Why it could help", "The reminder could reduce unnecessary flow."]]) await page.getByLabel(label, { exact: true }).fill(text);
  await page.getByLabel("How could your solution reduce unnecessary water use?").fill("The sign prompts students to turn the tap off when water is not needed.");
  await shot("annotations", ".fs-water-annotations");
  await fullCapture("prototype", fourViews);
  await page.getByRole("button", { name: "4. Improve & review" }).click();
  await page.getByLabel("Limitations or potential challenges").fill("Students may overlook the sign and the school must approve its placement.");
  await page.getByLabel("Feedback or observations").fill("Fictional feedback from a simulated review: the original sign wording was too long.");
  await page.getByLabel("Revision note").fill("Shortened the reminder and added a clear handwashing sequence.");
  await fullCapture("review", fourViews);
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await page.getByText("Draft saved successfully.").waitFor();
  const saved = await workspace();
  assert.equal(saved.attempts.length, 0);
  const data = JSON.parse(saved.draft.artifact.slice("WATER LAB v1\n".length));
  assert.deepEqual(data.ideas.map((v) => v.name), ideas.map((v) => v[0]));
  assert.equal(data.chosen, 0);
  assert.ok(data.after.some((o) => o.label === "Turn tap off while soaping" && o.x === 2 && o.y === 1 && o.note === 2));
  assert.ok(data.revision.includes("Shortened"));
  await page.getByRole("button", { name: "← Back to world" }).click();
  await quest.click();
  await page.getByRole("button", { name: "3. Build a prototype" }).click();
  await cell("After row 2, column 3: Turn tap off while soaping, callout 2").waitFor();
  assert.equal(await page.getByLabel("2. Intervention").inputValue(), "A clear sign reminds students to turn it off.");
  assert.equal((await workspace()).draft.artifact, saved.draft.artifact);
  await shot("resumed");
  if (process.env.C04_OWNER === "1") {
    await drag(cell("After row 2, column 3: Turn tap off while soaping, callout 2"), cell("After row 3, column 3: empty"));
    await cell("After row 3, column 3: Turn tap off while soaping, callout 2").waitFor();
    await page.getByRole("button", { name: "Save draft", exact: true }).click();
    await page.getByText("Draft saved successfully.").waitFor();
    const ownerSaved = await workspace();
    await page.reload();
    await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
    await page.getByRole("button", { name: "Skill Quests", exact: true }).click();
    await page.getByRole("button", { name: "Explore Imagination Island", exact: true }).click();
    await quest.click();
    await page.getByRole("button", { name: "3. Build a prototype" }).click();
    await cell("After row 3, column 3: Turn tap off while soaping, callout 2").waitFor();
    assert.equal((await workspace()).draft.artifact, ownerSaved.draft.artifact);
    assert.ok(await page.getByLabel("Element library").isEnabled());
    await page.getByRole("heading", { name: "Build a prototype" }).scrollIntoViewIfNeeded();
    console.log(`C04 OWNER READY frontend=${frontend}/ fixture=${port} evidence=${dir} writable=yes drag-save-reload=verified`);
    await new Promise((resolve) => page.once("close", resolve));
  } else {
  await page.getByRole("button", { name: "Review saved draft" }).click();
  await page.getByRole("heading", { name: "Review your saved work" }).waitFor();
  for (const idea of ideas) assert.ok(await page.getByText(idea[0], { exact: false }).count());
  await shot("review", ".fs-water-review");
  const request = page.waitForRequest((r) => r.method() === "POST" && r.url().includes("/submissions/C04/submit"));
  await page.getByRole("button", { name: "Submit saved draft" }).click();
  const body = (await request).postDataJSON();
  await page.getByText(/Pending human review/).waitFor();
  const submitted = await workspace();
  assert.equal(submitted.attempts.length, 1);
  assert.equal(submitted.attempts[0].feedback.type, "pending_review");
  assert.equal(submitted.attempts[0].artifact, saved.draft.artifact);
  const retry = await fetch(`${api}/api/future-skills/submissions/C04/submit`, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(body) });
  assert.ok(retry.ok);
  assert.equal((await workspace()).attempts.length, 1);
  await page.getByRole("button", { name: "← Back to world" }).click();
  await quest.click();
  await page.getByText(/Pending human review/).waitFor();
  await shot("submitted", 'section[aria-label="Submitted work"]');
  console.log(`C04 JOURNEY PASS frontend=${frontend} fixture=${port} evidence=${dir}`);
  }
} catch (error) {
  await page?.screenshot({ path: join(dir, "failure.png"), fullPage: true }).catch(() => {});
  console.error(`C04 JOURNEY FAIL fixture=${port} evidence=${dir}`, error);
  process.exitCode = 1;
} finally {
  await context?.close();
  await browser?.close();
  child.kill();
  await writeFile(join(dir, "index.html"), `<!doctype html><meta charset="utf-8"><title>C04 synthetic journey</title><h1>C04 synthetic journey</h1><p>Fictional Grade 8 work; no physical test or publication approval.</p>${shots.map((s) => `<figure><figcaption>${s}</figcaption><a href="${s}"><img loading="lazy" style="max-width:100%" src="${s}" alt="${s}"></a></figure>`).join("")}`);
}
