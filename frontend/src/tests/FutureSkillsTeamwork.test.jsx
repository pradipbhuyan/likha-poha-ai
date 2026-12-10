import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import FutureSkillsTeamwork, { TeamworkReview } from "../pages/FutureSkillsTeamwork";
import { newTeamwork, parseTeamwork, serializeTeamwork } from "../pages/futureSkillsTeamworkData";

function Harness({ quest, initial = "" }) {
  const [artifact, setArtifact] = useState(initial);
  return <><FutureSkillsTeamwork quest={quest} artifact={artifact} onChange={setArtifact} /><output data-testid="artifact">{artifact}</output></>;
}

function change(label, value) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}
function click(name) {
  fireEvent.click(screen.getByRole("button", { name }));
}
function saved(quest) {
  const artifact = screen.getByTestId("artifact").textContent;
  const value = parseTeamwork(artifact, quest);
  expect(value).not.toBeNull();
  expect(serializeTeamwork(value)).toBe(artifact);
  return { artifact, value };
}

describe("Teamwork Base artifacts", () => {
  it("builds, reorders and restores a conversation", () => {
    const view = render(<Harness quest="L01" />);
    click("Add A turn"); change("Turn 1", "I need time to test.");
    click("Add B turn"); change("Turn 2", "I want us to finish on time.");
    click("Move turn 2 earlier");
    change("Shared decision steps", "Listen, test a small model, then agree.");
    const { artifact, value } = saved("L01");
    expect(value.turns.map(t => t.speaker)).toEqual(["B", "A"]);
    view.unmount();
    const reopened = render(<Harness quest="L01" initial={artifact} />);
    expect(screen.getByLabelText("Turn 1").value).toBe("I want us to finish on time.");
    reopened.unmount();
    render(<TeamworkReview value={value} />);
    expect(screen.getByText(/Listen, test a small model/)).toBeTruthy();
  });

  it("validates assignments and clears stale stage selection after revision", () => {
    render(<Harness quest="L02" />);
    click("Assign selected stage to teammate A");
    expect(screen.getByText("Select a stage containing a task first.")).toBeTruthy();
    change("Stage 1", "Gather materials"); change("Stage 2", "Build model");
    click("Select stage 1 for assignment"); click("Move stage 1 later");
    click("Assign selected stage to teammate A");
    expect(screen.getByText("Select a stage containing a task first.")).toBeTruthy();
    click("Select stage 2 for assignment"); click("Assign selected stage to teammate A");
    expect(screen.getByLabelText("Task for teammate A").value).toBe("Gather materials");
    click("Assign selected stage to teammate A");
    expect(screen.getByText(/already has a task/)).toBeTruthy();
    expect(saved("L02").value.timeline).toEqual(["Build model", "Gather materials", ""]);
  });

  it("moves retrospective notes and improvement priorities", () => {
    render(<Harness quest="L03" />);
    change("What worked reflection", "Everyone contributed.");
    change("What was difficult reflection", "Materials arrived late.");
    click("Move What worked card right");
    expect(screen.getByLabelText("What was difficult reflection").value).toBe("Everyone contributed.");
    change("Improvement 1 and measure", "Check supplies a day early.");
    change("Improvement 2 and measure", "Review progress twice.");
    click("Move improvement 2 earlier");
    expect(saved("L03").value.improvements[0]).toBe("Review progress twice.");
  });

  it("revises a decision and renders the saved choice", () => {
    const view = render(<Harness quest="L04" />);
    change("Proposal A", "Hold an indoor activity.");
    change("Proposal B", "Hold an outdoor activity.");
    click("Choose proposal B"); click("Choose proposal A");
    change("Fairness rationale", "The indoor space is accessible to everyone.");
    const { artifact, value } = saved("L04");
    expect(value.choice).toBe("A");
    view.unmount();
    const reopened = render(<Harness quest="L04" initial={artifact} />);
    expect(screen.getByRole("button", { name: "Choose proposal A" }).getAttribute("aria-pressed")).toBe("true");
    reopened.unmount();
    render(<TeamworkReview value={value} />);
    expect(screen.getByText("Selected: Proposal A")).toBeTruthy();
    expect(screen.getByText(/accessible to everyone/)).toBeTruthy();
  });

  it("preserves earlier text and rejects wrong-quest artifacts", () => {
    render(<Harness quest="L01" initial="Earlier written work" />);
    expect(screen.getByLabelText("Your written work").value).toBe("Earlier written work");
    expect(parseTeamwork(serializeTeamwork(newTeamwork("L01")), "L02")).toBeNull();
  });
});
