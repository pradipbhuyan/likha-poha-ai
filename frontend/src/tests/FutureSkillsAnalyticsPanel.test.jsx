import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { authFetch } from "../api/authClient";
import FutureSkillsAnalyticsPanel from "../pages/FutureSkillsAnalyticsPanel";

vi.mock("../api/authClient", () => ({ authFetch: vi.fn() }));

const rate = (numerator, denominator, percent) => ({ numerator, denominator, percent });
const participation = (eligible = 0, assessed = 0, starters = 0, submitters = 0) => ({
  eligible_students: eligible,
  assessed_students: assessed,
  challenge_starters: starters,
  submitters,
  assessment_completion: rate(assessed, eligible, eligible ? assessed * 100 / eligible : null),
  challenge_participation: rate(starters, assessed, assessed ? starters * 100 / assessed : null),
  submission: rate(submitters, starters, starters ? submitters * 100 / starters : null),
});
const metrics = {
  window: { days: 30, start: "2026-11-03T00:00:00Z", end: "2026-12-03T00:00:00Z" },
  rates: {
    assessment_completion: rate(10, 20, 50),
    challenge_participation: rate(8, 10, 80),
    submission: rate(4, 8, 50),
    review_completion: rate(0, 0, null),
  },
  grades: Object.fromEntries(Array.from({ length: 8 }, (_, index) => {
    const grade = String(index + 5);
    return [grade, grade === "8" ? participation(20, 10, 8, 4) : participation()];
  })),
  tracks: {
    tech_ai: { starters: 3, submitters: 2, reviewed_submitters: 1, review_rate: rate(1, 2, 50) },
  },
  trends: [{
    start: "2026-11-03T00:00:00Z", end: "2026-11-10T00:00:00Z", counts: {},
    rates: {
      assessment_completion: rate(4, 20, 20), challenge_participation: rate(3, 4, 75),
      submission: rate(2, 3, 66.7), review_completion: rate(1, 2, 50),
    },
  }],
};

beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

test("renders explicit metric denominators and does not invent zero-denominator success", async () => {
  authFetch.mockResolvedValue(metrics);
  render(<FutureSkillsAnalyticsPanel />);
  expect(await screen.findByRole("heading", { level: 4, name: "Assessment completion" })).toBeInTheDocument();
  expect(screen.getByText("10 of 20")).toBeInTheDocument();
  expect(screen.getByText("Not available")).toBeInTheDocument();
  expect(screen.getByRole("row", { name: /Tech ai 3 2 1 50.0% \(1 of 2\)/ })).toBeInTheDocument();
  expect(screen.getByRole("row", { name: /Grade 8 50.0% \(10 of 20\) 80.0% \(8 of 10\) 50.0% \(4 of 8\)/ })).toBeInTheDocument();
  expect(screen.getByRole("row", { name: /2026-11-03 to 2026-11-10 20.0% \(4 of 20\).*66.7% \(2 of 3\)/ })).toBeInTheDocument();
  expect(authFetch).toHaveBeenCalledWith("/api/admin/future-skills/analytics?window_days=30");
});

test("changes the reporting window through the protected API", async () => {
  authFetch.mockResolvedValue(metrics);
  render(<FutureSkillsAnalyticsPanel />);
  await screen.findByRole("heading", { level: 4, name: "Assessment completion" });
  fireEvent.change(screen.getByRole("combobox", { name: "Reporting window" }), { target: { value: "90" } });
  await waitFor(() => expect(authFetch).toHaveBeenCalledWith("/api/admin/future-skills/analytics?window_days=90"));
});

test("clears old metrics when the new reporting window fails", async () => {
  authFetch.mockResolvedValueOnce(metrics).mockRejectedValueOnce(new Error("unavailable"));
  render(<FutureSkillsAnalyticsPanel />);
  await screen.findByRole("heading", { level: 4, name: "Assessment completion" });
  fireEvent.change(screen.getByRole("combobox", { name: "Reporting window" }), { target: { value: "90" } });
  expect(await screen.findByRole("alert")).toHaveTextContent("Analytics are unavailable");
  expect(screen.queryByRole("heading", { level: 4, name: "Assessment completion" })).not.toBeInTheDocument();
  expect(screen.queryByText(/Window: 2026-11-03/)).not.toBeInTheDocument();
});

test("ignores late metrics after switching to audit", async () => {
  let resolveMetrics;
  authFetch.mockImplementation((url) => url.includes("/audit")
    ? Promise.resolve({ items: [], next_cursor: null })
    : new Promise((resolve) => { resolveMetrics = resolve; }));
  render(<FutureSkillsAnalyticsPanel />);
  fireEvent.click(screen.getByRole("button", { name: "Audit history" }));
  expect(await screen.findByText("No audit events during the available period.")).toBeInTheDocument();
  await act(async () => { resolveMetrics(metrics); });
  expect(screen.getByText("No audit events during the available period.")).toBeInTheDocument();
  expect(screen.queryByRole("heading", { level: 4, name: "Assessment completion" })).not.toBeInTheDocument();
});

test("renders privacy-limited audit history and paginates with an opaque cursor", async () => {
  authFetch.mockImplementation(async (url) => {
    if (url.includes("before=")) return { items: [{
      id: "e2", action: "rubric_saved", entity_type: "rubric", entity_key: "tech_ai",
      entity_version: 2, created_at: "2026-12-02T10:00:00Z",
      actor: { id: "admin-2", display_name: "Second Admin" },
    }], next_cursor: null };
    if (url.includes("/audit")) return { items: [{
      id: "e1", action: "challenge_published", entity_type: "challenge", entity_key: "AI01",
      entity_version: 1, created_at: "2026-12-03T10:00:00Z",
      actor: { id: "admin-1", display_name: "Program Admin" },
    }], next_cursor: "older cursor" };
    return metrics;
  });
  render(<FutureSkillsAnalyticsPanel />);
  await screen.findByRole("heading", { level: 4, name: "Assessment completion" });
  fireEvent.click(screen.getByRole("button", { name: "Audit history" }));
  expect(await screen.findByText("Challenge published")).toBeInTheDocument();
  expect(screen.getByText(/by Program Admin \(admin-1\)/)).toBeInTheDocument();
  expect(screen.queryByText(/private-student-id/i)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Load older events" }));
  expect(await screen.findByText("Rubric saved")).toBeInTheDocument();
  expect(authFetch).toHaveBeenCalledWith("/api/admin/future-skills/audit?limit=50&before=older%20cursor");
});

test("shows a truthful sanitized failure with retry", async () => {
  authFetch.mockRejectedValueOnce(new Error("raw provider secret")).mockResolvedValueOnce(metrics);
  render(<FutureSkillsAnalyticsPanel />);
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("No results have been inferred");
  expect(alert).not.toHaveTextContent("provider");
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByRole("heading", { level: 4, name: "Assessment completion" })).toBeInTheDocument();
});
