import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import FutureSkillsClassroom from "../pages/FutureSkillsClassroom";
import { findClassroomRoute, parseClassroom } from "../pages/futureSkillsClassroomData";

const challenge = { success_criteria: ["Consider different users", "Make the layout practical", "Explain accessibility trade-offs"] };
function Harness({ initial = "", capture = () => {} }) {
  const [artifact, setArtifact] = useState(initial);
  return <FutureSkillsClassroom artifact={artifact} challenge={challenge} onChange={(text) => { setArtifact(text); capture(text); }} />;
}
const click = (name) => fireEvent.click(screen.getByRole("button", { name }));
const change = (name, value) => fireEvent.change(screen.getByLabelText(name), { target: { value } });

test("place, select, move, reject overlap, rotate, undo and remove", () => {
  let saved = "";
  render(<Harness capture={(text) => { saved = text; }} />);
  click("Next stage");
  change("Furniture library", "door");
  click("Row 1, column 1: empty");
  change("Item label", "Entrance");
  change("Furniture library", "desk");
  click("Row 1, column 2: empty");
  change("Target column", "0");
  fireEvent.keyDown(screen.getByLabelText("Target column"), { key: "Enter" });
  expect(screen.getByText("That cell is occupied. Choose an empty cell.")).toBeInTheDocument();
  expect(parseClassroom(saved).objects).toHaveLength(2);
  click("Row 2, column 2: empty");
  click("Rotate 90°");
  expect(parseClassroom(saved).objects[1]).toMatchObject({ x: 1, y: 1, rotation: 90 });
  click("Undo last plan action");
  expect(parseClassroom(saved).objects[1]).toMatchObject({ x: 1, y: 1, rotation: 0 });
  click("Row 2, column 2: Student desk");
  click("Remove selected item");
  expect(parseClassroom(saved).objects).toHaveLength(1);
});

test("annotations and route survive serialization and review", () => {
  let saved = "";
  const view = render(<Harness capture={(text) => { saved = text; }} />);
  change("Classroom scenario or title", "Flexible classroom");
  fireEvent.click(screen.getByLabelText("Clear movement routes"));
  click("Next stage");
  change("Furniture library", "door"); click("Row 1, column 1: empty");
  change("Furniture library", "reading"); click("Row 1, column 3: empty");
  click("Next stage");
  click("Row 1, column 3: Reading corner");
  click("Add annotation at selected cell");
  change("Annotation label", "Quiet reading area");
  change("Who does it help and why?", "Helps learners who prefer fewer distractions.");
  fireEvent.change(screen.getByLabelText("Entrance"), { target: { value: "item-1" } });
  fireEvent.change(screen.getByLabelText("Destination"), { target: { value: "item-2" } });
  click("Check conceptual route");
  expect(screen.getByText("Route found through the conceptual grid.")).toBeInTheDocument();
  click("Next stage");
  change("Design rationale", "A clear route and flexible areas support different preferences.");
  expect(document.querySelector(".fs-class-review")).toHaveTextContent("Quiet reading area");
  expect(parseClassroom(saved).route.path).toEqual(["0,0", "1,0", "2,0"]);
  view.unmount();
  render(<Harness initial={saved} />);
  expect(screen.getByLabelText("Classroom scenario or title")).toHaveValue("Flexible classroom");
  click("Next stage");
  expect(screen.getByRole("button", { name: /Row 1, column 3: Reading corner/ })).toBeInTheDocument();
});

test("grouped and empty-cell annotations remain exact through edits and remount", () => {
  const initial = "CLASSROOM DESIGN v1\n" + JSON.stringify({
    scenario: "Synthetic classroom", priorities: [], customPriority: "", width: 6, height: 4, nextId: 7,
    objects: [{ id: "item-1", type: "desk", label: "Desk", x: 1, y: 1, rotation: 0 }],
    annotations: [
      { id: "note-2", x: 1, y: 1, label: "Desk note", help: "Desk explanation" },
      { id: "note-3", x: 2, y: 1, label: "Group one", help: "First explanation" },
      { id: "note-4", x: 2, y: 1, label: "Group two", help: "Second explanation" },
      { id: "note-5", x: 2, y: 1, label: "Group three", help: "Third explanation" },
      { id: "note-6", x: 3, y: 1, label: "Empty cell note", help: "Empty location explanation" },
    ],
    route: null, rationale: "", improvement: "",
  });
  let saved = initial;
  const view = render(<Harness initial={initial} capture={(text) => { saved = text; }} />);
  click("Next stage");
  click("Next stage");
  const group = screen.getByRole("button", { name: "Row 2, column 3: empty, 3 annotations" });
  expect(group.querySelector(".fs-class-note-count")).toHaveTextContent("3×");
  click("2. Group one — row 2, column 3");
  expect(screen.getByLabelText("Who does it help and why?")).toHaveValue("First explanation");
  click("3. Group two — row 2, column 3");
  change("Who does it help and why?", "Edited second explanation");
  click("4. Group three — row 2, column 3");
  click("Remove annotation");
  expect(screen.getByRole("button", { name: "Row 2, column 3: empty, 2 annotations" }).querySelector(".fs-class-note-count")).toHaveTextContent("2×");
  expect(parseClassroom(saved).annotations.map((a) => a.help)).toEqual([
    "Desk explanation", "First explanation", "Edited second explanation", "Empty location explanation",
  ]);
  click("Previous stage");
  click("Row 2, column 2: Desk, 1 annotations");
  click("Row 3, column 2: empty");
  const snapshot = saved;
  expect(parseClassroom(snapshot).annotations[0]).toMatchObject({ x: 1, y: 1, label: "Desk note" });
  view.unmount();
  render(<Harness initial={snapshot} />);
  click("Next stage");
  click("Next stage");
  expect(screen.getByRole("button", { name: "Row 2, column 2: empty, 1 annotations" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Row 2, column 3: empty, 2 annotations" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Row 2, column 4: empty, 1 annotations" })).toBeInTheDocument();
  expect(parseClassroom(snapshot).objects[0]).toMatchObject({ x: 1, y: 2 });
  expect(parseClassroom(snapshot).annotations).toEqual(parseClassroom(saved).annotations);
});

test("explicit attachment moves with furniture while legacy cell notes stay and undo restores both", () => {
  const initial = "CLASSROOM DESIGN v1\n" + JSON.stringify({
    scenario: "", priorities: [], customPriority: "", width: 6, height: 4, nextId: 5,
    objects: [
      { id: "item-1", type: "door", label: "Door", x: 0, y: 0, rotation: 0 },
      { id: "item-2", type: "desk", label: "Desk", x: 1, y: 0, rotation: 0 },
    ],
    annotations: [
      { id: "note-3", x: 1, y: 0, label: "Legacy", help: "Cell note" },
      { id: "note-4", x: 1, y: 0, label: "Attached", help: "Desk note" },
    ], route: null, rationale: "", improvement: "",
  });
  let saved = initial;
  render(<Harness initial={initial} capture={(text) => { saved = text; }} />);
  click("3. Check & annotate");
  click("2. Attached — row 1, column 2");
  change("Attach annotation", "item-2");
  change("Entrance", "item-1");
  change("Destination", "item-2");
  click("Check conceptual route");
  expect(parseClassroom(saved).route).not.toBeNull();
  click("2. Design your classroom");
  click("Row 1, column 2: Desk, 2 annotations");
  click("Row 2, column 2: empty");
  const moved = parseClassroom(saved);
  expect(moved.objects[1]).toMatchObject({ id: "item-2", x: 1, y: 1 });
  expect(moved.annotations[0]).toMatchObject({ x: 1, y: 0, label: "Legacy", help: "Cell note" });
  expect(moved.annotations[1]).toMatchObject({ x: 1, y: 1, itemId: "item-2", help: "Desk note" });
  expect(moved.route).toBeNull();
  expect(screen.getByRole("button", { name: "Row 1, column 2: empty, 1 annotations" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Row 2, column 2: Desk, 1 annotations" })).toBeInTheDocument();
  click("Undo last plan action");
  expect(parseClassroom(saved).annotations[1]).toMatchObject({ x: 1, y: 0, itemId: "item-2" });
  expect(parseClassroom(saved).route).not.toBeNull();
});

test("route check rejects blocked paths and invalid endpoints", () => {
  const objects = [
    { id: "door", type: "door", x: 0, y: 0 },
    { id: "end", type: "reading", x: 2, y: 0 },
    { id: "a", type: "desk", x: 1, y: 0 },
    { id: "b", type: "desk", x: 0, y: 1 },
  ];
  expect(findClassroomRoute({ width: 3, height: 2, objects }, "door", "end")).toEqual([]);
  expect(findClassroomRoute({ width: 3, height: 2, objects }, "missing", "end")).toBeNull();
  expect(findClassroomRoute({ width: 3, height: 2, objects: objects.slice(0, 2) }, "door", "end")).toEqual(["0,0", "1,0", "2,0"]);
});

test("older written work remains editable without conversion", () => {
  const onChange = vi.fn();
  render(<FutureSkillsClassroom artifact="Earlier classroom notes" challenge={challenge} onChange={onChange} />);
  expect(screen.getByLabelText("Your written work")).toHaveValue("Earlier classroom notes");
  expect(onChange).not.toHaveBeenCalled();
  expect(parseClassroom("Earlier classroom notes")).toBeNull();
  expect(within(screen.getByLabelText("Your written work").parentElement).getByText(/earlier written work/)).toBeInTheDocument();
});
