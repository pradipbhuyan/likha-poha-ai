import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { deriveAchievements, interestBand, PassportAdventure, scoreLabel } from "../pages/FutureSkillsAdventure";

const ai = { id: "T01", version: 2, title: "Spot the AI Mistake", track: "tech_ai" };
const water = { id: "P01", version: 2, title: "The Water Leak Detective", track: "analysis" };
const creative = { id: "C01", version: 1, title: "Redesign the School Bag", track: "creativity" };
const objective = (challenge, id) => ({ id, challenge, status: "completed", feedback: { type: "objective", score: 4, max_score: 4, question_results: [], criteria: [] } });
const reviewed = { id: "c1", challenge: creative, status: "reviewed", feedback: { type: "human_review", criteria: [] } };

describe("Student adventure projections", () => {
  test("badges require matching completed snapshots and never duplicate on retry", () => {
    const work = {
      a: { challenge: ai, attempts: [objective(ai, "a1"), objective(ai, "a2")] },
      b: { challenge: water, attempts: [objective(water, "w1")] },
      c: { challenge: creative, attempts: [reviewed] },
    };
    expect(deriveAchievements(work).map((badge) => badge.earned)).toEqual([true, true, true]);
    expect(deriveAchievements(work)).toHaveLength(3);
    const invalid = {
      x: { challenge: ai, attempts: [{ ...objective(water, "wrong") }] },
      y: { challenge: creative, attempts: [{ ...reviewed, status: "submitted" }] },
      z: { challenge: ai, attempts: [objective({ ...ai, version: 1 }, "wrong-version")] },
    };
    expect(deriveAchievements(invalid).some((badge) => badge.earned)).toBe(false);
    expect(deriveAchievements({}).some((badge) => badge.earned)).toBe(false);
  });

  test("missing scores are unavailable while actual zero remains zero", () => {
    expect(scoreLabel(null, 4)).toBe("Score unavailable");
    expect(scoreLabel(undefined, 4)).toBe("Score unavailable");
    expect(scoreLabel(0, 4)).toBe("0 / 4");
    expect(scoreLabel(4, null)).toBe("Score unavailable");
  });

  test("interest labels are display-only and reject missing or invalid values", () => {
    expect([0, 24, 25, 49, 50, 74, 75, 100].map(interestBand))
      .toEqual(["Exploring", "Exploring", "Curious", "Curious", "Growing interest", "Growing interest", "Strong interest", "Strong interest"]);
    expect([null, -1, 101, NaN, "50"].map(interestBand)).toEqual([null, null, null, null, null]);
  });

  test("passport links worlds and supporting evidence without turning interests into badges", () => {
    const onWorld = vi.fn();
    const onAttempt = vi.fn();
    const attempt = objective(ai, "a1");
    const passport = { assessments: [{ id: "s", scores: { tech_ai: 100 } }], path: { title: "Creative Technologist", focus_categories: ["tech_ai"] }, work: { a: { challenge: ai, attempts: [attempt] } } };
    render(<PassportAdventure passport={passport} categories={[{ key: "tech_ai", label: "Technology & AI" }]} catalog={[]} onWorld={onWorld} onAttempt={onAttempt} onQuest={vi.fn()} />);
    expect(screen.getByText("Strong interest")).toBeInTheDocument();
    expect(screen.getByText("AI Fact-Checker")).toBeInTheDocument();
    expect(screen.getByText("Problem Detective").closest("article")).toHaveTextContent("LOCKED");
    const world = screen.getByRole("heading", { name: "Collaboration" }).closest("article");
    fireEvent.click(within(world).getByRole("button", { name: "Explore world" }));
    expect(onWorld).toHaveBeenCalledWith("collaboration");
    fireEvent.click(screen.getByRole("button", { name: "View supporting adventure" }));
    expect(onAttempt).toHaveBeenCalledWith(ai, attempt);
  });
});
