import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import FutureSkillsReviewPanel from "../pages/FutureSkillsReviewPanel";
import { authFetch } from "../api/authClient";

vi.mock("../api/authClient", () => ({ authFetch: vi.fn() }));

const submission = {
  id: "submission-1", attempt: 2, artifact: "The student cites a measured result.",
  challenge: { id: "T01", version: 3, title: "AI audit", track: "tech_ai" },
  rubric: { id: "R01", version: 4, criteria: [{ label: "Evidence", weight: 25 }] },
};

beforeEach(() => vi.clearAllMocks());

test("filters durable review history and displays pinned detail", async () => {
  authFetch.mockImplementation(async (url) => {
    if (url.includes("/reviews?")) return { items: [{ status: "reviewed", submission }], total: 1, limit: 25, offset: 0 };
    if (url.endsWith("/review-detail")) return {
      status: "reviewed", submission,
      history: [{ id: "review-1", reviewed_at: "2026-12-03T12:00:00Z", feedback: "Strong work",
        criteria: [{ label: "Evidence", status: "Assessed", evidence: "Measured result", score: 20 }] }],
    };
    throw new Error("Unexpected request");
  });
  render(<FutureSkillsReviewPanel mode="review" />);
  expect(await screen.findByText("1 matching submission")).toBeInTheDocument();
  fireEvent.change(screen.getByRole("combobox", { name: "Status" }), { target: { value: "reviewed" } });
  fireEvent.change(screen.getByRole("combobox", { name: "Track" }), { target: { value: "tech_ai" } });
  fireEvent.change(screen.getByRole("textbox", { name: "Challenge ID" }), { target: { value: "T01" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Apply review filters" })));
  expect(authFetch).toHaveBeenCalledWith(expect.stringContaining("status=reviewed"));
  expect(authFetch).toHaveBeenCalledWith(expect.stringContaining("track=tech_ai"));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "View review detail" })));
  expect(screen.getAllByText(/T01 v3 · R01 v4/)).toHaveLength(2);
  expect(screen.getByRole("region", { name: "Review history" })).toHaveTextContent("Measured result");
  expect(screen.queryByRole("button", { name: "Submit human review" })).not.toBeInTheDocument();
});

test("requires evidence for a pinned rubric score before submission", async () => {
  authFetch.mockImplementation(async (url) => {
    if (url.includes("/reviews?")) return { items: [{ status: "pending", submission }], total: 1, limit: 25, offset: 0 };
    if (url.endsWith("/review-detail")) return { status: "pending", submission, history: [] };
    if (url.endsWith("/review")) return { status: "reviewed" };
    throw new Error("Unexpected request");
  });
  render(<FutureSkillsReviewPanel mode="review" />);
  fireEvent.click(await screen.findByRole("button", { name: "View review detail" }));
  await screen.findByText("The student cites a measured result.");
  const submit = screen.getByRole("button", { name: "Submit human review" });
  fireEvent.change(screen.getByRole("spinbutton", { name: /Score/ }), { target: { value: "20" } });
  expect(submit).toBeDisabled();
  fireEvent.change(screen.getByRole("textbox", { name: "Evidence" }), { target: { value: "Measured result" } });
  expect(submit).toBeEnabled();
  await act(async () => fireEvent.click(submit));
  expect(authFetch).toHaveBeenCalledWith("/api/admin/future-skills/submissions/submission-1/review", expect.objectContaining({
    method: "POST",
    body: JSON.stringify({ criteria: [{ label: "Evidence", score: 20, evidence: "Measured result" }], feedback: "" }),
  }));
});
