import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import FutureSkillsStudyPlanner, { parsePlanner, serializePlanner } from "../pages/FutureSkillsStudyPlanner";
import { describePhoneDesign } from "../pages/FutureSkillsPhoneDesigner";

function Harness({ initial = "", onArtifact = () => {} }) {
  const [artifact, setArtifact] = useState(initial);
  return <FutureSkillsStudyPlanner artifact={artifact} onChange={(next) => { setArtifact(next); onArtifact(next); }} />;
}

function openScreens() {
  fireEvent.click(screen.getByRole("button", { name: "Next stage" }));
  fireEvent.click(screen.getByRole("button", { name: "Next stage" }));
}

test("three independent screens update name, purpose and elements live", () => {
  render(<Harness />);
  openScreens();
  expect(screen.getAllByRole("region", { name: /Screen \d preview/ })).toHaveLength(3);
  fireEvent.change(screen.getByLabelText("Screen 1 name"), { target: { value: "Homework Tracker" } });
  fireEvent.change(screen.getByLabelText("Screen 1 purpose"), { target: { value: "Organise assignments" } });
  const first = within(screen.getByRole("region", { name: "Screen 1 preview" }));
  expect(first.getByText("Homework Tracker")).toBeInTheDocument();
  expect(first.getByText("Organise assignments")).toBeInTheDocument();
  expect(within(screen.getByRole("region", { name: "Screen 2 preview" })).queryByText("Homework Tracker")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Add element to screen 1" }));
  fireEvent.change(screen.getByLabelText("Screen 1 element 1 label"), { target: { value: "Assignment Checklist" } });
  fireEvent.change(screen.getByLabelText("Screen 1 element 1 type"), { target: { value: "checklist" } });
  expect(first.getByText("Assignment Checklist")).toHaveClass("fs-phone-element--checklist");
  fireEvent.change(screen.getByLabelText("Screen 1 element 1 label"), { target: { value: "My tasks" } });
  expect(first.getByText("My tasks")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Remove screen 1 element 1" }));
  expect(first.queryByText("My tasks")).not.toBeInTheDocument();
});

test("three screen designs survive navigation and reopening an artifact", () => {
  let saved = "";
  const { unmount } = render(<Harness onArtifact={(value) => { saved = value; }} />);
  openScreens();
  for (const number of [1, 2, 3]) {
    fireEvent.change(screen.getByLabelText(`Screen ${number} name`), { target: { value: `My screen ${number}` } });
    fireEvent.change(screen.getByLabelText(`Screen ${number} purpose`), { target: { value: `Purpose ${number}` } });
    fireEvent.click(screen.getByRole("button", { name: `Add element to screen ${number}` }));
    fireEvent.change(screen.getByLabelText(`Screen ${number} element 1 label`), { target: { value: `Element ${number}` } });
  }
  fireEvent.click(screen.getByRole("button", { name: "Next stage" }));
  fireEvent.click(screen.getByRole("button", { name: "Previous stage" }));
  expect(screen.getByLabelText("Screen 3 name")).toHaveValue("My screen 3");
  unmount();
  render(<Harness initial={saved} />);
  openScreens();
  for (const number of [1, 2, 3]) {
    expect(screen.getByLabelText(`Screen ${number} name`)).toHaveValue(`My screen ${number}`);
    expect(screen.getByLabelText(`Screen ${number} purpose`)).toHaveValue(`Purpose ${number}`);
    expect(screen.getByLabelText(`Screen ${number} element 1 label`)).toHaveValue(`Element ${number}`);
  }
  expect(describePhoneDesign(parsePlanner(saved).screen1)).toContain("Element 1");
});

test("legacy screen annotations remain readable and survive editing", () => {
  let saved = "";
  const initial = serializePlanner({ screen1: "Original annotated sketch\nwith details", screen2: "Second sketch" });
  render(<Harness initial={initial} onArtifact={(value) => { saved = value; }} />);
  openScreens();
  expect(screen.getByLabelText("Screen 1 purpose")).toHaveValue("Original annotated sketch\nwith details");
  fireEvent.change(screen.getByLabelText("Screen 1 name"), { target: { value: "New name" } });
  expect(describePhoneDesign(parsePlanner(saved).screen1)).toContain("Original annotated sketch\nwith details");
  expect(parsePlanner(saved).screen2).toBe("Second sketch");
});
