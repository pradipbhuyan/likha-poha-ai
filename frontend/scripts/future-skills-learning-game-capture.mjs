/* Read-only screenshots from the submitted local synthetic game. */
import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { mockSupabaseLogin } from "../e2e/support/mockAuth.js";

const dir = "/tmp/c02-gallery-final";
await mkdir(dir, { recursive: true });
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const shots = [];
async function capture(name, selector = ".fs-game-workshop") {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(500);
    for (const dark of [false, true]) {
      await page.evaluate((enabled) => document.body.classList.toggle("dark-mode", enabled), dark);
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error(`Horizontal overflow: ${name} ${width}`);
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
    return url.hostname === "127.0.0.1" && url.port === "5319" ? route.continue() : route.abort();
  });
  await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8", username: "Synthetic student" }, authProfile: { grade: "Grade 8" } });
  await page.route((url) => ["localhost", "127.0.0.1"].includes(url.hostname) && ["8000", "8001", "8049"].includes(url.port) && url.pathname.startsWith("/api/future-skills"), (route) => {
    const url = new URL(route.request().url());
    url.hostname = "127.0.0.1"; url.port = "8179";
    if (route.request().method() !== "GET") throw new Error("Capture must not write fixture data");
    return route.continue({ url: url.toString(), headers: { ...route.request().headers(), authorization: "Bearer fixture-student-8" } });
  });
  await page.goto("http://127.0.0.1:5319/");
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await page.locator("#login-username").fill("student@example.com");
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await page.getByRole("button", { name: "Skill Quests", exact: true }).click();
  await page.getByRole("button", { name: "Explore Imagination Island", exact: true }).click();
  await page.getByRole("button", { name: /Open quest 2: Invent a Learning Game/ }).first().click();
  await page.getByText(/Pending human review/).waitFor();
  await page.getByRole("button", { name: "Revise your work" }).click();
  await capture("introduction", ".fs-quest-briefing");
  await capture("discover");
  await page.getByRole("button", { name: "Next stage" }).click();
  await capture("board");
  await capture("resumed");
  await page.getByLabel("Game format").selectOption("Card game");
  await capture("cards");
  await page.getByLabel("Game format").selectOption("Board game");
  await page.getByRole("button", { name: "Rules", exact: true }).click();
  await capture("rules");
  await page.getByRole("button", { name: "Next stage" }).click();
  await capture("play-test");
  await page.getByRole("button", { name: "Next stage" }).click();
  await capture("review");
  console.log(`PASS: ${shots.length} captures, no horizontal overflow; fixture unchanged`);
} finally {
  await writeFile(`${dir}/index.html`, `<!doctype html><meta charset="utf-8"><title>C02 synthetic evidence</title><style>body{font:16px system-ui;background:#e8effa;color:#102b59;margin:2rem}img{max-width:100%;height:auto;border:1px solid #678}figure{margin:2rem 0}figcaption{font-weight:bold}</style><h1>C02 local synthetic visual evidence</h1><p>Mock authentication and observations are synthetic. Click an image to view it at native resolution.</p>${shots.map((name) => `<figure><figcaption>${name}</figcaption><a href="${name}"><img loading="lazy" src="${name}" alt="${name}"></a></figure>`).join("")}`);
  await browser.close();
}
