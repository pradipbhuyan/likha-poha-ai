import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import FutureSkillsAiCity, { AiCityReview } from "../pages/FutureSkillsAiCity";
import { isAiCityProject, newAiCityProject, parseAiCityProject, serializeAiCityProject } from "../pages/futureSkillsAiCityData";

function Harness({ quest, initial = "" }) {
  const [artifact, setArtifact] = useState(initial);
  return <><FutureSkillsAiCity quest={quest} artifact={artifact} onChange={setArtifact} /><output data-testid="artifact">{artifact}</output></>;
}

describe("AI City project editors", () => {
  it("gates version and assessment method against the catalog", () => {
    const c = { id: "T01", version: 1, track: "tech_ai", title: "Spot the AI Mistake",
      scenario: "An AI answer about a familiar school topic has three questionable claims. Check each claim against provided evidence.",
      deliverable: "A corrected answer plus a short explanation of each correction", assessment_method: "HUMAN_REVIEWED_PROJECT" };
    expect(isAiCityProject(c)).toBe(true);
    expect(isAiCityProject({ ...c, version: 2, assessment_method: "OBJECTIVE" })).toBe(false);
    expect(isAiCityProject({ ...c, scenario: "changed" })).toBe(false);
  });

  it("records evidence decisions and restores exact work", () => {
    const view = render(<Harness quest="T01" />);
    const group = screen.getByRole("group", { name: /claim 1/ });
    fireEvent.click(within(group).getByRole("button", { name: "Unsupported" }));
    fireEvent.change(screen.getByLabelText("Correction and evidence for claim 1"), { target: { value: "Plants make sugars using light." } });
    fireEvent.change(screen.getByLabelText("Corrected answer"), { target: { value: "Plants use light, water and carbon dioxide." } });
    const artifact = screen.getByTestId("artifact").textContent;
    expect(parseAiCityProject(artifact, "T01").verdicts[0]).toBe("unsupported");
    view.unmount();
    render(<Harness quest="T01" initial={artifact} />);
    expect(screen.getByTestId("artifact").textContent).toBe(artifact);
    expect(screen.getByLabelText("Corrected answer").value).toContain("carbon dioxide");
  });

  it("tests, repairs and restores a robot route", () => {
    const view = render(<Harness quest="T03" />);
    fireEvent.click(screen.getByRole("button", { name: "Add right step" }));
    fireEvent.click(screen.getByRole("button", { name: "Add down step" }));
    expect(within(screen.getByLabelText("AI City activity workspace")).getByRole("status").textContent).toContain("obstacle");
    fireEvent.click(screen.getByRole("button", { name: "Undo last step" }));
    for (const direction of ["right", "right", "down", "down", "down"]) fireEvent.click(screen.getByRole("button", { name: `Add ${direction} step` }));
    expect(within(screen.getByLabelText("AI City activity workspace")).getByRole("status").textContent).toContain("reaches the goal");
    fireEvent.change(screen.getByLabelText("Describe a failed test and what happened"), { target: { value: "Down hit the obstacle." } });
    const artifact = screen.getByTestId("artifact").textContent;
    view.unmount();
    render(<Harness quest="T03" initial={artifact} />);
    expect(within(screen.getByLabelText("AI City activity workspace")).getByRole("status").textContent).toContain("reaches the goal");
    expect(screen.getByTestId("artifact").textContent).toBe(artifact);
  });

  it("updates the helper plan and renders saved review", () => {
    const view = render(<Harness quest="T04" />);
    fireEvent.click(screen.getByRole("button", { name: "Give a hint before a solution" }));
    fireEvent.change(screen.getByLabelText("Two misuse risks and how to reduce them"), { target: { value: "Copying and private data; give hints and avoid collection." } });
    fireEvent.change(screen.getByLabelText("Safety rules and limits"), { target: { value: "Do not collect names." } });
    fireEvent.change(screen.getByLabelText("Example student and helper interaction"), { target: { value: "Student asks for a hint; helper asks a guiding question." } });
    const preview = screen.getByRole("region", { name: "Homework helper prototype" });
    expect(within(preview).getByText("Give a hint before a solution")).toBeTruthy();
    expect(within(preview).getByText(/Do not collect names/)).toBeTruthy();
    expect(within(preview).getByText(/Student asks for a hint/)).toBeTruthy();
    const artifact = screen.getByTestId("artifact").textContent;
    const value = parseAiCityProject(artifact, "T04");
    expect(value.features).toEqual(["hints"]);
    expect(serializeAiCityProject(value)).toBe(artifact);
    view.unmount();
    const reopened = render(<Harness quest="T04" initial={artifact} />);
    expect(screen.getByTestId("artifact").textContent).toBe(artifact);
    expect(within(screen.getByRole("region", { name: "Homework helper prototype" })).getByText(/Do not collect names/)).toBeTruthy();
    reopened.unmount();
    render(<AiCityReview value={value} />);
    const reviewPreview = screen.getByRole("region", { name: "Homework helper prototype" });
    expect(within(reviewPreview).getByText("Give a hint before a solution")).toBeTruthy();
    expect(within(reviewPreview).getByText(/Copying and private data/)).toBeTruthy();
    expect(within(reviewPreview).getByText(/Student asks for a hint/)).toBeTruthy();
  });

  it("preserves legacy work and rejects malformed data", () => {
    render(<Harness quest="T03" initial="Earlier route notes" />);
    expect(screen.getByLabelText("Your written work").value).toBe("Earlier route notes");
    expect(parseAiCityProject(serializeAiCityProject({ ...newAiCityProject("T03"), route: ["teleport"] }), "T03")).toBeNull();
    expect(parseAiCityProject(serializeAiCityProject(newAiCityProject("T03")), "T04")).toBeNull();
  });
});
