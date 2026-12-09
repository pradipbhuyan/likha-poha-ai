import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import ChatWidget from "../components/ChatWidget";

let originalScrollIntoView;

beforeEach(() => {
  originalScrollIntoView = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  Element.prototype.scrollIntoView = originalScrollIntoView;
});

test("the default launcher remains fixed", () => {
  render(<ChatWidget />);
  expect(screen.getByTitle("Ask us anything")).toHaveStyle({ position: "fixed" });
});

test("the inline launcher remains usable without floating over page content", () => {
  render(<ChatWidget inlineLauncher />);
  const launcher = screen.getByTitle("Ask us anything");
  expect(launcher).toHaveStyle({ position: "relative" });
  fireEvent.click(launcher);
  expect(screen.getByText("Likha Poha AI Assistant")).toBeInTheDocument();
  fireEvent.click(launcher);
  expect(screen.queryByText("Likha Poha AI Assistant")).not.toBeInTheDocument();
});
