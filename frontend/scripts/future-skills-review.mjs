/* Local review only: mocked login, loopback API, no hosted traffic. */
import { chromium } from "@playwright/test";
import { mockSupabaseLogin } from "../e2e/support/mockAuth.js";

const role = process.argv[2] || "student";
const grade = process.argv[3] || "8";
const fixturePort = process.env.FUTURE_SKILLS_FIXTURE_PORT || "8052";
const frontendPort = process.env.FUTURE_SKILLS_FRONTEND_PORT || "5186";
if (![fixturePort, frontendPort].every((port) => /^\d{1,5}$/.test(port) && Number(port) >= 1 && Number(port) <= 65535) ||
    !["student", "admin"].includes(role) ||
    (role === "student" && !/^(?:[5-9]|1[0-2])$/.test(grade)) ||
    (role === "admin" && process.argv[3])) {
  console.error("Usage: node scripts/future-skills-review.mjs student [5-12] | admin");
  process.exit(1);
}

const fixtureToken = role === "student" ? `fixture-student-${grade}` : "fixture-admin";
const endpoint = role === "student" ? "/api/future-skills/assessment" : "/api/admin/future-skills";
try {
  const check = await fetch(`http://127.0.0.1:${fixturePort}${endpoint}`, {
    headers: { Authorization: `Bearer ${fixtureToken}` },
  });
  const body = await check.json();
  if (!check.ok || body.storage !== "volatile_fixture") throw new Error("fixture identity unavailable");
} catch (error) {
  console.error(`Updated fixture backend is unavailable on 127.0.0.1:${fixturePort}:`, error.message);
  process.exit(1);
}

const browser = await chromium.launch({ headless: false });
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();

  // Default deny: allow only the local Vite server. More specific mocks below
  // handle login and the fixture API; no requests can reach a hosted service.
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === "127.0.0.1" && url.port === frontendPort) return route.continue();
    return route.abort();
  });
  await mockSupabaseLogin(page, {
    profile: { role, username: `Synthetic ${role}`, grade: `Grade ${grade}` },
    authProfile: { grade: `Grade ${grade}` },
  });
  await page.route((url) =>
    url.hostname === "127.0.0.1" &&
    (url.port === "8001" || url.port === "8049" || url.port === fixturePort) &&
    (url.pathname.startsWith("/api/future-skills") ||
      url.pathname.startsWith("/api/admin/future-skills")),
  async (route) => {
    const headers = { ...route.request().headers(), authorization: `Bearer ${fixtureToken}` };
    const url = new URL(route.request().url());
    url.port = fixturePort;
    await route.continue({ url: url.toString(), headers });
  });

  await page.goto(`http://127.0.0.1:${frontendPort}/`);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await page.locator("#login-username").fill(`${role}@example.com`);
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("heading", {
    name: role === "admin" ? "Admin Dashboard" : "Dashboard",
    exact: true,
  }).waitFor({ timeout: 20000 });

  if (role === "admin") {
    const content = page.getByRole("button", { name: "Content & Learning", exact: true });
    if (await content.getAttribute("aria-expanded") === "false") await content.click();
    await page.getByRole("button", { name: "Future Skills Studio", exact: true }).click();
    await page.getByText(/Changes and publication are simulated/).waitFor();
  } else {
    await page.getByRole("button", { name: "Skills for the Future", exact: true }).waitFor();
  }

  console.log(`LOCAL FIXTURE ONLY: synthetic ${role}${role === "student" ? `, Grade ${grade}` : ""}; volatile memory.`);
  if (role === "student") console.log('Select "Skills for the Future" in the student sidebar.');
  console.log("Close the browser window to end the review.");
  await new Promise((resolve) => page.once("close", resolve));
} catch (error) {
  console.error("Local review failed:", error.message);
  process.exitCode = 1;
} finally {
  await browser.close();
}
