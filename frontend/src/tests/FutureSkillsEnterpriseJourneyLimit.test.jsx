import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import FutureSkillsJourney from "../pages/FutureSkillsJourney";
import { authFetch } from "../api/authClient";
import { newEnterprise, serializeEnterprise } from "../pages/futureSkillsEnterpriseData";

vi.mock("../api/authClient", () => ({ authFetch: vi.fn() }));

test("rejects an oversized Enterprise edit without losing the prior draft", async () => {
  const challenge = {
    id: "E01", version: 1, track: "enterprise", title: "Plan a Class Activity",
    scenario: "Organise a class reading circle with limited time and simple materials.",
    deliverable: "Timeline, task list and role plan", level: "starter",
    estimated_minutes: 20, assessment_method: "HUMAN_REVIEWED_PROJECT",
    student_steps: ["Plan"], success_criteria: ["Include everyone fairly"],
  };
  const data = newEnterprise("E01");
  data.rows = Array.from({ length: 19 }, (_, i) => ({
    id: `task-${i}`, name: "n".repeat(180), detail: "d".repeat(180), amount: "a".repeat(180),
  }));
  data.context = '"'.repeat(2000);
  data.purpose = '"'.repeat(2000);
  const remaining = 19980 - serializeEnterprise(data).length;
  expect(remaining).toBeGreaterThan(0);
  expect(remaining).toBeLessThan(2000);
  data.notes = "x".repeat(remaining);
  const original = serializeEnterprise(data);
  expect(original.length).toBe(19980);

  const draft = { artifact: original, revision: 1 };
  authFetch.mockImplementation(async (url, options) => {
    if (options?.method === "PUT") {
      const body = JSON.parse(options.body);
      expect(body.artifact).toBe(original);
      return { revision: 2 };
    }
    if (url.includes("/submissions/E01")) return { challenge, rubric: { criteria: [] }, draft, attempts: [], revision: 1 };
    throw new Error(`Unexpected request: ${url}`);
  });

  render(<FutureSkillsJourney studentId="synthetic" initialChallenge="E01" initialVersion={1} onBack={vi.fn()} />);
  const notes = await screen.findByLabelText("What would you revise or check?");
  fireEvent.change(notes, { target: { value: "x".repeat(remaining + 30) } });
  expect(screen.getByText(/exceed the 20,000-character draft limit/)).toBeInTheDocument();
  expect(notes).toHaveValue(data.notes);
  fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
  await waitFor(() => expect(screen.getByText("Draft saved successfully.")).toBeInTheDocument());
});
