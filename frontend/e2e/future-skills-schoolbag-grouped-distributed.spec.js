import { mkdir } from "node:fs/promises";
import { test, expect } from "@playwright/test";
import { mockSupabaseLogin } from "./support/mockAuth.js";

test("C01 design saves, resumes and submits for human review", async ({ page, request }) => {
  test.setTimeout(180000);
  const dir = "/tmp/c01-grouped-distributed";
  await mkdir(dir, { recursive: true });
  await page.route("**/*", (route) => {
    const u = new URL(route.request().url());
    return u.hostname === "127.0.0.1" && u.port === "5299" ? route.continue() : route.abort();
  });
  await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8", username: "Synthetic student" }, authProfile: { grade: "Grade 8" } });
  await page.route((u) => ["localhost", "127.0.0.1"].includes(u.hostname) && ["8000", "8001", "8049"].includes(u.port) && u.pathname.startsWith("/api/future-skills"), (route) => {
    const u = new URL(route.request().url());
    u.hostname = "127.0.0.1";
    u.port = "8155";
    return route.continue({ url: u.toString(), headers: { ...route.request().headers(), authorization: "Bearer fixture-student-8" } });
  });
  async function capture(name, selector = ".fs-schoolbag") {
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      if (width === 390) {
        await page.waitForTimeout(700);
        const close = page.getByRole("button", { name: "Close navigation menu" });
        const box = await close.boundingBox();
        if (box && box.x >= 0 && box.x < width) await close.click();
      }
      for (const dark of [false, true]) {
        await page.evaluate((enabled) => document.body.classList.toggle("dark-mode", enabled), dark);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await page.locator(selector).first().screenshot({ path: `${dir}/${name}-${width}-${dark ? "dark" : "light"}.png` });
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => document.body.classList.remove("dark-mode"));
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("http://127.0.0.1:5299/");
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await page.locator("#login-username").fill("student@example.com");
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await page.getByRole("button", { name: "Start assessment" }).click();
  for (let i = 0; i < 25; i++) {
    await expect(page.getByText(`Question ${i + 1} of 25`, { exact: true })).toBeVisible();
    await page.getByRole("radio", { name: "Not sure yet", exact: true }).check();
    await page.getByRole("button", { name: i === 24 ? "See my results" : "Next", exact: true }).click();
  }
  await page.getByRole("button", { name: "Explore Skill Quests" }).click();
  await page.getByRole("button", { name: "Explore Imagination Island", exact: true }).click();
  const quest = page.getByRole("button", { name: /Open quest 1: Redesign the School Bag/ }).first();
  await quest.click();
  await expect(page.getByLabel("Who needs the bag?")).toBeVisible();
  await capture("scenario", ".fs-quest-briefing");
  await page.getByLabel("Who needs the bag?").fill("Students carrying books");
  await page.getByLabel("What problems do existing bags have?").fill("Straps can be uncomfortable");
  await page.getByLabel("What constraints matter?").fill("Light and affordable");
  await page.getByRole("button", { name: "Next stage" }).click();
  for (const n of [1, 2, 3]) {
    await page.getByLabel(`Concept ${n} name`).fill(`Concept ${n} name`);
    await page.getByLabel(`Concept ${n} description`).fill(`Design description ${n}`);
    await page.getByLabel(`Concept ${n} benefit`).fill(`Benefit ${n}`);
    await page.getByLabel(`Concept ${n} features`).fill(`Feature ${n}`);
  }
  await capture("concepts");
  await page.getByRole("button", { name: "Next stage" }).click();
  await page.getByLabel("Chosen concept").selectOption("1");
  await capture("diagram");
  await page.getByRole("button", { name: "Add labelled feature" }).click();
  await page.getByLabel("Feature 1 label").fill("Bottle pocket");
  await page.getByLabel("Feature 1 location").selectOption("left");
  await page.getByLabel("How feature 1 helps").fill("Keeps water reachable");
  await page.getByRole("button", { name: "Add labelled feature" }).click();
  await page.getByLabel("Feature 2 label").fill("Temporary");
  await page.getByRole("button", { name: "Remove feature 2" }).click();
  await expect(page.locator(".fs-bag-diagram")).toContainText("Bottle pocket");
  await expect(page.locator(".fs-bag-diagram")).not.toContainText("Temporary");
  for (let n = 2; n <= 8; n++) {
    await page.getByRole("button", { name: "Add labelled feature" }).click();
    await page.getByLabel(`Feature ${n} label`).fill(`Feature ${n} synthetic`);
    await page.getByLabel(`Feature ${n} location`).selectOption(["top", "front", "left", "right", "bottom", "strap", "front"][n-2]);
  }
  await expect(page.locator(".fs-bag-marker")).toHaveCount(6);
  await page.getByRole("button", { name: "Left side: 2 labelled features" }).click();
  await expect(page.locator(".fs-bag-feature-list li").nth(3).locator("button")).toHaveAttribute("aria-pressed", "true");
  await page.locator(".fs-bag-feature-list li").nth(5).locator("button").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Bottom: 1 labelled feature" })).toHaveAttribute("aria-pressed", "true");
  for (const width of [390, 1440]) { await page.setViewportSize({width,height:900}); const boxes=await page.locator(".fs-bag-marker").evaluateAll(ns=>ns.map(n=>{const r=n.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})); expect(boxes).toHaveLength(6); for(let i=0;i<boxes.length;i++) for(let j=i+1;j<boxes.length;j++){const a=boxes[i],b=boxes[j]; expect(a.x+a.w<=b.x||b.x+b.w<=a.x||a.y+a.h<=b.y||b.y+b.h<=a.y).toBe(true);} }
  await capture("annotations");
  await page.getByRole("button", { name: "Next stage" }).click();
  await page.getByLabel("What did you revise and why?").fill("Widened the pocket after feedback.");
  await capture("review");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Draft saved successfully.")).toBeVisible();
  const url = "http://127.0.0.1:8155/api/future-skills/submissions/C01?version=1";
  const headers = { authorization: "Bearer fixture-student-8" };
  const saved = await (await request.get(url, { headers })).json();
  expect(saved.draft.artifact).toContain("Bottle pocket");
  expect(saved.attempts).toHaveLength(0);
  await page.getByRole("button", { name: "← Back to world" }).click();
  await quest.click();
  await expect(page.getByLabel("Who needs the bag?")).toHaveValue("Students carrying books");
  await page.getByRole("button", { name: "Next stage" }).click();
  for (const n of [1, 2, 3]) await expect(page.getByLabel(`Concept ${n} name`)).toHaveValue(`Concept ${n} name`);
  await page.getByRole("button", { name: "Next stage" }).click();
  await expect(page.getByLabel("Feature 1 label")).toHaveValue("Bottle pocket");
  await expect(page.getByLabel("Feature 1 location")).toHaveValue("left");
  for (let n = 2; n <= 8; n++) await expect(page.getByLabel(`Feature ${n} label`)).toHaveValue(`Feature ${n} synthetic`);
  await expect(page.locator(".fs-bag-marker")).toHaveCount(6);
  await capture("reopened");
  await page.getByRole("button", { name: "Review saved draft" }).click();
  await expect(page.getByRole("heading", { name: "Review your saved work" })).toBeVisible();
  await expect(page.locator(".fs-bag-review")).toContainText("Widened the pocket after feedback.");
  await page.getByRole("button", { name: "Submit saved draft" }).click();
  await expect(page.getByText(/Pending human review/)).toBeVisible();
  const submitted = await (await request.get(url, { headers })).json();
  expect(submitted.attempts).toHaveLength(1);
  expect(submitted.attempts[0].artifact).toBe(saved.draft.artifact);
  expect(submitted.attempts[0].feedback.type).not.toBe("objective");
});
