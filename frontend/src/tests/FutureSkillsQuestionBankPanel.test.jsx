import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import FutureSkillsQuestionBankPanel from "../pages/FutureSkillsQuestionBankPanel";
import { authFetch } from "../api/authClient";

vi.mock("../api/authClient", () => ({ authFetch: vi.fn() }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("crypto", { randomUUID: () => "synthetic-id" });
});

test("authors, validates, saves, previews and explicitly publishes a fixture bank", async () => {
  const challenge = { id: "TEST01", version: 2, revision: 3, grade_min: 5, grade_max: 12 };
  let stored;
  authFetch.mockImplementation(async (url, options = {}) => {
    if (url.endsWith("/TEST01/2/1")) {
      const error = new Error("Not found");
      error.status = 404;
      throw error;
    }
    if (url.endsWith("/validate")) return { valid: true };
    if (url.endsWith("/question-banks") && options.method === "PUT") {
      const body = JSON.parse(options.body);
      expect(body.expected_revision).toBe(0);
      stored = body.definition;
      return { definition: stored, revision: 1 };
    }
    if (url.endsWith("/preview")) {
      return { questions: stored.questions.map(({ answer_key, scoring_rule, explanation, ...question }) => question) };
    }
    if (url.endsWith("/publish")) return { status: "published" };
    throw new Error(`Unexpected request: ${url}`);
  });
  vi.spyOn(window, "confirm").mockReturnValue(true);
  const published = vi.fn();
  const onDirtyChange = vi.fn();
  const { rerender } = render(<FutureSkillsQuestionBankPanel challenge={challenge} activeVersion={1}
    onPublished={published} onDirtyChange={onDirtyChange} />);

  fireEvent.click(screen.getByRole("button", { name: "Create or reopen question bank" }));
  fireEvent.click(await screen.findByRole("button", { name: "Add question" }));
  const group = screen.getByRole("group", { name: "Question 1" });
  fireEvent.change(within(group).getByLabelText("Prompt"), { target: { value: "Choose a colour" } });
  fireEvent.change(within(group).getByLabelText("Explanation"), { target: { value: "Blue is the listed choice." } });
  const labels = within(group).getAllByLabelText("options label");
  fireEvent.change(labels[0], { target: { value: "Blue" } });
  fireEvent.change(labels[1], { target: { value: "Red" } });
  fireEvent.change(within(group).getByLabelText("Correct option"), { target: { value: "a" } });
  expect(screen.getByRole("button", { name: "Simulate publish objective challenge" })).toBeDisabled();

  fireEvent.click(screen.getByRole("button", { name: "Validate and save bank" }));
  await screen.findByText("Question bank saved as an unpublished draft.");
  expect(stored.questions[0].answer_key).toBe("a");
  rerender(<FutureSkillsQuestionBankPanel challenge={challenge} activeVersion={1}
    onPublished={published} onDirtyChange={onDirtyChange} challengeDirty />);
  expect(screen.getByRole("button", { name: "Simulate publish objective challenge" })).toBeDisabled();
  rerender(<FutureSkillsQuestionBankPanel challenge={challenge} activeVersion={1}
    onPublished={published} onDirtyChange={onDirtyChange} challengeDirty={false} />);
  fireEvent.click(screen.getByRole("button", { name: "Preview student questions" }));
  await screen.findByRole("heading", { name: "Student preview — no answers or explanations" });
  expect(screen.getByRole("radio", { name: "Blue" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Simulate publish objective challenge" }));
  await waitFor(() => expect(published).toHaveBeenCalledOnce());
  const publish = authFetch.mock.calls.find(([url]) => url.endsWith("/publish"));
  expect(JSON.parse(publish[1].body)).toEqual({
    version: 2, revision: 3, expected_active: 1, bank_version: 1, bank_revision: 1,
  });
});

test.each([
  ["SINGLE_CHOICE", "a"],
  ["SCENARIO_CHOICE", "a"],
  ["MULTIPLE_CHOICE", ["a", "b"]],
  ["MATCHING", { a: "x", b: "y" }],
  ["SEQUENCING", ["a", "b"]],
  ["OBJECTIVE_SHORT_TEXT", ["first", "second"]],
])("editor serializes %s answer key", async (type, expected) => {
  const challenge = { id: "TEST01", version: 2, revision: 0, grade_min: 5, grade_max: 12 };
  let sent;
  authFetch.mockImplementation(async (url, options = {}) => {
    if (url.endsWith("/TEST01/2/1")) {
      const error = new Error("Not found");
      error.status = 404;
      throw error;
    }
    if (url.endsWith("/validate")) {
      sent = JSON.parse(options.body).definition;
      return { valid: true };
    }
    if (url.endsWith("/question-banks")) return { definition: sent, revision: 1 };
    throw new Error(`Unexpected request: ${url}`);
  });
  render(<FutureSkillsQuestionBankPanel challenge={challenge} onPublished={vi.fn()} onDirtyChange={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Create or reopen question bank" }));
  fireEvent.click(await screen.findByRole("button", { name: "Add question" }));
  const group = screen.getByRole("group", { name: "Question 1" });
  fireEvent.change(within(group).getByLabelText("Question type"), { target: { value: type } });
  fireEvent.change(within(group).getByLabelText("Prompt"), { target: { value: "A question" } });
  fireEvent.change(within(group).getByLabelText("Explanation"), { target: { value: "An explanation" } });

  if (type === "SCENARIO_CHOICE") {
    fireEvent.change(within(group).getByLabelText("Scenario or evidence"), { target: { value: "Evidence" } });
  }
  for (const field of ["options", "left", "right", "items"]) {
    within(group).queryAllByLabelText(`${field} label`).forEach((input, index) =>
      fireEvent.change(input, { target: { value: `${field}-${index}` } }));
  }
  if (["SINGLE_CHOICE", "SCENARIO_CHOICE"].includes(type)) {
    fireEvent.change(within(group).getByLabelText("Correct option"), { target: { value: "a" } });
  } else if (type === "MULTIPLE_CHOICE") {
    fireEvent.click(within(group).getByRole("checkbox", { name: "options-0" }));
    fireEvent.click(within(group).getByRole("checkbox", { name: "options-1" }));
  } else if (type === "MATCHING") {
    fireEvent.change(within(group).getByLabelText("Correct match for left-0"), { target: { value: "x" } });
    fireEvent.change(within(group).getByLabelText("Correct match for left-1"), { target: { value: "y" } });
  } else if (type === "SEQUENCING") {
    fireEvent.click(within(group).getByRole("button", { name: "items-0" }));
    fireEvent.click(within(group).getByRole("button", { name: "items-1" }));
  } else {
    fireEvent.change(within(group).getByLabelText("Approved answers, one per line"), {
      target: { value: "first\nsecond" },
    });
  }
  fireEvent.click(screen.getByRole("button", { name: "Validate and save bank" }));
  await screen.findByText("Question bank saved as an unpublished draft.");
  expect(sent.questions[0].type).toBe(type);
  expect(sent.questions[0].answer_key).toEqual(expected);
  expect(sent.questions[0].explanation).toBe("An explanation");
  if (type === "SCENARIO_CHOICE") expect(sent.questions[0].scenario).toBe("Evidence");
});
