/* Headed journeys against disposable, in-memory fixtures. */
import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdtemp, mkdir, writeFile, rename } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { mockSupabaseLogin } from "../e2e/support/mockAuth.js";

const frontend = "http://127.0.0.1:5329";
const backend = fileURLToPath(new URL("../../backend", import.meta.url));
const headers = { authorization: "Bearer fixture-student-8" };
const root = await mkdtemp(join(tmpdir(), "enterprise-journeys-"));
const specs = [
  { id: "E01", title: "Plan a Class Activity", workspace: "Reading circle timeline editor", review: "Reading circle plan", marker: "Choose accessible books" },
  { id: "E02", title: "Price a School-Fair Product", workspace: "Bookmark price studio", review: "Bookmark pricing model", marker: "Card paper" },
  { id: "E03", title: "The Rs 500 Mini Business", workspace: "Mini business budget workspace", review: "Mini business budget plan", marker: "Card and paper" },
  { id: "E04", title: "Discover a Community Need", workspace: "Community service design workspace", review: "Community service plan", marker: "Ask permission" },
];
const selected = process.env.ENTERPRISE_QUEST ? specs.filter((s) => s.id === process.env.ENTERPRISE_QUEST) : specs;
assert.ok(selected.length, "Invalid quest selection");
const browser = await chromium.launch({ headless: false });
const results = [];

async function createWork(page, id) {
  if (id === "E01") {
    await page.getByLabel("Available time and materials").fill("Thirty minutes, borrowed books and a classroom board.");
    for (const [name, role, timing] of [
      ["Choose accessible books", "Two volunteers select books at different reading levels", "Five minutes; borrowed books"],
      ["Invite classmates", "A facilitator invites everyone to choose a role", "Five minutes; classroom board"],
      ["Read and discuss", "Readers take turns; listening is also welcome", "Fifteen minutes; books"],
    ]) {
      await page.getByRole("button", { name: "Add task", exact: true }).click();
      await page.getByLabel("Task", { exact: true }).fill(name);
      await page.getByLabel("Role or responsibility").fill(role);
      await page.getByLabel("Time or materials", { exact: true }).fill(timing);
    }
    await page.getByLabel("How will everyone be included fairly?").fill("Offer reading, listening and timekeeping roles without forcing anyone to read aloud.");
    await page.getByLabel("What would you revise or check?").fill("Check that large-print books are available and leave time to tidy.");
    await page.getByRole("button", { name: "Move Read and discuss earlier" }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Undo", exact: true }).click();
  } else if (id === "E02") {
    for (const [name, detail, amount] of [["Card paper", "Paper for the fictional batch", "40.50"], ["Ribbon", "Decorations for the batch", "19.50"]]) {
      await page.getByRole("button", { name: "Add batch cost" }).click();
      await page.getByLabel("Cost item").fill(name);
      await page.getByLabel("What does this cover?").fill(detail);
      await page.getByLabel("Batch cost in rupees").fill(amount);
    }
    await page.getByLabel("Proposed price per bookmark in rupees").fill("10");
    await page.getByLabel("Assumed number of bookmarks sold").fill("12");
    await page.getByLabel("Explain your price and value").fill("At Rs 10 each, 12 assumed sales cover the fictional batch cost; actual sales are uncertain.");
    assert.match(await page.getByLabel("Bookmark pricing model").textContent(), /Projected profit or loss:\s*Rs 60\.00/);
    await page.getByRole("button", { name: /Card paper ·/ }).focus();
    await page.keyboard.press("Enter");
    await page.getByLabel("What does this cover?").fill("Paper for twelve fictional bookmarks");
  } else if (id === "E03") {
    await page.getByLabel("Who will use your stall and what value will it offer?").fill("Classmates who enjoy reading can buy handmade bookmarks.");
    await page.getByLabel("Simple stall plan").fill("Prepare a small batch and display it at the school fair with permission.");
    for (const [name, why, amount] of [["Card and paper", "Bookmark materials", "220"], ["Ribbon", "Decoration", "80"], ["Display", "Reused box and sign", "60"]]) {
      await page.getByRole("button", { name: "Add expense" }).click();
      await page.getByLabel("Expense", { exact: true }).fill(name);
      await page.getByLabel("Why is it needed?").fill(why);
      await page.getByLabel("Estimated cost in rupees").fill(amount);
    }
    await page.getByLabel("Estimated cost in rupees").fill("45");
    await page.getByLabel("Promotion idea").fill("Use an honest sign at the stall.");
    await page.getByLabel("Risks and practical choices").fill("Sales may be low; make a small batch and reuse materials.");
    await page.getByLabel("What would you revise?").fill("Use a recycled box to reduce the display estimate.");
    assert.match(await page.getByLabel("Mini business budget plan").textContent(), /Remaining:\s*Rs 155\.00/);
    await page.getByRole("button", { name: /Card and paper ·/ }).focus();
    await page.keyboard.press("Enter");
  } else {
    await page.getByLabel("Community problem or need").fill("Some children may have limited access to books outside school; check this without private data.");
    await page.getByLabel("Questions you could ask users without private data").fill("What books would be useful? Where could a shared shelf be accessible?");
    await page.getByLabel("Low-cost service idea").fill("A supervised book-sharing shelf with donated books and a reused box.");
    for (const [name, detail, time] of [["Ask permission", "Ask a teacher for an accessible location", "First week"], ["Gather books", "Invite voluntary donations without recording names", "Second week"], ["Try the shelf", "Ask general anonymous questions about access", "Third week"]]) {
      await page.getByRole("button", { name: "Add project step" }).click();
      await page.getByLabel("Project step", { exact: true }).fill(name);
      await page.getByLabel("Resources or responsibility").fill(detail);
      await page.getByLabel("Timing", { exact: true }).fill(time);
    }
    await page.getByLabel("Ethics and privacy considerations").fill("Participation is voluntary; do not collect names or contact details.");
    await page.getByLabel("Feasibility and what you would revise").fill("Start with a reused box and check accessibility before expanding.");
    await page.getByRole("button", { name: "Move Try the shelf earlier" }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Undo", exact: true }).click();
  }
}

try {
  for (const spec of selected) {
    let fixture, context;
    const evidence = join(root, spec.id);
    await mkdir(evidence);
    try {
      const socket = createServer();
      await new Promise((resolve, reject) => socket.once("error", reject).listen(0, "127.0.0.1", resolve));
      const port = socket.address().port;
      await new Promise((resolve) => socket.close(resolve));
      fixture = spawn("python3", ["-m", "uvicorn", "scripts.future_skills_fixture_server:app", "--host", "127.0.0.1", "--port", String(port)], {
        env: { ...process.env, PYTHONPATH: backend, FUTURE_SKILLS_FRONTEND_PORT: "5329" }, stdio: "ignore",
      });
      const api = `http://127.0.0.1:${port}`;
      let ready = false;
      for (let i = 0; i < 100; i++) {
        try { const r = await fetch(`${api}/health`); if (r.ok && (await r.json()).mode.includes("synthetic fixture")) { ready = true; break; } } catch { /* starting */ }
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      assert.ok(ready, "Disposable fixture did not start");
      context = await browser.newContext({ viewport: { width: 1440, height: 900 }, hasTouch: true, recordVideo: { dir: evidence, size: { width: 1440, height: 900 } } });
      const page = await context.newPage();
      const video = page.video();
      page.setDefaultTimeout(30000);
      await page.route("**/*", (route) => new URL(route.request().url()).origin === frontend ? route.continue() : route.abort());
      await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8", username: `Synthetic ${spec.id} learner` }, authProfile: { grade: "Grade 8" } });
      await page.route((u) => ["localhost", "127.0.0.1"].includes(u.hostname) && ["8000", "8001", "8049"].includes(u.port) && u.pathname.startsWith("/api/future-skills"), (route) => {
        const url = new URL(route.request().url()); url.hostname = "127.0.0.1"; url.port = String(port);
        return route.continue({ url: url.toString(), headers: { ...route.request().headers(), authorization: headers.authorization } });
      });
      async function work() {
        const response = await fetch(`${api}/api/future-skills/submissions/${spec.id}?version=1`, { headers });
        assert.equal(response.status, 200); return response.json();
      }
      async function captures(stage) {
        await page.evaluate(async () => { await Promise.all([...document.images].map((image) => image.decode().catch(() => {}))); });
        for (const [width, height] of [[1440, 900], [390, 844]]) {
          await page.setViewportSize({ width, height });
          for (const dark of [false, true]) {
            await page.evaluate((enabled) => document.body.classList.toggle("dark-mode", enabled), dark);
            await page.waitForTimeout(200);
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${spec.id} ${stage} ${width} overflow`);
            await page.screenshot({ path: join(evidence, `${stage}-${width}-${dark ? "dark" : "light"}.png`), fullPage: true, animations: "disabled" });
          }
        }
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.evaluate(() => document.body.classList.remove("dark-mode"));
      }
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
      await page.getByRole("button", { name: "Explore Enterprise Village", exact: true }).click();
      const quest = page.getByRole("button", { name: new RegExp(`Open quest [1-4]: ${spec.title}`) }).first();
      await quest.click();
      await page.getByLabel(spec.workspace).waitFor();
      const hero = page.locator(".fs-quest-briefing img").first();
      await hero.evaluate(async (image) => image.decode());
      assert.ok(await hero.evaluate((image) => image.complete && image.naturalWidth > 0), "Quest artwork unavailable");
      await createWork(page, spec.id);
      await page.setViewportSize({ width: 390, height: 844 });
      const touchTarget = page.getByLabel(spec.workspace).getByRole("button", { name: spec.id === "E01" ? "1. Choose accessible books" : spec.id === "E02" ? /Card paper ·/ : spec.id === "E03" ? /Card and paper ·/ : "1. Ask permission" }).first();
      await touchTarget.tap();
      await page.setViewportSize({ width: 1440, height: 900 });
      await captures("workspace");
      await page.getByRole("button", { name: "Save draft", exact: true }).click();
      await page.getByText("Draft saved successfully.").waitFor();
      const saved = await work();
      assert.ok(saved.draft.artifact.includes(spec.marker));
      assert.equal(saved.attempts.length, 0);
      await page.getByRole("button", { name: "← Back to world" }).click();
      await quest.click();
      await page.getByLabel(spec.workspace).waitFor();
      assert.equal((await work()).draft.artifact, saved.draft.artifact);
      assert.ok((await page.getByLabel(spec.workspace).textContent()).includes(spec.marker));
      await page.getByRole("button", { name: "Review saved draft" }).click();
      assert.ok((await page.getByLabel(spec.review).textContent()).includes(spec.marker));
      await captures("review");
      const request = page.waitForRequest((r) => r.method() === "POST" && r.url().includes(`/submissions/${spec.id}/submit`));
      await page.getByRole("button", { name: "Submit saved draft" }).click();
      const body = (await request).postDataJSON();
      await page.getByText(/Pending human review/).waitFor();
      const submitted = await work();
      assert.equal(submitted.attempts.length, 1);
      assert.equal(submitted.attempts[0].artifact, saved.draft.artifact);
      assert.equal(submitted.attempts[0].feedback.type, "pending_review");
      const retry = await fetch(`${api}/api/future-skills/submissions/${spec.id}/submit`, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(body) });
      assert.ok(retry.ok);
      assert.equal((await work()).attempts.length, 1);
      await page.getByRole("button", { name: "← Back to world" }).click();
      await quest.click();
      await page.getByText(/Pending human review/).waitFor();
      assert.ok((await page.getByLabel("Submitted work").textContent()).includes(spec.marker));
      await context.close(); context = null;
      await rename(await video.path(), join(evidence, "journey.webm"));
      results.push({ id: spec.id, status: "PASS", fixture: port });
      console.log(`${spec.id} PASS ${evidence}`);
    } catch (error) {
      results.push({ id: spec.id, status: "FAIL", error: String(error) });
      console.error(`${spec.id} FAIL`, error);
    } finally {
      await context?.close();
      fixture?.kill();
    }
  }
} finally {
  await browser.close();
  await writeFile(join(root, "results.json"), JSON.stringify(results, null, 2));
  console.log(`EVIDENCE ${root}`);
  if (results.length !== selected.length || results.some((r) => r.status !== "PASS")) process.exitCode = 1;
}
