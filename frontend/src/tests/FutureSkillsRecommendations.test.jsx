import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import FutureSkillsRecommendations from "../pages/FutureSkillsRecommendations";
import FutureSkillsJourney from "../pages/FutureSkillsJourney";
import { authFetch } from "../api/authClient";

vi.mock("../api/authClient", () => ({ authFetch: vi.fn() }));

const challenge = {
  id: "T01", title: "Spot the AI Mistake", level: "starter",
  grade_min: 5, grade_max: 12, estimated_minutes: 15,
  deliverable: "Corrections", scenario: "Check claims",
  student_steps: ["Check"], success_criteria: ["Explain"],
};

beforeEach(() => vi.clearAllMocks());

test("shows only recommendations returned by the published catalog", async () => {
  authFetch.mockResolvedValueOnce({ challenges: [challenge] });
  const onExplore = vi.fn();
  render(<FutureSkillsRecommendations challengeIds={["T01", "T02"]} onExplore={onExplore} />);
  expect(await screen.findByText("Spot the AI Mistake")).toBeInTheDocument();
  expect(screen.getByText(/Some recommended challenges are no longer available/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Open challenge" }));
  expect(onExplore).toHaveBeenCalledWith("T01");
});

test("opens the version pinned in the saved pathway", async () => {
  authFetch.mockResolvedValueOnce({ challenges: [{ ...challenge, version: 1 }] });
  const onExplore = vi.fn();
  render(<FutureSkillsRecommendations challengeIds={["T01"]} challengeVersions={[{ id: "T01", version: 1 }]} onExplore={onExplore} />);
  fireEvent.click(await screen.findByRole("button", { name: "Open challenge" }));
  expect(onExplore).toHaveBeenCalledWith("T01", 1);
});

test("saved recommendations never silently substitute another version", async () => {
  authFetch.mockResolvedValueOnce({ challenges: [{ ...challenge, version: 2 }] });
  const onExplore = vi.fn();
  render(<FutureSkillsRecommendations challengeIds={["T01"]} challengeVersions={[{ id: "T01", version: 1 }]} onExplore={onExplore} />);
  expect(await screen.findByText(/Some recommended challenges are no longer available/)).toBeInTheDocument();
  expect(screen.getByText("T01 · Version 1 (retired)")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Open challenge" })).not.toBeInTheDocument();
  expect(onExplore).not.toHaveBeenCalled();
});

test("a started historical path version remains accessible without substituting the active version", async () => {
  authFetch.mockResolvedValueOnce({ challenges: [{ ...challenge, version: 2 }] });
  const onExplore = vi.fn();
  render(<FutureSkillsRecommendations challengeIds={["T01"]} challengeVersions={[{ id: "T01", version: 1 }]}
    progress={{ T01: "submitted" }} onExplore={onExplore} />);
  expect(await screen.findByText("T01 · Version 1 (retired)")).toBeInTheDocument();
  expect(screen.getByText("Submitted · pending review")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Open challenge" }));
  expect(onExplore).toHaveBeenCalledWith("T01", 1);
});

test("a failed recommended workspace request can be retried", async () => {
  authFetch.mockRejectedValueOnce(new Error("Unavailable")).mockResolvedValueOnce({
    challenge, rubric: { criteria: [] }, draft: null, attempts: [],
  });
  render(<FutureSkillsJourney onBack={vi.fn()} initialChallenge="T01" />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Unavailable");
  fireEvent.click(screen.getByRole("button", { name: "Retry challenge" }));
  expect(await screen.findByRole("heading", { name: "Spot the AI Mistake" })).toBeInTheDocument();
  expect(authFetch).toHaveBeenCalledWith("/api/future-skills/submissions/T01", { headers: {} });
});
