import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import FutureSkillsEnterpriseBudget from "../pages/FutureSkillsEnterpriseBudget";
import { parseEnterprise } from "../pages/futureSkillsEnterpriseData";

function Harness({ initial = "" }) {
  const [artifact, setArtifact] = useState(initial);
  return <><FutureSkillsEnterpriseBudget artifact={artifact} onChange={setArtifact} /><output data-testid="artifact">{artifact}</output></>;
}

describe("Mini business budget", () => {
  it("updates allocations and reports remaining or over-budget amounts", () => {
    render(<Harness />);
    const initialReview = within(screen.getByLabelText("Mini business budget plan"));
    expect(initialReview.getByText("Total expenses:").parentElement.textContent).toContain("Enter valid amounts");
    expect(initialReview.queryByLabelText("Budget used")).toBeNull();
    for (const [name, amount] of [["Paper", "300"], ["Display", "125.50"]]) {
      fireEvent.click(screen.getByRole("button", { name: "Add expense" }));
      fireEvent.change(screen.getByLabelText("Expense", { exact: true }), { target: { value: name } });
      fireEvent.change(screen.getByLabelText("Estimated cost in rupees"), { target: { value: amount } });
    }
    const review = within(screen.getByLabelText("Mini business budget plan"));
    expect(review.getByText("Total expenses:").parentElement.textContent).toContain("Rs 425.50");
    expect(review.getByText("Remaining:").parentElement.textContent).toContain("Rs 74.50");
    fireEvent.change(screen.getByLabelText("Estimated cost in rupees"), { target: { value: "250" } });
    expect(review.getByText("Over budget:").parentElement.textContent).toContain("Rs 50.00");
    fireEvent.change(screen.getByLabelText("Estimated cost in rupees"), { target: { value: "" } });
    expect(review.getByText("Total expenses:").parentElement.textContent).toContain("Enter valid amounts");
    expect(parseEnterprise(screen.getByTestId("artifact").textContent, "E03").rows.map((row) => row.name)).toEqual(["Paper", "Display"]);
  });

  it("preserves legacy text", () => {
    render(<Harness initial="Earlier stall plan" />);
    expect(screen.getByLabelText("Your written work").value).toBe("Earlier stall plan");
  });
});
