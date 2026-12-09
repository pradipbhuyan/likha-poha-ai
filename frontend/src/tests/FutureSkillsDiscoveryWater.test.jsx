import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import FutureSkillsDiscoveryWater from "../pages/FutureSkillsDiscoveryWater";
import { parseDiscovery } from "../pages/futureSkillsDiscoveryData";

function Harness({ initial = "" }) {
  const [artifact, setArtifact] = useState(initial);
  return <><FutureSkillsDiscoveryWater artifact={artifact} onChange={setArtifact} /><output data-testid="artifact">{artifact}</output></>;
}

describe("Water Leak Detective", () => {
  it("classifies evidence, saves reasoning and restores the exact artifact", () => {
    const view = render(<Harness />);
    const clue = screen.getByRole("group", { name: /reading rises from 104/ });
    fireEvent.click(within(clue).getByRole("radio", { name: "Observation" }));
    fireEvent.change(screen.getByLabelText(/What might explain the change/), { target: { value: "A leak may explain the rise; compare Thursday with Wednesday." } });
    fireEvent.change(screen.getByLabelText(/What fair check/), { target: { value: "Check the meter and inspect the taps before deciding." } });
    const artifact = screen.getByTestId("artifact").textContent;
    expect(parseDiscovery(artifact, "P01").classifications.rise).toBe("observation");
    view.unmount();
    render(<Harness initial={artifact} />);
    expect(screen.getByTestId("artifact").textContent).toBe(artifact);
    expect(screen.getByLabelText(/What fair check/).value).toBe("Check the meter and inspect the taps before deciding.");
    expect(within(screen.getByLabelText("Water investigation")).getByText(/A leak may explain/)).toBeTruthy();
  });

  it("preserves an earlier written draft without converting it", () => {
    render(<Harness initial="Earlier investigation notes" />);
    expect(screen.getByLabelText("Your written work").value).toBe("Earlier investigation notes");
  });
});
