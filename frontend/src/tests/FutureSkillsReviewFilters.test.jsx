import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import FutureSkillsReviewPanel from "../pages/FutureSkillsReviewPanel";
import { authFetch } from "../api/authClient";

vi.mock("../api/authClient", () => ({ authFetch: vi.fn() }));

const submission = (index) => ({
  id: `submission-${index}`, attempt: 1, artifact: "Work",
  challenge: { id: "T01", version: 1, title: `Challenge ${index}`, track: "tech_ai" },
  rubric: { id: "R01", version: 1, criteria: [{ label: "Evidence", weight: 25 }] },
});

beforeEach(() => vi.clearAllMocks());

test("applies grade and inclusive submission dates", async () => {
  authFetch.mockResolvedValue({ items: [], total: 0, limit: 25, offset: 0 });
  render(<FutureSkillsReviewPanel mode="review" />);
  await screen.findByText("0 matching submissions");
  fireEvent.change(screen.getByRole("combobox", { name: "Grade" }), { target: { value: "8" } });
  fireEvent.change(screen.getByLabelText("Submitted from"), { target: { value: "2026-11-01" } });
  fireEvent.change(screen.getByLabelText("Submitted to"), { target: { value: "2026-11-30" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Apply review filters" })));
  const url = authFetch.mock.calls.at(-1)[0];
  expect(url).toContain("grade=8");
  expect(url).toContain("submitted_from=2026-11-01");
  expect(url).toContain("submitted_to=2026-11-30");
  expect(url).toContain("offset=0");
});

test("paginates filtered review results and resets offset when filters change", async () => {
  authFetch.mockImplementation(async (url) => {
    const offset = Number(new URL(url, "http://local").searchParams.get("offset"));
    return { items: Array.from({ length: offset ? 5 : 25 }, (_, index) => ({
      status: "pending", submission: submission(offset + index),
    })), total: 30, limit: 25, offset };
  });
  render(<FutureSkillsReviewPanel mode="review" />);
  expect(await screen.findByText("Showing 1–25 of 30")).toBeInTheDocument();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Next page" })));
  expect(await screen.findByText("Showing 26–30 of 30")).toBeInTheDocument();
  expect(authFetch.mock.calls.at(-1)[0]).toContain("offset=25");
  expect(screen.getByRole("button", { name: "Next page" })).toBeDisabled();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Previous page" })));
  expect(await screen.findByText("Showing 1–25 of 30")).toBeInTheDocument();
  fireEvent.change(screen.getByRole("combobox", { name: "Grade" }), { target: { value: "7" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Apply review filters" })));
  expect(authFetch.mock.calls.at(-1)[0]).toContain("offset=0");
});
