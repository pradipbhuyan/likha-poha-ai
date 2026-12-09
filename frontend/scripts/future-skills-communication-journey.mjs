/* Disposable, local-only Communication Bridge headed journeys. */
import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { mockSupabaseLogin } from "../e2e/support/mockAuth.js";

const frontend = "http://127.0.0.1:5329";
const backend = fileURLToPath(new URL("../../backend", import.meta.url));
const headers = { authorization: "Bearer fixture-student-8" };
const root = await mkdtemp(join(tmpdir(), "communication-bridge-"));
const scenarios = [
  { id: "M01", title: "Explain It Simply", board: "Explanation steps", cards: [
    ["The concept", "Fractions show equal parts of a whole."],
    ["Explain it simply", "The bottom number tells how many equal pieces there are."],
    ["Everyday analogy", "Think of a pizza cut into four equal slices."],
    ["Question to check understanding", "If you take one slice, what fraction is that?"],
  ], contextLabel: "Who is your learner and what do they already know?", context: "A younger learner knows how to share snacks equally." },
  { id: "M02", title: "Listen Before Recommending", board: "Interview cards", cards: [
    ["Discovery question 1", "What do you need to write or draw most often?"],
    ["Discovery question 2", "How do you prefer to carry your stationery?"],
    ["Discovery question 3", "What has worked well for you before?"],
    ["Discovery question 4", "How much can you spend?"],
    ["Discovery question 5", "What matters most when choosing an item?"],
    ["Justified recommendation", "Consider the notebook within the stated budget because writing space is the main need; check its price first."],
  ], contextLabel: "Fictional needs and stated budget", context: "The fictional classmate needs writing paper and can spend up to Rs 50." },
  { id: "M03", title: "One-Minute Idea Pitch", board: "Pitch cards", cards: [
    ["Problem", "Some students lack a quiet place to read during breaks."],
    ["Realistic solution", "Set up a small reading corner with donated books and a teacher's permission."],
    ["Invite feedback", "What would make this corner useful and welcoming to everyone?"],
    ["Revision", "I added a plan for sharing space after imagined feedback."],
  ], contextLabel: "Audience and school context", context: "A student council considering a quiet reading space." },
  { id: "M04", title: "Handle the Customer Objection", board: "Roleplay cards", cards: [
    ["Customer objection", "This school-fair bookmark costs more than I expected."],
    ["Ask before replying", "What price range would work for you?"],
    ["Customer response", "I can spend a little less than this price."],
    ["Fair alternatives", "Offer a simpler bookmark if available, or suggest coming back later."],
    ["Respectful response", "Thanks for telling me. There is no pressure to buy."],
  ], contextLabel: "Fictional product and context", context: "A simulated customer asks about a handmade bookmark at a school fair." },
];
const selectedScenarios = process.env.COMMUNICATION_QUEST ? scenarios.filter((item) => item.id === process.env.COMMUNICATION_QUEST) : scenarios;
assert.ok(selectedScenarios.length, "Unknown communication quest");
const browser = await chromium.launch({ headless: false });
const results = [];
try {
  for (const spec of selectedScenarios) {
    const server = createServer();
    await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
    const port = server.address().port;
    await new Promise((resolve) => server.close(resolve));
    const fixture = spawn("python3", ["-m", "uvicorn", "scripts.future_skills_fixture_server:app", "--host", "127.0.0.1", "--port", String(port)], { env: { ...process.env, PYTHONPATH: backend, FUTURE_SKILLS_FRONTEND_PORT: "5329" }, stdio: "ignore" });
    const api = `http://127.0.0.1:${port}`;
    const evidence = join(root, spec.id);
    await mkdir(evidence);
    let context;
    try {
      let ready = false;
      for (let i = 0; i < 100; i++) {
        try { const r = await fetch(`${api}/health`); if (r.ok && (await r.json()).mode.includes("synthetic fixture")) { ready = true; break; } } catch { /* starting */ }
        await new Promise((r) => setTimeout(r, 200));
      }
      assert.ok(ready, `${spec.id} fixture unavailable`);
      context = await browser.newContext({ viewport: { width: 1440, height: 900 }, hasTouch: true, recordVideo: { dir: evidence, size: { width: 1440, height: 900 } } });
      const page = await context.newPage();
      page.setDefaultTimeout(30000);
      await page.route("**/*", (route) => {
        const u = new URL(route.request().url());
        return u.hostname === "127.0.0.1" && u.port === "5329" ? route.continue() : route.abort();
      });
      await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8", username: `Synthetic ${spec.id} learner` }, authProfile: { grade: "Grade 8" } });
      await page.route((u) => ["localhost", "127.0.0.1"].includes(u.hostname) && ["8000", "8001", "8049"].includes(u.port) && u.pathname.startsWith("/api/future-skills"), (route) => {
        const u = new URL(route.request().url()); u.hostname = "127.0.0.1"; u.port = String(port);
        return route.continue({ url: u.toString(), headers: { ...route.request().headers(), authorization: headers.authorization } });
      });
      async function workspace() {
        const response = await fetch(`${api}/api/future-skills/submissions/${spec.id}?version=1`, { headers });
        assert.equal(response.status, 200);
        return response.json();
      }
      async function captures(stage) {
        for (const [width, height] of [[1440, 900], [390, 844]]) {
          await page.setViewportSize({ width, height });
          for (const dark of [false, true]) {
            await page.evaluate((value) => document.body.classList.toggle("dark-mode", value), dark);
            await page.waitForTimeout(250);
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
      await page.getByRole("button", { name: "Explore Communication Bridge", exact: true }).click();
      const quest = page.getByRole("button", { name: new RegExp(`Open quest [1-4]: ${spec.title}`) }).first();
      await quest.click();
      const board = page.getByLabel(spec.board);
      await board.waitFor();
      const hero = page.locator(".fs-quest-briefing img").first();
      await hero.scrollIntoViewIfNeeded();
      await hero.evaluate(async (img) => { await img.decode(); });
      assert.ok(await hero.evaluate((img) => img.complete && img.naturalWidth > 0), `${spec.id} art not loaded`);
      for (const [label, text] of spec.cards) {
        await board.getByRole("button", { name: new RegExp(label) }).click();
        await page.getByLabel("Your words", { exact: true }).fill(text);
      }
      await page.getByLabel(spec.contextLabel).fill(spec.context);
      if (spec.id === "M03") await page.getByLabel("What would you check or improve?").fill("My first practice was rushed; pause after the problem and shorten the solution.");
      if (spec.id === "M01") await page.getByLabel("Key takeaway for your learner").fill("A fraction describes equal parts of one whole.");
      if (spec.id === "M02") {
        await page.getByLabel("Stakeholder name").fill("Classmate");
        await page.getByLabel("Fictional response").fill("I need paper for daily notes.");
        await page.getByLabel("Need or preference").fill("Writing paper");
        await page.getByLabel("Priority", { exact: true }).fill("High");
        await page.getByRole("button", { name: /Stakeholder 2/ }).click();
        await page.getByLabel("Stakeholder name").fill("Teacher");
        await page.getByLabel("Fictional response").fill("A durable cover would help.");
        await page.getByLabel("Need or preference").fill("Durability");
        await page.getByLabel("Budget or resource constraint").fill("Rs 50 fictional maximum");
        await page.getByRole("button", { name: /Choice 1/ }).click();
        await page.getByLabel("Choice name").fill("Notebook");
        await page.getByLabel("Cost or resources").fill("Rs 40 fictional");
        await page.getByLabel("Supported needs").fill("Writing paper");
        await page.getByLabel("Unmet needs").fill("Limited cover durability");
        await page.getByRole("button", { name: /Choice 2/ }).click();
        await page.getByLabel("Choice name").fill("Folder");
        await page.getByLabel("Cost or resources").fill("Rs 45 fictional");
        await page.getByLabel("Supported needs").fill("Protects pages");
        await page.getByLabel("Unmet needs").fill("No paper included");
        await page.getByRole("button", { name: /Notebook/ }).click();
        await page.getByRole("button", { name: "Select this choice" }).first().click();
        await page.getByLabel("Trade-off").fill("Notebook supplies paper; the folder protects pages but lacks paper.");
      }
      if (spec.id === "M04") {
        await page.getByLabel("Alternative response").fill("Ask about the customer's budget.");
        await page.getByLabel("Imagined consequence").fill("The customer might explain their needs.");
        await page.getByRole("button", { name: "Approach 2", exact: true }).click();
        await page.getByLabel("Alternative response").fill("Offer a simpler bookmark if available.");
        await page.getByLabel("Imagined consequence").fill("The customer might consider the alternative.");
        await page.getByRole("button", { name: "Prefer approach 1" }).click();
        await page.getByLabel("Why do you prefer this approach?").fill("Listening first avoids pressure.");
      }
      if (spec.id === "M01" || spec.id === "M03" || spec.id === "M04") {
        const earlier = page.getByRole("button", { name: spec.id === "M01" ? "Move step earlier" : "Move card earlier" });
        await earlier.click();
        await page.getByRole("button", { name: "Undo order change" }).click();
      }
      if (spec.id === "M03") {
        await page.getByRole("button", { name: "Start timer" }).click();
        await page.waitForTimeout(2300);
        assert.ok(!((await page.getByLabel("Optional rehearsal timer").textContent()).includes("60 seconds remaining")));
        await page.getByRole("button", { name: "Pause timer" }).click();
        const paused = await page.getByLabel("Optional rehearsal timer").locator("output").textContent();
        await page.waitForTimeout(1200);
        assert.equal(await page.getByLabel("Optional rehearsal timer").locator("output").textContent(), paused);
        await page.getByRole("button", { name: "Reset timer" }).click();
        assert.match(await page.getByLabel("Optional rehearsal timer").locator("output").textContent(), /60 seconds remaining/);
      }
      if (spec.id !== "M02") {
        const cards = board.locator("button");
        const initial = await cards.evaluateAll((items) => items.map((el) => el.dataset.cardId || el.dataset.communicationCard));
        const first = cards.nth(0), second = cards.nth(1);
        await first.scrollIntoViewIfNeeded();
        const a = await first.boundingBox(), b = await second.boundingBox();
        assert.ok(a && b, `${spec.id} card bounds unavailable`);
        await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
        await page.mouse.down();
        await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 10 });
        await page.mouse.up();
        assert.deepEqual((await cards.evaluateAll((items) => items.map((el) => el.dataset.cardId || el.dataset.communicationCard))).slice(0, 2), [initial[1], initial[0]]);
        await page.getByRole("button", { name: "Undo order change" }).click();
        assert.deepEqual(await cards.evaluateAll((items) => items.map((el) => el.dataset.cardId || el.dataset.communicationCard)), initial);
        await cards.nth(0).focus();
        await page.keyboard.press("Enter");
        const later = page.getByRole("button", { name: spec.id === "M01" ? "Move step later" : "Move card later" });
        await later.focus();
        await page.keyboard.press("Enter");
        assert.deepEqual((await cards.evaluateAll((items) => items.map((el) => el.dataset.cardId || el.dataset.communicationCard))).slice(0, 2), [initial[1], initial[0]]);
        await page.getByRole("button", { name: "Undo order change" }).click();
        await page.setViewportSize({ width: 390, height: 844 });
        await cards.nth(0).evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
        await page.waitForTimeout(300);
        const source = await cards.nth(0).boundingBox(), target = await cards.nth(1).boundingBox();
        assert.ok(source && target && source.y >= 0 && target.y + target.height <= 844, `${spec.id} touch targets outside viewport`);
        const touch = await context.newCDPSession(page);
        await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: source.x + source.width / 2, y: source.y + source.height / 2 }] });
        for (let step = 1; step <= 5; step++) await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: source.x + source.width / 2 + (target.x - source.x) * step / 5, y: source.y + source.height / 2 + (target.y - source.y) * step / 5 }] });
        await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        assert.deepEqual((await cards.evaluateAll((items) => items.map((el) => el.dataset.cardId || el.dataset.communicationCard))).slice(0, 2), [initial[1], initial[0]]);
        await touch.detach();
        await page.getByRole("button", { name: "Undo order change" }).click();
        assert.deepEqual(await cards.evaluateAll((items) => items.map((el) => el.dataset.cardId || el.dataset.communicationCard)), initial);
        await page.setViewportSize({ width: 1440, height: 900 });
      } else {
        const question = board.getByRole("button", { name: /Discovery question 1/ });
        await question.focus();
        await page.keyboard.press("Enter");
        assert.equal(await question.getAttribute("aria-pressed"), "true");
        assert.equal(await page.getByLabel("Your words", { exact: true }).inputValue(), spec.cards[0][1]);
        await page.setViewportSize({ width: 390, height: 844 });
        await board.getByRole("button", { name: /Discovery question 2/ }).tap();
        assert.equal(await page.getByLabel("Your words", { exact: true }).inputValue(), spec.cards[1][1]);
        await page.setViewportSize({ width: 1440, height: 900 });
      }
      await captures("workspace");
      await page.getByRole("button", { name: "Save draft", exact: true }).click();
      await page.getByText("Draft saved successfully.").waitFor();
      const saved = await workspace();
      assert.equal(saved.attempts.length, 0);
      assert.ok(saved.draft.artifact.includes(spec.cards[0][1]));
      if (spec.id === "M01") assert.ok(saved.draft.artifact.includes("fraction describes equal parts"));
      if (spec.id === "M02") assert.ok(saved.draft.artifact.includes("Limited cover durability"));
      if (spec.id === "M04") assert.ok(saved.draft.artifact.includes("The customer might consider the alternative."));
      await page.getByRole("button", { name: "← Back to world" }).click();
      await quest.click();
      await page.getByLabel(spec.board).waitFor();
      assert.equal((await workspace()).draft.artifact, saved.draft.artifact);
      for (const [label, text] of spec.cards) {
        await board.getByRole("button", { name: new RegExp(label) }).click();
        assert.equal(await page.getByLabel("Your words", { exact: true }).inputValue(), text, `${spec.id} restored ${label}`);
      }
      assert.equal(await page.getByLabel(spec.contextLabel).inputValue(), spec.context);
      if (spec.id === "M01") assert.equal(await page.getByLabel("Key takeaway for your learner").inputValue(), "A fraction describes equal parts of one whole.");
      if (spec.id === "M02") {
        assert.equal(await page.getByLabel("Budget or resource constraint").inputValue(), "Rs 50 fictional maximum");
        assert.equal(await page.getByLabel("Trade-off").inputValue(), "Notebook supplies paper; the folder protects pages but lacks paper.");
        const comparison = page.getByLabel("Needs and budget comparison");
        assert.ok(await comparison.getByText("Limited cover durability", { exact: false }).count());
        assert.ok(await comparison.getByText("No paper included", { exact: false }).count());
      }
      if (spec.id === "M03") {
        assert.equal(await page.getByLabel("What would you check or improve?").inputValue(), "My first practice was rushed; pause after the problem and shorten the solution.");
        assert.match(await page.getByLabel("Optional rehearsal timer").locator("output").textContent(), /60 seconds remaining/);
      }
      if (spec.id === "M04") {
        const comparison = page.getByLabel("Compare simulated approaches");
        assert.ok(await comparison.getByText("Ask about the customer's budget.", { exact: false }).count());
        assert.ok(await comparison.getByText("The customer might consider the alternative.", { exact: false }).count());
        assert.equal(await page.getByLabel("Why do you prefer this approach?").inputValue(), "Listening first avoids pressure.");
      }
      await page.getByRole("button", { name: "Review saved draft" }).click();
      await page.getByRole("heading", { name: "Review your saved work" }).waitFor();
      assert.ok(await page.getByText(spec.cards[0][1], { exact: false }).count());
      if (spec.id === "M01") assert.ok(await page.getByText("A fraction describes equal parts of one whole.").count());
      if (spec.id === "M02") assert.ok(await page.getByText("Unmet needs: Limited cover durability").count());
      if (spec.id === "M04") assert.ok(await page.getByText("Imagined consequence: The customer might consider the alternative.").count());
      await captures("review");
      const request = page.waitForRequest((r) => r.method() === "POST" && r.url().includes(`/submissions/${spec.id}/submit`));
      await page.getByRole("button", { name: "Submit saved draft" }).click();
      const body = (await request).postDataJSON();
      await page.getByText(/Pending human review/).waitFor();
      const submitted = await workspace();
      assert.equal(submitted.attempts.length, 1);
      assert.equal(submitted.attempts[0].artifact, saved.draft.artifact);
      assert.equal(submitted.attempts[0].feedback.type, "pending_review");
      const retry = await fetch(`${api}/api/future-skills/submissions/${spec.id}/submit`, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(body) });
      assert.ok(retry.ok);
      assert.equal((await workspace()).attempts.length, 1);
      await page.getByRole("button", { name: "← Back to world" }).click();
      await quest.click();
      await page.getByText(/Pending human review/).waitFor();
      assert.ok(await page.getByLabel("Submitted work").getByText(spec.cards[0][1], { exact: false }).count());
      await page.screenshot({ path: join(evidence, "submitted.png"), fullPage: true, animations: "disabled" });
      results.push({ id: spec.id, status: "PASS", fixture: port });
      console.log(`${spec.id} PASS fixture=${port} evidence=${evidence}`);
    } catch (error) {
      results.push({ id: spec.id, status: "FAIL", error: String(error) });
      console.error(`${spec.id} FAIL evidence=${evidence}`, error);
    } finally {
      await context?.close();
      fixture.kill();
    }
  }
} finally {
  await browser.close();
  await writeFile(join(root, "results.json"), JSON.stringify(results, null, 2));
  await writeFile(join(root, "index.html"), `<!doctype html><meta charset="utf-8"><title>Communication Bridge synthetic journeys</title><h1>Communication Bridge — synthetic review</h1><p>Local fixture only; no publication or owner approval.</p>${results.map((r) => `<section><h2>${r.id}: ${r.status}</h2>${["workspace-1440-light", "workspace-390-dark", "review-1440-light", "review-390-dark", "submitted"].map((s) => `<figure><figcaption>${s}</figcaption><a href="${r.id}/${s}.png"><img loading="lazy" style="max-width:100%" src="${r.id}/${s}.png" alt="${r.id} ${s}"></a></figure>`).join("")}</section>`).join("")}`);
  console.log(`COMMUNICATION EVIDENCE ${root}`);
  if (results.length !== selectedScenarios.length || results.some((r) => r.status !== "PASS")) process.exitCode = 1;
}
