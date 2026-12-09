import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import FutureSkillsWaterLab from "../pages/FutureSkillsWaterLab";
import { parseWaterLab } from "../pages/futureSkillsWaterLabData";

const challenge = { success_criteria: ["Generate genuinely different ideas", "Select an achievable solution", "Explain a test and improvement"] };
function Harness({ initial = "" }) {
  const [artifact, setArtifact] = useState(initial);
  return <><FutureSkillsWaterLab artifact={artifact} onChange={setArtifact} challenge={challenge} /><output data-testid="artifact">{artifact}</output></>;
}
describe("water lab", () => {
  it("retains a selected Discover hotspot across stages", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Explore: Tap left running" }));
    expect(screen.getByText("Selected problem: Tap left running")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "2. Invent three ideas" }));
    expect(parseWaterLab(screen.getByTestId("artifact").textContent).hotspot).toBe("Tap left running");
    fireEvent.click(screen.getByRole("button", { name: "1. Discover" }));
    expect(screen.getByRole("button", { name: "Explore: Tap left running" }).getAttribute("aria-pressed")).toBe("true");
  });
  it("keeps three ideas independently and switches the prototype selection", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "2. Invent three ideas" }));
    fireEvent.change(screen.getByLabelText("Idea name"), { target: { value: "Reminder" } });
    fireEvent.click(screen.getByRole("button", { name: "💡 Idea 2" }));
    fireEvent.change(screen.getByLabelText("Idea name"), { target: { value: "Timer" } });
    fireEvent.click(screen.getByRole("button", { name: "💡 Idea 3" }));
    fireEvent.change(screen.getByLabelText("Idea name"), { target: { value: "Leak reporting" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Select for prototype" })[1]);
    const data = parseWaterLab(screen.getByTestId("artifact").textContent);
    expect(data.ideas.map((i) => i.name)).toEqual(["Reminder", "Timer", "Leak reporting"]);
    expect(data.chosen).toBe(2);
    fireEvent.click(screen.getByRole("button", { name: "💡 Reminder" }));
    expect(screen.getByLabelText("Idea name").value).toBe("Reminder");
  });
  it("places, moves, annotates and undoes a scene change", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "3. Build a prototype" }));
    fireEvent.click(screen.getByRole("button", { name: "Before row 1, column 1: empty" }));
    fireEvent.change(screen.getByLabelText("Numbered callout"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("1. Problem"), { target: { value: "Running tap" } });
    fireEvent.click(screen.getByRole("button", { name: "Before row 1, column 2: empty" }));
    expect(screen.getByRole("button", { name: "Before row 1, column 2: Tap, callout 1" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Undo last scene change" }));
    const data = parseWaterLab(screen.getByTestId("artifact").textContent);
    expect(data.before[0]).toMatchObject({ x: 0, y: 0, note: 1 });
    expect(data.notes[0]).toBe("Running tap");
  });
  it("preserves earlier written drafts", () => {
    render(<Harness initial="Three written ideas and a revision." />);
    expect(screen.getByLabelText("Your written work").value).toBe("Three written ideas and a revision.");
    expect(parseWaterLab("Three written ideas and a revision.")).toBeNull();
  });
});
