import { test, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdir, writeFile, open } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import process from "node:process";
import { mockSupabaseLogin } from "./support/mockAuth.js";

const frontend = "http://127.0.0.1:5319";
const backendDir = fileURLToPath(new URL("../../backend", import.meta.url));
const token = "fixture-student-8";
const title = "Fraction Quest — Race to the Finish";
const concept = "Comparing and ordering fractions";
const players = "2–4 Grade 8 students";
const goal = "Learn to compare fractions and explain which is larger using equivalent fractions or common denominators.";
const labels = ["Start", "1/2 or 3/4?", "2/3 or 5/6?", "3/5 or 7/10?", "Equal? 4/8 and 1/2", "Bonus step", "5/8 or 3/4?", "Simplify 6/9", "Order three fractions", "7/8 or 5/6?", "Explain your method", "Finish"];
const roles = ["Start", "Challenge", "Challenge", "Challenge", "Challenge", "Choice", "Challenge", "Challenge", "Challenge", "Challenge", "Challenge", "Finish"];
const rules = {
  begin: "Each player chooses a paper token and places it on Start.",
  turn: "Move one space forward. On a question space, answer the fraction challenge and explain your reasoning.",
  progress: "A correct explanation allows the player to stay on the new space. If incorrect, return to the previous space and try again on the next turn. Bonus spaces do not require a fraction answer.",
  end: "The first player to reach Finish after completing the final challenge wins.",
};
const observations = {
  tested: "Fictional practice: two classmates try the first five board spaces.",
  understood: "Both understood how to move, but one was unsure which spaces required an answer.",
  worked: "Comparing fractions encouraged players to explain their answers. The numbered path was easy to follow.",
  difficulty: "The difference between question spaces and bonus spaces was not immediately clear.",
  improve: "Use clear question labels and explain that bonus spaces do not require an answer.",
};
const improvement = "Make question spaces easier to recognise and include an explicit rule for bonus spaces.";
const ruleLabels = {
  begin: "How to begin", turn: "What players do on a turn",
  progress: "How players make progress",
  end: "How the game ends or a winner is determined, if applicable",
};
const testLabels = {
  tested: "What was tested", understood: "Did players understand the rules?",
  worked: "What worked", difficulty: "What caused difficulty", improve: "What should be improved",
};
const prefix = "LEARNING GAME DESIGN v1\n";

async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
  return port;
}
async function waitForFixture(port, child) {
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error(`Fixture exited with code ${child.exitCode}`);
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`);
      if (response.ok && (await response.json()).mode.includes("synthetic fixture")) return;
    } catch { /* fixture is starting */ }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("Isolated fixture did not start; inspect fixture.log");
}
function parseArtifact(text) {
  expect(text.startsWith(prefix)).toBe(true);
  return JSON.parse(text.slice(prefix.length));
}
function assertDesign(value, complete = false) {
  expect(value.title).toBe(title);
  expect(value.concept).toBe(concept);
  expect(value.players).toBe(players);
  expect(value.goal).toBe(goal);
  expect(value.format).toBe("Board game");
  expect(value.layout).toBe("Path");
  expect(value.spaces).toEqual(labels.map((label, i) => ({ label, role: roles[i] })));
  expect(value.pieces.map((p) => p.label)).toEqual(["Blue Explorer", "Green Explorer"]);
  expect(value.rules).toEqual(rules);
  if (complete) {
    expect(value.test).toEqual(observations);
    expect(value.improvement).toBe(improvement);
  }
}

test("C02 — Grade 8 creates Fraction Quest end-to-end", async ({ browser }, testInfo) => {
  test.setTimeout(300000);
  const runId = `fraction-quest-${randomUUID()}`;
  const dir = `/tmp/${runId}`;
  await mkdir(dir, { recursive: true });
  const port = await freePort();
  const log = await open(`${dir}/fixture.log`, "wx");
  const child = spawn("python3", ["-m", "uvicorn", "scripts.future_skills_fixture_server:app", "--host", "127.0.0.1", "--port", String(port)], {
    env: { ...process.env, PYTHON_DOTENV_DISABLED: "1", PYTHONPATH: backendDir, FUTURE_SKILLS_FRONTEND_PORT: "5319" },
    detached: true, stdio: ["ignore", log.fd, log.fd],
  });
  child.unref();
  await log.close();
  const fixture = `http://127.0.0.1:${port}`;
  const headers = { authorization: `Bearer ${token}` };
  let context, page, video;
  const screenshots = [];
  let success = false;
  try {
    await waitForFixture(port, child);
    const health = await (await fetch(`${fixture}/health`)).json();
    expect(health.mode).toContain("no persistence or Supabase");
    context = await browser.newContext({ viewport: { width: 1440, height: 900 }, recordVideo: { dir: `${dir}/video`, size: { width: 1440, height: 900 } } });
    await context.tracing.start({ screenshots: true, snapshots: true, sources: true });
    page = await context.newPage();
    video = page.video();
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      return url.hostname === "127.0.0.1" && url.port === "5319" ? route.continue() : route.abort();
    });
    await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8", username: "Fraction Quest synthetic student" }, authProfile: { grade: "Grade 8" } });
    await page.route((url) => ["localhost", "127.0.0.1"].includes(url.hostname) && ["8000", "8001", "8049"].includes(url.port) && url.pathname.startsWith("/api/future-skills"), (route) => {
      const url = new URL(route.request().url());
      url.hostname = "127.0.0.1"; url.port = String(port);
      return route.continue({ url: url.toString(), headers: { ...route.request().headers(), authorization: `Bearer ${token}` } });
    });
    async function capture(name, selector = ".fs-game-workshop") {
      await page.locator(selector).first().screenshot({ path: `${dir}/${name}.png` });
      screenshots.push(name);
    }
    async function workspace() {
      const response = await fetch(`${fixture}/api/future-skills/submissions/C02?version=1`, { headers });
      expect(response.ok).toBe(true);
      return response.json();
    }
    await page.goto(frontend);
    await page.getByRole("button", { name: "Login", exact: true }).click();
    await page.locator("#login-username").fill("student@example.com");
    await page.locator("#login-password").fill("fixture-only");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
    const assessment = await (await fetch(`${fixture}/api/future-skills/assessment`, { headers })).json();
    expect(assessment.student_id).toBe(token);
    expect(assessment.storage).toBe("volatile_fixture");
    await page.getByRole("button", { name: "Start assessment" }).click();
    for (let i = 0; i < 25; i++) {
      await expect(page.getByText(`Question ${i + 1} of 25`, { exact: true })).toBeVisible();
      await page.getByRole("radio", { name: "Not sure yet", exact: true }).check();
      await page.getByRole("button", { name: i === 24 ? "See my results" : "Next", exact: true }).click();
    }
    await page.getByRole("button", { name: "Explore Skill Quests" }).click();
    await page.getByRole("button", { name: "Explore Imagination Island", exact: true }).click();
    const quest = page.getByRole("button", { name: /Open quest 2: Invent a Learning Game/ }).first();
    await quest.click();
    expect((await workspace()).attempts).toHaveLength(0);
    await page.getByLabel("Game title").fill(title);
    await page.getByLabel("School concept").fill(concept);
    await page.getByLabel("Players or age group").fill(players);
    await page.getByLabel("Learning goal").fill(goal);
    await page.getByRole("button", { name: "Board game", exact: true }).click();
    await expect(page.getByRole("button", { name: "Board game", exact: true })).toHaveAttribute("aria-pressed", "true");
    for (const [label, value] of [["Game title", title], ["School concept", concept], ["Players or age group", players], ["Learning goal", goal]]) await expect(page.getByLabel(label)).toHaveValue(value);
    await capture("01-discover");
    await page.getByRole("button", { name: "Next stage" }).click();
    await expect(page.getByRole("heading", { name: "Design your game" })).toBeVisible();
    await expect(page.locator(".fs-game-workshop [role=alert]")).toHaveCount(0);
    await page.getByLabel("Board layout").selectOption("Path");
    for (let i = 0; i < 12; i++) {
      await page.getByRole("button", { name: new RegExp(`^Space ${i + 1}:`) }).click();
      await page.getByLabel("Space label").fill(labels[i]);
      await page.getByLabel("Space role").selectOption(roles[i]);
      await expect(page.getByRole("button", { name: `Space ${i + 1}: ${labels[i]}, ${roles[i]}` })).toHaveAttribute("aria-pressed", "true");
      if (i === 4) await capture("02-partial-board");
    }
    await page.getByRole("button", { name: `Space 2: ${labels[1]}, ${roles[1]}` }).click();
    await expect(page.getByLabel("Space label")).toHaveValue(labels[1]);
    await page.getByRole("button", { name: `Space 12: ${labels[11]}, ${roles[11]}` }).click();
    await expect(page.getByLabel("Space label")).toHaveValue("Finish");
    for (const piece of ["Blue Explorer", "Green Explorer"]) {
      await page.getByRole("button", { name: "Add playing piece" }).click();
      await page.getByLabel("Element label").fill(piece);
    }
    const preview = page.getByRole("region", { name: "Game design preview" });
    for (let i = 0; i < 12; i++) await expect(preview.getByRole("button", { name: `Space ${i + 1}: ${labels[i]}, ${roles[i]}` })).toBeVisible();
    await expect(preview).not.toContainText("Add label");
    await expect(preview).toContainText("Blue Explorer");
    await expect(preview).toContainText("Green Explorer");
    await capture("03-complete-board");
    await page.getByRole("button", { name: "Rules", exact: true }).click();
    for (const key of Object.keys(rules)) await page.getByLabel(ruleLabels[key]).fill(rules[key]);
    await capture("04-rules");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText("Draft saved successfully.")).toBeVisible();
    const firstSaved = await workspace();
    expect(firstSaved.attempts).toHaveLength(0);
    assertDesign(parseArtifact(firstSaved.draft.artifact));
    const conflict = await fetch(`${fixture}/api/future-skills/submissions/C02`, { method: "PUT", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify({ artifact: "stale synthetic write", expected_revision: 0, version: 1 }) });
    expect(conflict.status).toBe(409);
    await page.getByRole("button", { name: "← Back to world" }).click();
    await quest.click();
    await expect(page.getByLabel("Game title")).toHaveValue(title);
    await expect(page.getByLabel("School concept")).toHaveValue(concept);
    await expect(page.getByLabel("Players or age group")).toHaveValue(players);
    await expect(page.getByLabel("Learning goal")).toHaveValue(goal);
    await page.getByRole("button", { name: "Next stage" }).click();
    await expect(page.getByLabel("Game format")).toHaveValue("Board game");
    await expect(page.getByLabel("Board layout")).toHaveValue("Path");
    for (let i = 0; i < 12; i++) {
      await page.getByRole("button", { name: `Space ${i + 1}: ${labels[i]}, ${roles[i]}` }).click();
      await expect(page.getByLabel("Space label")).toHaveValue(labels[i]);
      await expect(page.getByLabel("Space role")).toHaveValue(roles[i]);
    }
    for (let i = 0; i < 2; i++) {
      const piece = ["Blue Explorer", "Green Explorer"][i];
      await page.getByRole("button", { name: `Piece ${i + 1}: ${piece}` }).click();
      await expect(page.getByLabel("Element label")).toHaveValue(piece);
    }
    await capture("05-resumed-board");
    await page.getByRole("button", { name: "Rules", exact: true }).click();
    for (const key of Object.keys(rules)) await expect(page.getByLabel(ruleLabels[key])).toHaveValue(rules[key]);
    expect((await workspace()).draft.artifact).toBe(firstSaved.draft.artifact);
    await page.getByRole("button", { name: "Next stage" }).click();
    for (const key of Object.keys(observations)) await page.getByLabel(testLabels[key]).fill(observations[key]);
    for (const text of Object.values(observations)) await expect(page.getByLabel("Test-round summary")).toContainText(text);
    await capture("06-fictional-play-test");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText("Draft saved successfully.")).toBeVisible();
    expect(parseArtifact((await workspace()).draft.artifact).test).toEqual(observations);
    await page.getByRole("button", { name: "Next stage" }).click();
    await page.getByLabel("Proposed improvement").fill(improvement);
    const review = page.locator(".fs-game-review");
    for (const text of [title, goal, ...labels, "Blue Explorer", "Green Explorer", ...Object.values(rules), ...Object.values(observations), improvement]) await expect(review).toContainText(text);
    for (const criterion of ["State the learning goal", "Make rules easy to follow", "Improve based on play-test results"]) await expect(page.locator(".fs-game-workshop")).toContainText(criterion);
    await capture("07-review-desktop");
    await page.setViewportSize({ width: 390, height: 900 });
    await page.waitForTimeout(700);
    const close = page.getByRole("button", { name: "Close navigation menu" });
    const box = await close.count() ? await close.boundingBox() : null;
    if (box && box.x >= 0 && box.x < 390) await close.click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await capture("08-review-mobile");
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText("Draft saved successfully.")).toBeVisible();
    const finalSaved = await workspace();
    assertDesign(parseArtifact(finalSaved.draft.artifact), true);
    expect(finalSaved.attempts).toHaveLength(0);
    await page.getByRole("button", { name: "Review saved draft" }).click();
    await expect(page.getByRole("heading", { name: "Review your saved work" })).toBeVisible();
    const submitRequest = page.waitForRequest((req) => req.method() === "POST" && req.url().includes("/submissions/C02/submit"));
    await page.getByRole("button", { name: "Submit saved draft" }).click();
    const originalRequest = (await submitRequest).postDataJSON();
    await expect(page.getByText(/Pending human review/)).toBeVisible();
    const submitted = await workspace();
    expect(submitted.attempts).toHaveLength(1);
    const attempt = submitted.attempts[0];
    expect(attempt.status).toBe("submitted");
    expect(attempt.feedback.type).toBe("pending_review");
    expect(attempt.artifact).toBe(finalSaved.draft.artifact);
    expect(attempt.draft_revision).toBe(finalSaved.draft.revision);
    expect(attempt.request_id).toBe(originalRequest.request_id);
    expect(attempt.challenge.id).toBe("C02");
    expect(attempt.challenge.version).toBe(1);
    assertDesign(parseArtifact(attempt.artifact), true);
    const replay = await fetch(`${fixture}/api/future-skills/submissions/C02/submit`, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(originalRequest) });
    expect(replay.ok).toBe(true);
    expect((await replay.json()).id).toBe(attempt.id);
    expect((await workspace()).attempts).toHaveLength(1);
    const crossStudent = await fetch(`${fixture}/api/future-skills/submissions/C02?version=1`, { headers: { authorization: "Bearer fixture-student-9" } });
    expect(crossStudent.ok).toBe(false);
    await page.getByRole("button", { name: "← Back to world" }).click();
    await quest.click();
    await expect(page.getByText(/Pending human review/)).toBeVisible();
    const snapshot = page.getByRole("region", { name: "Submitted work" });
    for (const text of [title, goal, ...labels, "Blue Explorer", "Green Explorer", ...Object.values(rules), ...Object.values(observations), improvement]) await expect(snapshot).toContainText(text);
    await capture("09-submitted-snapshot", 'section[aria-label="Submitted work"]');
    success = true;
    await writeFile(`${dir}/run.json`, JSON.stringify({ runId, studentId: token, fixturePort: port, frontend, fixturePid: child.pid, submissionId: attempt.id, requestId: originalRequest.request_id, revision: finalSaved.draft.revision, synthetic: true, screenshots }, null, 2));
    console.log(`FRACTION QUEST PASS: run=${runId} fixture=${fixture} evidence=${dir}`);
  } catch (error) {
    if (page) await page.screenshot({ path: `${dir}/failure.png`, fullPage: true }).catch(() => {});
    await writeFile(`${dir}/failure.txt`, String(error.stack || error));
    console.error(`FRACTION QUEST FAILED: ${dir}`, error);
    throw error;
  } finally {
    if (context) {
      await context.tracing.stop({ path: `${dir}/trace.zip` }).catch(() => {});
      await context.close();
      if (video) {
        const videoPath = await video.path();
        await writeFile(`${dir}/video-path.txt`, videoPath);
        console.log(`FRACTION QUEST VIDEO: ${videoPath}`);
      }
    }
    const gallery = `<!doctype html><meta charset="utf-8"><title>Fraction Quest synthetic journey</title><style>body{font:16px system-ui;max-width:1100px;margin:2rem auto;padding:0 1rem;background:#eff6ff;color:#102b59}img{max-width:100%;height:auto;border:1px solid #9ab}figure{margin:2rem 0}figcaption{font-weight:bold}</style><h1>Fraction Quest — synthetic Grade 8 journey</h1><p>Local mocked login and volatile fixture. Play-test observations are fictional. Result: ${success ? "PASS" : "FAILED — see failure.txt and trace.zip"}.</p>${screenshots.map((name) => `<figure><figcaption>${name}</figcaption><a href="${name}.png"><img loading="lazy" src="${name}.png" alt="${name}"></a></figure>`).join("")}`;
    await writeFile(`${dir}/index.html`, gallery);
    await testInfo.attach("fraction-quest-evidence-directory", { body: dir, contentType: "text/plain" });
  }
});
