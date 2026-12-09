/* Isolated, writable synthetic owner handover. Does not modify fixture 57100. */
import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { mockSupabaseLogin } from "../e2e/support/mockAuth.js";

const frontend = "http://127.0.0.1:5329";
const backend = fileURLToPath(new URL("../../backend", import.meta.url));
const auth = { authorization: "Bearer fixture-student-8" };
const ids = ["M01", "M02", "M03", "M04"];
async function load(api, id) {
  const response = await fetch(`${api}/api/future-skills/submissions/${id}?version=1`, { headers: auth });
  assert.equal(response.status, 200);
  return response.json();
}
const preserved = {};
for (const id of ids) preserved[id] = await load("http://127.0.0.1:57100", id);
const socket = createServer();
await new Promise((resolve, reject) => socket.once("error", reject).listen(0, "127.0.0.1", resolve));
const port = socket.address().port;
await new Promise((resolve) => socket.close(resolve));
const api = `http://127.0.0.1:${port}`;
const fixture = spawn("python3", ["-m", "uvicorn", "scripts.future_skills_fixture_server:app", "--host", "127.0.0.1", "--port", String(port)], {
  env: { ...process.env, PYTHONPATH: backend, FUTURE_SKILLS_FRONTEND_PORT: "5329" }, stdio: "inherit",
});
let browser;
let ready = false;
try {
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(`${api}/health`);
      if (r.ok && (await r.json()).mode.includes("synthetic fixture")) { ready = true; break; }
    } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  assert.ok(ready, "isolated fixture unavailable");
  browser = await chromium.launch({ headless: false });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, hasTouch: true });
  page.setDefaultTimeout(30000);
  await page.route("**/*", (route) => new URL(route.request().url()).origin === frontend ? route.continue() : route.abort());
  await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8", username: "Synthetic Grade 8 review" }, authProfile: { grade: "Grade 8" } });
  await page.route((url) => ["localhost", "127.0.0.1"].includes(url.hostname) && ["8000", "8001", "8049"].includes(url.port) && url.pathname.startsWith("/api/future-skills"), (route) => {
    const url = new URL(route.request().url()); url.hostname = "127.0.0.1"; url.port = String(port);
    return route.continue({ url: url.toString(), headers: { ...route.request().headers(), ...auth } });
  });
  const examples = [
    { id: "M01", title: "Explain It Simply", board: "Explanation steps", contextLabel: "Who is your learner and what do they already know?", context: "A younger learner knows how to share snacks equally.", cards: [
      ["The concept", "Fractions describe equal parts of one whole."],
      ["Explain it simply", "The bottom number tells how many equal pieces make the whole; the top number tells how many pieces we have."],
      ["Everyday analogy", "Imagine a pizza cut into four equal slices. One slice is one quarter of the pizza."],
      ["Question to check understanding", "If you take two of the four equal slices, what fraction do you have?"],
    ] },
    { id: "M02", title: "Listen Before Recommending", board: "Interview cards", contextLabel: "Fictional needs and stated budget", context: "A fictional classmate needs paper for notes and has at most Rs 50 to spend.", cards: [
      ["Discovery question 1", "What do you most often need to write or draw?"],
      ["Discovery question 2", "How do you carry and protect your notes?"],
      ["Discovery question 3", "What has worked well or poorly before?"],
      ["Discovery question 4", "What amount can you comfortably spend?"],
      ["Discovery question 5", "Which feature matters most to you and why?"],
      ["Justified recommendation", "Consider the notebook: fictional cost Rs 40 is within the Rs 50 limit and it provides paper for daily notes. Check the actual price and cover first."],
    ] },
    { id: "M03", title: "One-Minute Idea Pitch", board: "Pitch cards", contextLabel: "Audience and school context", context: "A student council considering a quiet reading space during breaks.", cards: [
      ["Problem", "Some students have nowhere quiet to read during breaks."],
      ["Realistic solution", "With a teacher's permission, set up a reading corner using donated books and a shared timetable."],
      ["Invite feedback", "What would make the corner welcoming and accessible to everyone?"],
      ["Revision", "After practice I shortened the plan and added a timetable so other groups can share the space."],
    ] },
    { id: "M04", title: "Handle the Customer Objection", board: "Roleplay cards", contextLabel: "Fictional product and context", context: "At a simulated school fair, a customer considers a handmade bookmark.", cards: [
      ["Customer objection", "This bookmark costs more than I expected."],
      ["Ask before replying", "What price range would feel comfortable for you?"],
      ["Customer response", "I have a smaller amount to spend and mainly need a simple bookmark."],
      ["Fair alternatives", "If available, offer a simpler bookmark; otherwise invite them to look around without pressure."],
      ["Respectful response", "Thank you for explaining. Please take your time; there is no obligation to buy."],
    ] },
  ];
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
  const saved = {};
  for (const spec of examples) {
    const quest = page.getByRole("button", { name: new RegExp(`Open quest [1-4]: ${spec.title}`) }).first();
    await quest.click();
    const board = page.getByLabel(spec.board);
    await board.waitFor();
    for (const [label, text] of spec.cards) {
      await board.getByRole("button", { name: new RegExp(label) }).click();
      await page.getByLabel("Your words", { exact: true }).fill(text);
    }
    await page.getByLabel(spec.contextLabel).fill(spec.context);
    if (spec.id === "M01") {
      await page.getByLabel("Key takeaway for your learner").fill("A fraction counts equal parts of one whole.");
      await page.getByLabel("What would you check or improve?").fill("Check that every pizza slice is equal and ask the learner to explain their answer.");
    }
    if (spec.id === "M02") {
      await page.getByLabel("Stakeholder name").fill("Classmate");
      await page.getByLabel("Fictional response").fill("I use paper every day and my budget is Rs 50.");
      await page.getByLabel("Need or preference").fill("Paper for daily notes");
      await page.getByLabel("Priority", { exact: true }).fill("High");
      await page.getByRole("button", { name: /Stakeholder 2/ }).click();
      await page.getByLabel("Stakeholder name").fill("Teacher");
      await page.getByLabel("Fictional response").fill("A strong cover helps protect notes in a school bag.");
      await page.getByLabel("Need or preference").fill("Durable cover");
      await page.getByLabel("Priority", { exact: true }).fill("Useful, lower priority than paper");
      await page.getByLabel("Budget or resource constraint").fill("Rs 50 maximum; all prices are fictional examples.");
      await page.getByRole("button", { name: /Choice 1/ }).click();
      await page.getByLabel("Choice name").fill("Notebook");
      await page.getByLabel("Cost or resources").fill("Rs 40 fictional");
      await page.getByLabel("Supported needs").fill("Daily writing paper");
      await page.getByLabel("Unmet needs").fill("Cover may be less durable");
      await page.getByRole("button", { name: /Choice 2/ }).click();
      await page.getByLabel("Choice name").fill("Protective folder");
      await page.getByLabel("Cost or resources").fill("Rs 45 fictional");
      await page.getByLabel("Supported needs").fill("Protects existing loose pages");
      await page.getByLabel("Unmet needs").fill("No writing paper included");
      await page.getByRole("button", { name: "Select this choice" }).first().click();
      await page.getByLabel("Trade-off").fill("The notebook supplies paper within budget; the folder protects pages but does not supply paper.");
      await page.getByLabel("What do you still need to check?").fill("Ask the classmate about cover durability and verify prices before buying.");
    }
    if (spec.id === "M03") {
      await page.getByLabel("What would you check or improve?").fill("My first practice felt rushed. Pause after the problem and shorten the solution.");
      await page.getByRole("button", { name: "Start timer" }).click();
      await page.waitForTimeout(2100);
      assert.doesNotMatch(await page.getByLabel("Optional rehearsal timer").locator("output").textContent(), /60 seconds remaining/);
      await page.getByRole("button", { name: "Pause timer" }).click();
      await page.getByRole("button", { name: "Reset timer" }).click();
      assert.match(await page.getByLabel("Optional rehearsal timer").locator("output").textContent(), /60 seconds remaining/);
    }
    if (spec.id === "M04") {
      await page.getByLabel("Alternative response").fill("Ask the customer what price range and feature matter most.");
      await page.getByLabel("Imagined consequence").fill("The customer might share their budget and needs.");
      await page.getByRole("button", { name: "Approach 2", exact: true }).click();
      await page.getByLabel("Alternative response").fill("Offer a simpler bookmark if one is actually available.");
      await page.getByLabel("Imagined consequence").fill("The customer might consider the simpler option or decide not to buy.");
      await page.getByRole("button", { name: "Prefer approach 1" }).click();
      await page.getByLabel("Why do you prefer this approach?").fill("Listening first helps me offer an honest alternative without pressuring the customer.");
      await page.getByLabel("What would you check or improve?").fill("Confirm that the cheaper option is available before suggesting it.");
    }
    await page.getByRole("button", { name: "Save draft", exact: true }).click();
    await page.getByText("Draft saved successfully.").waitFor();
    const state = await load(api, spec.id);
    assert.equal(state.attempts.length, 0);
    saved[spec.id] = state.draft.artifact;
    await page.reload();
    await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
    await page.getByRole("button", { name: "Skill Quests", exact: true }).click();
    await page.getByRole("button", { name: "Explore Communication Bridge", exact: true }).click();
    await quest.click();
    await board.waitFor();
    assert.equal((await load(api, spec.id)).draft.artifact, saved[spec.id]);
    for (const [label, text] of spec.cards) {
      await board.getByRole("button", { name: new RegExp(label) }).click();
      assert.equal(await page.getByLabel("Your words", { exact: true }).inputValue(), text);
      assert.ok(await page.getByLabel("Your words", { exact: true }).isEnabled());
    }
    assert.equal(await page.getByLabel(spec.contextLabel).inputValue(), spec.context);
    if (spec.id === "M02") {
      assert.equal(await page.getByLabel("Budget or resource constraint").inputValue(), "Rs 50 maximum; all prices are fictional examples.");
      assert.ok(await page.getByLabel("Needs and budget comparison").getByText("No writing paper included", { exact: false }).count());
      assert.ok(await page.getByLabel("Needs and budget comparison").getByText("Cover may be less durable", { exact: false }).count());
    }
    if (spec.id === "M04") {
      assert.ok(await page.getByLabel("Compare simulated approaches").getByText("The customer might share their budget and needs.", { exact: false }).count());
      assert.ok(await page.getByLabel("Compare simulated approaches").getByText("The customer might consider the simpler option or decide not to buy.", { exact: false }).count());
      assert.equal(await page.getByLabel("Why do you prefer this approach?").inputValue(), "Listening first helps me offer an honest alternative without pressuring the customer.");
    }
    console.log(`${spec.id} populated and restored PASS`);
    await page.getByRole("button", { name: "← Back to world" }).click();
  }
  await page.reload();
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await page.getByRole("button", { name: "Skill Quests", exact: true }).click();
  await page.getByRole("button", { name: "Explore Communication Bridge", exact: true }).click();
  await page.getByRole("button", { name: /Open quest 2: Listen Before Recommending/ }).first().click();
  await page.getByLabel("Needs and budget comparison").waitFor();
  assert.equal((await load(api, "M02")).draft.artifact, saved.M02);
  assert.equal(await page.getByLabel("Budget or resource constraint").inputValue(), "Rs 50 maximum; all prices are fictional examples.");
  assert.ok(await page.getByLabel("Needs and budget comparison").getByText("No writing paper included", { exact: false }).count());
  assert.ok(await page.getByLabel("Budget or resource constraint").isEnabled());
  for (const id of ids) {
    const current = await load(api, id);
    assert.equal(current.draft.artifact, saved[id]);
    assert.equal(current.attempts.length, 0);
    assert.deepEqual(await load("http://127.0.0.1:57100", id), preserved[id]);
  }
  await page.getByRole("heading", { name: "Compare needs and choices" }).scrollIntoViewIfNeeded();
  console.log(`HANDOVER READY frontend=${frontend}/ fixture=${port} drafts=4 unsubmitted=yes M02-restored=yes M04-restored=yes writable=yes`);
  await new Promise((resolve) => page.once("close", resolve));
} catch (error) {
  console.error(`HANDOVER FAILED fixture=${port}`, error);
  process.exitCode = 1;
} finally {
  await browser?.close();
  fixture.kill();
}
