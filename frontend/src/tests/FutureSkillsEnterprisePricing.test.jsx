import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import FutureSkillsEnterprisePricing from "../pages/FutureSkillsEnterprisePricing";
import { parseEnterprise, paise } from "../pages/futureSkillsEnterpriseData";

function Harness({ initial = "" }) {
  const [artifact, setArtifact] = useState(initial);
  return <><FutureSkillsEnterprisePricing artifact={artifact} onChange={setArtifact} /><output data-testid="artifact">{artifact}</output></>;
}

describe("Bookmark pricing", () => {
  it("calculates batch costs, revenue and profit from entered assumptions", () => {
    render(<Harness />);
    for (const [name, amount] of [["Paper", "40.50"], ["Ribbon", "19.50"]]) {
      fireEvent.click(screen.getByRole("button", { name: "Add batch cost" }));
      fireEvent.change(screen.getByLabelText("Cost item"), { target: { value: name } });
      fireEvent.change(screen.getByLabelText("Batch cost in rupees"), { target: { value: amount } });
    }
    fireEvent.change(screen.getByLabelText("Proposed price per bookmark in rupees"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("Assumed number of bookmarks sold"), { target: { value: "12" } });
    const review = within(screen.getByLabelText("Bookmark pricing model"));
    expect(review.getByText("Batch cost:").parentElement.textContent).toContain("Rs 60.00");
    expect(review.getByText("Projected revenue:").parentElement.textContent).toContain("Rs 120.00");
    expect(review.getByText("Projected profit or loss:").parentElement.textContent).toContain("Rs 60.00");
    expect(parseEnterprise(screen.getByTestId("artifact").textContent, "E02").rows.map((row) => row.name)).toEqual(["Paper", "Ribbon"]);
    fireEvent.change(screen.getByLabelText("Assumed number of bookmarks sold"), { target: { value: "3" } });
    expect(review.getByText("Projected profit or loss:").parentElement.textContent).toContain("Loss Rs 30.00");
    fireEvent.change(screen.getByLabelText("Assumed number of bookmarks sold"), { target: { value: "" } });
    expect(review.getByText("Projected revenue:").parentElement.textContent).toContain("Enter a price");
  });

  it("preserves a long cost description in the wrapping editor and review after restoration", () => {
    const detail = "Paper and decorations for twelve fictional bookmarks, including a reusable display.";
    const view = render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Add batch cost" }));
    fireEvent.change(screen.getByLabelText("Cost item"), { target: { value: "Card paper" } });
    const editor = screen.getByLabelText("What does this cover?");
    expect(editor.tagName).toBe("TEXTAREA");
    expect(editor.rows).toBe(4);
    fireEvent.change(editor, { target: { value: detail } });
    const artifact = screen.getByTestId("artifact").textContent;
    const row = parseEnterprise(artifact, "E02").rows[0];
    expect(row.detail).toBe(detail);
    expect(within(screen.getByLabelText("Bookmark pricing model")).getByText(detail)).toBeTruthy();
    view.unmount();
    render(<Harness initial={artifact} />);
    fireEvent.click(screen.getByRole("button", { name: /Card paper ·/ }));
    expect(screen.getByLabelText("What does this cover?").value).toBe(detail);
    expect(parseEnterprise(screen.getByTestId("artifact").textContent, "E02").rows[0].id).toBe(row.id);
  });

  it("keeps old written drafts editable", () => {
    render(<Harness initial="A previously written cost explanation" />);
    expect(screen.getByLabelText("Your written work").value).toBe("A previously written cost explanation");
  });

  it("parses non-negative rupees in paise without accepting incomplete values", () => {
    expect(paise("0")).toBe(0);
    expect(paise("12.3")).toBe(1230);
    for (const input of ["", "-2", "2.", "1.234", "1e3"]) expect(paise(input)).toBeNull();
  });
});
