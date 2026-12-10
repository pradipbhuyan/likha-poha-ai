import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import FutureSkillsJourney from "../pages/FutureSkillsJourney";
import { authFetch } from "../api/authClient";
import { parsePlanner } from "../pages/FutureSkillsStudyPlanner";

vi.mock("../api/authClient", () => ({ authFetch: vi.fn() }));

test("guided planner saves and reopens the existing revisioned artifact", async () => {
  const challenge = {
    id: "T02", version: 1, track: "tech_ai", title: "Design My Study Planner App",
    scenario: "Students forget assignments. Imagine an easy-to-use digital planner that protects privacy.",
    deliverable: "Three annotated app screen sketches and one user story",
    level: "starter", estimated_minutes: 25, assessment_method: "HUMAN_REVIEWED_PROJECT",
    student_steps: ["Understand the scenario"], success_criteria: ["Describe a learner need"],
  };
  const rubric = { criteria: [{ label: "Clarity", weight: 100 }] };
  let draft = null;
  authFetch.mockImplementation(async (url, options) => {
    if (options?.method === "PUT") {
      const body = JSON.parse(options.body);
      expect(body.expected_revision).toBe(0);
      expect(body.version).toBe(1);
      draft = { artifact: body.artifact, revision: 1 };
      return draft;
    }
    if (url.includes("/submissions/T02")) return { challenge, rubric, draft, attempts: [], revision: draft?.revision ?? 0 };
    throw new Error(`Unexpected request: ${url}`);
  });
  const props = { studentId: "synthetic", initialChallenge: "T02", initialVersion: 1, onBack: vi.fn() };
  const first = render(<FutureSkillsJourney {...props} />);
  fireEvent.change(await screen.findByLabelText("Learner's need"), { target: { value: "Remember assignments" } });
  fireEvent.click(screen.getByRole("button", { name: "Next stage" }));
  fireEvent.change(screen.getByLabelText("Useful features"), { target: { value: "Reminders" } });
  fireEvent.click(screen.getByRole("button", { name: "Next stage" }));
  ["Tasks", "Calendar", "Settings"].forEach((value, index) => {
    fireEvent.change(screen.getByLabelText(`Screen ${index + 1} purpose`), { target: { value } });
  });
  fireEvent.click(screen.getByRole("button", { name: "Next stage" }));
  fireEvent.change(screen.getByLabelText("User story"), { target: { value: "Plan my work" } });
  fireEvent.change(screen.getByLabelText("Privacy review"), { target: { value: "Keep details private" } });
  fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
  await waitFor(() => expect(screen.getByText("Draft saved successfully.")).toBeInTheDocument());
  expect(parsePlanner(draft.artifact).need).toBe("Remember assignments");
  first.unmount();
  render(<FutureSkillsJourney {...props} />);
  expect(await screen.findByLabelText("Learner's need")).toHaveValue("Remember assignments");
  fireEvent.click(screen.getByRole("button", { name: "Review saved draft" }));
  expect(screen.getByRole("heading", { name: "Review your saved work" })).toBeInTheDocument();
  expect(screen.getByText("Remember assignments")).toBeInTheDocument();
  ["Purpose: Tasks", "Purpose: Calendar", "Purpose: Settings", "Plan my work", "Keep details private", "Describe a learner need"].forEach((value) => {
    expect(screen.getByText(value)).toBeInTheDocument();
  });
  expect(screen.getAllByText("Purpose and annotations")).toHaveLength(3);
  expect(screen.getByRole("button", { name: "Submit saved draft" })).toBeEnabled();
  expect(authFetch.mock.calls.filter(([url]) => url.endsWith("/submit"))).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", { name: "Back to editing" }));
  fireEvent.change(screen.getByLabelText("Learner's need"), { target: { value: "Updated need" } });
  expect(screen.getByRole("button", { name: "Review saved draft" })).toBeDisabled();
});
