import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import FutureSkillsSchoolBag, { parseSchoolBag, serializeSchoolBag } from "../pages/FutureSkillsSchoolBag";

const challenge = {
  scenario: "Students need a comfortable bag for books, water and lunch.",
  success_criteria: ["Present distinct alternatives", "Think about comfort and usefulness", "Revise after feedback"],
};

function Harness({ initial = "", onArtifact = () => {} }) {
  const [artifact, setArtifact] = useState(initial);
  return <FutureSkillsSchoolBag challenge={challenge} artifact={artifact} onChange={(value) => { setArtifact(value); onArtifact(value); }} />;
}

function next() {
  fireEvent.click(screen.getByRole("button", { name: "Next stage" }));
}

test("concepts, annotations and revision survive stage navigation and reopening", () => {
  let saved = "";
  const view = render(<Harness onArtifact={(value) => { saved = value; }} />);
  fireEvent.change(screen.getByLabelText("Who needs the bag?"), { target: { value: "Students" } });
  fireEvent.change(screen.getByLabelText("What constraints matter?"), { target: { value: "Light weight" } });
  next();
  for (const n of [1, 2, 3]) {
    fireEvent.change(screen.getByLabelText(`Concept ${n} name`), { target: { value: `Idea ${n}` } });
    fireEvent.change(screen.getByLabelText(`Concept ${n} description`), { target: { value: `Description ${n}` } });
    fireEvent.change(screen.getByLabelText(`Concept ${n} benefit`), { target: { value: `Benefit ${n}` } });
    fireEvent.change(screen.getByLabelText(`Concept ${n} features`), { target: { value: `Feature ${n}` } });
  }
  next();
  fireEvent.change(screen.getByLabelText("Chosen concept"), { target: { value: "1" } });
  fireEvent.click(screen.getByRole("button", { name: "Add labelled feature" }));
  fireEvent.change(screen.getByLabelText("Feature 1 label"), { target: { value: "Bottle pocket" } });
  fireEvent.change(screen.getByLabelText("Feature 1 location"), { target: { value: "right" } });
  fireEvent.change(screen.getByLabelText("How feature 1 helps"), { target: { value: "Keeps water reachable" } });
  expect(screen.getByRole("button", { name: "Right side: 1 labelled feature" })).toBeInTheDocument();
  expect(screen.getByText("Bottle pocket").closest("li")).toHaveTextContent("Right side");
  fireEvent.click(screen.getByRole("button", { name: "Add labelled feature" }));
  fireEvent.click(screen.getByRole("button", { name: "Remove feature 2" }));
  expect(screen.getByRole("button", { name: "Right side: 1 labelled feature" })).toBeInTheDocument();
  next();
  fireEvent.change(screen.getByLabelText("What did you revise and why?"), { target: { value: "Made the pocket wider" } });
  expect(document.querySelector(".fs-bag-review")).toHaveTextContent("Made the pocket wider");
  expect(within(screen.getByText("Your three concepts").parentElement).getByText("Idea 3")).toBeInTheDocument();
  expect(parseSchoolBag(saved).concepts.map((c) => c.name)).toEqual(["Idea 1", "Idea 2", "Idea 3"]);
  view.unmount();
  render(<Harness initial={saved} />);
  expect(screen.getByLabelText("Who needs the bag?")).toHaveValue("Students");
  next();
  expect(screen.getByLabelText("Concept 2 name")).toHaveValue("Idea 2");
  next();
  expect(screen.getByLabelText("Chosen concept")).toHaveValue("1");
  expect(screen.getByLabelText("Feature 1 label")).toHaveValue("Bottle pocket");
  expect(screen.getByLabelText("Feature 1 location")).toHaveValue("right");
  expect(screen.getByLabelText("How feature 1 helps")).toHaveValue("Keeps water reachable");
  next();
  expect(screen.getByLabelText("What did you revise and why?")).toHaveValue("Made the pocket wider");
});

test("previews update independently and diagram zones update the selected feature", () => {
  render(<Harness />);
  next();
  const first = screen.getByRole("region", { name: "Concept 1 preview" });
  const second = screen.getByRole("region", { name: "Concept 2 preview" });
  fireEvent.change(screen.getByLabelText("Concept 1 features"), { target: { value: "Water pocket" } });
  expect(first).toHaveTextContent("Water pocket");
  expect(second).not.toHaveTextContent("Water pocket");
  expect(first.querySelectorAll("path")).toHaveLength(3);
  expect(second.querySelectorAll("path")).toHaveLength(2);
  next();
  fireEvent.click(screen.getByRole("button", { name: "Add labelled feature" }));
  expect(document.querySelectorAll(".fs-bag-marker")).toHaveLength(0);
  expect(screen.getByText(/not yet shown on the diagram/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Choose location on bag" }));
  fireEvent.click(screen.getByRole("button", { name: "Place feature 1 on Right side" }));
  expect(screen.getByLabelText("Feature 1 location")).toHaveValue("right");
  fireEvent.change(screen.getByLabelText("Feature 1 label"), { target: { value: "Pocket" } });
  fireEvent.click(screen.getByRole("button", { name: "Show zone counts" }));
  expect(screen.getByRole("button", { name: "Right side: 1 labelled feature" })).toBeInTheDocument();
  next();
  expect(document.querySelector(".fs-bag-review")).toHaveTextContent("Pocket");
  expect(screen.getByText(/Some project details are not yet added/)).toBeInTheDocument();
});

test("eight numbered markers and list selections map to saved features including shared locations", () => {
  const annotations = Array.from({ length: 8 }, (_, i) => ({ label: `Feature ${i + 1}`, place: i % 2 ? "front" : "right", help: `Help ${i + 1}` }));
  const concept = { name: "Explorer", description: "A light bag", benefit: "Comfort", features: "Padded straps and bottle pocket" };
  let saved = serializeSchoolBag({ who: "", problems: "", constraints: "", concepts: [concept, { ...concept, name: "Second" }, { ...concept, name: "Third" }], selected: "0", annotations, sketch: "", revision: "" });
  render(<Harness initial={saved} onArtifact={(value) => { saved = value; }} />);
  next();
  expect(screen.getByRole("region", { name: "Concept 1 preview" })).toHaveTextContent("Padded straps and bottle pocket");
  next();
  const front = screen.getByRole("button", { name: "Front: 4 labelled features" });
  const right = screen.getByRole("button", { name: "Right side: 4 labelled features" });
  fireEvent.click(front);
  for (let i = 0; i < 8; i++) {
    const item = screen.getByRole("button", { name: new RegExp(`Feature ${i + 1} —`) });
    expect(item).toHaveAttribute("aria-pressed", i === 1 ? "true" : "false");
    expect(item.closest("li").classList.contains("fs-bag-group-member")).toBe(Boolean(i % 2));
  }
  fireEvent.click(screen.getByRole("button", { name: /Feature 3 —/ }));
  expect(right).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: /Feature 3 —/ })).toHaveAttribute("aria-pressed", "true");
  expect(parseSchoolBag(saved).annotations).toEqual(annotations);
  next();
  expect(document.querySelector(".fs-bag-review")).toHaveTextContent("Padded straps and bottle pocket");
});

test("marker follows location changes and shared locations have distinct slots", () => {
  render(<Harness />);
  next();
  next();
  for (let i = 1; i <= 8; i++) {
    fireEvent.click(screen.getByRole("button", { name: "Add labelled feature" }));
    fireEvent.change(screen.getByLabelText(`Feature ${i} label`), { target: { value: `Item ${i}` } });
    fireEvent.change(screen.getByLabelText(`Feature ${i} location`), { target: { value: "front" } });
  }
  expect(screen.getByRole("button", { name: "Front: 8 labelled features" })).toHaveTextContent("8");
  fireEvent.click(screen.getByRole("button", { name: "Front: 8 labelled features" }));
  for (let i = 1; i <= 8; i++) {
    const item = screen.getByRole("button", { name: new RegExp(`Item ${i} —`) });
    expect(item).toHaveAttribute("aria-pressed", i === 1 ? "true" : "false");
    expect(item.closest("li")).toHaveClass("fs-bag-group-member");
  }
  fireEvent.change(screen.getByLabelText("Feature 1 location"), { target: { value: "left" } });
  expect(screen.getByRole("button", { name: "Front: 7 labelled features" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Left side: 1 labelled feature" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /Item 8 —/ }));
  fireEvent.click(screen.getByRole("button", { name: "Remove feature 8" }));
  expect(screen.getByRole("button", { name: "Front: 6 labelled features" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /Item 2 —/ }));
  fireEvent.change(screen.getByLabelText("Feature 2 label"), { target: { value: "   " } });
  expect(screen.getByRole("button", { name: "Front: 5 labelled features" })).toBeInTheDocument();
});

test.each([
  ["all left", ["left", "left", "left", "left", "left", "left", "left", "left"], { "Left side": 8 }],
  ["split", ["front", "front", "front", "front", "left", "left", "left", "left"], { Front: 4, "Left side": 4 }],
  ["distributed", ["top", "front", "left", "right", "bottom", "strap", "front", "right"], { "Top / handle": 1, Front: 2, "Left side": 1, "Right side": 2, Bottom: 1, Strap: 1 }],
])("group counts and matching entries: %s", (_name, locations, expected) => {
  const concept = { name: "", description: "", benefit: "", features: "" };
  const annotations = locations.map((place, i) => ({ label: `Item ${i + 1}`, place, help: "" }));
  const artifact = serializeSchoolBag({ who: "", problems: "", constraints: "", concepts: [concept, concept, concept], selected: "", annotations, sketch: "", revision: "" });
  render(<Harness initial={artifact} />);
  next();
  next();
  const zoneIds = { "Top / handle": "top", Front: "front", "Left side": "left", "Right side": "right", Bottom: "bottom", Strap: "strap" };
  for (const [name, count] of Object.entries(expected)) {
    const marker = screen.getByRole("button", { name: `${name}: ${count} labelled ${count === 1 ? "feature" : "features"}` });
    expect(marker).toHaveTextContent(String(count));
    fireEvent.click(marker);
    for (let i = 0; i < annotations.length; i++) {
      const item = screen.getByRole("button", { name: new RegExp(`Item ${i + 1} —`) });
      expect(item.closest("li").classList.contains("fs-bag-group-member")).toBe(annotations[i].place === zoneIds[name]);
      expect(item).toHaveAttribute("aria-pressed", i === annotations.findIndex((a) => a.place === zoneIds[name]) ? "true" : "false");
    }
  }
});

test("only one feature editor is shown and unsaved edits survive switching across eight features", () => {
  const concept = { name: "", description: "", benefit: "", features: "" };
  const annotations = Array.from({ length: 8 }, (_, i) => ({ label: `Item ${i + 1}`, place: i % 2 ? "left" : "front", help: `Help ${i + 1}` }));
  let saved = serializeSchoolBag({ who: "", problems: "", constraints: "", concepts: [concept, concept, concept], selected: "", annotations, sketch: "", revision: "" });
  render(<Harness initial={saved} onArtifact={(value) => { saved = value; }} />);
  next();
  next();
  for (let i = 1; i <= 8; i++) {
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`Item ${i} —`) }));
    expect(screen.getByLabelText(`Feature ${i} label`)).toHaveValue(`Item ${i}`);
    expect(document.querySelectorAll(".fs-bag-selected-editor")).toHaveLength(1);
    expect(document.querySelectorAll('.fs-bag-workspace button[aria-pressed="true"]')).toHaveLength(1);
  }
  fireEvent.click(screen.getByRole("button", { name: /Item 3 —/ }));
  fireEvent.change(screen.getByLabelText("How feature 3 helps"), { target: { value: "Unsaved improvement" } });
  fireEvent.click(screen.getByRole("button", { name: /Item 7 —/ }));
  fireEvent.click(screen.getByRole("button", { name: /Item 3 —/ }));
  expect(screen.getByLabelText("How feature 3 helps")).toHaveValue("Unsaved improvement");
  expect(parseSchoolBag(saved).annotations).toHaveLength(8);
  expect(parseSchoolBag(saved).annotations[2].help).toBe("Unsaved improvement");
});

test("legacy written draft is preserved without conversion", () => {
  const onChange = vi.fn();
  render(<FutureSkillsSchoolBag challenge={challenge} artifact="Older written sketch" onChange={onChange} />);
  expect(screen.getByLabelText("Your written work")).toHaveValue("Older written sketch");
  expect(onChange).not.toHaveBeenCalled();
  expect(parseSchoolBag("Older written sketch")).toBeNull();
});
