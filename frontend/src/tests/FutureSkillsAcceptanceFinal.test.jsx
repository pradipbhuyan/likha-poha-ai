import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import FutureSkillsJourney from "../pages/FutureSkillsJourney";
import FutureSkillsRubricPanel from "../pages/FutureSkillsRubricPanel";
import { authFetch } from "../api/authClient";

vi.mock("../api/authClient", () => ({ authFetch: vi.fn() }));

const criteria = [
  { label: "Understanding", weight: 25 },
  { label: "Reasoning", weight: 25 },
  { label: "Safety", weight: 25 },
  { label: "Reflection", weight: 25 },
];

beforeEach(() => {
  vi.resetAllMocks();
  sessionStorage.clear();
});

test("rubric replacement publication pins the expected active version", async () => {
  const published = { id: "tech_ai", version: 1, revision: 0, status: "published", criteria };
  const draft = { ...published, version: 2, revision: 3, status: "draft" };
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  authFetch.mockImplementation(async (url) => {
    if (url.endsWith("/versions/2")) return draft;
    if (url.endsWith("/validate")) return { valid: true };
    if (url.endsWith("/publish")) return { ...draft, status: "published" };
    throw new Error(`Unexpected request ${url}`);
  });
  render(
    <FutureSkillsRubricPanel
      rubrics={[published, draft]}
      onRefresh={vi.fn().mockResolvedValue()}
      storage="supabase"
    />,
  );
  fireEvent.change(screen.getByLabelText("Choose a rubric"), { target: { value: "tech_ai:2" } });
  await screen.findByText("Draft revision 3");
  fireEvent.click(screen.getByRole("button", { name: "Publish rubric" }));
  expect(await screen.findByText("This version is read-only.")).toBeInTheDocument();
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining("retire version 1"));
  expect(authFetch).toHaveBeenCalledWith("/api/admin/future-skills/rubrics/tech_ai/publish", {
    method: "POST",
    body: JSON.stringify({ version: 2, revision: 3, expected_active: 1 }),
  });
  confirm.mockRestore();
});

test("Passport renders V1 human review beside pending V2 without rewriting history", async () => {
  const common = {
    id: "ACCEPTANCE_FINAL",
    title: "Acceptance history challenge",
    track: "tech_ai",
  };
  authFetch.mockResolvedValueOnce({
    assessments: [],
    path: { title: "Technology explorer" },
    work: {
      "ACCEPTANCE_FINAL:1": {
        attempts: [{
          id: "submission-v1",
          attempt: 1,
          status: "reviewed",
          challenge: { ...common, version: 1 },
          artifact: "Version one evidence",
          feedback: {
            type: "human_review",
            feedback: "Human review for version one",
            criteria: [{ label: "Understanding", score: 20, weight: 25, status: "Assessed" }],
          },
        }],
      },
      "ACCEPTANCE_FINAL:2": {
        attempts: [{
          id: "submission-v2",
          attempt: 1,
          status: "submitted",
          challenge: { ...common, version: 2 },
          artifact: "Version two evidence",
          feedback: {
            type: "pending_review",
            formal: false,
            criteria: [{ label: "Understanding", score: null, status: "Not Assessed" }],
          },
        }],
      },
    },
    track_progress: { tech_ai: { started: 1, submitted: 1, reviewed: 1 } },
    reviewed_evidence: [{
      submission_id: "submission-v1",
      challenge_id: "ACCEPTANCE_FINAL",
      criterion: "Understanding",
      evidence: "Evidence for Understanding",
    }],
  });
  render(<FutureSkillsJourney studentId="student-a" onBack={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "My Passport" }));
  const summary = await screen.findByText("Detailed challenge and interest history");
  fireEvent.click(summary);
  const history = within(summary.closest("details"));
  expect(history.getByRole("heading", { name: "ACCEPTANCE_FINAL:1" })).toBeInTheDocument();
  expect(history.getByRole("heading", { name: "ACCEPTANCE_FINAL:2" })).toBeInTheDocument();
  expect(history.getByText("Version one evidence")).toBeInTheDocument();
  expect(history.getByText("Human review for version one")).toBeInTheDocument();
  expect(history.getByText("Understanding: 20 / 25")).toBeInTheDocument();
  expect(history.getByText("Version two evidence")).toBeInTheDocument();
  expect(history.getByText("Pending review")).toBeInTheDocument();
  expect(history.getByText("Acceptance history challenge · Understanding: Evidence for Understanding")).toBeInTheDocument();
});
