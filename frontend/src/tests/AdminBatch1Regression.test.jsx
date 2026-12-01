import { afterEach, expect, test, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import AdminAnalytics from "../components/AdminAnalytics";
import AdminBulkTools from "../components/AdminBulkTools";
import AdminSavedViews from "../components/AdminSavedViews";
import { saveOrShareBlob } from "../utils/nativeSave";

vi.mock("../utils/nativeSave", () => ({ saveOrShareBlob: vi.fn().mockResolvedValue(undefined) }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("saved views retry a failed registry and ignore stale view responses", async () => {
  let listCalls = 0;
  let finishOld;
  const old = new Promise(resolve => { finishOld = resolve; });
  vi.stubGlobal("fetch", vi.fn(async url => {
    const path = new URL(url).pathname;
    if (path === "/api/admin/views") {
      listCalls++;
      if (listCalls === 1) return { ok: false, json: async () => ({ detail: "Registry unavailable" }) };
      return { ok: true, json: async () => ({ views: [{ id: "a", label: "View A" }, { id: "b", label: "View B" }] }) };
    }
    if (path.endsWith("/a")) return old;
    return { ok: true, json: async () => ({ rows: [{ name: "Current row" }], count: 1 }) };
  }));
  render(<AdminSavedViews accessToken="synthetic" />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Registry unavailable");
  fireEvent.click(screen.getByRole("button", { name: "Retry views" }));
  fireEvent.click(await screen.findByRole("button", { name: "View A" }));
  fireEvent.click(screen.getByRole("button", { name: "View B" }));
  expect(await screen.findByText("Current row")).toBeInTheDocument();
  finishOld({ ok: true, json: async () => ({ rows: [{ name: "Obsolete row" }], count: 1 }) });
  await waitFor(() => expect(screen.queryByText("Obsolete row")).not.toBeInTheDocument());
});

test("saved view handles incomplete data, aligns columns and recovers from an empty page", async () => {
  let calls = 0;
  vi.stubGlobal("fetch", vi.fn(async url => {
    const parsed = new URL(url);
    if (parsed.pathname === "/api/admin/views") return { ok: true, json: async () => ({ views: [{ id: "v", label: "View" }] }) };
    calls++;
    if (calls === 1) return { ok: true, json: async () => ({ success: true }) };
    if (parsed.searchParams.get("page") === "2") return { ok: true, json: async () => ({ rows: [], count: 0 }) };
    const rows = [{ name: "First", grade: 0 }, { grade: 8, name: "Second" }, ...Array.from({ length: 18 }, (_, i) => ({ name: `Row ${i}`, grade: null }))];
    return { ok: true, json: async () => ({ rows, count: rows.length }) };
  }));
  render(<AdminSavedViews accessToken="synthetic" />);
  fireEvent.click(await screen.findByRole("button", { name: "View" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Incomplete view response");
  expect(screen.queryByText("No results for this view.")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Retry view" }));
  expect(await screen.findByText("20 row(s) on this page")).toBeInTheDocument();
  const second = screen.getByText("Second").closest("tr");
  expect(within(second).getAllByRole("cell").map(cell => cell.textContent)).toEqual(["Second", "8"]);
  fireEvent.click(screen.getByRole("button", { name: /Next/ }));
  expect(await screen.findByText("No results for this view.")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /Prev/ }));
  expect(await screen.findByText("Second")).toBeInTheDocument();
});

test("analytics distinguishes a failed summary from zero and retries", async () => {
  let failed = true;
  const fetchMock = vi.fn(async url => {
    if (String(url).includes("/summary")) {
      return failed
        ? { ok: false, json: async () => ({ detail: "Synthetic summary failure" }) }
        : { ok: true, json: async () => ({ users: { total: 0 }, payments: { total_in_period: 0 } }) };
    }
    return { ok: true, json: async () => ({ signup_trend: [], payment_trend: [] }) };
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<AdminAnalytics accessToken="synthetic" />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Synthetic summary failure");
  expect(within(screen.getByTestId("stat-total-users")).getByText("Unable to load")).toBeInTheDocument();
  failed = false;
  fireEvent.click(screen.getByRole("button", { name: "Retry analytics" }));
  await waitFor(() => expect(within(screen.getByTestId("stat-total-users")).getByText("0")).toBeInTheDocument());
  expect(within(screen.getByTestId("stat-paid-active")).getByText("Unavailable")).toBeInTheDocument();
  expect(within(screen.getByTestId("stat-success-rate")).getByText("Unavailable")).toBeInTheDocument();
});

test("analytics distinguishes absent state metadata from explicit missing tables", async () => {
  vi.stubGlobal("fetch", vi.fn(async url => ({
    ok: true,
    json: async () => String(url).includes("/trends")
      ? { signup_trend: [], payment_trend: [] }
      : { users: { total: 0 }, offer_redemptions_state: "table_missing" },
  })));
  render(<AdminAnalytics accessToken="synthetic" />);
  expect(await within(screen.getByTestId("stat-offer-redemptions")).findByText("Not yet enabled")).toBeInTheDocument();
  expect(within(screen.getByTestId("stat-teacher-assignments")).getByText("Unavailable")).toBeInTheDocument();
  expect(within(screen.getByTestId("stat-ai-requests")).getByText("Unavailable")).toBeInTheDocument();
  expect(screen.getAllByText("Trend data unavailable.")).toHaveLength(3);
});

test("analytics reports malformed successful responses as errors", async () => {
  vi.stubGlobal("fetch", vi.fn(async url => ({
    ok: true,
    json: async () => String(url).includes("/summary") ? [] : { signup_trend: [], payment_trend: [] },
  })));
  render(<AdminAnalytics accessToken="synthetic" />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Summary: summary request failed");
  expect(within(screen.getByTestId("stat-total-users")).getByText("Unable to load")).toBeInTheDocument();
});

test("analytics trend table matches the displayed chart including zero", async () => {
  vi.stubGlobal("fetch", vi.fn(async url => ({
    ok: true,
    json: async () => String(url).includes("/trends")
      ? { signup_trend: [{ date: "2030-01-01", count: 0 }, { date: "2030-01-02", count: 4 }], payment_trend: [] }
      : { users: { total: 0 } },
  })));
  render(<AdminAnalytics accessToken="synthetic" />);
  const summary = await screen.findByText("View Signups data");
  fireEvent.click(summary);
  const table = within(screen.getByRole("region", { name: "Signups trend data" })).getByRole("table");
  expect(within(table).getAllByRole("row").map(row => row.textContent)).toEqual([
    "DateValue", "2030-01-010", "2030-01-024",
  ]);
  expect(document.querySelector('[title="2030-01-01: 0"]')).toBeInTheDocument();
  expect(document.querySelector('[title="2030-01-02: 4"]')).toBeInTheDocument();
});

test("analytics identifies incomplete trends and retries diagnostics", async () => {
  let diagnosticsCalls = 0;
  vi.stubGlobal("fetch", vi.fn(async url => {
    const path = new URL(url).pathname;
    if (path.endsWith("/diagnostics")) {
      diagnosticsCalls++;
      return diagnosticsCalls === 1
        ? { ok: false, json: async () => ({ detail: "Diagnostics failed" }) }
        : { ok: true, json: async () => ({ project_ref: "synthetic", tables: [] }) };
    }
    if (path.endsWith("/summary")) return { ok: true, json: async () => ({ users: { total: 0 } }) };
    return { ok: true, json: async () => ({ signup_trend: [{ date: "2030-01-01", count: null }], payment_trend: [] }) };
  }));
  render(<AdminAnalytics accessToken="synthetic" />);
  expect(await screen.findByText(/Trend data incomplete/)).toBeInTheDocument();
  expect(screen.getByText("No activity during selected period")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /Connection Diagnostics/ }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Diagnostics failed");
  fireEvent.click(screen.getByRole("button", { name: "Retry diagnostics" }));
  expect(await screen.findByText("synthetic")).toBeInTheDocument();
});

test("analytics diagnostics distinguishes partial data and recovers from a failed refresh", async () => {
  let calls = 0;
  vi.stubGlobal("fetch", vi.fn(async url => {
    const path = new URL(url).pathname;
    if (path.endsWith("/diagnostics")) {
      calls++;
      if (calls === 1) return { ok: true, json: async () => ({ project_ref: "synthetic" }) };
      if (calls === 2) return { ok: true, json: async () => ({ success: false, error: "Synthetic diagnostic failure" }) };
      return { ok: true, json: async () => ({ project_ref: "recovered", service_role_configured: false, data_source_appears_correct: false, profiles_row_count: 0, tables: [], warnings: [] }) };
    }
    return { ok: true, json: async () => ({}) };
  }));
  render(<AdminAnalytics accessToken="synthetic" />);
  const toggle = screen.getByRole("button", { name: /Connection Diagnostics/ });
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  expect(await screen.findByText("Table probe results unavailable.")).toBeInTheDocument();
  const panel = within(screen.getByTestId("diagnostics-panel"));
  expect(panel.getAllByText("Unavailable")).toHaveLength(2);
  expect(panel.queryByText("✗ Missing")).not.toBeInTheDocument();
  fireEvent.click(panel.getByRole("button", { name: /Refresh diagnostics/ }));
  expect(await panel.findByRole("alert")).toHaveTextContent("Synthetic diagnostic failure");
  fireEvent.click(panel.getByRole("button", { name: "Retry diagnostics" }));
  expect(await panel.findByText("recovered")).toBeInTheDocument();
  expect(panel.getByText("✗ Missing")).toBeInTheDocument();
  expect(panel.getByText(/profiles = 0 rows/)).toBeInTheDocument();
});

test("bulk CSV preview preserves quoted commas, quotes, Unicode and line breaks and invalidates on edit", async () => {
  const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ success: true, created: 1, failed: 0 }) }));
  vi.stubGlobal("fetch", fetchMock);
  render(<AdminBulkTools accessToken="synthetic" />);
  fireEvent.click(screen.getByRole("button", { name: "Import CSV" }));
  const input = screen.getByLabelText("Student import CSV");
  fireEvent.change(input, { target: { value: 'name,grade,email\r\n"Ásha, ""A""\nK",Grade 8,a@example.test' } });
  fireEvent.click(screen.getByRole("button", { name: /Preview & Validate/ }));
  fireEvent.click(screen.getByRole("button", { name: /Import 1 Student/ }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  expect(JSON.parse(fetchMock.mock.calls[0][1].body).rows[0]).toEqual({
    name: 'Ásha, "A"\nK', grade: "Grade 8", email: "a@example.test", temporary_password: null,
  });
  fireEvent.change(input, { target: { value: 'name,grade\n"unfinished' } });
  fireEvent.click(screen.getByRole("button", { name: /Preview & Validate/ }));
  expect(screen.getByRole("alert")).toHaveTextContent("Unclosed quoted CSV field");
  expect(screen.queryByRole("button", { name: /Import 1 Student/ })).not.toBeInTheDocument();
});

test("bulk export rejects unavailable selected records and can clear the stale selection", () => {
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  const student = { id: "s", username: "Learner", email: "learner@example.test" };
  const { rerender } = render(<AdminBulkTools accessToken="synthetic" allStudents={[student]} />);
  fireEvent.click(screen.getByRole("button", { name: "Export", exact: true }));
  expect(screen.getByRole("button", { name: /Export 0 User/ })).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox", { name: /Learner/ }));
  rerender(<AdminBulkTools accessToken="synthetic" allStudents={[]} />);
  fireEvent.click(screen.getByRole("button", { name: /Export 1 User/ }));
  expect(screen.getByRole("alert")).toHaveTextContent("unavailable");
  expect(fetchMock).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
  expect(screen.getByRole("button", { name: /Export 0 User/ })).toBeDisabled();
});

test("bulk export reports download failure and retries the same selected records", async () => {
  const blob = new Blob(["id,name\r\ns1,\"Ásha, \"\"A\"\"\"\r\n"], { type: "text/csv" });
  const fetchMock = vi.fn(async () => ({
    ok: true, headers: new Headers({ "content-type": "text/csv" }), blob: async () => blob,
  }));
  vi.stubGlobal("fetch", fetchMock);
  vi.mocked(saveOrShareBlob).mockRejectedValueOnce(new Error("Download unavailable")).mockResolvedValueOnce(undefined);
  render(<AdminBulkTools accessToken="synthetic" allStudents={[{ id: "s1", username: "Learner" }]} />);
  fireEvent.click(screen.getByRole("button", { name: "Export", exact: true }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Learner" }));
  fireEvent.click(screen.getByRole("button", { name: /Export 1 User/ }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Download unavailable");
  fireEvent.click(screen.getByRole("button", { name: /Export 1 User/ }));
  expect(await screen.findByRole("status")).toHaveTextContent("Export requested for 1 user");
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fetchMock.mock.calls.map(([, options]) => JSON.parse(options.body))).toEqual([
    { user_ids: ["s1"] }, { user_ids: ["s1"] },
  ]);
  expect(saveOrShareBlob).toHaveBeenLastCalledWith(blob, expect.stringMatching(/^bulk_export_/));
});

test("bulk export reports JSON errors instead of saving them as CSV", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => ({
    ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }),
    json: async () => ({ success: false, error: "Synthetic export failure" }),
  })));
  render(<AdminBulkTools accessToken="synthetic" allStudents={[{ id: "s", username: "Learner", email: "s@example.test" }]} />);
  fireEvent.click(screen.getByRole("button", { name: "Export", exact: true }));
  fireEvent.click(screen.getByRole("checkbox", { name: /Learner/ }));
  fireEvent.click(screen.getByRole("button", { name: /Export 1 User/ }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Synthetic export failure");
});
