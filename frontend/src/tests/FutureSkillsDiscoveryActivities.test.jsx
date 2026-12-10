import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import FutureSkillsDiscoveryActivities from "../pages/FutureSkillsDiscoveryActivities";
import { parseDiscovery, serializeDiscovery, newDiscovery } from "../pages/futureSkillsDiscoveryData";

function Harness({ quest, initial = "" }) {
  const [artifact, setArtifact] = useState(initial);
  return <><FutureSkillsDiscoveryActivities quest={quest} artifact={artifact} onChange={setArtifact} /><output data-testid="artifact">{artifact}</output></>;
}

describe("Discovery Observatory activities", () => {
  it("moves timetable events, reports constraints and restores the exact work", () => {
    const view = render(<Harness quest="P02" />);
    expect(within(screen.getByLabelText("Discovery activity workspace")).getByRole("status").textContent).toContain("Room clash");
    expect(screen.getByRole("button", { name: "Art workshop: 10:00–10:30 · break · unavailable" }).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Art workshop: 9:30–10:00" }));
    expect(screen.getByRole("button", { name: "Science display: 9:30–10:00 · swap with Art workshop" }).disabled).toBe(false);
    expect(within(screen.getByLabelText("Event timetable")).getByText("Art workshop · hall").closest("section").textContent).toContain("9:30–10:00");
    fireEvent.click(screen.getByRole("button", { name: "Story circle: 10:30–11:00" }));
    fireEvent.change(screen.getByLabelText(/Explain your changes/), { target: { value: "I separated the events and kept a break." } });
    expect(within(screen.getByLabelText("Discovery activity workspace")).getByRole("status").textContent).toContain("The break is clear");
    const artifact = screen.getByTestId("artifact").textContent;
    expect(parseDiscovery(artifact, "P02").slots).toEqual([0, 1, 3]);
    view.unmount();
    render(<Harness quest="P02" initial={artifact} />);
    expect(screen.getByTestId("artifact").textContent).toBe(artifact);
    expect(screen.getByRole("button", { name: "Art workshop: 9:30–10:00" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByLabelText(/Explain your changes/).value).toContain("kept a break");
    fireEvent.click(screen.getByRole("button", { name: "Science display: 9:30–10:00 · swap with Art workshop" }));
    expect(parseDiscovery(screen.getByTestId("artifact").textContent, "P02").slots).toEqual([1, 0, 3]);
    expect(within(screen.getByLabelText("Discovery activity workspace")).getByRole("status").textContent).toContain("No shared-hall clash");
  });

  it("recalculates shared weights and restores the recommendation", () => {
    const view = render(<Harness quest="P03" />);
    fireEvent.change(screen.getByLabelText(/Cost weight/), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText(/Which option would you recommend/), { target: { value: "Bicycle is inexpensive." } });
    const bicycle = screen.getByRole("heading", { name: "Bicycle" }).closest("article");
    expect(within(bicycle).getByText(/Weighted average: 4.57/)).toBeTruthy();
    const artifact = screen.getByTestId("artifact").textContent;
    view.unmount();
    render(<Harness quest="P03" initial={artifact} />);
    expect(screen.getByLabelText(/Cost weight/).value).toBe("5");
    expect(screen.getByLabelText(/Which option would you recommend/).value).toBe("Bicycle is inexpensive.");
  });

  it("edits chart data and restores findings and labels", () => {
    const view = render(<Harness quest="P04" />);
    fireEvent.change(screen.getByLabelText("Chart title"), { target: { value: "Practice survey" } });
    fireEvent.change(screen.getByLabelText("Reading count"), { target: { value: "7" } });
    fireEvent.click(screen.getByRole("button", { name: "Increase Reading count" }));
    expect(within(screen.getByLabelText("Survey bar chart")).getByText("8")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("First finding"), { target: { value: "Reading has eight responses." } });
    const artifact = screen.getByTestId("artifact").textContent;
    expect(parseDiscovery(artifact, "P04").counts[0]).toBe(8);
    view.unmount();
    render(<Harness quest="P04" initial={artifact} />);
    expect(screen.getByLabelText("Chart title").value).toBe("Practice survey");
    expect(screen.getByLabelText("Reading count").value).toBe("8");
    expect(screen.getByLabelText("First finding").value).toBe("Reading has eight responses.");
  });

  it("enforces count bounds and preserves typed numeric input", () => {
    render(<Harness quest="P04" />);
    const input = screen.getByLabelText("Reading count");
    fireEvent.change(input, { target: { value: "0" } });
    expect(screen.getByRole("button", { name: "Decrease Reading count" }).disabled).toBe(true);
    fireEvent.change(input, { target: { value: "100" } });
    expect(screen.getByRole("button", { name: "Increase Reading count" }).disabled).toBe(true);
    expect(parseDiscovery(screen.getByTestId("artifact").textContent, "P04").counts[0]).toBe(100);
  });

  it("preserves legacy text and rejects malformed structured artifacts", () => {
    render(<Harness quest="P02" initial="Earlier written schedule" />);
    expect(screen.getByLabelText("Your written work").value).toBe("Earlier written schedule");
    expect(parseDiscovery(serializeDiscovery({ ...newDiscovery("P02"), slots: [0, 9, 1] }), "P02")).toBeNull();
  });
});
