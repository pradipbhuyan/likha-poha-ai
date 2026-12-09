import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import FutureSkillsEnterpriseCommunity from "../pages/FutureSkillsEnterpriseCommunity";
import { parseEnterprise } from "../pages/futureSkillsEnterpriseData";

function Harness({ initial = "" }) {
  const [artifact, setArtifact] = useState(initial);
  return <><FutureSkillsEnterpriseCommunity artifact={artifact} onChange={setArtifact} /><output data-testid="artifact">{artifact}</output></>;
}

describe("Community service plan", () => {
  it("links a need and user questions to an editable sequence and undo", () => {
    render(<Harness />);
    fireEvent.change(screen.getByLabelText("Community problem or need"), { target: { value: "Few shared books are available." } });
    fireEvent.change(screen.getByLabelText("Questions you could ask users without private data"), { target: { value: "Where would a shared shelf be accessible?" } });
    fireEvent.change(screen.getByLabelText("Low-cost service idea"), { target: { value: "A supervised book-sharing shelf." } });
    for (const name of ["Ask permission", "Collect donated books"]) {
      fireEvent.click(screen.getByRole("button", { name: "Add project step" }));
      fireEvent.change(screen.getByLabelText("Project step"), { target: { value: name } });
    }
    fireEvent.click(screen.getByRole("button", { name: "Move Collect donated books earlier" }));
    let value = parseEnterprise(screen.getByTestId("artifact").textContent, "E04");
    expect(value.rows.map((row) => row.name)).toEqual(["Collect donated books", "Ask permission"]);
    expect(within(screen.getByLabelText("Community service plan")).getByText("A supervised book-sharing shelf.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    value = parseEnterprise(screen.getByTestId("artifact").textContent, "E04");
    expect(value.rows.map((row) => row.name)).toEqual(["Ask permission", "Collect donated books"]);
    expect(value.questions).toContain("accessible");
  });

  it("restores a long responsibility in the wrapping editor without changing step identity", () => {
    const detail = "Ask a teacher for an accessible location and use a donated box for the shared shelf.";
    const view = render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Add project step" }));
    fireEvent.change(screen.getByLabelText("Project step"), { target: { value: "Ask permission" } });
    const editor = screen.getByLabelText("Resources or responsibility");
    expect(editor.tagName).toBe("TEXTAREA");
    expect(editor.rows).toBe(4);
    fireEvent.change(editor, { target: { value: detail } });
    const artifact = screen.getByTestId("artifact").textContent;
    const row = parseEnterprise(artifact, "E04").rows[0];
    expect(row.detail).toBe(detail);
    expect(within(screen.getByLabelText("Community service plan")).getByText(detail, { exact: false })).toBeTruthy();
    view.unmount();
    render(<Harness initial={artifact} />);
    fireEvent.click(screen.getByRole("button", { name: "1. Ask permission" }));
    expect(screen.getByLabelText("Resources or responsibility").value).toBe(detail);
    expect(parseEnterprise(screen.getByTestId("artifact").textContent, "E04").rows[0].id).toBe(row.id);
  });

  it("preserves older written work", () => {
    render(<Harness initial="Earlier community plan" />);
    expect(screen.getByLabelText("Your written work").value).toBe("Earlier community plan");
  });
});
