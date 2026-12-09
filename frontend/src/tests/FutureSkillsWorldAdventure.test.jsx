import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import FutureSkillsWorldAdventure from "../pages/FutureSkillsWorldAdventure";
import { questAction } from "../pages/FutureSkillsQuestMap";

test("actions reflect real workspace and attempt states", () => {
  expect(questAction(null, true, false)).toBe("Start quest");
  expect(questAction({ draft: null, attempts: [] }, true, false)).toBe("Continue");
  expect(questAction({ draft: {}, attempts: [] }, true, false)).toBe("Continue");
  expect(questAction({ attempts: [{ status: "completed", feedback: { type: "objective" } }] }, true, false)).toBe("View Results");
  expect(questAction({ attempts: [{ status: "submitted", feedback: { type: "pending_review" } }] }, true, false)).toBe("View Submission");
  expect(questAction({ attempts: [{ status: "reviewed", feedback: { type: "human_review" } }] }, true, false)).toBe("View Feedback");
  expect(questAction(null, false, false)).toBe("Open quest");
});

test("world missions use eligible catalog entries and version-matched work", () => {
  const quests = Array.from({ length: 5 }, (_, index) => ({
    id: `T0${index + 1}`, version: 2, title: `Quest ${index + 1}`, track: "tech_ai",
    level: "starter", estimated_minutes: 15, scenario: "Explore a challenge.",
  }));
  const work = { saved: { challenge: quests[1], draft: null, attempts: [] } };
  const onQuest = vi.fn();
  const { container } = render(<FutureSkillsWorldAdventure world={{ key: "tech_ai", title: "AI City", track: "Technology & AI", description: "Explore" }}
    quests={quests} work={work} onQuest={onQuest} onBack={vi.fn()} achievementHint={() => null} />);
  const scene = container.querySelector(".fs-world-environment");
  const mobile = container.querySelector(".fs-world-mobile-trail");
  expect(within(scene).getAllByRole("button", { name: /Open quest [1-4]:/ })).toHaveLength(4);
  fireEvent.click(within(scene).getByRole("button", { name: /Open quest 1: Quest 2/ }));
  fireEvent.click(within(mobile).getByRole("button", { name: /Open quest 1: Quest 2/ }));
  expect(onQuest).toHaveBeenCalledTimes(2);
  expect(onQuest).toHaveBeenCalledWith(quests[1], work.saved);
  const panel = screen.getByRole("region", { name: "Mission details" });
  fireEvent.change(within(panel).getByLabelText("Inspect a mission"), { target: { value: "T02:2" } });
  expect(within(panel).getByText(/Adventure started/)).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "More quests" })).toBeInTheDocument();
});

test("all world slots stay bound to challenge IDs regardless of catalog order and missing eligibility", () => {
  const worlds = {
    tech_ai: ["T02", "T03", "T04", "T01"],
    creativity: ["C01", "C02", "C03", "C04"],
    communication: ["M01", "M02", "M03", "M04"],
    enterprise: ["E01", "E02", "E03", "E04"],
    analysis: ["P02", "P03", "P04", "P01"],
    collaboration: ["L01", "L02", "L03", "L04"],
  };
  for (const [key, ids] of Object.entries(worlds)) {
    const onQuest = vi.fn();
    const quests = ids.map((id) => ({ id, version: 1, title: id, track: key, level: "starter", scenario: "Explore" })).reverse();
    const { container, unmount, rerender } = render(<FutureSkillsWorldAdventure world={{ key, title: key, track: key, description: "Explore" }}
      quests={quests} work={{}} onQuest={onQuest} onBack={vi.fn()} achievementHint={() => null} />);
    const scene = container.querySelector(".fs-world-environment");
    ids.forEach((id, index) => {
      fireEvent.click(within(scene).getByRole("button", { name: new RegExp(`Open quest ${index + 1}: ${id}`) }));
      expect(onQuest).toHaveBeenLastCalledWith(expect.objectContaining({ id, version: 1 }), undefined);
    });
    onQuest.mockClear();
    rerender(<FutureSkillsWorldAdventure world={{ key, title: key, track: key, description: "Explore" }}
      quests={quests.filter((quest) => quest.id !== ids[1])} work={{}} onQuest={onQuest} onBack={vi.fn()} achievementHint={() => null} />);
    fireEvent.click(within(scene).getByRole("button", { name: "Quest 2 unavailable" }));
    expect(onQuest).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("Quest 2 is unavailable");
    expect(within(scene).getByRole("button", { name: new RegExp(`Open quest 3: ${ids[2]}`) })).toBeInTheDocument();
    unmount();
  }
});
