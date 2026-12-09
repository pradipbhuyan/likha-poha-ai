/* Isolated, writable synthetic C03 owner session; no hosted services. */
import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { mockSupabaseLogin } from "../e2e/support/mockAuth.js";

const backend = fileURLToPath(new URL("../../backend", import.meta.url));
const frontend = "http://127.0.0.1:5319";
const headers = { authorization: "Bearer fixture-student-8" };
const socket = createServer();
await new Promise((resolve, reject) => socket.once("error", reject).listen(0, "127.0.0.1", resolve));
const port = socket.address().port;
await new Promise((resolve) => socket.close(resolve));
const child = spawn("python3", ["-m", "uvicorn", "scripts.future_skills_fixture_server:app", "--host", "127.0.0.1", "--port", String(port)], {
  env: { ...process.env, PYTHONPATH: backend, FUTURE_SKILLS_FRONTEND_PORT: "5319" },
  stdio: "inherit",
});
const api = `http://127.0.0.1:${port}`;
let browser;
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    try {
      const response = await fetch(`${api}/health`);
      if (response.ok && (await response.json()).mode.includes("synthetic fixture")) { ready = true; break; }
    } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  if (!ready) throw new Error("Isolated fixture did not start");
  browser = await chromium.launch({ headless: false });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.hostname === "127.0.0.1" && url.port === "5319" ? route.continue() : route.abort();
  });
  await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8", username: "Synthetic C03 owner learner" }, authProfile: { grade: "Grade 8" } });
  await page.route((url) => ["localhost", "127.0.0.1"].includes(url.hostname) && ["8000", "8001", "8049"].includes(url.port) && url.pathname.startsWith("/api/future-skills"), (route) => {
    const url = new URL(route.request().url());
    url.hostname = "127.0.0.1"; url.port = String(port);
    return route.continue({ url: url.toString(), headers: { ...route.request().headers(), authorization: headers.authorization } });
  });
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
  await page.getByRole("button", { name: "Explore Imagination Island", exact: true }).click();
  await page.getByRole("button", { name: /Open quest 3: Design an Inclusive Classroom/ }).first().click();
  await page.getByLabel("Classroom scenario or title").fill("Flexible classroom with a quiet reading area");
  await page.getByLabel("Clear movement routes").check();
  await page.getByLabel("Space for collaborative learning").check();
  await page.getByLabel("A quiet or low-distraction area").check();
  await page.getByRole("button", { name: "Next stage" }).click();
  for (const [type, row, col] of [["door", 1, 1], ["board", 1, 4], ["teacher", 1, 5], ["desk", 2, 4], ["desk", 3, 4], ["group", 3, 5], ["reading", 4, 1], ["storage", 4, 5]]) {
    await page.getByLabel("Furniture library").selectOption(type);
    await page.getByRole("button", { name: `Row ${row}, column ${col}: empty` }).click();
  }
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await page.getByText("Draft saved successfully.").waitFor();
  const workspace = await (await fetch(`${api}/api/future-skills/submissions/C03?version=1`, { headers })).json();
  if (workspace.attempts.length !== 0 || !workspace.draft?.artifact?.includes("Flexible classroom")) throw new Error("Writable synthetic draft verification failed");
  await page.getByRole("heading", { name: "Design your classroom" }).scrollIntoViewIfNeeded();
  console.log(`OWNER READY frontend=${frontend}/ fixture=${port} writes=enabled synthetic=volatile Stage=2`);
  await new Promise((resolve) => page.once("close", resolve));
} finally {
  if (browser) await browser.close();
  child.kill();
}
