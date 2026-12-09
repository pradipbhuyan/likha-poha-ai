import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import FutureSkillsJourney from "../pages/FutureSkillsJourney";
import FutureSkillsQuestMap from "../pages/FutureSkillsQuestMap";
import { authFetch } from "../api/authClient";

vi.mock("../api/authClient", () => ({ authFetch: vi.fn() }));
const ai = { id: "T01", version: 2, title: "Spot the AI Mistake", track: "tech_ai", level: "starter", scenario: "Check claims", estimated_minutes: 15 };
const water = { id: "P01", version: 2, title: "The Water Leak Detective", track: "analysis", level: "builder", scenario: "Investigate water", estimated_minutes: 20 };

beforeEach(() => vi.resetAllMocks());

test("six accessible destinations open a focused world and return to the map", async () => {
  authFetch.mockImplementation(async (url) => {
    if (url.endsWith("/challenges")) return { challenges: [ai, water] };
    if (url.endsWith("/passport")) return { work: {} };
    throw new Error("unexpected request");
  });
  render(<FutureSkillsJourney studentId="student" initialDestination="catalog" onBack={vi.fn()} />);
  const world = await screen.findByRole("button", { name: /AI City/ });
  expect(screen.getAllByRole("button", { name: /^Explore (AI City|Imagination Island|Communication Bridge|Enterprise Village|Discovery Observatory|Teamwork Base)$/ })).toHaveLength(6);
  expect(screen.queryByRole("heading", { name: ai.title })).not.toBeInTheDocument();
  fireEvent.click(world);
  expect(screen.getByRole("heading", { name: "AI City" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: ai.title })).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: water.title })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /Adventure Map/ }));
  fireEvent.click(screen.getByRole("button", { name: "Explore Discovery Observatory" }));
  expect(screen.getByRole("heading", { name: water.title })).toBeInTheDocument();
});

test("recommendations use saved published versions and unavailable progress does not imply start", () => {
  const onQuest = vi.fn();
  render(<FutureSkillsQuestMap catalog={[ai]} work={null} path={{ challenge_versions: [{ id: "T01", version: 1 }, { id: "T01", version: 2 }] }} onQuest={onQuest} onWorld={vi.fn()} onBrowse={vi.fn()} />);
  const next = screen.getByRole("region", { name: "Next quest" });
  expect(within(next).getByText(ai.title)).toBeInTheDocument();
  expect(within(next).getByText(/Progress unavailable/)).toBeInTheDocument();
  fireEvent.click(within(next).getByRole("button", { name: "Open quest" }));
  expect(onQuest).toHaveBeenCalledWith(ai, null);
  expect(within(next).queryByRole("button", { name: "Start quest" })).not.toBeInTheDocument();
});

test("quest hints match known badge assessment methods without awarding badges", async () => {
  const quests = [
    { ...ai, assessment_method: "OBJECTIVE" },
    { ...water, assessment_method: "OBJECTIVE" },
    { ...ai, id: "C01", title: "Creative project", track: "creativity", assessment_method: "HUMAN_REVIEWED_PROJECT" },
    { ...ai, id: "C02", title: "Unknown method", track: "creativity" },
  ];
  authFetch.mockImplementation(async (url) => {
    if (url.endsWith("/challenges")) return { challenges: quests };
    if (url.endsWith("/passport")) return { work: {} };
    throw new Error("unexpected request");
  });
  render(<FutureSkillsJourney studentId="student" initialDestination="catalog" onBack={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Browse all quests" }));
  expect(screen.getByText("Complete this quest to earn AI Fact-Checker.")).toBeInTheDocument();
  expect(screen.getByText("Complete this quest to earn Problem Detective.")).toBeInTheDocument();
  expect(screen.getByText("A reviewed project can earn Creative Explorer.")).toBeInTheDocument();
  const unknown = screen.getByRole("heading", { name: "Unknown method" }).closest("article");
  expect(within(unknown).queryByText(/earn Creative Explorer/)).not.toBeInTheDocument();
  expect(screen.queryByText(/Achievement earned:/)).not.toBeInTheDocument();
});

test("earned quest label requires the actual matching completed attempt", async () => {
  const quest = { ...ai, assessment_method: "OBJECTIVE" };
  const attempt = { id: "saved", challenge: quest, status: "completed", feedback: { type: "objective", criteria: [] } };
  authFetch.mockImplementation(async (url) => {
    if (url.endsWith("/challenges")) return { challenges: [quest] };
    if (url.endsWith("/passport")) return { work: { saved: { challenge: quest, attempts: [attempt] } } };
    throw new Error("unexpected request");
  });
  render(<FutureSkillsJourney studentId="student" onBack={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Skill Quests" }));
  fireEvent.click(await screen.findByRole("button", { name: "Browse all quests" }));
  expect(screen.getByText("Achievement earned: AI Fact-Checker")).toBeInTheDocument();
  expect(screen.queryByText("Complete this quest to earn AI Fact-Checker.")).not.toBeInTheDocument();
});

test("no matching saved recommendation shows a neutral exploration prompt", () => {
  render(<FutureSkillsQuestMap catalog={[ai]} work={{}} path={{ challenge_versions: [{ id: "T01", version: 1 }] }} onQuest={vi.fn()} onWorld={vi.fn()} onBrowse={vi.fn()} />);
  expect(screen.getByText("Where will curiosity take you?")).toBeInTheDocument();
  expect(screen.queryByText("YOUR NEXT QUEST")).not.toBeInTheDocument();
});

test("landscape is decorative and world progress comes from matching work", () => {
  const work = { ai: { challenge: ai, attempts: [{ status: "completed", challenge: ai, feedback: { type: "objective" } }] } };
  const { container } = render(<FutureSkillsQuestMap catalog={[ai, water]} work={work} path={{ challenge_versions: [{ id: "P01", version: 2 }] }} onQuest={vi.fn()} onWorld={vi.fn()} onBrowse={vi.fn()} />);
  const picture = container.querySelector(".fs-map-art");
  expect(picture).toHaveAttribute("aria-hidden", "true");
  expect(picture.querySelector("source")).toHaveAttribute("srcset", "/future-skills/art/adventure-landscape-clean.webp");
  expect(picture.querySelector("img")).toHaveAttribute("alt", "");
  expect(screen.getByRole("button", { name: "Explore AI City" })).toHaveAttribute("title", expect.stringContaining("1 of 1 quests completed"));
  expect(within(screen.getByRole("region", { name: "Achievements" })).getByText("Earned")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Explore Discovery Observatory" })).toHaveAttribute("title", expect.stringContaining("0 of 1 quests completed"));
  expect(within(screen.getByRole("region", { name: "Next quest" })).getByText(water.title)).toBeInTheDocument();
});
