import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import FutureSkillsObjective from "../pages/FutureSkillsObjective";

const questions = [
  { id: "q1", type: "SINGLE_CHOICE", prompt: "Choose one", options: [{ id: "a", label: "Alpha" }, { id: "b", label: "Beta" }] },
  { id: "q2", type: "MATCHING", prompt: "Match", left: [{ id: "x", label: "First" }, { id: "y", label: "Second" }], right: [{ id: "a", label: "One" }, { id: "b", label: "Two" }] },
  { id: "q3", type: "SEQUENCING", prompt: "Order", items: [{ id: "a", label: "Step A" }, { id: "b", label: "Step B" }] },
];

function Harness() {
  const [artifact, setArtifact] = useState(JSON.stringify({ q1: "a", q2: { x: "a" }, q3: ["a"] }));
  return <FutureSkillsObjective questions={questions} artifact={artifact} onChange={setArtifact} disabled={false} />;
}

describe("objective question interaction", () => {
  test("separates supplied classroom evidence from the AI claim without changing other scenarios", () => {
    const scenario = "Fictional classroom evidence: A class recorded observations. An AI says: 'A claim.'";
    const question = { ...questions[0], scenario };
    const { rerender } = render(<FutureSkillsObjective questions={[question]} artifact="{}" onChange={vi.fn()} disabled={false} />);
    expect(screen.getByText("Fictional classroom evidence: A class recorded observations.")).toBeInTheDocument();
    expect(screen.getByText("An AI says:")).toBeInTheDocument();
    expect(screen.getByText("'A claim.'")).toBeInTheDocument();
    const other = "A different scenario. An AI says: 'Another claim.'";
    rerender(<FutureSkillsObjective questions={[{ ...question, scenario: other }]} artifact="{}" onChange={vi.fn()} disabled={false} />);
    expect(screen.getByText(other)).toBeInTheDocument();
    expect(screen.queryByText("Evidence")).not.toBeInTheDocument();
  });
  test("displays only the readings present in the supplied scenario", () => {
    const scenario = "Fictional school meter readings: Monday 100 litres, Tuesday 100 litres, Wednesday 160 litres. Wednesday included extra cleaning. No pipe inspection has yet been done.";
    const question = { ...questions[0], scenario };
    const { rerender } = render(<FutureSkillsObjective questions={[question]} artifact="{}" onChange={vi.fn()} disabled={false} />);
    expect(screen.getByText(scenario)).toBeInTheDocument();
    expect(screen.getByRole("row", { name: "Monday 100" })).toBeInTheDocument();
    expect(screen.getByRole("row", { name: "Tuesday 100" })).toBeInTheDocument();
    expect(screen.getByRole("row", { name: "Wednesday 160" })).toBeInTheDocument();
    const other = "Fictional school meter readings: Monday 100 litres. Further investigation is needed.";
    rerender(<FutureSkillsObjective questions={[{ ...question, scenario: other }]} artifact="{}" onChange={vi.fn()} disabled={false} />);
    expect(screen.getByText(other)).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  test("explains incomplete and unsaved submission blockers", () => {
    function SingleQuestion() {
      const [artifact, setArtifact] = useState("{}");
      return <FutureSkillsObjective questions={[questions[0]]} artifact={artifact} onChange={setArtifact}
        disabled={false} onSubmit={vi.fn()} submitDisabled submitReason="Save your latest changes before submitting." />;
    }
    render(<SingleQuestion />);
    fireEvent.click(screen.getByRole("button", { name: "Review answers" }));
    expect(screen.getByRole("button", { name: "Submit" })).toBeDisabled();
    expect(screen.getByText("1 question still needs an answer before submission.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit question 1" }));
    fireEvent.click(screen.getByRole("radio", { name: "Alpha" }));
    fireEvent.click(screen.getByRole("button", { name: "Review answers" }));
    expect(screen.getByRole("button", { name: "Submit" })).toBeDisabled();
    expect(screen.getByText("Save your latest changes before submitting.")).toBeInTheDocument();
  });

  test("restores a selection, shows partial answers and allows navigation and review", () => {
    render(<Harness />);
    expect(screen.getByRole("radio", { name: "Alpha" })).toBeChecked();
    fireEvent.click(screen.getByRole("radio", { name: "Beta" }));
    expect(screen.queryByRole("button", { name: "Review answers" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next question" }));
    fireEvent.click(screen.getByRole("button", { name: "Next question" }));
    fireEvent.click(screen.getByRole("button", { name: "Review answers" }));
    expect(screen.getByRole("button", { name: "Edit question 1" }).closest("li")).toHaveTextContent("Beta");
    expect(screen.getAllByText(/Unanswered/)).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Edit question 2" }));
    fireEvent.change(screen.getByLabelText("Second"), { target: { value: "b" } });
    fireEvent.click(screen.getByRole("button", { name: "Next question" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove Step A from order" }));
    fireEvent.click(screen.getByRole("button", { name: "Step B" }));
    fireEvent.click(screen.getByRole("button", { name: "Step A" }));
    fireEvent.click(screen.getByRole("button", { name: "Review answers" }));
    expect(screen.queryByText(/Unanswered/)).not.toBeInTheDocument();
    expect(screen.getByText(/Step B → Step A/)).toBeInTheDocument();
  });
});
