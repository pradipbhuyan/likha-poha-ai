import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import assessment from "../../../backend/app/future_skills/content/assessment.v1.json";
import FutureSkillsPage from "../pages/FutureSkillsPage";
import { authFetch } from "../api/authClient";

vi.mock("../api/authClient", () => ({ authFetch: vi.fn() }));
vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children }) => <div>{children}</div>,
  RadarChart: ({ children }) => <div>{children}</div>,
  PolarGrid: () => null,
  PolarAngleAxis: () => null,
  PolarRadiusAxis: () => null,
  Radar: () => null,
  Tooltip: () => null,
}));

const initial = {
  questionnaire: assessment, draft: null, latest_completed: null, path: null,
  storage: "volatile_fixture",
};

describe("Future Skills assessment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("crypto", { randomUUID: () => "test-request" });
  });

  test("defines both scales and assigns interest explicitly to all 25 activity questions", () => {
    expect(assessment.questions).toHaveLength(25);
    expect(assessment.questions.map((q) => q.response_scale)).toEqual(Array(25).fill("INTEREST"));
    expect(assessment.response_scales.INTEREST).toEqual(assessment.options);
    expect(assessment.response_scales.AGREEMENT).toEqual([
      { value: 1, label: "Strongly disagree" },
      { value: 2, label: "Disagree" },
      { value: 3, label: "Not sure yet" },
      { value: 4, label: "Agree" },
      { value: 5, label: "Strongly agree" },
    ]);
  });

  test("uses the explicitly assigned agreement scale and restores a saved answer", async () => {
    const questionnaire = {
      ...assessment,
      questions: assessment.questions.map((q, i) => i === 0 ? { ...q, response_scale: "AGREEMENT" } : q),
    };
    const draft = { answers: { "FS-01": 4 }, revision: 1 };
    authFetch.mockResolvedValueOnce({ ...initial, questionnaire, draft })
      .mockResolvedValueOnce({ ...draft, revision: 2 });
    render(<FutureSkillsPage />);
    expect(await screen.findByText("Question 2 of 25")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Previous" }));
    expect(screen.getAllByRole("radio").map((radio) => radio.parentElement.textContent)).toEqual(
      questionnaire.response_scales.AGREEMENT.map((option) => option.label),
    );
    expect(screen.getByRole("radio", { name: "Agree", exact: true })).toBeChecked();
    expect(screen.queryByRole("radio", { name: "Interested", exact: true })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByText("Question 2 of 25");
    expect(authFetch).toHaveBeenCalledWith("/api/future-skills/assessment/draft", expect.objectContaining({
      body: JSON.stringify({ answers: { "FS-01": 4 }, expected_revision: 1 }),
    }));
  });

  test("shows a retryable error if storage is unavailable", async () => {
    authFetch.mockRejectedValueOnce(new Error("Unavailable")).mockResolvedValueOnce(initial);
    render(<FutureSkillsPage />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Unavailable");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("button", { name: "Start assessment" })).toBeInTheDocument();
  });

  test("warns before leaving an unsaved assessment answer and cleans up", async () => {
    authFetch.mockResolvedValueOnce(initial);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const { unmount } = render(<FutureSkillsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Start assessment" }));
    fireEvent.click(screen.getByRole("radio", { name: "Interested" }));
    expect(window.dispatchEvent(new Event("likhapoha-before-navigation", { cancelable: true }))).toBe(false);
    expect(confirm).toHaveBeenCalled();
    unmount();
    expect(window.dispatchEvent(new Event("likhapoha-before-navigation", { cancelable: true }))).toBe(true);
    confirm.mockRestore();
  });

  test("resumes at first unanswered question", async () => {
    authFetch.mockResolvedValueOnce({
      ...initial, draft: { answers: { "FS-01": 3 }, revision: 1 },
    });
    render(<FutureSkillsPage />);
    expect(await screen.findByText("Question 2 of 25")).toBeInTheDocument();
  });

  test("returning student can resume an unfinished reassessment", async () => {
    authFetch.mockResolvedValueOnce({
      ...initial,
      draft: { answers: { "FS-01": 4 }, revision: 1 },
      latest_completed: {
        scores: Object.fromEntries(assessment.categories.map((category) => [category.key, 50])),
        primary_category: "tech_ai",
        secondary_category: "creativity",
      },
      path: { title: "My path", challenge_ids: [] },
    });
    render(<FutureSkillsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Resume reassessment" }));
    expect(screen.getByText("Question 2 of 25")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Previous" }));
    expect(screen.getByRole("radio", { name: "Interested" })).toBeChecked();
  });

  test("returning persistent student sees six saved recommendations and opens the pinned version", async () => {
    const challenges = Array.from({ length: 6 }, (_, i) => ({
      id: `T0${i + 1}`, version: 1, title: `Challenge ${i + 1}`, level: "starter",
      grade_min: 5, grade_max: 12, estimated_minutes: 15, deliverable: "Explain",
      scenario: "A scenario", student_steps: ["Try"], success_criteria: ["Explain"], track: "tech_ai",
    }));
    authFetch.mockImplementation(async (url) => {
      if (url.endsWith("/assessment")) return {
        ...initial, storage: "supabase",
        latest_completed: {
          id: "assessment-1",
          scores: Object.fromEntries(assessment.categories.map((category) => [category.key, 50])),
          primary_category: "tech_ai", secondary_category: "creativity",
        },
        path: {
          title: "Saved path", challenge_ids: challenges.map((item) => item.id),
          challenge_versions: challenges.map(({ id, version }) => ({ id, version })),
          catalog_status: "ready",
        },
      };
      if (url.endsWith("/challenges")) return { challenges };
      if (url.endsWith("/challenges/T01?version=1")) return challenges[0];
      throw new Error("Unexpected request");
    });
    render(<FutureSkillsPage />);
    expect(await screen.findByText("Saved path")).toBeInTheDocument();
    expect(await screen.findAllByRole("button", { name: "Open challenge" })).toHaveLength(6);
    fireEvent.click(screen.getAllByRole("button", { name: "Open challenge" })[0]);
    expect(await screen.findByText("A scenario")).toBeInTheDocument();
    expect(authFetch).toHaveBeenCalledWith("/api/future-skills/challenges/T01?version=1", undefined);
  });

  test("persistent path reports insufficient published challenges", async () => {
    authFetch.mockImplementation(async (url) => {
      if (url.endsWith("/assessment")) return {
        ...initial, storage: "supabase",
        latest_completed: {
          id: "assessment-1",
          scores: Object.fromEntries(assessment.categories.map((category) => [category.key, 50])),
          primary_category: "tech_ai", secondary_category: "creativity",
        },
        path: { title: "My path", challenge_ids: [], catalog_status: "insufficient_published_content" },
      };
      if (url.endsWith("/challenges")) return { challenges: [] };
      throw new Error("Unexpected request");
    });
    render(<FutureSkillsPage />);
    expect(await screen.findByText("Fewer than six published challenges are available for your grade.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Explore challenges" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Passport/ })).not.toBeInTheDocument();
  });

  test("a reassessment suggestion does not replace the active path without consent", async () => {
    const oldPath = { title: "Current path", challenge_ids: [] };
    const newPath = { title: "Suggested path", challenge_ids: [] };
    const latest = {
      id: "retake-1",
      scores: Object.fromEntries(assessment.categories.map((category) => [category.key, 50])),
      primary_category: "tech_ai",
      secondary_category: "creativity",
    };
    authFetch.mockImplementation(async (url) => {
      if (url.endsWith("/assessment")) return { ...initial, latest_completed: latest, path: oldPath, pending_path: newPath };
      if (url.endsWith("/challenges")) return { challenges: [] };
      if (url.endsWith("/path/activate")) return { path: newPath };
      throw new Error("Unexpected request");
    });
    render(<FutureSkillsPage />);
    expect(await screen.findByText("Current path")).toBeInTheDocument();
    expect(screen.getByText("New suggested path: Suggested path")).toBeInTheDocument();
    expect(authFetch.mock.calls.some(([url]) => url.endsWith("/path/activate"))).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Use suggested path" }));
    expect(await screen.findByText("Suggested path")).toBeInTheDocument();
    expect(authFetch).toHaveBeenCalledWith("/api/future-skills/path/activate", expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ assessment_id: "retake-1" }),
    }));
  });

  test("requires answers, saves all questions and retries completion without resaving", async () => {
    let revision = 0;
    let completedAttempts = 0;
    const result = {
      assessment: {
        scores: Object.fromEntries(assessment.categories.map((c) => [c.key, 50])),
        primary_category: "tech_ai", secondary_category: "creativity",
      },
      path: { title: "Creative Technologist", challenge_ids: [] },
    };
    authFetch.mockImplementation(async (url) => {
      if (url.endsWith("/assessment")) return initial;
      if (url.endsWith("/draft")) return { revision: ++revision };
      if (url.endsWith("/complete")) {
        if (++completedAttempts === 1) throw new Error("Response lost");
        return result;
      }
      throw new Error("Unexpected request");
    });
    render(<FutureSkillsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Start assessment" }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Choose an interest level");
    for (let i = 0; i < 25; i++) {
      expect(screen.getByText(`Question ${i + 1} of 25`)).toBeInTheDocument();
      expect(screen.getByText(assessment.questions[i].prompt)).toBeInTheDocument();
      expect(screen.getAllByRole("radio").map((radio) => radio.parentElement.textContent)).toEqual(
        assessment.response_scales.INTEREST.map((option) => option.label),
      );
      fireEvent.click(screen.getByRole("radio", { name: "Not sure yet" }));
      fireEvent.click(screen.getByRole("button", { name: i === 24 ? "See my results" : "Next" }));
      if (i < 24) await screen.findByText(`Question ${i + 2} of 25`);
    }
    expect(await screen.findByRole("alert")).toHaveTextContent("Response lost");
    fireEvent.click(screen.getByRole("button", { name: "See my results" }));
    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(screen.getAllByText("50")).toHaveLength(5);
    await waitFor(() => expect(completedAttempts).toBe(2));
    expect(revision).toBe(25);
    const completionCalls = authFetch.mock.calls.filter(([url]) => url.endsWith("/complete"));
    expect(completionCalls[0][1].body).toBe(completionCalls[1][1].body);
  });
});
