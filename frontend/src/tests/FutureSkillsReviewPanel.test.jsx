import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import FutureSkillsReviewPanel from "../pages/FutureSkillsReviewPanel";
import { authFetch } from "../api/authClient";

vi.mock("../api/authClient", () => ({ authFetch: vi.fn() }));

const submission = {
  id: "submission-1",
  attempt: 1,
  artifact: "Synthetic work",
  challenge: { id: "T01", version: 1, title: "Synthetic challenge" },
  rubric: { id: "tech_ai", version: 1, criteria: [{ label: "Evidence", weight: 25 }] },
};

beforeEach(() => vi.clearAllMocks());

test("review requires an explicit score and evidence payload", async () => {
  authFetch.mockImplementation(async (url) => {
    if (url.includes("/reviews?")) return { items: [{ status: "pending", submission }], total: 1 };
    if (url.endsWith("/review-detail")) return { status: "pending", submission, history: [] };
    if (url.endsWith("/review")) return { status: "reviewed" };
    throw new Error("Unexpected request");
  });
  render(<FutureSkillsReviewPanel mode="review" />);
  fireEvent.click(await screen.findByRole("button", { name: "View review detail" }));
  expect(await screen.findByText("Synthetic work")).toBeInTheDocument();
  fireEvent.change(screen.getByRole("spinbutton", { name: /Score/ }), { target: { value: "10" } });
  fireEvent.change(screen.getByRole("textbox", { name: "Evidence" }), { target: { value: "Shown in work" } });
  fireEvent.change(screen.getByRole("textbox", { name: "Feedback" }), { target: { value: "Keep improving" } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Submit human review" }));
  });
  expect(authFetch).toHaveBeenCalledWith(
    "/api/admin/future-skills/submissions/submission-1/review",
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({
        criteria: [{ label: "Evidence", score: 10, evidence: "Shown in work" }],
        feedback: "Keep improving",
      }),
    }),
  );
});

test("analytics failures have a retry action", async () => {
  authFetch.mockRejectedValueOnce(new Error("Unavailable")).mockResolvedValueOnce({ tracks: {} });
  render(<FutureSkillsReviewPanel mode="analytics" />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Unavailable");
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByText("No participation recorded yet.")).toBeInTheDocument();
});
