import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import FutureSkillsStudyPlanner, { parsePlanner, serializePlanner } from "../pages/FutureSkillsStudyPlanner";

test("guided fields round-trip without losing multiline text", () => {
  const values = { need: "A learner\nneeds reminders", features: "Private planning", screen1: "Tasks", screen2: "Calendar", screen3: "Settings", story: "As a learner…", privacy: "No unnecessary data" };
  expect(parsePlanner(serializePlanner(values))).toEqual(values);
  expect(serializePlanner({})).toBe("");
  expect(parsePlanner("Existing free text")).toBeNull();
  expect(parsePlanner("STUDY PLANNER GUIDED WORK v1\ninvalid")).toBeNull();
});

test("existing free-text work remains unchanged", () => {
  const onChange = vi.fn();
  render(<FutureSkillsStudyPlanner artifact="Existing free text" onChange={onChange} />);
  expect(screen.getByRole("textbox", { name: "Your written work" })).toHaveValue("Existing free text");
  expect(onChange).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "Use guided editor" })).not.toBeInTheDocument();
});

test("an externally changed legacy artifact is not overwritten by guided fields", () => {
  const onChange = vi.fn();
  const { rerender } = render(<FutureSkillsStudyPlanner artifact="" onChange={onChange} />);
  rerender(<FutureSkillsStudyPlanner artifact="Work from another device" onChange={onChange} />);
  expect(screen.getByRole("textbox", { name: "Your written work" })).toHaveValue("Work from another device");
  expect(onChange).not.toHaveBeenCalled();
});

test("guided entry preserves prior stages when navigating", () => {
  const onChange = vi.fn();
  const { rerender } = render(<FutureSkillsStudyPlanner artifact="" onChange={onChange} />);
  fireEvent.change(screen.getByLabelText("Learner's need"), { target: { value: "Remember assignments" } });
  const saved = onChange.mock.lastCall[0];
  rerender(<FutureSkillsStudyPlanner artifact={saved} onChange={onChange} />);
  fireEvent.click(screen.getByRole("button", { name: "Next stage" }));
  fireEvent.change(screen.getByLabelText("Useful features"), { target: { value: "A task list" } });
  expect(parsePlanner(onChange.mock.lastCall[0])).toMatchObject({ need: "Remember assignments", features: "A task list" });
});
