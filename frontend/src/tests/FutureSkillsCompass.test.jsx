import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import assessment from "../../../backend/app/future_skills/content/assessment.v1.json";
import FutureSkillsCompass from "../pages/FutureSkillsCompass";
import { authFetch } from "../api/authClient";

vi.mock("../api/authClient", () => ({ authFetch: vi.fn() }));

test("shows five self-reported interest bands, exact scores, saved worlds and history", async () => {
  const scores = { tech_ai: 24, creativity: 25, communication: 49, enterprise: 74, analysis: 100 };
  const result = { id: "current", scores, primary_category: "analysis", secondary_category: "enterprise" };
  const prior = { id: "prior", scores: { ...scores, analysis: 50 } };
  const onExplore = vi.fn();
  const onChallenge = vi.fn();
  authFetch.mockImplementation(async (url) => {
    if (url.endsWith("/challenges")) return { challenges: [{ id: "P01", version: 2, title: "Detective quest", level: "starter", grade_min: 5, grade_max: 8, estimated_minutes: 15, deliverable: "Explore" }] };
    if (url.endsWith("/passport")) return { assessments: [prior, result] };
    throw new Error("Unexpected request");
  });
  render(<FutureSkillsCompass questionnaire={assessment} result={result} path={{ title: "Explorer path", focus_categories: ["analysis", "enterprise"], challenge_ids: ["P01"], challenge_versions: [{ id: "P01", version: 2 }] }} progress={{ P01: "submitted" }} onExplore={onExplore} onChallenge={onChallenge} onRetake={vi.fn()} />);
  const web = screen.getByRole("img", { name: /Five-axis interest web/ });
  expect(screen.getByRole("heading", { name: "Your Interest Web" })).toBeInTheDocument();
  expect(screen.getAllByRole("img")).toHaveLength(6);
  const expectedPoints = assessment.categories.map((category, index) => {
    const angle = -Math.PI / 2 + index * 2 * Math.PI / 5;
    return [150 + Math.cos(angle) * scores[category.key], 150 + Math.sin(angle) * scores[category.key]].join(",");
  }).join(" ");
  expect(web.querySelectorAll("polygon")[4]).toHaveAttribute("points", expectedPoints);
  expect(screen.getByRole("img", { name: /Exploring/ })).toBeInTheDocument();
  expect(screen.getAllByRole("img", { name: /Curious/ })).toHaveLength(2);
  expect(screen.getByRole("img", { name: /Growing interest/ })).toBeInTheDocument();
  expect(screen.getByRole("img", { name: /Strong interest/ })).toBeInTheDocument();
  fireEvent.click(screen.getByText("How interest labels work and exact scores"));
  expect(within(screen.getByRole("table")).getByText("100")).toBeInTheDocument();
  expect(screen.getByText("1 of 1 suggested quests sent in (including reviewed quests).")).toBeInTheDocument();
  const leadingLabels = [result.primary_category, result.secondary_category].map((key) => assessment.categories.find((item) => item.key === key).label);
  expect(screen.getByText(`Your leading interests: ${leadingLabels.join(" and ")}.`)).toBeInTheDocument();
  for (const category of assessment.categories) {
    const row = screen.getByRole("img", { name: (name) => name.startsWith(`${category.label}:`) });
    expect(row.firstElementChild).toHaveStyle({ width: `${scores[category.key]}%` });
    expect(within(screen.getByRole("table")).getByRole("row", { name: (name) => name.startsWith(category.label) }).lastElementChild).toHaveTextContent(String(scores[category.key]));
    const axis = screen.getByRole("button", { name: category.label });
    fireEvent.click(axis);
    expect(axis).toHaveAttribute("aria-pressed", "true");
    expect(within(screen.getByRole("region", { name: "Your Interest Web" })).getByRole("status")).toHaveTextContent(`${category.label}: ${scores[category.key]} / 100`);
  }
  fireEvent.click(screen.getByRole("button", { name: /Find Discovery Observatory/ }));
  expect(onExplore).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByText("See recommended quests"));
  expect(await screen.findByText("Detective quest")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Open challenge" }));
  expect(onChallenge).toHaveBeenCalledWith("P01", 2);
  fireEvent.click(screen.getByText("View and compare interest history"));
  expect(await screen.findByText(/50 \/ 100 \(Growing interest\) · current 100 \/ 100 \(Strong interest\)/)).toBeInTheDocument();
  expect(authFetch.mock.calls.filter(([url]) => url.endsWith("/passport"))).toHaveLength(1);
});

test("uses native scenes and does not confuse unavailable history or drafts with completed work", async () => {
  const result = { id: "current", scores: { tech_ai: 75, creativity: 49, communication: 25, enterprise: 50, analysis: 0 }, primary_category: "tech_ai", secondary_category: "enterprise" };
  authFetch.mockImplementation(async (url) => {
    if (url.endsWith("/passport")) throw new Error("unavailable");
    return { challenges: [] };
  });
  const props = { questionnaire: assessment, result, path: { focus_categories: ["tech_ai", "creativity"], challenge_ids: ["a", "b", "c"] }, onExplore: vi.fn(), onChallenge: vi.fn(), onRetake: vi.fn() };
  const { container, rerender } = render(<FutureSkillsCompass {...props} progress={{ a: "submitted", b: "reviewed", c: "draft" }} />);
  expect(screen.getByText("2 of 3 suggested quests sent in (including reviewed quests).")).toBeInTheDocument();
  expect([...container.querySelectorAll(".fs-compass-world img")].map((image) => image.getAttribute("src"))).toEqual([
    "/future-skills/art/worlds/ai-city-scene.webp", "/future-skills/art/worlds/imagination-island-scene.webp",
  ]);
  fireEvent.click(screen.getByText("View and compare interest history"));
  expect(await screen.findByText("Interest history is unavailable right now.")).toBeInTheDocument();
  expect(screen.queryByText("No previous check-ins are available.")).not.toBeInTheDocument();
  rerender(<FutureSkillsCompass {...props} />);
  expect(screen.getByText("Quest progress is unavailable right now.")).toBeInTheDocument();
});
