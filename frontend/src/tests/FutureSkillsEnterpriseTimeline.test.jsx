import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import FutureSkillsEnterpriseTimeline, { EnterpriseTimelineReview } from "../pages/FutureSkillsEnterpriseTimeline";
import { parseEnterprise } from "../pages/futureSkillsEnterpriseData";

function Harness({ initial = "" }) {
  const [artifact, setArtifact] = useState(initial);
  const value = parseEnterprise(artifact, "E01");
  return <>
    <FutureSkillsEnterpriseTimeline artifact={artifact} onChange={setArtifact} />
    <output data-testid="artifact">{artifact}</output>
    {value && <EnterpriseTimelineReview value={value} />}
  </>;
}

describe("Enterprise reading-circle timeline", () => {
  it("edits and reorders tasks, supports undo, and reviews the actual sequence", () => {
    render(<Harness />);
    for (const [name, role] of [["Choose books", "Volunteers"], ["Invite readers", "Facilitator"]]) {
      fireEvent.click(screen.getByRole("button", { name: "Add task" }));
      fireEvent.change(screen.getByLabelText("Task", { exact: true }), { target: { value: name } });
      fireEvent.change(screen.getByLabelText("Role or responsibility"), { target: { value: role } });
    }
    fireEvent.click(screen.getByRole("button", { name: "Move Invite readers earlier" }));
    let value = parseEnterprise(screen.getByTestId("artifact").textContent, "E01");
    expect(value.rows.map((row) => row.name)).toEqual(["Invite readers", "Choose books"]);
    expect(within(screen.getByLabelText("Reading circle plan")).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      expect.stringContaining("Invite readers"), expect.stringContaining("Choose books"),
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    value = parseEnterprise(screen.getByTestId("artifact").textContent, "E01");
    expect(value.rows.map((row) => row.name)).toEqual(["Choose books", "Invite readers"]);
    expect(value.rows[1].detail).toBe("Facilitator");
  });

  it("does not overwrite an older written draft", () => {
    render(<Harness initial="Existing written plan" />);
    expect(screen.getByLabelText("Your written work").value).toBe("Existing written plan");
    fireEvent.change(screen.getByLabelText("Your written work"), { target: { value: "Revised written plan" } });
    expect(screen.getByTestId("artifact").textContent).toBe("Revised written plan");
  });

  it("rejects malformed or wrong-quest artifacts", () => {
    expect(parseEnterprise("ENTERPRISE VILLAGE v1\n{}", "E01")).toBeNull();
    expect(parseEnterprise("ENTERPRISE VILLAGE v1\nnot-json", "E01")).toBeNull();
  });
});
