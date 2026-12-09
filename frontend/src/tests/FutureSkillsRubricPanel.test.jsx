import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import FutureSkillsRubricPanel from "../pages/FutureSkillsRubricPanel";
import { authFetch } from "../api/authClient";

vi.mock("../api/authClient", () => ({ authFetch: vi.fn() }));

const criteria = [
  { label: "Understanding", weight: 25 },
  { label: "Reasoning", weight: 30 },
  { label: "Safety", weight: 20 },
  { label: "Reflection", weight: 25 },
];
const published = { id: "tech_ai", version: 1, revision: 0, status: "published", criteria };
const draft = { ...published, version: 2, status: "draft", revision: 0 };

beforeEach(() => vi.resetAllMocks());

test("published version is read-only and can create a separate draft", async () => {
  authFetch.mockResolvedValueOnce(published).mockResolvedValueOnce(draft);
  const refresh = vi.fn().mockResolvedValue();
  render(<FutureSkillsRubricPanel rubrics={[published, draft]} onRefresh={refresh} />);
  fireEvent.change(screen.getByLabelText("Choose a rubric"), { target: { value: "tech_ai:1" } });
  expect(await screen.findByText("This version is read-only.")).toBeInTheDocument();
  expect(screen.getByText(criteria[0].label)).toBeInTheDocument();
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Create replacement draft" }));
  expect(await screen.findByText("Draft revision 0")).toBeInTheDocument();
  expect(refresh).toHaveBeenCalled();
  expect(authFetch).toHaveBeenCalledWith("/api/admin/future-skills/rubrics/tech_ai/clone", expect.objectContaining({
    method: "POST", body: JSON.stringify({ version: 1 }),
  }));
});

test("long read-only criterion labels are rendered as complete text", async () => {
  const label = "Responsible and safe technology use with a particularly long criterion that must remain completely readable on a narrow screen";
  const version = { ...published, criteria: [{ label, weight: 100 }] };
  authFetch.mockResolvedValueOnce(version);
  render(<FutureSkillsRubricPanel rubrics={[version]} onRefresh={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Choose a rubric"), { target: { value: "tech_ai:1" } });
  expect(await screen.findByText(label)).toBeInTheDocument();
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
});

test("draft edit, history and stale conflict retain local criteria", async () => {
  const conflict = Object.assign(new Error("stale"), { status: 409 });
  authFetch.mockResolvedValueOnce(draft)
    .mockResolvedValueOnce({ items: [{ content: draft, actor_id: "admin", created_at: "now" }] })
    .mockRejectedValueOnce(conflict);
  render(<FutureSkillsRubricPanel rubrics={[draft]} onRefresh={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Choose a rubric"), { target: { value: "tech_ai:2" } });
  await screen.findByText("Draft revision 0");
  fireEvent.click(screen.getByRole("button", { name: "View revision history" }));
  expect(await screen.findByText(/Revision 0 · now/)).toBeInTheDocument();
  fireEvent.change(screen.getAllByRole("textbox")[0], { target: { value: "Local edit" } });
  fireEvent.click(screen.getByRole("button", { name: "Save rubric draft" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Your edits are still here");
  expect(screen.getAllByRole("textbox")[0]).toHaveValue("Local edit");
  const [url, request] = authFetch.mock.lastCall;
  expect(url).toBe("/api/admin/future-skills/rubrics/tech_ai/versions");
  expect(request.method).toBe("PUT");
  expect(JSON.parse(request.body)).toEqual({
    version: 2, revision: 0, criteria: [{ ...criteria[0], label: "Local edit" }, ...criteria.slice(1)],
  });
});

test("explicit publication validates and sends the current revision", async () => {
  vi.spyOn(window, "confirm").mockReturnValue(true);
  authFetch.mockResolvedValueOnce(draft)
    .mockResolvedValueOnce({ valid: true })
    .mockResolvedValueOnce({ ...draft, status: "published" });
  render(<FutureSkillsRubricPanel rubrics={[published, draft]} onRefresh={vi.fn().mockResolvedValue()} storage="supabase" />);
  fireEvent.change(screen.getByLabelText("Choose a rubric"), { target: { value: "tech_ai:2" } });
  await screen.findByText("Draft revision 0");
  fireEvent.change(screen.getAllByRole("textbox")[0], { target: { value: "Unsaved" } });
  expect(screen.getByRole("button", { name: "Publish rubric" })).toBeDisabled();
  fireEvent.change(screen.getAllByRole("textbox")[0], { target: { value: criteria[0].label } });
  fireEvent.click(screen.getByRole("button", { name: "Publish rubric" }));
  await screen.findByText("This version is read-only.");
  expect(authFetch).toHaveBeenCalledWith("/api/admin/future-skills/rubrics/tech_ai/publish", {
    method: "POST", body: JSON.stringify({ version: 2, revision: 0, expected_active: 1 }),
  });
  vi.restoreAllMocks();
});

test("unsaved edits block navigation and listeners are cleaned up", async () => {
  authFetch.mockResolvedValue(draft);
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  const { unmount } = render(<FutureSkillsRubricPanel rubrics={[draft]} onRefresh={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Choose a rubric"), { target: { value: "tech_ai:2" } });
  await screen.findByText("Draft revision 0");
  fireEvent.change(screen.getAllByRole("textbox")[0], { target: { value: "Unsaved" } });
  await waitFor(() => expect(window.dispatchEvent(new Event("future-skills-before-studio-tab", { cancelable: true }))).toBe(false));
  unmount();
  expect(window.dispatchEvent(new Event("future-skills-before-studio-tab", { cancelable: true }))).toBe(true);
  confirm.mockRestore();
});
