import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import AdminOperationsNotifications from "../components/AdminOperationsNotifications";
import { getNotifications } from "../api/adminOperations";

vi.mock("../api/adminOperations", () => ({ getNotifications: vi.fn() }));

beforeEach(() => {
  vi.resetAllMocks();
  window.history.replaceState({}, "", "/?adminPage=adminOperations&source=test");
});

test("reports loading then an empty response without claiming system health", async () => {
  let resolve;
  getNotifications.mockReturnValue(new Promise(done => { resolve = done; }));
  render(<AdminOperationsNotifications />);
  expect(screen.getByRole("status")).toHaveTextContent("Loading notifications");
  await act(async () => resolve({ notifications: [] }));
  expect(await screen.findByText(/not a comprehensive system health check/i)).toBeInTheDocument();
  expect(screen.queryByText(/all systems normal/i)).not.toBeInTheDocument();
});

test("offers a retry for failed and incomplete responses", async () => {
  getNotifications.mockRejectedValueOnce(new Error("failed"))
    .mockResolvedValueOnce({})
    .mockResolvedValueOnce({ notifications: [{ type: "notice", message: "Example", link_tab: "offers" }] });
  render(<AdminOperationsNotifications />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Unable to load notifications");
  fireEvent.click(screen.getByRole("button", { name: "Refresh notifications" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Unable to load notifications");
  fireEvent.click(screen.getByRole("button", { name: "Refresh notifications" }));
  expect(await screen.findByText("Example")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Open related workspace" })).toHaveAttribute("href", "/?source=test&tab=offers");
});
