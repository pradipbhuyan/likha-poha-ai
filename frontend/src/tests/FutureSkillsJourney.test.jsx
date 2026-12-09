import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import Journey from "../pages/FutureSkillsJourney";
import { authFetch } from "../api/authClient";

function FutureSkillsJourney(props) {
  return <Journey studentId="student-a" {...props} />;
}

vi.mock("../api/authClient", () => ({ authFetch: vi.fn() }));

const challenge = {
  id: "T01", version: 1, title: "Spot the AI Mistake", track: "tech_ai", level: "starter",
  grade_min: 5, grade_max: 12, estimated_minutes: 15, scenario: "Check claims.",
  deliverable: "Explain corrections", student_steps: ["Check evidence"],
  success_criteria: ["Explain"], rubric_id: "tech_ai",
};
const rubric = { criteria: [{ label: "Clarity", weight: 100 }] };

beforeEach(() => {
  vi.resetAllMocks();
  sessionStorage.clear();
  vi.stubGlobal("crypto", { randomUUID: () => "submission-request" });
});

test("catalog combines track and difficulty filters without changing eligibility", async () => {
  authFetch.mockResolvedValueOnce({ challenges: [
    challenge,
    { ...challenge, id: "P01", title: "Water detective", track: "analysis", level: "builder" },
    { ...challenge, id: "T02", title: "Planner", level: "builder" },
  ] });
  render(<FutureSkillsJourney onBack={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Skill Quests" }));
  fireEvent.click(await screen.findByRole("button", { name: "Browse all quests" }));
  expect(await screen.findByRole("heading", { name: "Water detective" })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Filter by track"), { target: { value: "tech_ai" } });
  expect(screen.queryByRole("heading", { name: "Water detective" })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Filter by difficulty"), { target: { value: "builder" } });
  expect(screen.getByRole("heading", { name: "Planner" })).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Spot the AI Mistake" })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Filter by track"), { target: { value: "analysis" } });
  fireEvent.change(screen.getByLabelText("Filter by difficulty"), { target: { value: "starter" } });
  expect(screen.getByText("No challenges match these filters.")).toBeInTheDocument();
});

test("catalog and workspace show status for the matching challenge version", async () => {
  const current = { ...challenge, version: 2 };
  const attempts = [{ id: "new", attempt: 1, status: "submitted", artifact: "Current version work", feedback: { type: "pending_review", criteria: [] } }];
  authFetch.mockImplementation(async (url) => {
    if (url.endsWith("/challenges")) return { challenges: [current, { ...challenge, id: "T02", title: "New challenge" }] };
    if (url.endsWith("/passport")) return { work: {
      old: { challenge, attempts: [{ status: "reviewed" }] },
      current: { challenge: current, attempts },
    } };
    if (url.endsWith("/submissions/T01?version=2")) return { challenge: current, rubric, attempts, draft: null };
    throw new Error("Unexpected request");
  });
  render(<FutureSkillsJourney onBack={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Skill Quests" }));
  fireEvent.click(await screen.findByRole("button", { name: "Browse all quests" }));
  expect(await screen.findByText("Awaiting feedback")).toBeInTheDocument();
  expect(screen.getByText("Ready to explore")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "View Submission" }));
  expect(await screen.findByText(/Pending human review/)).toBeInTheDocument();
  expect(screen.getByRole("region", { name: "Submitted work" })).toHaveTextContent("Current version work");
  fireEvent.click(screen.getByRole("button", { name: "Revise your work" }));
  await screen.findByRole("textbox", { name: "Your written work" });
  expect(screen.getByText("Status: Submitted")).toBeInTheDocument();
  expect(authFetch).toHaveBeenCalledWith("/api/future-skills/submissions/T01?version=2", expect.anything());
});

test("primary quest entry uses the current draft rather than stale passport attempts", async () => {
  const attempt = { id: "old", attempt: 1, status: "submitted", artifact: "Old submission", feedback: { type: "pending_review", criteria: [] } };
  authFetch.mockImplementation(async (url) => {
    if (url.endsWith("/challenges")) return { challenges: [challenge] };
    if (url.endsWith("/passport")) return { work: { current: { challenge, draft: null, attempts: [attempt] } } };
    if (url.endsWith("/submissions/T01?version=1")) return { challenge, rubric, draft: { artifact: "Newer draft", revision: 3 }, attempts: [attempt], revision: 3 };
    throw new Error("Unexpected request");
  });
  render(<FutureSkillsJourney onBack={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Skill Quests" }));
  fireEvent.click(await screen.findByRole("button", { name: "Browse all quests" }));
  fireEvent.click(await screen.findByRole("button", { name: "View Submission" }));
  expect(await screen.findByRole("textbox", { name: "Your written work" })).toHaveValue("Newer draft");
  expect(authFetch).toHaveBeenCalledWith("/api/future-skills/submissions/T01?version=1", expect.anything());
});

test("catalog reports unavailable status when progress cannot be loaded", async () => {
  authFetch.mockResolvedValueOnce({ challenges: [challenge] }).mockRejectedValueOnce(new Error("Unavailable"));
  render(<FutureSkillsJourney onBack={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Skill Quests" }));
  fireEvent.click(await screen.findByRole("button", { name: "Browse all quests" }));
  expect(await screen.findByText("Progress unavailable")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Open quest" })).toBeEnabled();
  expect(screen.queryByRole("button", { name: "Start quest" })).not.toBeInTheDocument();
});

test("passport separates interest history from reviewed challenge criteria", async () => {
  authFetch.mockResolvedValueOnce({
    assessments: [{ id: "assessment-1", scores: { tech_ai: 50 } }],
    work: { T01: { draft: null, attempts: [{
      id: "attempt-1", attempt: 1, status: "reviewed", challenge,
      artifact: "My evidence",
      feedback: { type: "human_review", criteria: [
        { label: "Clarity", status: "Assessed", score: 20, weight: 25 },
        { label: "Safety", status: "Not Assessed", score: null },
      ] },
    }] } },
  });
  render(<FutureSkillsJourney onBack={vi.fn()} categories={[{ key: "tech_ai", label: "Technology & AI" }]} />);
  fireEvent.click(screen.getByRole("button", { name: "My Passport" }));
  fireEvent.click(await screen.findByText("Detailed challenge and interest history"));
  expect(screen.getAllByText("Technology & AI: 50 / 100 interest scale").length).toBeGreaterThan(0);
  expect(screen.getByText("Human-reviewed feedback")).toBeInTheDocument();
  expect(screen.getAllByText("Clarity: 20 / 25").length).toBeGreaterThan(0);
  expect(screen.getAllByText("Safety: Not Assessed").length).toBeGreaterThan(0);
});

test("passport displays track progress and reviewed evidence separately", async () => {
  authFetch.mockResolvedValueOnce({
    assessments: [], path: { title: "Active path" }, work: {},
    track_progress: {
      tech_ai: { started: 1, submitted: 0, reviewed: 0 },
      creativity: { started: 1, submitted: 1, reviewed: 1 },
      communication: { started: 0, submitted: 0, reviewed: 0 },
      enterprise: { started: 0, submitted: 0, reviewed: 0 },
      analysis: { started: 0, submitted: 0, reviewed: 0 },
      collaboration: { started: 0, submitted: 0, reviewed: 0 },
    },
    reviewed_evidence: [{ submission_id: "s1", challenge_id: "C01",
      criterion: "Clarity", evidence: "Specific evidence" }],
  });
  render(<FutureSkillsJourney onBack={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "My Passport" }));
  fireEvent.click(await screen.findByText("Detailed challenge and interest history"));
  expect(screen.getAllByText("Active path").length).toBeGreaterThan(0);
  expect(screen.getAllByRole("heading", { name: "Technology & AI" }).length).toBeGreaterThan(0);
  expect(screen.getByText("1 started · 0 submitted · 0 reviewed")).toBeInTheDocument();
  expect(screen.getByText("Challenge C01 · Clarity: Specific evidence")).toBeInTheDocument();
  expect(screen.queryByText(/verified achievement/i)).not.toBeInTheDocument();
});

test("passport evidence uses its submission snapshot title, not a newer version", async () => {
  const oldChallenge = { ...challenge, title: "Historical title", version: 1 };
  const newChallenge = { ...challenge, title: "New title", version: 2 };
  const makeAttempt = (id, snapshot) => ({
    id, attempt: 1, status: "reviewed", challenge: snapshot, artifact: "work",
    feedback: { type: "human_review", criteria: [] },
  });
  authFetch.mockResolvedValueOnce({
    assessments: [],
    work: {
      old: { challenge: oldChallenge, attempts: [makeAttempt("old-id", oldChallenge)] },
      current: { challenge: newChallenge, attempts: [makeAttempt("new-id", newChallenge)] },
      mismatch: { challenge: { ...challenge, id: "T02", title: "Wrong workspace title" }, attempts: [makeAttempt("mismatch-id", oldChallenge)] },
    },
    reviewed_evidence: [
      { submission_id: "old-id", challenge_id: "T01", criterion: "Clarity", evidence: "Historical evidence" },
      { submission_id: "missing", challenge_id: "T01", criterion: "Clarity", evidence: "Missing metadata" },
      { submission_id: "mismatch-id", challenge_id: "T02", criterion: "Clarity", evidence: "Mismatched snapshot" },
      { submission_id: "missing", criterion: "Clarity", evidence: "No identifier" },
    ],
  });
  render(<FutureSkillsJourney onBack={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "My Passport" }));
  fireEvent.click(await screen.findByText("Detailed challenge and interest history"));
  expect(screen.getByText("Historical title · Clarity: Historical evidence")).toBeInTheDocument();
  expect(screen.getByText("Challenge T01 · Clarity: Missing metadata")).toBeInTheDocument();
  expect(screen.getByText("Challenge T02 · Clarity: Mismatched snapshot")).toBeInTheDocument();
  expect(screen.getByText("Challenge title unavailable · Clarity: No identifier")).toBeInTheDocument();
});

test("unsaved work can cancel app navigation and cleans up on unmount", async () => {
  authFetch.mockResolvedValueOnce({ challenge, rubric, draft: null, attempts: [] });
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  const { unmount } = render(<FutureSkillsJourney onBack={vi.fn()} initialChallenge="T01" />);
  const input = await screen.findByRole("textbox", { name: "Your written work" });
  fireEvent.change(input, { target: { value: "Unsaved text" } });
  expect(window.dispatchEvent(new Event("likhapoha-before-navigation", { cancelable: true }))).toBe(false);
  expect(confirm).toHaveBeenCalled();
  unmount();
  expect(window.dispatchEvent(new Event("likhapoha-before-navigation", { cancelable: true }))).toBe(true);
  confirm.mockRestore();
});

test("save, submit, and show pending feedback without fabricating scores", async () => {
  let submitted = false;
  authFetch.mockImplementation(async (url, options) => {
    if (url.endsWith("/challenges")) return { challenges: [challenge] };
    if (url.endsWith("/submissions/T01") && !options?.method) {
      return { challenge, rubric, draft: null, attempts: [] };
    }
    if (url.endsWith("/submissions/T01?version=1")) {
      if (!submitted) return { challenge, rubric, draft: null, attempts: [] };
      return { challenge, rubric, revision: 2, draft: null, attempts: [{
        id: "attempt-1", request_id: "submission-request", draft_revision: 1,
        artifact: "My evidence", status: "submitted",
        feedback: { type: "pending_review", formal: false, criteria: [{ label: "Clarity", status: "Not Assessed" }] },
      }] };
    }
    if (url.endsWith("/submissions/T01") && options?.method === "PUT") {
      return { revision: 1 };
    }
    if (url.endsWith("/submit")) {
      submitted = true;
      return {
        id: "attempt-1", artifact: "My evidence", status: "submitted",
        feedback: { type: "pending_review", formal: false, criteria: [{ label: "Clarity", status: "Not Assessed" }] },
      };
    }
    throw new Error("Unexpected request");
  });
  render(<FutureSkillsJourney onBack={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Skill Quests" }));
  fireEvent.click(await screen.findByRole("button", { name: "Browse all quests" }));
  fireEvent.click(await screen.findByRole("button", { name: "Open quest" }));
  const input = await screen.findByRole("textbox", { name: "Your written work" });
  fireEvent.change(input, { target: { value: "My evidence" } });
  expect(screen.getByRole("button", { name: "Review saved draft" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
  const review = await screen.findByRole("button", { name: "Review saved draft" });
  await vi.waitFor(() => expect(review).toBeEnabled());
  fireEvent.click(review);
  expect(screen.getByRole("heading", { name: "Review your saved work" })).toBeInTheDocument();
  expect(screen.getByText("My evidence")).toBeInTheDocument();
  expect(authFetch.mock.calls.filter(([url]) => url.endsWith("/submit"))).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", { name: "Submit saved draft" }));
  expect(await screen.findByText(/Pending human review/)).toBeInTheDocument();
  expect(screen.getByText(/Clarity: Not Assessed/)).toBeInTheDocument();
});

test("persistent workspace uses the post-submission revision for resubmission", async () => {
  const attempt = {
    id: "attempt-1", request_id: "submission-request", draft_revision: 1,
    artifact: "First work", status: "submitted", workspace_revision: 2,
    feedback: { type: "pending_review", criteria: [] },
  };
  let submitted = false;
  authFetch.mockImplementation(async (url, options) => {
    if (url === "/api/future-skills/submissions/T01?version=1") {
      return { challenge, rubric, draft: null, attempts: submitted ? [attempt] : [], revision: submitted ? 2 : 0 };
    }
    if (url.endsWith("/submissions/T01") && options?.method === "PUT") {
      const payload = JSON.parse(options.body);
      return { artifact: payload.artifact, revision: payload.expected_revision + 1 };
    }
    if (url.endsWith("/submit")) { submitted = true; return attempt; }
    throw new Error("Unexpected request");
  });
  render(<FutureSkillsJourney onBack={vi.fn()} initialChallenge="T01" initialVersion={1} />);
  fireEvent.change(await screen.findByRole("textbox", { name: "Your written work" }), {
    target: { value: "First work" },
  });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save draft" })); });
  await waitFor(() => expect(screen.getByRole("button", { name: "Review saved draft" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Review saved draft" }));
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Submit saved draft" })); });
  fireEvent.click(await screen.findByRole("button", { name: "Revise your work" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Your written work" }), {
    target: { value: "Revised work" },
  });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save draft" })); });
  await waitFor(() => {
    expect(authFetch).toHaveBeenCalledWith(
      "/api/future-skills/submissions/T01",
      expect.objectContaining({ method: "PUT", body: JSON.stringify({ artifact: "Revised work", expected_revision: 2, version: 1 }) }),
    );
    expect(screen.queryByText("Changes not yet saved.")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Review saved draft" })).toBeEnabled();
  });
});

test("workspace can inspect an earlier reviewed attempt", async () => {
  const attempts = [
    { id: "one", attempt: 1, status: "reviewed", artifact: "Old work",
      feedback: { type: "human_review", criteria: [{ label: "Clarity", status: "Assessed", score: 4, weight: 25, evidence: "Old evidence" }], feedback: "Earlier feedback" } },
    { id: "two", attempt: 2, status: "submitted", artifact: "New work",
      feedback: { type: "pending_review", criteria: [] } },
  ];
  authFetch.mockResolvedValueOnce({ challenge, rubric, draft: null, attempts, revision: 4 });
  render(<FutureSkillsJourney onBack={vi.fn()} initialChallenge="T01" />);
  fireEvent.click(await screen.findByRole("button", { name: "View attempt 1 · reviewed" }));
  expect(screen.getByText("Earlier feedback")).toBeInTheDocument();
  expect(screen.getByRole("region", { name: "Submitted work" })).toHaveTextContent("Old work");
  expect(screen.getByText("Evidence: Old evidence")).toBeInTheDocument();
  expect(authFetch).toHaveBeenCalledTimes(1);
});

test("revision conflict reload preserves local text and uses latest revision", async () => {
  const conflict = Object.assign(new Error("Work changed"), { status: 409 });
  authFetch.mockResolvedValueOnce({ challenge, rubric, draft: { artifact: "Original", revision: 1 }, attempts: [], revision: 1 })
    .mockRejectedValueOnce(conflict)
    .mockResolvedValueOnce({ challenge, rubric, draft: { artifact: "Other device", revision: 2 }, attempts: [], revision: 2 })
    .mockResolvedValueOnce({ artifact: "Local edits", revision: 3 });
  render(<FutureSkillsJourney onBack={vi.fn()} initialChallenge="T01" />);
  const input = await screen.findByRole("textbox", { name: "Your written work" });
  fireEvent.change(input, { target: { value: "Local edits" } });
  fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
  fireEvent.click(await screen.findByRole("button", { name: "Reload latest workspace" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Save draft" })).toBeEnabled());
  expect(input).toHaveValue("Local edits");
  fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
  await waitFor(() => expect(authFetch).toHaveBeenLastCalledWith(
    "/api/future-skills/submissions/T01",
    expect.objectContaining({ body: JSON.stringify({ artifact: "Local edits", expected_revision: 2, version: 1 }) }),
  ));
  await waitFor(() => expect(screen.queryByText("Changes not yet saved.")).not.toBeInTheDocument());
});

test("uncertain submit retry uses the same request snapshot", async () => {
  const draft = { challenge, rubric, draft: { artifact: "Saved work", revision: 1 }, attempts: [], revision: 1 };
  const attempt = { id: "one", request_id: "submission-request", draft_revision: 1,
    artifact: "Saved work", feedback: { type: "pending_review", criteria: [] } };
  authFetch.mockResolvedValueOnce(draft)
    .mockRejectedValueOnce(new Error("Network interrupted"))
    .mockResolvedValueOnce(draft)
    .mockResolvedValueOnce(attempt)
    .mockResolvedValueOnce({ challenge, rubric, draft: null, attempts: [attempt], revision: 2 });
  render(<FutureSkillsJourney onBack={vi.fn()} initialChallenge="T01" />);
  fireEvent.click(await screen.findByRole("button", { name: "Review saved draft" }));
  fireEvent.click(screen.getByRole("button", { name: "Submit saved draft" }));
  fireEvent.click(await screen.findByRole("button", { name: "Check submission status" }));
  fireEvent.click(await screen.findByRole("button", { name: "Retry original submission" }));
  expect(await screen.findByText(/Pending human review/)).toBeInTheDocument();
  const calls = authFetch.mock.calls.filter(([url]) => url.endsWith("/submit"));
  expect(calls).toHaveLength(2);
  expect(calls[0][1].body).toBe(calls[1][1].body);
  expect(JSON.parse(calls[1][1].body)).toEqual({ expected_revision: 1, request_id: "submission-request", version: 1 });
});

test("lost response survives remount and reconciles reviewed server history", async () => {
  const draft = { challenge, rubric, draft: { artifact: "private text", revision: 1 }, attempts: [], revision: 1 };
  const reviewed = { id: "reviewed", request_id: "submission-request", draft_revision: 1,
    artifact: "private text", status: "reviewed",
    feedback: { type: "human_review", criteria: [], feedback: "Current feedback" } };
  authFetch.mockResolvedValueOnce(draft).mockRejectedValueOnce(new Error("response lost"));
  const { unmount } = render(<FutureSkillsJourney onBack={vi.fn()} initialChallenge="T01" />);
  fireEvent.click(await screen.findByRole("button", { name: "Review saved draft" }));
  fireEvent.click(screen.getByRole("button", { name: "Submit saved draft" }));
  await screen.findByText(/Your submission may have been received/);
  expect(sessionStorage.getItem("future-skills-pending:student-a")).not.toContain("private text");
  unmount();
  const workspace = { challenge, rubric, draft: null, attempts: [reviewed], revision: 2 };
  authFetch.mockResolvedValueOnce(workspace).mockResolvedValueOnce(workspace);
  render(<FutureSkillsJourney onBack={vi.fn()} initialChallenge="T01" initialVersion={1} />);
  fireEvent.click(await screen.findByRole("button", { name: "Check submission status" }));
  expect(await screen.findByText("Current feedback")).toBeInTheDocument();
  expect(sessionStorage.getItem("future-skills-pending:student-a")).toBeNull();
  expect(authFetch.mock.calls.filter(([url]) => url.endsWith("/submit"))).toHaveLength(1);
});

test("pending metadata is isolated by authenticated student", async () => {
  sessionStorage.setItem("future-skills-pending:student-a", JSON.stringify({
    challenge: "T01", version: 1, expected_revision: 1, request_id: "original",
  }));
  authFetch.mockResolvedValueOnce({ challenge, rubric, draft: null, attempts: [], revision: 0 });
  render(<FutureSkillsJourney studentId="student-b" onBack={vi.fn()} initialChallenge="T01" />);
  await screen.findByRole("textbox", { name: "Your written work" });
  expect(screen.queryByRole("button", { name: "Check submission status" })).not.toBeInTheDocument();
  expect(sessionStorage.getItem("future-skills-pending:student-a")).not.toBeNull();
});

test("status outage preserves metadata and stale revision requires explicit resolution", async () => {
  const operation = { challenge: "T01", version: 1, expected_revision: 1, request_id: "original" };
  sessionStorage.setItem("future-skills-pending:student-a", JSON.stringify(operation));
  const stale = { challenge, rubric, draft: { artifact: "later", revision: 2 }, attempts: [], revision: 2 };
  authFetch.mockResolvedValueOnce(stale)
    .mockRejectedValueOnce(new Error("Service unavailable"))
    .mockResolvedValueOnce(stale);
  render(<FutureSkillsJourney onBack={vi.fn()} initialChallenge="T01" />);
  const check = await screen.findByRole("button", { name: "Check submission status" });
  fireEvent.click(check);
  expect(await screen.findByRole("alert")).toHaveTextContent("Service unavailable");
  expect(screen.queryByRole("button", { name: "Resolve submission conflict" })).not.toBeInTheDocument();
  expect(JSON.parse(sessionStorage.getItem("future-skills-pending:student-a"))).toEqual(operation);
  fireEvent.click(check);
  expect(await screen.findByRole("button", { name: "Resolve submission conflict" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Retry original submission" })).not.toBeInTheDocument();
  expect(JSON.parse(sessionStorage.getItem("future-skills-pending:student-a"))).toEqual(operation);
});

test("server history remains readable when browser metadata cannot be read", async () => {
  const attempt = { id: "reviewed", attempt: 1, status: "reviewed", artifact: "saved",
    feedback: { type: "human_review", criteria: [], feedback: "Server feedback" } };
  authFetch.mockResolvedValueOnce({ challenge, rubric, draft: null, attempts: [attempt], revision: 2 });
  const getItem = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("Storage unavailable"); });
  try {
    render(<FutureSkillsJourney onBack={vi.fn()} initialChallenge="T01" />);
    fireEvent.click(await screen.findByRole("button", { name: "View attempt 1 · reviewed" }));
    expect(screen.getByText("Server feedback")).toBeInTheDocument();
    expect(authFetch.mock.calls.filter(([url]) => url.endsWith("/submit"))).toHaveLength(0);
  } finally {
    getItem.mockRestore();
  }
});

test("submission fails closed when browser metadata cannot be saved", async () => {
  authFetch.mockResolvedValueOnce({ challenge, rubric, draft: { artifact: "draft", revision: 1 }, attempts: [], revision: 1 });
  const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("Storage unavailable"); });
  try {
    render(<FutureSkillsJourney onBack={vi.fn()} initialChallenge="T01" />);
    fireEvent.click(await screen.findByRole("button", { name: "Review saved draft" }));
    fireEvent.click(screen.getByRole("button", { name: "Submit saved draft" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Storage unavailable");
    expect(authFetch.mock.calls.filter(([url]) => url.endsWith("/submit"))).toHaveLength(0);
  } finally {
    setItem.mockRestore();
  }
});

test("duplicate clicks send only one submission while response is pending", async () => {
  let finish;
  const request = new Promise((resolve) => { finish = resolve; });
  const draft = { challenge, rubric, draft: { artifact: "draft", revision: 1 }, attempts: [], revision: 1 };
  const attempt = { id: "s", request_id: "submission-request", draft_revision: 1,
    artifact: "draft", status: "submitted", feedback: { type: "pending_review", criteria: [] } };
  authFetch.mockResolvedValueOnce(draft).mockReturnValueOnce(request)
    .mockResolvedValueOnce({ challenge, rubric, draft: null, attempts: [attempt], revision: 2 });
  render(<FutureSkillsJourney onBack={vi.fn()} initialChallenge="T01" />);
  fireEvent.click(await screen.findByRole("button", { name: "Review saved draft" }));
  const button = screen.getByRole("button", { name: "Submit saved draft" });
  fireEvent.click(button);
  fireEvent.click(button);
  expect(authFetch.mock.calls.filter(([url]) => url.endsWith("/submit"))).toHaveLength(1);
  await act(async () => { finish(attempt); });
  expect(await screen.findByText(/Pending human review/)).toBeInTheDocument();
});

test("persistent recommended detail requests the saved version", async () => {
  authFetch.mockResolvedValueOnce(challenge);
  render(<FutureSkillsJourney onBack={vi.fn()} initialChallenge="T01" initialVersion={1} readOnly />);
  expect(await screen.findByText("Check claims.")).toBeInTheDocument();
  expect(authFetch).toHaveBeenCalledWith("/api/future-skills/challenges/T01?version=1", undefined);
});

test("persistent catalog opens read-only challenge details", async () => {
  authFetch.mockImplementation(async (url) => {
    if (url.endsWith("/challenges")) return { challenges: [challenge] };
    if (url.endsWith("/challenges/T01?version=1")) return challenge;
    throw new Error("Unexpected request");
  });
  render(<FutureSkillsJourney onBack={vi.fn()} readOnly />);
  expect(screen.queryByRole("button", { name: "My Passport" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Skill Quests" }));
  fireEvent.click(await screen.findByRole("button", { name: "Browse all quests" }));
  fireEvent.click(await screen.findByRole("button", { name: "Explore quest" }));
  expect(await screen.findByText(/submissions are not available/i)).toBeInTheDocument();
  expect(screen.getByText("Check claims.")).toBeInTheDocument();
  expect(screen.queryByRole("textbox", { name: "Your written work" })).not.toBeInTheDocument();
  expect(authFetch).toHaveBeenCalledWith("/api/future-skills/challenges/T01?version=1");
});
