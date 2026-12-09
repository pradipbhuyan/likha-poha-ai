import { test, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdtemp, writeFile, open } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import process from "node:process";
import { mockSupabaseLogin } from "./support/mockAuth.js";

const backend = fileURLToPath(new URL("../../backend", import.meta.url));
const headers = { authorization: "Bearer fixture-student-8" };

test("C03 synthetic Grade 8 classroom saves and submits", async ({ browser }) => {
  test.setTimeout(240000);
  const dir = await mkdtemp(join(tmpdir(), "c03-classroom-"));
  const server = createServer();
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  const log = await open(`${dir}/fixture.log`, "wx");
  const child = spawn("python3", ["-m", "uvicorn", "scripts.future_skills_fixture_server:app", "--host", "127.0.0.1", "--port", String(port)], {
    env: { ...process.env, PYTHONPATH: backend, FUTURE_SKILLS_FRONTEND_PORT: "5319" }, detached: true, stdio: ["ignore", log.fd, log.fd],
  });
  child.unref(); await log.close();
  const api = `http://127.0.0.1:${port}`;
  let ready = false;
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(`${api}/health`); if (r.ok && (await r.json()).mode.includes("synthetic fixture")) { ready = true; break; } } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  expect(ready).toBe(true);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, hasTouch: true, recordVideo: { dir: `${dir}/video`, size: { width: 1440, height: 900 } } });
  await context.tracing.start({ screenshots: true, snapshots: true, sources: true });
  const page = await context.newPage();
  const shots = [];
  try {
    await page.route("**/*", (route) => {
      const u = new URL(route.request().url());
      return u.hostname === "127.0.0.1" && u.port === "5319" ? route.continue() : route.abort();
    });
    await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8", username: "Synthetic C03 learner" }, authProfile: { grade: "Grade 8" } });
    await page.route((u) => ["localhost", "127.0.0.1"].includes(u.hostname) && ["8000", "8001", "8049"].includes(u.port) && u.pathname.startsWith("/api/future-skills"), (route) => {
      const u = new URL(route.request().url()); u.hostname = "127.0.0.1"; u.port = String(port);
      return route.continue({ url: u.toString(), headers: { ...route.request().headers(), authorization: headers.authorization } });
    });
    async function capture(name, selector = ".fs-classroom") {
      if (process.env.C03_FOCUSED_DRAG === "1") return;
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await page.waitForTimeout(500);
        const close = page.getByRole("button", { name: "Close navigation menu" });
        const box = await close.count() ? await close.boundingBox() : null;
        if (box && box.x >= 0 && box.x < width) await close.click();
        for (const dark of [false, true]) {
          await page.evaluate((v) => document.body.classList.toggle("dark-mode", v), dark);
          expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
          const file = `${name}-${width}-${dark ? "dark" : "light"}.png`;
          await page.locator(selector).first().screenshot({ path: `${dir}/${file}` });
          shots.push(file);
        }
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.evaluate(() => document.body.classList.remove("dark-mode"));
    }
    async function workspace() {
      const r = await fetch(`${api}/api/future-skills/submissions/C03?version=1`, { headers });
      expect(r.ok).toBe(true); return r.json();
    }
    await page.goto("http://127.0.0.1:5319/");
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
    const quest = page.getByRole("button", { name: /Open quest 3: Design an Inclusive Classroom/ }).first();
    await quest.click();
    await page.getByLabel("Classroom scenario or title").waitFor();
    const hero = page.locator('.fs-quest-briefing img[src*="C03-hero.webp"]');
    expect(await hero.evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true);
    await capture("introduction", ".fs-quest-briefing");
    await page.getByLabel("Classroom scenario or title").fill("Synthetic flexible classroom with a quiet reading area");
    await page.getByLabel("Clear movement routes").check();
    await page.getByLabel("Space for collaborative learning").check();
    await page.getByLabel("A quiet or low-distraction area").check();
    await capture("discover");
    await page.getByRole("button", { name: "Next stage" }).click();
    await capture("empty");
    async function place(type, row, col) {
      await page.getByLabel("Furniture library").selectOption(type);
      await page.getByRole("button", { name: `Row ${row}, column ${col}: empty` }).click();
    }
    await place("door", 1, 1);
    await place("board", 1, 4);
    await place("teacher", 1, 5);
    await place("desk", 2, 4);
    await capture("partial");
    await place("desk", 3, 4);
    await place("group", 3, 5);
    await place("reading", 4, 1);
    await place("storage", 4, 5);
    await place("sign", 1, 3);
    await capture("complete");
    await page.getByRole("button", { name: "Row 2, column 4: Student desk" }).click();
    await page.getByLabel("Item label").fill("Flexible desk");
    await page.getByRole("button", { name: "Rotate 90°" }).click();
    await capture("selected");
    async function dragBetween(source, destination) {
      await source.scrollIntoViewIfNeeded();
      const a = await source.boundingBox(), b = await destination.boundingBox();
      await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
      await page.mouse.down();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 10 });
      await page.mouse.up();
    }
    const selectedDesk = page.getByRole("button", { name: "Row 2, column 4: Flexible desk" });
    await dragBetween(selectedDesk, page.getByRole("button", { name: "Row 3, column 4: Student desk" }));
    await expect(page.getByText("That cell is occupied. Choose an empty cell.")).toBeVisible();
    await expect(selectedDesk).toBeVisible();
    await dragBetween(selectedDesk, page.getByRole("button", { name: "Row 2, column 5: empty" }));
    await expect(page.getByRole("button", { name: "Row 2, column 5: Flexible desk" })).toBeVisible();
    await page.getByRole("button", { name: "Undo last plan action" }).click();
    await expect(selectedDesk).toBeVisible();
    await dragBetween(selectedDesk, page.getByRole("button", { name: "Row 2, column 5: empty" }));
    await page.getByLabel("Furniture library").selectOption("seat");
    await dragBetween(page.getByRole("button", { name: "Drag or select library item" }), page.getByRole("button", { name: "Row 2, column 2: empty" }));
    await expect(page.getByRole("button", { name: "Row 2, column 2: Student seat" })).toHaveCount(1);
    await page.getByRole("button", { name: "Undo last plan action" }).click();
    await expect(page.getByRole("button", { name: "Row 2, column 2: empty" })).toBeVisible();

    await page.setViewportSize({ width: 390, height: 900 });
    const mobileDesk = page.getByRole("button", { name: "Row 3, column 4: Student desk" });
    const mobileTarget = page.getByRole("button", { name: "Row 4, column 4: empty" });
    await mobileDesk.scrollIntoViewIfNeeded();
    const touch = await context.newCDPSession(page);
    const a = await mobileDesk.boundingBox(), b = await mobileTarget.boundingBox();
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: a.x + a.width / 2, y: a.y + a.height / 2 }] });
    await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }] });
    await touch.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
    await expect(mobileDesk).toBeVisible();
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: a.x + a.width / 2, y: a.y + a.height / 2 }] });
    await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }] });
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(page.getByRole("button", { name: "Row 4, column 4: Student desk" })).toBeVisible();
    await page.getByRole("button", { name: "Row 4, column 4: Student desk" }).tap();
    await page.getByRole("button", { name: "Row 3, column 4: empty" }).tap();
    await expect(mobileDesk).toBeVisible();
    await touch.detach();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole("button", { name: "Next stage" }).click();
    await page.locator("label").filter({ hasText: /^Entrance/ }).locator("select").selectOption({ label: "Door / entrance · row 1, column 1" });
    await page.locator("label").filter({ hasText: /^Destination/ }).locator("select").selectOption({ label: "Reading corner · row 4, column 1" });
    await page.getByRole("button", { name: "Check conceptual route" }).click();
    await expect(page.getByText("Route found through the conceptual grid.")).toBeVisible();
    await capture("route");

    await page.getByRole("button", { name: "Row 2, column 5: Flexible desk" }).click();
    await page.getByRole("button", { name: "Add annotation at selected cell" }).click();
    await page.getByLabel("Annotation label").fill("Linked desk note");
    await page.getByRole("button", { name: "Add annotation at selected cell" }).click();
    await page.getByLabel("Annotation label").fill("Fixed cell note");
    await page.getByLabel("Attach annotation").selectOption("");
    await page.getByRole("button", { name: "Row 2, column 6: empty" }).click();
    await page.getByRole("button", { name: "Add annotation at selected cell" }).click();
    await page.getByLabel("Annotation label").fill("Empty cell note");
    await page.getByRole("button", { name: "2. Design your classroom" }).click();
    await dragBetween(page.getByRole("button", { name: "Row 2, column 5: Flexible desk, 2 annotations" }), page.getByRole("button", { name: "Row 2, column 6: empty, 1 annotations" }));
    await expect(page.getByRole("button", { name: "Row 2, column 5: empty, 1 annotations" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Row 2, column 6: Flexible desk, 2 annotations" })).toBeVisible();
    await page.getByRole("button", { name: "3. Check & annotate" }).click();
    await expect(page.getByRole("button", { name: "1. Linked desk note — row 2, column 6" })).toBeVisible();
    await expect(page.getByRole("button", { name: "2. Fixed cell note — row 2, column 5" })).toBeVisible();
    await expect(page.getByRole("button", { name: "3. Empty cell note — row 2, column 6" })).toBeVisible();
    await expect(page.getByText("No current route check.")).toBeVisible();
    await page.getByRole("button", { name: "2. Design your classroom" }).click();
    await page.getByRole("button", { name: "Undo last plan action" }).click();
    await expect(page.getByRole("button", { name: "Row 2, column 5: Flexible desk, 2 annotations" })).toBeVisible();
    await page.getByRole("button", { name: "Row 2, column 5: Flexible desk, 2 annotations" }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Row 2, column 4: empty" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Row 2, column 4: Flexible desk, 1 annotations" })).toBeVisible();
    await page.getByRole("button", { name: "Undo last plan action" }).click();
    await page.getByRole("button", { name: "3. Check & annotate" }).click();
    await page.getByRole("button", { name: "Row 4, column 1: Reading corner" }).click();
    await page.getByRole("button", { name: "Add annotation at selected cell" }).click();
    await page.getByLabel("Annotation label").fill("Quiet reading area");
    await page.getByLabel("Who does it help and why?").fill("Students who prefer fewer distractions can choose this area.");
    await capture("annotated");
    await page.getByRole("button", { name: "Next stage" }).click();
    await page.getByLabel("Design rationale").fill("The entrance has a clear route. Flexible desks support independent work. The collaborative table supports group work. The reading corner offers a quieter option.");
    await page.getByLabel("Possible improvement").fill("Ask learners for feedback and adjust the arrangement.");
    await capture("review");
    await page.getByRole("button", { name: "Save draft" }).click();
    await page.getByText("Draft saved successfully.").waitFor();
    const saved = await workspace();
    expect(saved.attempts).toHaveLength(0);
    expect(saved.draft.artifact).toContain("Quiet reading area");
    await page.getByRole("button", { name: "← Back to world" }).click();
    await quest.click();
    await page.getByRole("button", { name: "Next stage" }).click();
    await expect(page.getByRole("button", { name: "Row 2, column 5: Flexible desk, 2 annotations" })).toBeVisible();
    expect((await workspace()).draft.artifact).toBe(saved.draft.artifact);
    await capture("resumed");
    await page.getByRole("button", { name: "Review saved draft" }).click();
    await expect(page.getByRole("heading", { name: "Review your saved work" })).toBeVisible();
    const req = page.waitForRequest((r) => r.method() === "POST" && r.url().includes("/submissions/C03/submit"));
    await page.getByRole("button", { name: "Submit saved draft" }).click();
    const body = (await req).postDataJSON();
    await page.getByText(/Pending human review/).waitFor();
    const submitted = await workspace();
    expect(submitted.attempts).toHaveLength(1);
    expect(submitted.attempts[0].artifact).toBe(saved.draft.artifact);
    expect(submitted.attempts[0].feedback.type).toBe("pending_review");
    const retry = await fetch(`${api}/api/future-skills/submissions/C03/submit`, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(body) });
    expect(retry.ok).toBe(true);
    expect((await workspace()).attempts).toHaveLength(1);
    await page.getByRole("button", { name: "← Back to world" }).click();
    await quest.click();
    await page.getByText(/Pending human review/).waitFor();
    await expect(page.getByRole("region", { name: "Submitted work" })).toContainText("Quiet reading area");
    await capture("submitted", 'section[aria-label="Submitted work"]');
    await writeFile(`${dir}/run.json`, JSON.stringify({ port, pid: child.pid, submissionId: submitted.attempts[0].id }, null, 2));
    console.log(`C03 PASS fixture=${port} evidence=${dir}`);
  } catch (err) {
    await page.screenshot({ path: `${dir}/failure.png`, fullPage: true }).catch(() => {});
    console.error(`C03 FAIL evidence=${dir}`, err);
    throw err;
  } finally {
    await context.tracing.stop({ path: `${dir}/trace.zip` }).catch(() => {});
    await context.close();
    await writeFile(`${dir}/index.html`, `<!doctype html><meta charset="utf-8"><title>C03 synthetic evidence</title><h1>C03 synthetic classroom</h1><p>Mocked Grade 8, conceptual grid, no real accessibility audit.</p>${shots.map((s) => `<figure><figcaption>${s}</figcaption><a href="${s}"><img loading="lazy" style="max-width:100%" src="${s}" alt="${s}"></a></figure>`).join("")}`);
  }
});
