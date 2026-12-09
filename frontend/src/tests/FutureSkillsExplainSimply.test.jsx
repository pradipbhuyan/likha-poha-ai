import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import FutureSkillsExplainSimply from "../pages/FutureSkillsExplainSimply";
import { parseCommunication } from "../pages/futureSkillsCommunicationData";

function Harness({ initial = "" }) {
  const [artifact, setArtifact] = useState(initial);
  return <><FutureSkillsExplainSimply artifact={artifact} onChange={setArtifact} /><output data-testid="artifact">{artifact}</output></>;
}

describe("Explain It Simply", () => {
  it("edits separate cards, reorders, and undoes order without losing text", () => {
    render(<Harness />);
    fireEvent.change(screen.getByLabelText("Your words"), { target: { value: "Fractions describe equal parts." } });
    fireEvent.click(within(screen.getByLabelText("Explanation steps")).getByRole("button", { name: /Everyday analogy/ }));
    fireEvent.change(screen.getByLabelText("Your words"), { target: { value: "A pizza cut into equal slices." } });
    fireEvent.click(screen.getByRole("button", { name: "Move step earlier" }));
    let data = parseCommunication(screen.getByTestId("artifact").textContent, "M01");
    expect(data.cards.map((card) => card.id)).toEqual(["concept", "analogy", "explanation", "check"]);
    fireEvent.change(screen.getByLabelText("Your words"), { target: { value: "A pizza cut into four equal slices." } });
    fireEvent.click(screen.getByRole("button", { name: "Undo order change" }));
    data = parseCommunication(screen.getByTestId("artifact").textContent, "M01");
    expect(data.cards.map((card) => card.id)).toEqual(["concept", "explanation", "analogy", "check"]);
    expect(data.cards.find((card) => card.id === "analogy").text).toBe("A pizza cut into four equal slices.");
    expect(data.cards.find((card) => card.id === "concept").text).toBe("Fractions describe equal parts.");
  });

  it("preserves an older written draft", () => {
    render(<Harness initial="An earlier explanation." />);
    expect(screen.getByLabelText("Your written work").value).toBe("An earlier explanation.");
  });
});
