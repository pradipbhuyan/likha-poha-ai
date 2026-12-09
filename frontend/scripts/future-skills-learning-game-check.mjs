/* Local synthetic fixture only; never connects to hosted services. */
import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { mockSupabaseLogin } from "../e2e/support/mockAuth.js";

const frontend = "5319";
const fixture = "8179";
const dir = "/tmp/c02-gallery";
await mkdir(dir, { recursive: true });
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const shots = [];
async function capture(name, selector = ".fs-game-workshop") {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const close = page.getByRole("button", { name: "Close navigation menu" });
    await page.waitForTimeout(700);
    const box = await close.count() ? await close.boundingBox() : null;
    if (box && box.x >= 0 && box.x < width) await close.click();
    for (const dark of [false, true]) {
      await page.evaluate((enabled) => document.body.classList.toggle("dark-mode", enabled), dark);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${name}: horizontal overflow`);
      const filename = `${name}-${width}-${dark ? "dark" : "light"}.png`;
      await page.locator(selector).first().screenshot({ path: `${dir}/${filename}` });
      shots.push(filename);
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => document.body.classList.remove("dark-mode"));
}
try {
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.hostname === "127.0.0.1" && url.port === frontend ? route.continue() : route.abort();
  });
  await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8", username: "Synthetic student" }, authProfile: { grade: "Grade 8" } });
  await page.route((url) => ["localhost", "127.0.0.1"].includes(url.hostname) && ["8000", "8001", "8049"].includes(url.port) && url.pathname.startsWith("/api/future-skills"), (route) => {
    const url = new URL(route.request().url());
    url.hostname = "127.0.0.1"; url.port = fixture;
    return route.continue({ url: url.toString(), headers: { ...route.request().headers(), authorization: "Bearer fixture-student-8" } });
  });
  await page.goto(`http://127.0.0.1:${frontend}/`);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await page.locator("#login-username").fill("student@example.com");
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  const start = page.getByRole("button", { name: "Start assessment" });
  await page.getByText("Discover your interests, explore skill worlds and grow your adventure.").waitFor();
  if (await start.isVisible()) {
    await start.click();
    for (let i = 0; i < 25; i++) {
      await page.getByText(`Question ${i + 1} of 25`, { exact: true }).waitFor();
      await page.getByRole("radio", { name: "Not sure yet", exact: true }).check();
      await page.getByRole("button", { name: i === 24 ? "See my results" : "Next", exact: true }).click();
    }
    await page.getByRole("button", { name: "Explore Skill Quests" }).click();
  } else {
    await page.getByRole("button", { name: "Skill Quests", exact: true }).click();
  }
  await page.getByRole("button", { name: "Explore Imagination Island", exact: true }).click();
  const quest = page.getByRole("button", { name: /Open quest 2: Invent a Learning Game/ }).first();
  await quest.click();
  await page.getByLabel("School concept").waitFor();
  const hero = page.locator('.fs-quest-briefing img[src*="C02-hero.webp"]');
  await hero.waitFor();
  assert.equal(await hero.evaluate((img) => img.complete && img.naturalWidth > 0), true);
  await capture("introduction", ".fs-quest-briefing");
  await page.getByLabel("Game title").fill("Concept Trail");
  await page.getByLabel("School concept").fill("A chosen classroom concept");
  await page.getByLabel("Players or age group").fill("Grade 8 classmates");
  await page.getByLabel("Learning goal").fill("Practise explaining the concept");
  await page.getByRole("button", { name: "Board game", exact: true }).click();
  await capture("discover");
  await page.getByRole("button", { name: "Next stage" }).click();
  await page.getByLabel("Board layout").selectOption("Path");
  await page.getByLabel("Space label").fill("Start");
  await page.getByLabel("Space role").selectOption("Start");
  await page.getByRole("button", { name: /Space 2:/ }).focus();
  await page.keyboard.press("Enter");
  await page.getByLabel("Space label").fill("Explain");
  await page.getByLabel("Space role").selectOption("Challenge");
  await page.getByRole("button", { name: "Add playing piece" }).click();
  await page.getByLabel("Element label").fill("Blue explorer");
  await page.getByLabel("How players use it").fill("Move around the path");
  assert.equal(await page.getByRole("button", { name: "Piece 1: Blue explorer" }).count(), 1);
  await capture("board");
  await page.getByLabel("Game format").selectOption("Card game");
  await page.getByRole("button", { name: "Add card or prompt" }).click();
  await page.getByLabel("Element label").fill("Explain your idea");
  await page.getByLabel("Visual category").selectOption("Question");
  await page.getByLabel("How players use it").fill("Discuss the prompt");
  await capture("cards");
  await page.getByLabel("Game format").selectOption("Other original game");
  await page.getByRole("button", { name: "Add game element" }).click();
  await page.getByLabel("Element label").fill("Paper token");
  assert.equal(await page.getByRole("button", { name: "Element 1: Paper token" }).count(), 1);
  await page.getByLabel("Game format").selectOption("Board game");
  assert.equal(await page.getByRole("button", { name: "Piece 1: Blue explorer" }).count(), 1);
  await page.getByRole("button", { name: "Rules", exact: true }).click();
  await page.getByLabel("How to begin").fill("Choose a piece and place it at the start.");
  await page.getByLabel("What players do on a turn").fill("Move and explain an idea.");
  await page.getByLabel("How players make progress").fill("Move when the group is ready.");
  await page.getByLabel("How the game ends or a winner is determined, if applicable").fill("End when the group reaches the final space.");
  await capture("rules");
  await page.getByRole("button", { name: "Next stage" }).click();
  await page.getByLabel("What was tested").fill("Synthetic test: first turn");
  await page.getByLabel("Did players understand the rules?").fill("Synthetic observation: start was clear");
  await page.getByLabel("What worked").fill("Synthetic observation: shared discussion");
  await page.getByLabel("What caused difficulty").fill("Synthetic observation: ending was unclear");
  await page.getByLabel("What should be improved").fill("Clarify the ending");
  await capture("play-test");
  await page.getByRole("button", { name: "Next stage" }).click();
  await page.getByLabel("Proposed improvement").fill("Add a clear finish instruction.");
  await capture("review");
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.getByText("Draft saved successfully.").waitFor();
  const api = `http://127.0.0.1:${fixture}/api/future-skills/submissions/C02?version=1`;
  const headers = { authorization: "Bearer fixture-student-8" };
  const saved = await (await fetch(api, { headers })).json();
  assert.equal(saved.attempts.length, 0);
  assert.ok(saved.draft.artifact.includes("Blue explorer"));
  await page.getByRole("button", { name: "← Back to world" }).click();
  await quest.click();
  assert.equal(await page.getByLabel("Game title").inputValue(), "Concept Trail");
  await page.getByRole("button", { name: "Next stage" }).click();
  assert.equal(await page.getByRole("button", { name: "Piece 1: Blue explorer" }).count(), 1);
  await page.getByRole("button", { name: "Rules", exact: true }).click();
  assert.equal(await page.getByLabel("What players do on a turn").inputValue(), "Move and explain an idea.");
  await capture("resumed");
  await page.getByRole("button", { name: "Review saved draft" }).click();
  await page.getByRole("heading", { name: "Review your saved work" }).waitFor();
  await page.getByRole("button", { name: "Submit saved draft" }).click();
  await page.getByText(/Pending human review/).waitFor();
  const submitted = await (await fetch(api, { headers })).json();
  assert.equal(submitted.attempts.length, 1);
  assert.equal(submitted.attempts[0].artifact, saved.draft.artifact);
  await page.getByRole("button", { name: "← Back to world" }).click();
  await quest.click();
  await page.getByText(/Pending human review/).waitFor();
  assert.equal(await page.getByRole("region", { name: "Game design preview" }).count(), 1);
  console.log("PASS: C02 board, card, other, rules, play-test, save/resume, one submission and reopening");
} catch (error) {
  await page.screenshot({ path: `${dir}/failure.png`, fullPage: true });
  console.error("Page text:", await page.locator("body").innerText());
  throw error;
} finally {
  await writeFile(`${dir}/index.html`, `<!doctype html><meta charset="utf-8"><title>C02 synthetic visual evidence</title><style>body{font:16px system-ui;background:#e8effa;color:#102b59;margin:2rem}img{max-width:100%;height:auto;border:1px solid #678}figure{margin:2rem 0}figcaption{font-weight:bold}</style><h1>C02 local synthetic visual evidence</h1><p>Automated captures; observations and authentication are synthetic.</p>${shots.map((name) => `<figure><figcaption>${name}</figcaption><a href="${name}"><img loading="lazy" src="${name}" alt="${name}"></a></figure>`).join("")}`);
  await browser.close();
}
