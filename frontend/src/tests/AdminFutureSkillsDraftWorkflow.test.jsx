import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import AdminFutureSkillsPage from "../pages/AdminFutureSkillsPage";
import { authFetch } from "../api/authClient";

vi.mock("../api/authClient", () => ({ authFetch: vi.fn() }));

test("creates, retrieves, edits and preserves local text on a revision conflict", async () => {
  let stored = null;
  const base = "/api/admin/future-skills";
  authFetch.mockImplementation(async (url, options = {}) => {
    if (url === base) return { storage: "supabase", capabilities: ["drafts"], challenges: stored ? [stored] : [], rubrics: [] };
    if (url === `${base}/challenges` && options.method === "POST") {
      stored = JSON.parse(options.body).definition;
      return structuredClone(stored);
    }
    if (url === `${base}/challenges/NEW01?version=1`) return structuredClone(stored);
    if (url === `${base}/challenges/NEW01` && options.method === "PUT") {
      const draft = JSON.parse(options.body).definition;
      if (draft.revision !== stored.revision) {
        const error = new Error("Draft changed; reload before saving");
        error.status = 409;
        throw error;
      }
      stored = { ...draft, revision: draft.revision + 1 };
      return structuredClone(stored);
    }
    throw new Error(`Unexpected request: ${url}`);
  });
  render(<AdminFutureSkillsPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Challenge Management" }));
  fireEvent.click(screen.getByRole("button", { name: "Create draft challenge" }));
  for (const [label, value] of [
    ["Challenge ID", "NEW01"], ["Title", "First title"], ["Scenario", "Scenario"],
    ["Deliverable", "Deliverable"], ["Objectives (one per line)", "Objective"],
    ["Steps (one per line)", "Step"],
  ]) fireEvent.change(screen.getByLabelText(label), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
  await screen.findByText("Revision 0");
  fireEvent.click(screen.getByRole("button", { name: "Dashboard" }));
  fireEvent.click(screen.getByRole("button", { name: "Challenge Management" }));
  fireEvent.change(screen.getByLabelText(/Choose a challenge/), { target: { value: "NEW01:1" } });
  await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("First title"));
  expect(authFetch).toHaveBeenCalledWith(`${base}/challenges/NEW01?version=1`);
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Edited title" } });
  fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
  await screen.findByText("Revision 1");
  expect(stored.title).toBe("Edited title");
  stored = { ...stored, revision: 2, title: "Other admin" };
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Local unsaved" } });
  fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("This draft changed on the server");
  expect(screen.getByLabelText("Title")).toHaveValue("Local unsaved");
  expect(stored.title).toBe("Other admin");
});
