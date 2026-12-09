import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import FutureSkillsJourney from "../pages/FutureSkillsJourney";
import { authFetch } from "../api/authClient";

vi.mock("../api/authClient", () => ({ authFetch: vi.fn() }));

const rubric = { criteria: [{ label: "Clarity", weight: 100 }] };
const challenge = (id, title) => ({
  id, version: 1, title, track: "tech_ai", level: "starter",
  grade_min: 5, grade_max: 12, estimated_minutes: 15, scenario: "Check claims.",
  deliverable: "Explain corrections", student_steps: ["Check evidence"],
  success_criteria: ["Explain"], rubric_id: "tech_ai",
});

beforeEach(() => {
  vi.resetAllMocks();
  sessionStorage.clear();
  vi.stubGlobal("crypto", { randomUUID: () => "new-request" });
});

test("reconciling another pending challenge never carries local text into it", async () => {
  const first = challenge("T01", "First challenge");
  const second = challenge("T02", "Second challenge");
  sessionStorage.setItem("future-skills-pending:student-a", JSON.stringify({
    challenge: "T01", version: 1, expected_revision: 1, request_id: "original-request",
  }));
  authFetch
    .mockResolvedValueOnce({
      challenge: second, rubric, draft: { artifact: "Second challenge text", revision: 1 },
      attempts: [], revision: 1,
    })
    .mockResolvedValueOnce({
      challenge: first, rubric, draft: { artifact: "First challenge server text", revision: 2 },
      attempts: [], revision: 2,
    });

  render(<FutureSkillsJourney studentId="student-a" initialChallenge="T02" onBack={vi.fn()} />);
  const input = await screen.findByRole("textbox", { name: "Your written work" });
  expect(input).toHaveValue("Second challenge text");

  fireEvent.click(screen.getByRole("button", { name: "Check submission status" }));
  expect(await screen.findByRole("button", { name: "Resolve submission conflict" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "First challenge" })).toBeInTheDocument();
  expect(input).toHaveValue("First challenge server text");
  expect(screen.queryByText("Changes not yet saved.")).not.toBeInTheDocument();
});

test("versioned read-only integration fetches detail without exposing student work", async () => {
  const item = challenge("T01", "Published challenge");
  authFetch.mockResolvedValueOnce({ challenges: [item] }).mockResolvedValueOnce(item);

  render(<FutureSkillsJourney studentId="student-a" readOnly onBack={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Skill Quests" }));
  fireEvent.click(await screen.findByRole("button", { name: "Browse all quests" }));
  const open = await screen.findByRole("button", { name: "Explore quest" });
  await waitFor(() => expect(open).toBeEnabled());
  fireEvent.click(open);

  await waitFor(() => expect(authFetch).toHaveBeenLastCalledWith("/api/future-skills/challenges/T01?version=1"));
  expect(await screen.findByText(/submissions are not available/i)).toBeInTheDocument();
  expect(screen.getByText("Check claims.")).toBeInTheDocument();
  expect(screen.queryByRole("textbox", { name: "Your written work" })).not.toBeInTheDocument();
  await waitFor(() => expect(screen.queryByText(/loading/i)).not.toBeInTheDocument());
});
