import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import AdminFutureSkillsPage from "../pages/AdminFutureSkillsPage";
import { authFetch } from "../api/authClient";

vi.mock("../api/authClient", () => ({ authFetch: vi.fn() }));

const challenge = {
  id: "T01", version: 1, title: "Spot the AI Mistake", status: "draft",
  scenario: "Check claims", deliverable: "Corrections", revision: 0, rubric_version: 1,
  track: "tech_ai", rubric_id: "tech_ai", grade_min: 5, grade_max: 12,
  level: "starter", estimated_minutes: 15, secondary_categories: [],
  student_steps: ["Check"], success_criteria: ["Correct"],
};
const snapshot = {
  storage: "volatile_fixture", publication: "simulated",
  challenges: [challenge], rubrics: [], audit: [],
};

beforeEach(() => vi.clearAllMocks());

test("challenge browsing paginates and resets when searching", async () => {
  const challenges = Array.from({ length: 8 }, (_, index) => ({
    ...challenge, id: `T${index + 1}`, title: `Challenge ${index + 1}`,
  }));
  authFetch.mockResolvedValue({ ...snapshot, challenges });
  render(<AdminFutureSkillsPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Challenge Management" }));
  expect(screen.getByText("Showing 1–6 of 8")).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Challenge 8" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Next challenges" }));
  expect(screen.getByRole("heading", { name: "Challenge 8" })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Search challenges"), { target: { value: "Challenge 1" } });
  expect(screen.getByRole("heading", { name: "Challenge 1" })).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Challenge 8" })).not.toBeInTheDocument();
});

test("curated import requires confirmation and reports the server result", async () => {
  const base = "/api/admin/future-skills";
  const persistent = { ...snapshot, storage: "supabase", capabilities: ["drafts"] };
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  authFetch.mockImplementation(async (url) => {
    if (url === base) return persistent;
    if (url === `${base}/content/import`) {
      return { outcome: "imported", challenge_count: 24, rubric_count: 6, digest: "abc123" };
    }
    throw new Error(`Unexpected request ${url}`);
  });
  try {
    render(<AdminFutureSkillsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Challenge Management" }));
    fireEvent.click(screen.getByRole("button", { name: "Import curated drafts" }));
    expect(authFetch).not.toHaveBeenCalledWith(`${base}/content/import`, expect.anything());
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Import curated drafts" }));
    expect(await screen.findByText(/Imported: 24 challenges, 6 rubrics/)).toHaveTextContent("abc123");
    expect(authFetch).toHaveBeenCalledWith(`${base}/content/import`, {
      method: "POST", body: JSON.stringify({ confirm: true }),
    });
  } finally {
    confirm.mockRestore();
  }
});

test("confirmed import is retained when the Studio refresh fails", async () => {
  const base = "/api/admin/future-skills";
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  let snapshots = 0;
  authFetch.mockImplementation(async (url) => {
    if (url === base) {
      snapshots += 1;
      if (snapshots === 1) return { ...snapshot, storage: "supabase", capabilities: ["drafts"] };
      throw new Error("Refresh unavailable");
    }
    if (url === `${base}/content/import`) {
      return { outcome: "imported", challenge_count: 24, rubric_count: 6, digest: "abc123" };
    }
    throw new Error(`Unexpected request ${url}`);
  });
  try {
    render(<AdminFutureSkillsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Challenge Management" }));
    fireEvent.click(screen.getByRole("button", { name: "Import curated drafts" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Import completed");
    expect(screen.getByText(/Imported: 24 challenges, 6 rubrics/)).toHaveTextContent("abc123");
  } finally {
    confirm.mockRestore();
  }
});

test("fixture mode does not offer a persistent content import", async () => {
  authFetch.mockResolvedValue(snapshot);
  render(<AdminFutureSkillsPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Challenge Management" }));
  expect(screen.queryByRole("button", { name: "Import curated drafts" })).not.toBeInTheDocument();
});

test("persistent review capability does not expose authoring", async () => {
  authFetch.mockImplementation(async (url) => {
    if (url === "/api/admin/future-skills") return { storage: "supabase", capabilities: ["review"] };
    if (url.includes("/reviews?")) return { items: [], total: 0, storage: "supabase" };
    throw new Error("Unexpected request");
  });
  render(<AdminFutureSkillsPage />);
  expect(await screen.findByText("No submissions match these filters.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Challenge Management" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Rubric Management" })).not.toBeInTheDocument();
});

test("shows a retryable error when storage is unavailable", async () => {
  authFetch.mockRejectedValueOnce(new Error("Unavailable")).mockResolvedValueOnce(snapshot);
  render(<AdminFutureSkillsPage />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Unavailable");
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByText(/publication are simulated/)).toBeInTheDocument();
});

test("unsaved challenge edits can cancel navigation and are cleaned up", async () => {
  authFetch.mockImplementation(async (url) => url.includes("/challenges/") ? challenge : snapshot);
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  const { unmount } = render(<AdminFutureSkillsPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Challenge Management" }));
  fireEvent.change(screen.getByRole("combobox", { name: /Choose a challenge/ }), { target: { value: "T01:1" } });
  const editor = await screen.findByRole("textbox", { name: "Challenge definition (JSON)" });
  fireEvent.change(editor, { target: { value: '{"unsaved": true}' } });
  fireEvent.click(screen.getByRole("button", { name: "Analytics" }));
  expect(editor).toHaveValue('{"unsaved": true}');
  expect(window.dispatchEvent(new Event("likhapoha-before-navigation", { cancelable: true }))).toBe(false);
  unmount();
  expect(window.dispatchEvent(new Event("likhapoha-before-navigation", { cancelable: true }))).toBe(true);
  confirm.mockRestore();
});

test("validates and publishes a saved challenge with its revision", async () => {
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  const base = "/api/admin/future-skills";
  const persistent = { ...snapshot, storage: "supabase", capabilities: ["drafts"] };
  authFetch.mockImplementation(async (url, options = {}) => {
    if (url === base) return persistent;
    if (url === `${base}/challenges/T01?version=1`) return challenge;
    if (url === `${base}/challenges/validate`) return { valid: true };
    if (url === `${base}/challenges/T01/publish` && options.method === "POST") {
      return { ...challenge, status: "published" };
    }
    throw new Error(`Unexpected request ${url}`);
  });
  render(<AdminFutureSkillsPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Challenge Management" }));
  fireEvent.change(screen.getByLabelText(/Choose a challenge/), { target: { value: "T01:1" } });
  fireEvent.click(await screen.findByRole("button", { name: "Publish challenge" }));
  expect(await screen.findByRole("textbox", { name: "Challenge definition (JSON)" })).toHaveAttribute("readonly");
  expect(authFetch).toHaveBeenCalledWith(`${base}/challenges/T01/publish`, {
    method: "POST", body: JSON.stringify({ version: 1, revision: 0, expected_active: null }),
  });
  confirm.mockRestore();
});

test("replacement publication requires confirmation and sends the expected active version", async () => {
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  const base = "/api/admin/future-skills";
  const replacement = { ...challenge, version: 2, revision: 1 };
  const active = { ...challenge, status: "published" };
  const state = { ...snapshot, storage: "supabase", capabilities: ["drafts"], challenges: [active, replacement] };
  authFetch.mockImplementation(async (url) => {
    if (url === base) return state;
    if (url === `${base}/challenges/T01?version=2`) return replacement;
    if (url === `${base}/challenges/validate`) return { valid: true };
    if (url === `${base}/challenges/T01/publish`) return { ...replacement, status: "published" };
    throw new Error(`Unexpected request ${url}`);
  });
  render(<AdminFutureSkillsPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Challenge Management" }));
  fireEvent.change(screen.getByLabelText(/Choose a challenge/), { target: { value: "T01:2" } });
  fireEvent.click(await screen.findByRole("button", { name: "Publish challenge" }));
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining("retire active version 1"));
  expect(authFetch.mock.calls.some(([url]) => url.endsWith("/publish"))).toBe(false);
  confirm.mockReturnValue(true);
  fireEvent.click(screen.getByRole("button", { name: "Publish challenge" }));
  expect(await screen.findByRole("textbox", { name: "Challenge definition (JSON)" })).toHaveAttribute("readonly");
  expect(authFetch).toHaveBeenCalledWith(`${base}/challenges/T01/publish`, {
    method: "POST", body: JSON.stringify({ version: 2, revision: 1, expected_active: 1 }),
  });
  confirm.mockRestore();
});

test("new drafts select the active rubric rather than a retired version", async () => {
  authFetch.mockResolvedValue({
    ...snapshot,
    rubrics: [
      { id: "tech_ai", version: 1, status: "archived" },
      { id: "tech_ai", version: 2, status: "published" },
    ],
  });
  render(<AdminFutureSkillsPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Challenge Management" }));
  fireEvent.click(screen.getByRole("button", { name: "Create draft challenge" }));
  expect(screen.getByLabelText("Rubric version")).toHaveValue("2");
  expect(screen.queryByRole("option", { name: "v1 · archived" })).not.toBeInTheDocument();
});

test("prevents publication of unsaved changes", async () => {
  authFetch.mockImplementation(async (url) => url.includes("/challenges/") ? challenge : snapshot);
  render(<AdminFutureSkillsPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Challenge Management" }));
  fireEvent.change(screen.getByRole("combobox", { name: /Choose a challenge/ }), { target: { value: "T01:1" } });
  const publish = await screen.findByRole("button", { name: "Simulate publish" });
  expect(publish).toBeEnabled();
  fireEvent.change(screen.getByRole("textbox", { name: "Challenge definition (JSON)" }), { target: { value: "{}" } });
  expect(publish).toBeDisabled();
  expect(screen.getByText("Save your changes before publishing.")).toBeInTheDocument();
});
