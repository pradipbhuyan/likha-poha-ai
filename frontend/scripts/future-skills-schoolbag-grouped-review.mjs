/* Local C01 review only: synthetic identity, volatile fixture, no hosted traffic. */
import { chromium } from "@playwright/test";
import { mockSupabaseLogin } from "../e2e/support/mockAuth.js";

const frontendPort = "5299";
const fixturePort = "8151";
const fixtureToken = "fixture-student-8";
const check = await fetch(`http://127.0.0.1:${fixturePort}/api/future-skills/assessment`, {
  headers: { authorization: `Bearer ${fixtureToken}` },
});
const body = await check.json();
if (!check.ok || body.storage !== "volatile_fixture") throw new Error("Synthetic fixture unavailable");

const browser = await chromium.launch({ headless: false });
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.hostname === "127.0.0.1" && url.port === frontendPort ? route.continue() : route.abort();
  });
  await mockSupabaseLogin(page, {
    profile: { role: "student", grade: "Grade 8", username: "Synthetic student" },
    authProfile: { grade: "Grade 8" },
  });
  await page.route((url) => ["localhost", "127.0.0.1"].includes(url.hostname) &&
    ["8000", "8001", "8049"].includes(url.port) && url.pathname.startsWith("/api/future-skills"), (route) => {
    const url = new URL(route.request().url());
    url.hostname = "127.0.0.1";
    url.port = fixturePort;
    return route.continue({ url: url.toString(), headers: { ...route.request().headers(), authorization: `Bearer ${fixtureToken}` } });
  });
  await page.goto(`http://127.0.0.1:${frontendPort}/`);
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
  await page.getByRole("button", { name: /Open quest 1: Redesign the School Bag/ }).first().click();
  await page.getByLabel("Who needs the bag?").waitFor();
  await page.getByRole("button", { name: "Next stage" }).click();
  await page.getByLabel("Concept 1 name").fill("Comfort explorer");
  await page.getByLabel("Concept 1 features").fill("Padded straps and bottle pocket");
  await page.getByRole("button", { name: "Next stage" }).click();
  await page.getByLabel("Chosen concept").selectOption("0");
  await page.getByRole("button", { name: "Add labelled feature" }).click();
  await page.getByLabel("Feature 1 label").fill("Bottle pocket");
  await page.getByLabel("Feature 1 location").selectOption("front");
  const names = ["Padded shoulder straps", "Water bottle pocket", "Reflective strip", "Lunch compartment", "Easy-grip handle", "Pencil organiser", "Rain cover"];
  const zones = ["front", "front", "front", "left", "left", "left", "left"];
  for (let i = 0; i < names.length; i++) {
    await page.getByRole("button", { name: "Add labelled feature" }).click();
    await page.getByLabel(`Feature ${i + 2} label`).fill(names[i]);
    await page.getByLabel(`Feature ${i + 2} location`).selectOption(zones[i]);
  }
  await page.getByRole("button", { name: "Front: 4 labelled features" }).click();
  await page.getByRole("heading", { name: "Design and annotate" }).scrollIntoViewIfNeeded();
  console.log(`REVIEW READY: ${page.url()} — Grade 8 Student, C01 Stage 3, frontend ${frontendPort}, synthetic fixture ${fixturePort}`);
  await new Promise((resolve) => page.once("close", resolve));
} finally {
  await browser.close();
}
