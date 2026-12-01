import { beforeEach, expect, test, vi } from "vitest";
import { getAdminPaymentLogs, updateAiSettings } from "../api/adminControl";
import { updateProvider } from "../api/aiStudio";
import { supabase } from "../api/supabaseClient";

vi.mock("../api/supabaseClient", () => ({
  supabase: {
    auth: { getSession: vi.fn(), refreshSession: vi.fn() },
  },
}));

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

beforeEach(() => {
  vi.resetAllMocks();
  supabase.auth.getSession.mockResolvedValue({ data: { session: { access_token: "fresh-token" } }, error: null });
});

test("legacy AI PUT refreshes bearer and sends the exact body", async () => {
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
  const payload = { api_enabled: false, openai_api_key: "synthetic" };
  await expect(updateAiSettings(payload, "old-token")).resolves.toEqual({ success: true });
  const [url, options] = fetchMock.mock.calls[0];
  expect(url).toMatch(/\/api\/admin-control\/ai-settings$/);
  expect(options.method).toBe("PUT");
  expect(options.headers.Authorization).toBe("Bearer fresh-token");
  expect(JSON.parse(options.body)).toEqual(payload);
});

test("legacy AI validation error details reach the caller", async () => {
  fetchMock.mockResolvedValue({ ok: false, json: async () => ({
    detail: [{ loc: ["body", "provider"], msg: "synthetic invalid" }],
  }) });
  await expect(updateAiSettings({ api_enabled: true }, "old")).rejects.toThrow("body.provider: synthetic invalid");
});

test("legacy AI falls back to supplied token if session refresh fails", async () => {
  supabase.auth.getSession.mockResolvedValue({ data: { session: null } });
  supabase.auth.refreshSession.mockRejectedValue(new Error("synthetic refresh failure"));
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
  await expect(updateAiSettings({ api_enabled: true }, "old-token")).resolves.toEqual({ success: true });
  expect(supabase.auth.refreshSession).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe("Bearer old-token");
});

test("legacy AI propagates invalid JSON from an HTTP success", async () => {
  fetchMock.mockResolvedValue({ ok: true, json: async () => { throw new SyntaxError("synthetic invalid JSON"); } });
  await expect(updateAiSettings({ api_enabled: true }, "old")).rejects.toThrow("synthetic invalid JSON");
});

test("legacy AI translates fetch rejection to backend reachability error", async () => {
  fetchMock.mockRejectedValue(new Error("synthetic network failure"));
  await expect(updateAiSettings({ api_enabled: true }, "old"))
    .rejects.toThrow("Cannot reach backend API");
});

test("payment HTTP error reaches caller instead of returning an empty report", async () => {
  fetchMock.mockResolvedValue({ ok: false, json: async () => ({ detail: "synthetic payment error" }) });
  await expect(getAdminPaymentLogs("old")).rejects.toThrow("synthetic payment error");
  expect(fetchMock.mock.calls[0][0]).toMatch(/\/api\/admin-control\/payment-logs$/);
});

test("Studio PATCH builds provider URL and sends synthetic configuration", async () => {
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true, message: "saved" }) });
  const body = { model: "synthetic-model", api_key: "synthetic-key" };
  await expect(updateProvider("groq", body)).resolves.toEqual({ success: true, message: "saved" });
  const [url, options] = fetchMock.mock.calls[0];
  expect(url).toMatch(/\/api\/admin\/ai-studio\/providers\/groq$/);
  expect(options.method).toBe("PATCH");
  expect(options.headers.Authorization).toBe("Bearer fresh-token");
  expect(JSON.parse(options.body)).toEqual(body);
});

test("Studio 403 is converted to the admin access error", async () => {
  fetchMock.mockResolvedValue({ ok: false, status: 403, json: async () => ({ detail: "Admin access required" }) });
  await expect(updateProvider("groq", {})).rejects.toThrow("This account does not have admin access.");
});
