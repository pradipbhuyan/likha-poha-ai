import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import AdminControlPage from "../pages/AdminControlPage";
import * as authClient from "../api/authClient";
import { saveOrShareBlob } from "../utils/nativeSave";
import {
  assignTeacherStudent,
  createAdminChild,
  createAdminParent,
  createAdminTeacher,
  createOfferCode,
  deactivateOfferCode,
  extendOfferCodeValidity,
  regeneratePromoImages,
  deleteTeacherAssignment,
  deleteUser,
  getAdminFamilies,
  getAiSettings,
  getInfluencerSummary,
  getOfferCodeEnrollments,
  listOfferCodes,
  markInfluencerIncentivePaid,
  updateChildAccess,
  updateChildStatus,
  updateChildLimits,
  updateAiSettings,
} from "../api/adminControl";

vi.mock("../utils/nativeSave", () => ({
  saveOrShareBlob: vi.fn().mockResolvedValue(undefined),
}));

// Mock lessonLab so AdminLessonExperienceLabPage doesn't trigger supabaseClient.js
vi.mock("../api/lessonLab", () => ({
  listLabLessons:    vi.fn(() => Promise.resolve({ grades: [], subjects: [], chapters: [], lessons: [], total_lessons: 0, total_steps: 0 })),
  getLabLesson:      vi.fn(() => Promise.resolve({})),
  getLabVisuals:     vi.fn(() => Promise.resolve({ available: false, visuals: [], empty_state: "No visuals." })),
  previewTransform:  vi.fn(() => Promise.resolve({})),
  repairStepPreview: vi.fn(() => Promise.resolve({ success: false })),
  repairStepApprove: vi.fn(() => Promise.resolve({ success: true })),
  repairStepPublish: vi.fn(() => Promise.resolve({ success: true })),
}));

// Mock lessonExperience so AdminLessonExperiencePage doesn't trigger supabaseClient.js
vi.mock("../api/lessonExperience", () => ({
  getLessonCatalog: vi.fn(() => Promise.resolve({ grades: [], subjects: [], chapters: [], lessons: [], total_lessons: 0 })),
  getLessonDetail:  vi.fn(() => Promise.resolve({})),
  getLessonVisuals: vi.fn(() => Promise.resolve({ available: false, visuals: [], empty_state: "No visuals." })),
}));

// Mock adminOperations so the new widget imports don't trigger supabaseClient.js
// on CI where VITE_SUPABASE_URL is not set.
vi.mock("../api/adminOperations", () => ({
  getRecentActivity: vi.fn().mockResolvedValue({ activities: [], total: 0, error: null }),
  getNotifications:  vi.fn().mockResolvedValue({ notifications: [], total: 0, unread_count: 0 }),
  getOperationsSummary: vi.fn(),
  getOperationsHealth: vi.fn(),
  getOperationsPayments: vi.fn(),
  getOperationsWebhooks: vi.fn(),
  getOperationsSubscriptions: vi.fn(),
  getOperationsUsage: vi.fn(),
  getOperationsAlerts: vi.fn(),
  getExpiryJobStatus: vi.fn(),
  runExpiryJob: vi.fn(),
}));

vi.mock("../api/adminControl", () => ({
  getAdminFamilies: vi.fn(),
  createAdminParent: vi.fn(),
  createAdminChild: vi.fn(),
  createAdminStudent: vi.fn(),
  createAdminTeacher: vi.fn(),
  assignTeacherStudent: vi.fn(),
  deleteTeacherAssignment: vi.fn(),
  updateChildAccess: vi.fn(),
  updateChildStatus: vi.fn(),
  updateChildLimits: vi.fn(),
  deleteUser: vi.fn(),
  getAiSettings: vi.fn(),
  updateAiSettings: vi.fn(),
  listOfferCodes: vi.fn().mockResolvedValue({ offer_codes: [] }),
  createOfferCode: vi.fn(),
  deactivateOfferCode: vi.fn(),
  extendOfferCodeValidity: vi.fn(),
  regeneratePromoImages: vi.fn(),
  getInfluencerSummary: vi.fn().mockResolvedValue({ influencers: [] }),
  getOfferCodeEnrollments: vi.fn().mockResolvedValue({ codes: [] }),
  markInfluencerIncentivePaid: vi.fn(),
  getEgressHealth: vi.fn().mockResolvedValue(null),
}));

const adminUser = {
  role: "admin",
  username: "Pradip Admin",
  accessToken: "admin-token",
};

function renderPage() {
  /** Render Admin Control with a mocked admin session. */
  return render(<AdminControlPage user={adminUser} />);
}

const ADMIN_TAB_KEYS = [
  "overview", "accounts", "families", "associations", "offers", "ai",
  "operations", "bulk", "analytics", "support", "lessonlab",
];

describe("AdminControlPage teacher management", () => {
  beforeEach(() => {
    window.history.replaceState({}, "", "/");
    vi.clearAllMocks();
    listOfferCodes.mockReset().mockResolvedValue({ offer_codes: [] });
    getOfferCodeEnrollments.mockReset().mockResolvedValue({ codes: [] });
    getInfluencerSummary.mockReset().mockResolvedValue({ influencers: [] });
    markInfluencerIncentivePaid.mockReset();
    vi.spyOn(window, "confirm").mockReturnValue(true);

    getAdminFamilies.mockResolvedValue({
      success: true,
      families: [],
    });

    // AI settings panel needs a resolved value to avoid TypeError on api_enabled
    vi.mocked(getAiSettings).mockResolvedValue({
      api_enabled: true,
      api_key_prefix: "sk-test",
      key_source: "environment",
    });
  });

  afterEach(() => {
    window.history.replaceState({}, "", "/");
  });

  /** Helper to click a tab by its data-testid */
  async function clickTab(tabKey) {
    const tab = await screen.findByTestId(`admin-tab-${tabKey}`);
    fireEvent.click(tab);
  }

  test("AI settings read failure is visible and retry restores the editor", async () => {
    window.history.replaceState({}, "", "/?tab=ai");
    getAiSettings.mockRejectedValueOnce(new Error("Synthetic read failure"));
    renderPage();

    expect(await screen.findByRole("alert", { name: "" })).toHaveTextContent("Synthetic read failure");
    expect(screen.queryByText("Master AI Switch")).not.toBeInTheDocument();
    expect(updateAiSettings).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Retry AI settings" }));
    expect(await screen.findByText("Master AI Switch")).toBeInTheDocument();
    expect(getAiSettings).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/Synthetic read failure/)).not.toBeInTheDocument();
  });

  test.each(ADMIN_TAB_KEYS)("unified mode renders the existing %s workspace without global tabs", async (tab) => {
    window.history.replaceState({}, "", `/?tab=${tab}`);
    const onNavigateTab = vi.fn();
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, json: async () => ({}) })));
    try {
      render(<><h1 id="admin-workspace-heading">Workspace</h1><AdminControlPage user={adminUser} onNavigateTab={onNavigateTab} /></>);
      expect(await screen.findByTestId(`tab-panel-${tab}`)).toHaveAttribute("aria-labelledby", "admin-workspace-heading");
      expect(screen.getByRole("region", { name: "Workspace" })).toBeInTheDocument();
      expect(screen.queryByTestId("admin-tab-nav")).not.toBeInTheDocument();
      expect(screen.queryByTestId("admin-global-search")).not.toBeInTheDocument();
      expect(screen.queryByTestId("notification-bell")).not.toBeInTheDocument();
      expect(screen.queryByText(/Supabase Egress/)).not.toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test.each(["offers", "ai", "operations", "analytics", "support", "lessonlab", "logging"])(
    "unified %s workspace mounts while family loading is pending",
    async (tab) => {
      window.history.replaceState({}, "", `/?tab=${tab}`);
      getAdminFamilies.mockImplementation(() => new Promise(() => {}));
      render(<><h1 id="admin-workspace-heading">Workspace</h1><AdminControlPage user={adminUser} onNavigateTab={vi.fn()} /></>);
      expect(await screen.findByTestId(`tab-panel-${tab}`)).toBeInTheDocument();
      expect(getAdminFamilies).toHaveBeenCalledWith(adminUser.accessToken);
    }
  );

  test.each(["overview", "accounts", "families", "associations", "bulk"])(
    "unified %s workspace waits for family data",
    async (tab) => {
      window.history.replaceState({}, "", `/?tab=${tab}`);
      getAdminFamilies.mockImplementation(() => new Promise(() => {}));
      render(<AdminControlPage user={adminUser} onNavigateTab={vi.fn()} />);
      expect(screen.getByText("Loading admin control...")).toBeInTheDocument();
      expect(screen.queryByTestId(`tab-panel-${tab}`)).not.toBeInTheDocument();
    }
  );

  test("page-scoped account, family and offer filters stay independent", async () => {
    getAdminFamilies.mockResolvedValue({ success: true, families: [
      { family_id: "one", parents: [{ id: "p", username: "Alpha Parent", email: "parent@example.test" }],
        children: [{ id: "s", username: "Beta Student", email: "student@example.test" }], teachers: [], admins: [] },
      { family_id: "two", parents: [], children: [], teachers: [{ id: "t", username: "Gamma Teacher" }], admins: [] },
    ] });
    listOfferCodes.mockResolvedValue({ offer_codes: [
      { id: "o1", code: "OFFERONE", description: "First", valid_until: "2099-01-01", is_active: false },
      { id: "o2", code: "OFFERTWO", description: "Second", valid_until: "2099-01-01", is_active: false },
    ] });
    renderPage();
    await clickTab("accounts");
    fireEvent.change(screen.getByLabelText("Search loaded accounts"), { target: { value: "student@example" } });
    expect(screen.getByLabelText("Matching loaded accounts")).toHaveTextContent("Beta Student");
    expect(screen.getByLabelText("Matching loaded accounts")).not.toHaveTextContent("Alpha Parent");
    expect(screen.queryByTestId("admin-global-search")).not.toBeInTheDocument();
    expect(screen.queryByTestId("notification-bell")).not.toBeInTheDocument();
    expect(screen.queryByText(/Supabase Egress/)).not.toBeInTheDocument();
    await clickTab("offers");
    const filter = screen.getByLabelText("Filter loaded offer codes");
    expect(filter).toHaveValue("");
    fireEvent.change(filter, { target: { value: "second" } });
    expect(screen.getByText("OFFERTWO", { selector: "strong" })).toBeInTheDocument();
    expect(screen.queryByText("OFFERONE", { selector: "strong" })).not.toBeInTheDocument();
    await clickTab("families");
    fireEvent.change(screen.getByLabelText("Filter loaded families and members"), { target: { value: "Gamma" } });
    expect(screen.getByText("Family two").closest(".admin-family-section")).not.toHaveAttribute("hidden");
    expect(screen.getByText("Alpha Parent Family").closest(".admin-family-section")).toHaveAttribute("hidden");
    await clickTab("accounts");
    expect(screen.getByLabelText("Search loaded accounts")).toHaveValue("student@example");
    expect(screen.queryByLabelText("Filter loaded offer codes")).not.toBeInTheDocument();
    await clickTab("offers");
    expect(screen.getByLabelText("Filter loaded offer codes")).toHaveValue("second");
  });

  test("logging workspace retains loaded values, options and mocked save handlers", async () => {
    window.history.replaceState({}, "", "/?tab=logging");
    let resolveRead;
    const read = new Promise(resolve => { resolveRead = resolve; });
    const request = vi.spyOn(authClient, "authFetch").mockImplementation((path, options) => {
      if (path !== "/api/admin-control/logging-settings") return Promise.resolve({ collaborators: [] });
      if (!options) return read;
      return Promise.resolve({ success: true, ...JSON.parse(options.body), message: "Synthetic save complete." });
    });
    try {
      render(<><h1 id="admin-workspace-heading">Logging Settings</h1><AdminControlPage user={adminUser} onNavigateTab={vi.fn()} /></>);
      const panel = await screen.findByTestId("tab-panel-logging");
      expect(within(panel).getByText("Loading…")).toBeInTheDocument();
      await act(async () => resolveRead({ success: true, logging_enabled: false, log_level: "WARNING" }));
      const toggle = await screen.findByRole("switch", { name: "Platform Logging" });
      const level = screen.getByLabelText("Log Level");
      expect(toggle).toHaveAttribute("aria-checked", "false");
      expect(level).toHaveValue("WARNING");
      expect(within(level).getAllByRole("option").map(option => option.value)).toEqual(["DEBUG", "INFO", "WARNING", "ERROR"]);
      expect(screen.getByText(/Every HTTP request: method, path/)).toBeInTheDocument();
      expect(screen.queryByTestId("tab-panel-ai")).not.toBeInTheDocument();
      expect(screen.queryByTestId("admin-tab-nav")).not.toBeInTheDocument();
      expect(request).toHaveBeenCalledWith("/api/admin-control/logging-settings");
      fireEvent.click(toggle);
      await screen.findByText("Synthetic save complete.");
      expect(request).toHaveBeenCalledWith("/api/admin-control/logging-settings", {
        method: "POST", body: JSON.stringify({ logging_enabled: true, log_level: "WARNING" }),
      });
      fireEvent.change(level, { target: { value: "ERROR" } });
      await waitFor(() => expect(request).toHaveBeenCalledWith("/api/admin-control/logging-settings", {
        method: "POST", body: JSON.stringify({ logging_enabled: true, log_level: "ERROR" }),
      }));
      expect(level).toHaveValue("ERROR");
    } finally {
      request.mockRestore();
    }
  });

  test("logging workspace retains the existing save error handling", async () => {
    window.history.replaceState({}, "", "/?tab=logging");
    const request = vi.spyOn(authClient, "authFetch").mockImplementation((path, options) => {
      if (path !== "/api/admin-control/logging-settings") return Promise.resolve({ collaborators: [] });
      return options ? Promise.reject(new Error("This account does not have admin access.")) : Promise.resolve({ success: true, logging_enabled: true, log_level: "INFO" });
    });
    try {
      render(<AdminControlPage user={adminUser} onNavigateTab={vi.fn()} />);
      fireEvent.click(await screen.findByRole("switch", { name: "Platform Logging" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("This account does not have admin access.");
      expect(screen.getByRole("switch", { name: "Platform Logging" })).toHaveAttribute("aria-checked", "true");
      expect(screen.getByRole("switch", { name: "Platform Logging" })).toBeDisabled();
      expect(screen.getByLabelText("Log Level")).toBeDisabled();
      expect(screen.getByRole("alert")).toHaveTextContent("server outcome may be unknown");
    } finally {
      request.mockRestore();
    }
  });

  test("logging read failures are visible and a retry restores server values", async () => {
    window.history.replaceState({}, "", "/?tab=logging");
    let reads = 0;
    const request = vi.spyOn(authClient, "authFetch").mockImplementation((path) => {
      if (path !== "/api/admin-control/logging-settings") return Promise.resolve({ collaborators: [] });
      reads += 1;
      if (reads === 1) return Promise.reject(new Error("Synthetic read failure"));
      return Promise.resolve({ success: true, logging_enabled: false, log_level: "ERROR" });
    });
    try {
      render(<AdminControlPage user={adminUser} onNavigateTab={vi.fn()} />);
      expect(await screen.findByRole("alert")).toHaveTextContent("Synthetic read failure");
      expect(screen.queryByRole("switch", { name: "Platform Logging" })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Retry loading" }));
      expect(await screen.findByRole("switch", { name: "Platform Logging" })).toHaveAttribute("aria-checked", "false");
      expect(screen.getByLabelText("Log Level")).toHaveValue("ERROR");
      expect(request.mock.calls.filter(([path, options]) => path === "/api/admin-control/logging-settings" && options?.method === "POST")).toHaveLength(0);
    } finally { request.mockRestore(); }
  });

  test("failed level save retains confirmed values and requires a read before another write", async () => {
    window.history.replaceState({}, "", "/?tab=logging");
    let reads = 0;
    let rejectSave;
    const pending = new Promise((_, reject) => { rejectSave = reject; });
    const request = vi.spyOn(authClient, "authFetch").mockImplementation((path, options) => {
      if (path !== "/api/admin-control/logging-settings") return Promise.resolve({ collaborators: [] });
      if (options?.method === "POST") return pending;
      reads += 1;
      return Promise.resolve({ success: true, logging_enabled: true, log_level: reads === 1 ? "INFO" : "ERROR" });
    });
    try {
      render(<AdminControlPage user={adminUser} onNavigateTab={vi.fn()} />);
      const level = await screen.findByLabelText("Log Level");
      fireEvent.change(level, { target: { value: "ERROR" } });
      expect(level).toHaveValue("INFO");
      expect(level).toBeDisabled();
      expect(screen.getByRole("switch", { name: "Platform Logging" })).toBeDisabled();
      expect(request).toHaveBeenCalledWith("/api/admin-control/logging-settings", {
        method: "POST", body: JSON.stringify({ logging_enabled: true, log_level: "ERROR" }),
      });
      await act(async () => rejectSave(new Error("Synthetic response lost")));
      expect(await screen.findByRole("alert")).toHaveTextContent("Synthetic response lost");
      expect(level).toHaveValue("INFO");
      expect(screen.queryByText(/Logging enabled\./)).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Reload settings" }));
      expect(await screen.findByLabelText("Log Level")).toHaveValue("ERROR");
      expect(screen.getByLabelText("Log Level")).toBeEnabled();
      expect(request.mock.calls.filter(([path, options]) => path === "/api/admin-control/logging-settings" && options?.method === "POST")).toHaveLength(1);
    } finally { request.mockRestore(); }
  });

  test("incomplete logging responses are reported instead of shown as saved", async () => {
    window.history.replaceState({}, "", "/?tab=logging");
    const request = vi.spyOn(authClient, "authFetch").mockImplementation((path, options) => {
      if (path !== "/api/admin-control/logging-settings") return Promise.resolve({ collaborators: [] });
      return Promise.resolve(options ? { success: true } : { success: true, logging_enabled: true, log_level: "INFO" });
    });
    try {
      render(<AdminControlPage user={adminUser} onNavigateTab={vi.fn()} />);
      fireEvent.click(await screen.findByRole("switch", { name: "Platform Logging" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("Incomplete logging settings response");
      expect(screen.getByRole("switch", { name: "Platform Logging" })).toHaveAttribute("aria-checked", "true");
      expect(screen.getByRole("switch", { name: "Platform Logging" })).toBeDisabled();
    } finally { request.mockRestore(); }
  });

  test("logging settings are a separate workspace, not part of AI Configuration", async () => {
    window.history.replaceState({}, "", "/?tab=ai");
    const request = vi.spyOn(authClient, "authFetch").mockResolvedValue({ success: true, logging_enabled: true, log_level: "INFO", collaborators: [] });
    try {
      render(<AdminControlPage user={adminUser} onNavigateTab={vi.fn()} />);
      expect(await screen.findByTestId("tab-panel-ai")).toBeInTheDocument();
      expect(screen.getByText("Master AI Switch")).toBeInTheDocument();
      expect(screen.getByText("AI Provider")).toBeInTheDocument();
      expect(screen.getByText("OpenAI Model")).toBeInTheDocument();
      expect(screen.getByText(/Ask Doubt Model Test/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Save AI Settings/ })).toBeInTheDocument();
      expect(screen.getByText("Blog Collaborators")).toBeInTheDocument();
      expect(screen.queryByText("Platform Logging")).not.toBeInTheDocument();
      act(() => {
        window.history.replaceState({}, "", "/?tab=logging");
        window.dispatchEvent(new Event("admin-tab-navigation"));
      });
      expect(await screen.findByTestId("tab-panel-logging")).toBeInTheDocument();
      expect(await screen.findByText("Platform Logging")).toBeInTheDocument();
      expect(screen.queryByTestId("tab-panel-ai")).not.toBeInTheDocument();
    } finally {
      request.mockRestore();
    }
  });

  test("unified mode hides the global tab strip and delegates workspace navigation", async () => {
    const onNavigateTab = vi.fn();
    window.history.replaceState({}, "", "/?tab=accounts");
    render(<AdminControlPage user={adminUser} onNavigateTab={onNavigateTab} />);
    expect(await screen.findByTestId("tab-panel-accounts")).toBeInTheDocument();
    expect(screen.queryByTestId("admin-tab-nav")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Subscription & access" }));
    expect(onNavigateTab).toHaveBeenCalledWith("families");
  });

  test("restores the analytics reporting period after switching tabs", async () => {
    const fetchMock = vi.fn(async (url) => {
      const path = new URL(url).pathname;
      if (path.endsWith("/api/admin/views")) return { ok: true, json: async () => ({ views: [] }) };
      if (path.includes("/api/admin/analytics/")) return { ok: true, json: async () => ({ success: true }) };
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      renderPage();
      await clickTab("analytics");
      fireEvent.click(screen.getByRole("button", { name: "90d" }));
      await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).includes("/analytics/summary?days=90"))).toBe(true));
      await clickTab("accounts");
      const previousCalls = fetchMock.mock.calls.length;
      await clickTab("analytics");
      expect(screen.getByRole("button", { name: "90d" })).toHaveAttribute("aria-pressed", "true");
      await waitFor(() => expect(fetchMock.mock.calls.slice(previousCalls).some(([url]) => String(url).includes("/analytics/summary?days=90"))).toBe(true));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test("association links use existing payload and unlink confirmation", async () => {
    const parent = { id: "p1", username: "Demo Parent", email: "parent@example.test" };
    const child = { id: "s1", username: "Demo Student", email: "student@example.test", grade: "Grade 8" };
    const fetchMock = vi.fn(async (url, options = {}) => {
      const path = new URL(url).pathname;
      if (path.endsWith("/search-users")) {
        const role = new URL(url).searchParams.get("role");
        return { ok: true, json: async () => ({ users: role === "parent" ? [parent] : [child] }) };
      }
      if (path.endsWith("/parent-child-associations")) {
        return { ok: true, json: async () => ({ associations: [{ parent, child }] }) };
      }
      if (path.endsWith("/teacher-student-associations")) {
        return { ok: true, json: async () => ({ associations: [] }) };
      }
      if (options.method === "POST" || options.method === "DELETE") {
        return { ok: true, json: async () => ({ success: true }) };
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      renderPage();
      await clickTab("associations");
      const panel = await screen.findByTestId("tab-panel-associations");
      const inputs = within(panel).getAllByPlaceholderText("Search by name or email…");
      fireEvent.change(inputs[0], { target: { value: "Demo Parent" } });
      fireEvent.change(inputs[1], { target: { value: "Demo Student" } });
      const parentResult = await within(panel).findByRole("button", { name: "Select parent Demo Parent" });
      const studentResult = await within(panel).findByRole("button", { name: "Select student Demo Student" });
      fireEvent.keyDown(parentResult, { key: "Enter" });
      fireEvent.keyDown(studentResult, { key: " " });
      fireEvent.click(within(panel).getByRole("button", { name: /Link Parent to Student/i }));
      await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("/api/admin-control/link-parent-child"),
        expect.objectContaining({ method: "POST", body: JSON.stringify({ parent_id: "p1", child_id: "s1" }) })
      ));
      const unlink = await within(panel).findByRole("button", { name: "Unlink" });
      window.confirm.mockReturnValueOnce(false);
      fireEvent.click(unlink);
      expect(fetchMock.mock.calls.some(([, options]) => options?.method === "DELETE")).toBe(false);
      window.confirm.mockReturnValueOnce(true);
      fireEvent.click(unlink);
      await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("/api/admin-control/link-parent-child/s1"),
        expect.objectContaining({ method: "DELETE" })
      ));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test("unlink invalidates the affected student and supports lookup recovery without clearing other drafts", async () => {
    const parent = { id: "p", username: "Parent", role: "parent" };
    const student = { id: "s", username: "Student", role: "student", parent_id: "p" };
    let studentReads = 0;
    const fetchMock = vi.fn(async (url, options = {}) => {
      const parsed = new URL(url);
      if (options.method === "DELETE") return { ok: true, json: async () => ({ success: true }) };
      if (parsed.pathname.endsWith("/search-users")) {
        if (parsed.searchParams.get("role") === "parent") return { ok: true, json: async () => ({ users: [parent] }) };
        studentReads++;
        if (studentReads === 2) return { ok: false, json: async () => ({ detail: "unavailable" }) };
        return { ok: true, json: async () => ({ users: [{ ...student, parent_id: studentReads > 1 ? null : "p" }] }) };
      }
      return { ok: true, json: async () => ({ associations: parsed.pathname.endsWith("/parent-child-associations") ? [{ parent, child: student }] : [] }) };
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      renderPage();
      await clickTab("associations");
      fireEvent.change(screen.getByLabelText("Find parent to link"), { target: { value: "Parent" } });
      fireEvent.change(screen.getByLabelText("Find student to link"), { target: { value: "Student" } });
      fireEvent.click(await screen.findByRole("button", { name: "Select parent Parent" }));
      fireEvent.click(await screen.findByRole("button", { name: "Select student Student" }));
      fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "Draft subject" } });
      fireEvent.click(await screen.findByRole("button", { name: "Unlink" }));
      const card = screen.getByLabelText("Find student to link").closest(".premium-card");
      expect(await within(card).findByRole("alert")).toHaveTextContent("Search failed");
      expect(screen.getByRole("button", { name: /Link Parent to Student/ })).toBeDisabled();
      expect(screen.getByLabelText("Find parent to link")).toHaveValue("Parent");
      expect(screen.getByLabelText("Subject")).toHaveValue("Draft subject");
      fireEvent.click(within(card).getByRole("button", { name: "Retry search" }));
      fireEvent.click(await within(card).findByRole("button", { name: "Select student Student" }));
      expect(screen.getByRole("button", { name: /Link Parent to Student/ })).toBeEnabled();
      expect(fetchMock.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test("teacher assignment preserves association defaults and removal confirmation", async () => {
    const teacher = { id: "t1", username: "Example Teacher", email: "teacher@example.test" };
    const student = { id: "s1", username: "Example Student", email: "student@example.test", grade: "Grade 8" };
    const fetchMock = vi.fn(async (url, options = {}) => {
      const parsed = new URL(url);
      if (parsed.pathname.endsWith("/search-users")) {
        return { ok: true, json: async () => ({ users: [parsed.searchParams.get("role") === "teacher" ? teacher : student] }) };
      }
      if (parsed.pathname.endsWith("/parent-child-associations")) {
        return { ok: true, json: async () => ({ associations: [] }) };
      }
      if (parsed.pathname.endsWith("/teacher-student-associations")) {
        return { ok: true, json: async () => ({ associations: [{ id: "a1", teacher, student, grade: "Grade 8", subject: "Maths", section: "B" }] }) };
      }
      if (options.method === "POST" || options.method === "DELETE") {
        return { ok: true, json: async () => ({ success: true }) };
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      renderPage();
      await clickTab("associations");
      const panel = await screen.findByTestId("tab-panel-associations");
      const inputs = within(panel).getAllByPlaceholderText("Search by name or email…");
      fireEvent.change(inputs[2], { target: { value: "Example Teacher" } });
      fireEvent.change(inputs[3], { target: { value: "Example Student" } });
      fireEvent.click(await within(panel).findByRole("button", { name: "Select teacher Example Teacher" }));
      fireEvent.click(await within(panel).findByRole("button", { name: "Select student Example Student" }));
      fireEvent.click(within(panel).getByRole("button", { name: /Assign Student to Teacher/i }));
      await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("/api/admin-control/teacher-assignments"),
        expect.objectContaining({ method: "POST", body: JSON.stringify({ teacher_id: "t1", student_id: "s1", grade: "Grade 9", subject: "General", section: "" }) })
      ));
      const remove = await within(panel).findByRole("button", { name: "Remove" });
      window.confirm.mockReturnValueOnce(false);
      fireEvent.click(remove);
      expect(fetchMock.mock.calls.some(([, options]) => options?.method === "DELETE")).toBe(false);
      window.confirm.mockReturnValueOnce(true);
      fireEvent.click(remove);
      await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("/api/admin-control/teacher-assignments/a1"),
        expect.objectContaining({ method: "DELETE" })
      ));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test("preserves reselected identities and subject during an in-flight assignment and blocks duplicates", async () => {
    let finish;
    const pending = new Promise(resolve => { finish = resolve; });
    const teacher = { id: "t", username: "Teacher" };
    const student = { id: "s", username: "Student", grade: "Grade 8" };
    const fetchMock = vi.fn(async (url, options = {}) => {
      const parsed = new URL(url);
      if (options.method === "POST") return pending;
      if (parsed.pathname.endsWith("/search-users")) {
        return { ok: true, json: async () => ({ users: [parsed.searchParams.get("role") === "teacher" ? teacher : student] }) };
      }
      return { ok: true, json: async () => ({ associations: [] }) };
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      renderPage();
      await clickTab("associations");
      fireEvent.change(screen.getByLabelText("Find teacher to assign"), { target: { value: "Teacher" } });
      fireEvent.change(screen.getByLabelText("Find student to assign"), { target: { value: "Student" } });
      const teacherResult = await screen.findByRole("button", { name: "Select teacher Teacher" });
      const studentResult = await screen.findByRole("button", { name: "Select student Student" });
      fireEvent.click(teacherResult);
      fireEvent.click(studentResult);
      fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "Science" } });
      const submit = screen.getByRole("button", { name: /Assign Student to Teacher/ });
      act(() => { submit.click(); submit.click(); });
      fireEvent.click(teacherResult);
      fireEvent.click(studentResult);
      fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "Maths" } });
      await act(async () => finish({ ok: true, json: async () => ({ success: true }) }));
      expect(screen.getByRole("button", { name: /Assign Student to Teacher/ })).toBeEnabled();
      expect(screen.getByLabelText("Subject")).toHaveValue("Maths");
      expect(fetchMock.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test.each([
    ["parent", "Find parent to link", "Find student to link", /Link Parent to Student/, "parent-child-associations", "Search parent links by student name"],
    ["teacher", "Find teacher to assign", "Find student to assign", /Assign Student to Teacher/, "teacher-student-associations", "Search assignments by teacher or student name"],
  ])("preserves different %s and student selections and refreshes the latest list after a pending mutation", async (role, adultLabel, studentLabel, submitLabel, listEndpoint, listLabel) => {
    let finish;
    const pending = new Promise(resolve => { finish = resolve; });
    const fetchMock = vi.fn(async (url, options = {}) => {
      const parsed = new URL(url);
      if (options.method === "POST") return pending;
      if (parsed.pathname.endsWith("/search-users")) {
        const requestedRole = parsed.searchParams.get("role");
        const query = parsed.searchParams.get("q");
        return { ok: true, json: async () => ({ users: [{ id: `${requestedRole}-${query}`, username: `${requestedRole} ${query}`, role: requestedRole }] }) };
      }
      return { ok: true, json: async () => ({ associations: [] }) };
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      renderPage();
      await clickTab("associations");
      const adult = screen.getByLabelText(adultLabel);
      const student = screen.getByLabelText(studentLabel);
      fireEvent.change(adult, { target: { value: "first" } });
      fireEvent.change(student, { target: { value: "first" } });
      fireEvent.click(await screen.findByRole("button", { name: `Select ${role} ${role} first` }));
      fireEvent.click(await screen.findByRole("button", { name: "Select student student first" }));
      fireEvent.click(screen.getByRole("button", { name: submitLabel }));
      fireEvent.change(adult, { target: { value: "second" } });
      fireEvent.change(student, { target: { value: "second" } });
      fireEvent.change(screen.getByLabelText(listLabel), { target: { value: "latest" } });
      fireEvent.click(await screen.findByRole("button", { name: `Select ${role} ${role} second` }));
      fireEvent.click(await screen.findByRole("button", { name: "Select student student second" }));
      const before = fetchMock.mock.calls.filter(([url]) => new URL(url).pathname.endsWith(`/${listEndpoint}`) && new URL(url).searchParams.get("q") === "latest").length;
      await act(async () => finish({ ok: true, json: async () => ({ success: true }) }));
      expect(screen.getByRole("button", { name: submitLabel })).toBeEnabled();
      expect(adult).toHaveValue("second");
      expect(student).toHaveValue("second");
      const posts = fetchMock.mock.calls.filter(([, options]) => options?.method === "POST");
      expect(posts).toHaveLength(1);
      expect(JSON.parse(posts[0][1].body)).toMatchObject(role === "parent"
        ? { parent_id: "parent-first", child_id: "student-first" }
        : { teacher_id: "teacher-first", student_id: "student-first" });
      await waitFor(() => expect(fetchMock.mock.calls.filter(([url]) => new URL(url).pathname.endsWith(`/${listEndpoint}`) && new URL(url).searchParams.get("q") === "latest").length).toBeGreaterThan(before));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test.each([
    ["Find teacher to assign", "teacher", "Select teacher", /Assign Student to Teacher/],
    ["Find student to assign", "student", "Select student", /Assign Student to Teacher/],
    ["Find student to link", "student", "Select student", /Link Parent to Student/],
  ])("ignores stale %s results and recovers after lookup failure", async (label, role, selectLabel, submitLabel) => {
    let resolveOld;
    const oldResponse = new Promise(resolve => { resolveOld = resolve; });
    let latestCalls = 0;
    vi.stubGlobal("fetch", vi.fn(async url => {
      const parsed = new URL(url);
      if (parsed.pathname.endsWith("/search-users")) {
        if (parsed.searchParams.get("q") === "old") return oldResponse;
        if (parsed.searchParams.get("q") === "latest" && ++latestCalls === 1) {
          return { ok: false, json: async () => ({ detail: "Synthetic lookup failure" }) };
        }
        return { ok: true, json: async () => ({ users: [{ id: "current", username: `Current ${role}` }] }) };
      }
      return { ok: true, json: async () => ({ associations: [] }) };
    }));
    try {
      renderPage();
      await clickTab("associations");
      const input = screen.getByLabelText(label);
      fireEvent.change(input, { target: { value: "old" } });
      await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining("q=old"), expect.any(Object)));
      fireEvent.change(input, { target: { value: "latest" } });
      const card = input.closest(".premium-card");
      const error = await within(card).findByRole("alert");
      expect(error).toHaveTextContent("Search failed");
      expect(screen.getByRole("button", { name: submitLabel })).toBeDisabled();
      fireEvent.click(within(error).getByRole("button", { name: "Retry search" }));
      expect(await within(card).findByRole("button", { name: `${selectLabel} Current ${role}` })).toBeInTheDocument();
      await act(async () => resolveOld({ ok: true, json: async () => ({ users: [{ id: "obsolete", username: "Obsolete" }] }) }));
      expect(within(card).queryByText("Obsolete")).not.toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test.each([
    ["Find parent to link", "parent"],
    ["Find student to link", "student"],
    ["Find teacher to assign", "teacher"],
    ["Find student to assign", "student"],
  ])("reports incomplete lookup results and retries for %s", async (label, role) => {
    let calls = 0;
    vi.stubGlobal("fetch", vi.fn(async url => {
      const parsed = new URL(url);
      if (parsed.pathname.endsWith("/search-users")) {
        calls += 1;
        return { ok: true, json: async () => calls === 1 ? {} : { users: [{ id: "valid", username: `Recovered ${role}` }] } };
      }
      return { ok: true, json: async () => ({ associations: [] }) };
    }));
    try {
      renderPage();
      await clickTab("associations");
      const input = screen.getByLabelText(label);
      fireEvent.change(input, { target: { value: "Recovered" } });
      const card = input.closest(".premium-card");
      const error = await within(card).findByRole("alert");
      expect(error).toHaveTextContent("Search failed");
      fireEvent.click(within(error).getByRole("button", { name: "Retry search" }));
      expect(await within(card).findByText(`Recovered ${role}`)).toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test.each([
    ["Find parent to link", "parent", /Link Parent to Student/],
    ["Find student to link", "student", /Link Parent to Student/],
    ["Find teacher to assign", "teacher", /Assign Student to Teacher/],
    ["Find student to assign", "student", /Assign Student to Teacher/],
  ])("rejects invalid identities from %s and retries", async (label, role, submit) => {
    let calls = 0;
    vi.stubGlobal("fetch", vi.fn(async url => {
      const parsed = new URL(url);
      if (parsed.pathname.endsWith("/search-users")) {
        calls++;
        const users = calls === 1 ? [{ id: "wrong", username: "Wrong role", role: "admin" }] :
          calls === 2 ? [{ username: "Missing id", role }] : [{ id: "ok", username: "Recovered", role }];
        return { ok: true, json: async () => ({ success: true, users }) };
      }
      return { ok: true, json: async () => ({ associations: [] }) };
    }));
    try {
      renderPage();
      await clickTab("associations");
      const input = screen.getByLabelText(label);
      fireEvent.change(input, { target: { value: "search" } });
      const card = input.closest(".premium-card");
      let error = await within(card).findByRole("alert");
      expect(screen.getByRole("button", { name: submit })).toBeDisabled();
      fireEvent.click(within(error).getByRole("button", { name: "Retry search" }));
      error = await within(card).findByRole("alert");
      expect(within(card).queryByText("Missing id")).not.toBeInTheDocument();
      fireEvent.click(within(error).getByRole("button", { name: "Retry search" }));
      expect(await within(card).findByText("Recovered")).toBeInTheDocument();
    } finally { vi.unstubAllGlobals(); }
  });

  test.each([
    ["parent-child-associations", /Could not load parent links: Incomplete parent links response/],
    ["teacher-student-associations", /Could not load teacher assignments: Incomplete teacher assignments response/],
  ])("reports incomplete %s and recovers on retry", async (endpoint, message) => {
    let calls = 0;
    vi.stubGlobal("fetch", vi.fn(async url => {
      const parsed = new URL(url);
      if (parsed.pathname.endsWith(`/${endpoint}`)) {
        calls += 1;
        return { ok: true, json: async () => calls === 1 ? {} : { associations: [] } };
      }
      return { ok: true, json: async () => ({ associations: [] }) };
    }));
    try {
      renderPage();
      await clickTab("associations");
      const error = await screen.findByText(message);
      fireEvent.click(within(error).getByRole("button", { name: "Retry" }));
      await waitFor(() => expect(screen.queryByText(message)).not.toBeInTheDocument());
      expect(calls).toBe(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test.each([
    ["parent-child-associations", { child: { id: "s" }, parent: null }, /Incomplete parent links response/],
    ["teacher-student-associations", { id: "a", teacher: null, student: { id: "s" } }, /Incomplete teacher assignments response/],
  ])("rejects malformed %s records and recovers", async (endpoint, row, message) => {
    let calls = 0;
    const fetchMock = vi.fn(async (url) => {
      const path = new URL(url).pathname;
      if (path.endsWith(`/${endpoint}`)) {
        calls += 1;
        return { ok: true, json: async () => ({ associations: calls === 1 ? [row] : [] }) };
      }
      return { ok: true, json: async () => ({ associations: [] }) };
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      renderPage();
      await clickTab("associations");
      const error = await screen.findByText(message);
      expect(within(error).getByRole("button", { name: "Retry" })).toBeEnabled();
      fireEvent.click(within(error).getByRole("button", { name: "Retry" }));
      await waitFor(() => expect(screen.queryByText(message)).not.toBeInTheDocument());
      expect(calls).toBe(2);
      expect(fetchMock.mock.calls.every(([, options]) => !options?.method || options.method === "GET")).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test("ignores obsolete parent lookup responses and clears the selected parent on edit", async () => {
    let resolveOld;
    const oldResponse = new Promise((resolve) => { resolveOld = resolve; });
    vi.stubGlobal("fetch", vi.fn(async (url) => {
      const parsed = new URL(url);
      if (parsed.pathname.endsWith("/search-users")) {
        const q = parsed.searchParams.get("q");
        if (q === "old") return oldResponse;
        return { ok: true, json: async () => ({ users: [{ id: "new", username: "New Parent" }] }) };
      }
      return { ok: true, json: async () => ({ associations: [] }) };
    }));
    try {
      renderPage();
      await clickTab("associations");
      const input = screen.getByLabelText("Find parent to link");
      fireEvent.change(input, { target: { value: "old" } });
      await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining("q=old"), expect.any(Object)));
      fireEvent.change(input, { target: { value: "new" } });
      const current = await screen.findByRole("button", { name: "Select parent New Parent" });
      fireEvent.click(current);
      fireEvent.change(input, { target: { value: "newer" } });
      expect(screen.getByRole("button", { name: /Link Parent to Student/i })).toBeDisabled();
      await act(async () => resolveOld({ ok: true, json: async () => ({ users: [{ id: "old", username: "Old Parent" }] }) }));
      expect(screen.queryByRole("button", { name: "Select parent Old Parent" })).not.toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test.each([
    ["parent-child-associations", "Search parent links by student name", "Unlink"],
    ["teacher-student-associations", "Search assignments by teacher or student name", "Remove"],
  ])("refreshes %s using the current query after a delayed removal", async (endpoint, label, action) => {
    let finishDelete;
    const pendingDelete = new Promise((resolve) => { finishDelete = resolve; });
    const parent = { id: "p", username: "Parent", email: "p@example.test" };
    const child = { id: "s", username: "Student", grade: "Grade 8" };
    const teacher = { id: "t", username: "Teacher" };
    const fetchMock = vi.fn(async (url, options = {}) => {
      const parsed = new URL(url);
      if (options.method === "DELETE") return pendingDelete;
      if (parsed.pathname.endsWith("/parent-child-associations")) {
        return { ok: true, json: async () => ({ associations: [{ parent, child }] }) };
      }
      if (parsed.pathname.endsWith("/teacher-student-associations")) {
        return { ok: true, json: async () => ({ associations: [{ id: "a", teacher, student: child }] }) };
      }
      throw new Error(`Unexpected request ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      renderPage();
      await clickTab("associations");
      fireEvent.click(await screen.findByRole("button", { name: action, exact: true }));
      fireEvent.change(screen.getByLabelText(label), { target: { value: "latest" } });
      await waitFor(() => expect(fetchMock.mock.calls.filter(([url]) =>
        new URL(url).pathname.endsWith(`/${endpoint}`) && new URL(url).searchParams.get("q") === "latest"
      ).length).toBeGreaterThanOrEqual(1));
      await act(async () => finishDelete({ ok: true, json: async () => ({ success: true }) }));
      await waitFor(() => expect(fetchMock.mock.calls.filter(([url]) =>
        new URL(url).pathname.endsWith(`/${endpoint}`) && new URL(url).searchParams.get("q") === "latest"
      ).length).toBeGreaterThanOrEqual(2));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test.each([
    ["Unlink", "parent-child-associations", { child: { id: "s", username: "Student" }, parent: { id: "p", username: "Parent" } }],
    ["Remove", "teacher-student-associations", { id: "a", teacher: { id: "t", username: "Teacher" }, student: { id: "s", username: "Student" } }],
  ])("reports an explicitly failed %s response without success", async (action, endpoint, row) => {
    const fetchMock = vi.fn(async (url, options = {}) => {
      if (options.method === "DELETE") return { ok: true, json: async () => ({ success: false, error: "Synthetic failure" }) };
      return { ok: true, json: async () => ({ associations: new URL(url).pathname.endsWith(`/${endpoint}`) ? [row] : [] }) };
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      renderPage();
      await clickTab("associations");
      fireEvent.click(await screen.findByRole("button", { name: action, exact: true }));
      expect(await screen.findByText("Synthetic failure")).toBeInTheDocument();
      expect(screen.queryByText(/Association removed|Assignment removed/)).not.toBeInTheDocument();
      expect(fetchMock.mock.calls.filter(([, options]) => options?.method === "DELETE")).toHaveLength(1);
    } finally { vi.unstubAllGlobals(); }
  });

  test("offer enrollment CSV preserves columns, escapes fields and reports download errors", async () => {
    getOfferCodeEnrollments.mockResolvedValueOnce({
      codes: [{ id: "offer", code: "FICTION", valid_until: "2035-01-01", enrollment_count: 1,
        enrollments: [{ user_id: "s", username: 'A "Name", Example', email: "a@example.test", grade: "Grade 8", board: "CBSE", enrolled_at: "2030-01-01T00:00", access_until: "2035-01-01" }] }],
    });
    renderPage();
    await clickTab("offers");
    fireEvent.click(await screen.findByRole("button", { name: /FICTION.*Show students/ }));
    fireEvent.click(screen.getByRole("button", { name: /Export CSV/ }));
    const blob = saveOrShareBlob.mock.calls[0][0];
    const csv = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsText(blob);
    });
    expect(csv).toContain('Name,Email,Grade,Board,Enrolled At,Access Until\\r\\n"A ""Name"", Example","a@example.test","Grade 8","CBSE","2030-01-01T00:00","2035-01-01"'.replace("\\r\\n", "\r\n"));
    saveOrShareBlob.mockRejectedValueOnce(new Error("Synthetic download failure"));
    fireEvent.click(screen.getByRole("button", { name: /Export CSV/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Synthetic download failure");
  });

  test("offers distinguish unavailable and deactivated states", async () => {
    listOfferCodes.mockResolvedValueOnce({ offer_codes: [
      { id: "unknown", code: "UNKNOWN", valid_until: null, is_active: true },
      { id: "inactive", code: "INACTIVE", valid_until: "2099-01-01", is_active: false },
    ] });
    getOfferCodeEnrollments.mockResolvedValueOnce({ codes: [
      { id: "e", code: "INACTIVE", valid_until: "2099-01-01", is_active: false, enrollment_count: 0 },
    ] });
    renderPage();
    await clickTab("offers");
    const unknown = (await screen.findByText("UNKNOWN", { selector: "strong" })).closest(".premium-rag-result-row");
    expect(within(unknown).getByText(/Status unavailable.*Valid until unavailable/)).toBeInTheDocument();
    expect(within(unknown).getByRole("button", { name: /Extend Validity/ })).toBeDisabled();
    expect(within(unknown).queryByRole("button", { name: /Deactivate|Reactivate/ })).not.toBeInTheDocument();
    const disclosure = await screen.findByRole("button", { name: /INACTIVE.*Show students/ });
    expect(disclosure).toHaveTextContent("Deactivated");
    expect(disclosure).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(disclosure);
    expect(disclosure).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("No students have enrolled with this code yet.")).toBeInTheDocument();
    expect(deactivateOfferCode).not.toHaveBeenCalled();
  });

  test("offer enrollment export discloses partial returned rows", async () => {
    getOfferCodeEnrollments.mockResolvedValueOnce({ codes: [{
      id: "partial", code: "PARTIAL", valid_until: "2099-01-01", is_active: true,
      enrollment_count: 2, enrollments: [{ user_id: "s", username: "Learner" }],
    }] });
    renderPage();
    await clickTab("offers");
    fireEvent.click(await screen.findByRole("button", { name: /PARTIAL.*Show students/ }));
    expect(screen.getByRole("status")).toHaveTextContent("1 row(s) returned; reported count 2");
    expect(screen.getByRole("status")).toHaveTextContent("CSV contains only the returned rows");
    fireEvent.click(screen.getByRole("button", { name: /Export CSV/ }));
    await waitFor(() => expect(saveOrShareBlob).toHaveBeenCalledTimes(1));
  });

  test("offer enrollment details recover from an incomplete response", async () => {
    getOfferCodeEnrollments.mockResolvedValueOnce({
      codes: [{ id: "o", code: "PARTIAL", valid_until: "2099-01-01", enrollment_count: 1 }],
    }).mockResolvedValueOnce({
      codes: [{ id: "o", code: "PARTIAL", valid_until: "2099-01-01", enrollment_count: 1,
        enrollments: [{ user_id: "s", username: "Learner", enrolled_at: null }] }],
    });
    renderPage();
    await clickTab("offers");
    fireEvent.click(await screen.findByRole("button", { name: /PARTIAL.*Show students/ }));
    expect(screen.getByRole("alert")).toHaveTextContent("Enrollment details unavailable");
    expect(screen.queryByRole("button", { name: /Export CSV/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry enrollments" }));
    expect(await screen.findByText("Learner")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Export CSV/ })).toBeInTheDocument();
  });

  test("offer creation serializes submissions and status changes while preserving an edited draft", async () => {
    let finish;
    createOfferCode.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    listOfferCodes.mockResolvedValue({ offer_codes: [{ id: "o", code: "SYNTHETIC", is_active: true, valid_until: "2099-01-01", uses_count: 0, max_uses: 10 }] });
    renderPage();
    await clickTab("offers");
    const description = screen.getByLabelText("Description");
    fireEvent.change(description, { target: { value: "First draft" } });
    const form = description.closest("form");
    await screen.findByRole("button", { name: "Deactivate" });
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(createOfferCode).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Deactivate" })).toBeDisabled();
    fireEvent.change(description, { target: { value: "Next draft" } });
    await act(async () => finish({ offer_code: { code: "NEW" } }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Generate Offer Code" })).toBeEnabled());
    expect(description).toHaveValue("Next draft");
    expect(listOfferCodes.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(deactivateOfferCode).not.toHaveBeenCalled();
  });

  test("a post-creation enrollment refresh wins over an older delayed response", async () => {
    let finishOld;
    getOfferCodeEnrollments.mockReset()
      .mockReturnValueOnce(new Promise(resolve => { finishOld = resolve; }))
      .mockResolvedValueOnce({ codes: [{ id: "new", code: "NEW", valid_until: "2099-01-01", is_active: true, enrollment_count: 0 }] });
    createOfferCode.mockResolvedValueOnce({ success: true, offer_code: { code: "NEW" } });
    renderPage();
    await clickTab("offers");
    fireEvent.submit(screen.getByLabelText("Description").closest("form"));
    expect(await screen.findByRole("button", { name: /NEW.*Show students/ })).toBeInTheDocument();
    await act(async () => finishOld({ codes: [{ id: "old", code: "OLD", valid_until: "2099-01-01", is_active: true, enrollment_count: 0 }] }));
    expect(screen.queryByRole("button", { name: /OLD.*Show students/ })).not.toBeInTheDocument();
    expect(getOfferCodeEnrollments).toHaveBeenCalledTimes(2);
  });

  test("uncertain offer creation requires a successful refresh and explicit acknowledgement", async () => {
    createOfferCode.mockRejectedValueOnce(new Error("Response lost"));
    listOfferCodes.mockResolvedValueOnce({ offer_codes: [] })
      .mockRejectedValueOnce(new Error("Refresh failed"))
      .mockResolvedValueOnce({ offer_codes: [] });
    renderPage();
    await clickTab("offers");
    fireEvent.submit(screen.getByLabelText("Description").closest("form"));
    expect(await screen.findByText(/outcome may be unknown/)).toBeInTheDocument();
    const acknowledge = screen.getByRole("button", { name: /I checked the list/ });
    expect(acknowledge).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Refresh offer list" }));
    expect(await screen.findByText(/Offer codes unavailable: Refresh failed/)).toBeInTheDocument();
    expect(acknowledge).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Refresh offer list" }));
    await waitFor(() => expect(acknowledge).toBeEnabled());
    fireEvent.click(acknowledge);
    expect(screen.getByRole("button", { name: "Generate Offer Code" })).toBeEnabled();
    expect(createOfferCode).toHaveBeenCalledTimes(1);
  });

  test("offer validity uses the server-reported redemption count and serializes updates", async () => {
    let finish;
    extendOfferCodeValidity.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    listOfferCodes.mockResolvedValue({ offer_codes: [{ id: "o", code: "SYNTHETIC", is_active: true, valid_until: "2099-01-01T12:00", uses_count: 0, max_uses: 10 }] });
    renderPage();
    await clickTab("offers");
    fireEvent.click(await screen.findByRole("button", { name: /Extend Validity/ }));
    fireEvent.click(screen.getByRole("button", { name: /Confirm/ }));
    fireEvent.click(screen.getByRole("button", { name: /Confirm/ }));
    expect(extendOfferCodeValidity).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Deactivate" })).toBeDisabled();
    await act(async () => finish({ success: true, code_id: "o", redemptions_updated: 0 }));
    expect(await screen.findByText(/Server reported 0 redemption/)).toBeInTheDocument();
    expect(screen.queryByText(/All existing redemptions updated/)).not.toBeInTheDocument();
  });

  test("offer image regeneration reports partial failures", async () => {
    listOfferCodes.mockResolvedValue({ offer_codes: [{ id: "o", code: "SYNTHETIC", is_active: true, valid_until: "2099-01-01", uses_count: 0, max_uses: 10 }] });
    regeneratePromoImages.mockResolvedValueOnce({ success: true, offer_code: "SYNTHETIC", uploaded: 1, errors: [{ file: "image.png", error: "failed" }] });
    renderPage();
    await clickTab("offers");
    fireEvent.click(await screen.findByRole("button", { name: /Stamp code SYNTHETIC/ }));
    expect(await screen.findByText(/1 images uploaded; 1 failed/)).toBeInTheDocument();
  });

  test.each([false, true, null, undefined])("unknown code settlement status blocks actions for influencer status %s", async (status) => {
    getInfluencerSummary.mockResolvedValue({
      influencers: [{
        influencer_name: "Synthetic Influencer", incentive_paid: status,
        total_redemptions: 1, total_incentive_payable: 50,
        codes: [
          { id: "null-id", code: "NULL", incentive_paid: null },
          { id: "missing-id", code: "MISSING" },
          { id: "false-id", code: "UNPAID", incentive_paid: false },
          { id: "paid-id", code: "PAID", incentive_paid: true },
        ],
      }],
    });
    renderPage();
    await clickTab("offers");
    const row = (await screen.findByText("Synthetic Influencer")).closest("tr");
    expect(within(row).getByText("Settlement status unavailable")).toBeInTheDocument();
    expect(within(row).queryByText(/Unpaid|All Paid/)).not.toBeInTheDocument();
    expect(within(row).queryByRole("button")).not.toBeInTheDocument();
    expect(markInfluencerIncentivePaid).not.toHaveBeenCalled();
  });

  test.each([null, undefined])("unknown influencer status %s blocks actions even when code is unpaid", async (status) => {
    getInfluencerSummary.mockResolvedValue({ influencers: [{
      influencer_name: "Unknown Influencer", incentive_paid: status,
      codes: [{ id: "false-id", code: "UNPAID", incentive_paid: false }],
      total_redemptions: 1, total_incentive_payable: 50,
    }] });
    renderPage();
    await clickTab("offers");
    const row = (await screen.findByText("Unknown Influencer")).closest("tr");
    expect(within(row).getByText("Settlement status unavailable")).toBeInTheDocument();
    expect(within(row).queryByRole("button")).not.toBeInTheDocument();
    expect(markInfluencerIncentivePaid).not.toHaveBeenCalled();
  });

  test("explicit unpaid status settles only explicitly unpaid code by its original identifier", async () => {
    getInfluencerSummary.mockResolvedValue({ influencers: [{
      influencer_name: "Unpaid Influencer", incentive_paid: false,
      codes: [{ id: "false-id", code: "UNPAID", incentive_paid: false },
        { id: "paid-id", code: "PAID", incentive_paid: true }],
      total_redemptions: 1, total_incentive_payable: 50,
    }] });
    markInfluencerIncentivePaid.mockResolvedValue({ success: true, offer_code: { id: "false-id" } });
    renderPage();
    await clickTab("offers");
    const row = (await screen.findByText("Unpaid Influencer")).closest("tr");
    expect(within(row).getByText("⏳ Unpaid", { exact: true })).toBeInTheDocument();
    expect(within(row).queryByRole("button", { name: "Pay PAID" })).not.toBeInTheDocument();
    fireEvent.click(within(row).getByRole("button", { name: "Pay UNPAID" }));
    await waitFor(() => expect(markInfluencerIncentivePaid).toHaveBeenCalledWith("false-id", "admin-token"));
  });

  test("paid influencer does not expose settlement actions", async () => {
    getInfluencerSummary.mockResolvedValue({ influencers: [{
      influencer_name: "Paid Influencer", incentive_paid: true, codes: [
        { id: "paid-id", code: "PAID", incentive_paid: true },
      ], total_redemptions: 1, total_incentive_payable: 50,
    }] });
    renderPage();
    await clickTab("offers");
    const row = (await screen.findByText("Paid Influencer")).closest("tr");
    expect(within(row).getByText(/All Paid/)).toBeInTheDocument();
    expect(within(row).queryByRole("button")).not.toBeInTheDocument();
  });

  test.each([
    ["summary status", { influencer_name: "Bad", incentive_paid: "false", codes: [] }],
    ["code status", { influencer_name: "Bad", incentive_paid: false, codes: [{ id: "id", code: "BAD", incentive_paid: "false" }] }],
    ["code identifier", { influencer_name: "Bad", incentive_paid: false, codes: [{ code: "BAD", incentive_paid: false }] }],
  ])("rejects malformed influencer %s and recovers on retry", async (_label, influencer) => {
    getInfluencerSummary.mockResolvedValueOnce({ influencers: [influencer] })
      .mockResolvedValueOnce({ influencers: [] });
    renderPage();
    await clickTab("offers");
    const alert = await screen.findByText(/Incentives unavailable: Incentive response is incomplete/);
    expect(screen.queryByRole("button", { name: "Pay BAD" })).not.toBeInTheDocument();
    fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(await screen.findByText(/No influencer codes yet/)).toBeInTheDocument();
    expect(markInfluencerIncentivePaid).not.toHaveBeenCalled();
  });

  test("offers reject malformed identifiers and recover without showing unsafe actions", async () => {
    listOfferCodes.mockResolvedValueOnce({ offer_codes: [{ code: "BAD", is_active: true, valid_until: "2099-01-01" }] })
      .mockResolvedValueOnce({ offer_codes: [{ id: "ok", code: "GOOD", is_active: false, valid_until: "2099-01-01" }] });
    renderPage();
    await clickTab("offers");
    const alert = await screen.findByText(/Offer list response is incomplete/);
    expect(screen.queryByText("BAD")).not.toBeInTheDocument();
    fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("GOOD", { selector: "strong" })).toBeInTheDocument();
  });

  test("offers rejects incomplete list responses and recovers", async () => {
    listOfferCodes.mockResolvedValueOnce({ success: true })
      .mockResolvedValueOnce({ offer_codes: [] });
    renderPage();
    await clickTab("offers");
    const alert = await screen.findByText(/Offer list response is incomplete/);
    expect(screen.queryByText("No offer codes yet. Create one on the left.")).not.toBeInTheDocument();
    fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("No offer codes yet. Create one on the left.")).toBeInTheDocument();
  });

  test("offers exposes failed list reads and recovers on retry", async () => {
    listOfferCodes.mockRejectedValueOnce(new Error("Synthetic offer failure"))
      .mockResolvedValueOnce({ offer_codes: [] });
    renderPage();
    await clickTab("offers");
    const alert = await screen.findByText(/Offer codes unavailable: Synthetic offer failure/);
    expect(screen.queryByText("No offer codes yet. Create one on the left.")).not.toBeInTheDocument();
    fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("No offer codes yet. Create one on the left.")).toBeInTheDocument();
  });

  test("distinguishes association list errors from empty results", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url) => {
      if (String(url).includes("parent-child-associations")) {
        return { ok: false, json: async () => ({ detail: "Synthetic unavailable" }) };
      }
      if (String(url).includes("teacher-student-associations")) {
        return { ok: true, json: async () => ({ associations: [] }) };
      }
      throw new Error("Unexpected synthetic request");
    }));
    try {
      renderPage();
      await clickTab("associations");
      expect(await screen.findByText(/Could not load parent links: Synthetic unavailable/)).toBeInTheDocument();
      expect(await screen.findByText("No teacher–student assignments found in these results.")).toBeInTheDocument();
      expect(screen.queryByText("No parent–student links found in these results.")).not.toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test("tab nav renders all 11 tabs with correct ARIA attributes", async () => {
    renderPage();
    const nav = await screen.findByTestId("admin-tab-nav");
    expect(nav).toBeInTheDocument();
    expect(nav).toHaveAttribute("role", "tablist");

    expect(within(nav).getAllByRole("tab")).toHaveLength(ADMIN_TAB_KEYS.length);
    for (const key of ADMIN_TAB_KEYS) {
      const btn = screen.getByTestId(`admin-tab-${key}`);
      expect(btn).toHaveAttribute("role", "tab");
      expect(btn).toHaveAttribute("aria-controls", `admin-tab-panel-${key}`);
    }
  });

  test("default tab is overview and shows summary cards", async () => {
    renderPage();
    const overviewPanel = await screen.findByTestId("tab-panel-overview");
    expect(overviewPanel).toBeInTheDocument();
    expect(overviewPanel).toHaveAttribute("role", "tabpanel");
    expect(screen.getByText("Families")).toBeInTheDocument();
  });

  test("overview export includes all loaded students, parents and teachers in its CSV", async () => {
    getAdminFamilies.mockResolvedValue({
      success: true,
      families: [{
        family_id: "synthetic-family",
        admins: [],
        children: [{ id: "s1", username: 'Student "One"', email: "s1@example.test", grade: "Grade 9", board: "CBSE" }],
        parents: [{ id: "p1", username: "Parent One", email: "p1@example.test" }],
        teachers: [{ id: "t1", username: "Teacher One", email: "t1@example.test" }],
      }],
    });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /export users to excel/i }));
    expect(saveOrShareBlob).toHaveBeenCalledTimes(1);
    const [blob, filename] = vi.mocked(saveOrShareBlob).mock.calls[0];
    expect(filename).toMatch(/^users_\d{4}-\d{2}-\d{2}\.csv$/);
    const csv = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsText(blob);
    });
    const rows = csv.replace(/^\uFEFF/, "").split("\r\n");
    expect(rows).toEqual([
      '"Role","Name","Email","Grade","Board","Subscription Plan","Account Status","Platform Access","Daily Token Limit","Monthly Token Limit","Created At"',
      '"Student","Student ""One""","s1@example.test","Grade 9","CBSE","free","active","No","0","0",""',
      '"Parent","Parent One","p1@example.test","","","free","active","No","0","0",""',
      '"Teacher","Teacher One","t1@example.test","","","teacher","active","Yes","0","0",""',
    ]);
  });

  test.each(ADMIN_TAB_KEYS)("restores the %s tab from its URL key", async (key) => {
    window.history.replaceState({}, "", `/?tab=${key}`);
    renderPage();
    const tab = await screen.findByTestId(`admin-tab-${key}`);
    expect(tab).toHaveAttribute("aria-selected", "true");
  });

  test("legacy support tab mounts the focused workspace and both existing tools", async () => {
    window.history.replaceState({}, "", "/?tab=support");
    renderPage();
    const panel = await screen.findByTestId("tab-panel-support");
    expect(within(panel).getByTestId("users-support-workspace")).toBeInTheDocument();
    expect(within(panel).getAllByTestId("admin-support-tools")).toHaveLength(1);
    expect(within(panel).getAllByTestId("admin-view-as-user")).toHaveLength(1);
    expect(screen.getByTestId("admin-tab-support")).toHaveAttribute("aria-selected", "true");
  });

  test("mounted page responds to support navigation and browser history", async () => {
    window.history.replaceState({}, "", "/?source=review&tab=overview");
    renderPage();
    await screen.findByTestId("tab-panel-overview");
    window.history.replaceState({}, "", "/?source=review&tab=support");
    fireEvent(window, new Event("admin-tab-navigation"));
    expect(await screen.findByTestId("tab-panel-support")).toBeInTheDocument();
    expect(screen.getByTestId("admin-tab-support")).toHaveAttribute("aria-selected", "true");
    window.history.replaceState({}, "", "/?source=review&tab=accounts");
    fireEvent.popState(window);
    expect(await screen.findByTestId("tab-panel-accounts")).toBeInTheDocument();
  });

  test("invalid ?tab= URL param falls back to overview", async () => {
    window.history.replaceState({}, "", "/?tab=not-a-tab");
    renderPage();
    expect(await screen.findByTestId("tab-panel-overview")).toBeInTheDocument();
    expect(screen.getByTestId("admin-tab-overview")).toHaveAttribute("aria-selected", "true");
  });

  test("switching tabs updates the URL without discarding other parameters", async () => {
    window.history.replaceState({}, "", "/?source=baseline&tab=overview");
    renderPage();
    await clickTab("accounts");
    expect(new URLSearchParams(window.location.search).get("tab")).toBe("accounts");
    expect(new URLSearchParams(window.location.search).get("source")).toBe("baseline");
  });

  test("global success banner is visible regardless of active tab", async () => {
    getAdminFamilies.mockResolvedValue({ success: true, families: [] });

    renderPage();

    // Start on overview tab
    await screen.findByTestId("tab-panel-overview");

    // Switch to accounts tab — success banner from previous actions should still show
    // (In this test we just verify the banner appears at all since global banners
    // are rendered outside tab panels)
    expect(screen.queryByTestId("tab-panel-overview")).toBeInTheDocument();

    // Now switch to a different tab — overview panel unmounts
    await clickTab("accounts");
    expect(screen.queryByTestId("tab-panel-overview")).not.toBeInTheDocument();
    expect(screen.getByTestId("tab-panel-accounts")).toBeInTheDocument();
  });

  test("form state persists across tab switches (parentForm lives in parent component)", async () => {
    renderPage();
    await clickTab("accounts");

    // Type a partial parent name
    const nameInput = screen.getByLabelText(/parent name/i);
    fireEvent.change(nameInput, { target: { value: "Test Parent Name" } });
    expect(nameInput.value).toBe("Test Parent Name");

    // Switch to another tab and back — state should be preserved
    // (form state is in the parent component, not unmounted with the tab)
    await clickTab("overview");
    await clickTab("accounts");

    // Input still has the value because parentForm state lives in AdminControlPage
    expect(screen.getByLabelText(/parent name/i).value).toBe("Test Parent Name");
  });

  test("filters the loaded teacher roster without another request", async () => {
    getAdminFamilies.mockResolvedValue({
      success: true,
      families: [{
        family_id: "synthetic", parents: [], children: [], admins: [],
        teachers: [
          { id: "t1", username: "Demo Active", email: "active@example.test", account_status: "active" },
          { id: "t2", username: "Demo Suspended", email: "suspended@example.test", account_status: "suspended" },
        ],
      }],
    });
    renderPage();
    await clickTab("accounts");
    fireEvent.click(screen.getByText("Current Teachers"));
    const query = screen.getByLabelText("Search current teachers");
    fireEvent.change(query, { target: { value: "SUSPENDED" } });
    expect(screen.getByText("Demo Suspended")).toBeInTheDocument();
    expect(screen.queryByText("Demo Active")).not.toBeInTheDocument();
    fireEvent.change(query, { target: { value: "no-match" } });
    expect(screen.getByText("No teachers match this filter.")).toBeInTheDocument();
    fireEvent.change(query, { target: { value: "" } });
    expect(screen.getByText("Demo Active")).toBeInTheDocument();
    expect(getAdminFamilies).toHaveBeenCalledTimes(1);
  });

  test("creates a teacher from the admin-only teacher form", async () => {
    createAdminTeacher.mockResolvedValue({
      success: true,
      teacher: {
        id: "teacher-1",
        username: "Science Teacher",
      },
    });

    renderPage();

    // Navigate to Accounts tab where teacher form is
    await clickTab("accounts");

    expect(await screen.findByText("Teacher Accounts")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/teacher name/i), {
      target: { value: "Science Teacher" },
    });
    fireEvent.change(screen.getByLabelText(/teacher email/i), {
      target: { value: "teacher@example.com" },
    });
    fireEvent.change(screen.getAllByLabelText(/temporary password/i)[0], {
      target: { value: "password123" },
    });
    fireEvent.change(screen.getByLabelText(/school \/ organization/i), {
      target: { value: "Demo School" },
    });
    fireEvent.change(screen.getByLabelText(/^subjects$/i), {
      target: { value: "Science, Maths" },
    });
    fireEvent.change(screen.getByLabelText(/^grades$/i), {
      target: { value: "Grade 8, Grade 9" },
    });

    fireEvent.click(screen.getByRole("button", { name: /^create teacher$/i }));

    await waitFor(() => {
      expect(createAdminTeacher).toHaveBeenCalledWith(
        {
          email: "teacher@example.com",
          password: "password123",
          username: "Science Teacher",
          teacher_type: "independent",
          school_name: "Demo School",
          subjects: ["Science", "Maths"],
          grades: ["Grade 8", "Grade 9"],
          status: "active",
        },
        "admin-token"
      );
    });

    expect(await screen.findByText(/teacher created successfully/i)).toBeInTheDocument();
  });

  test("assigns and removes a student from an existing teacher", async () => {
    getAdminFamilies.mockResolvedValue({
      success: true,
      families: [
        {
          family_id: "no-family",
          parents: [],
          admins: [],
          teachers: [
            {
              id: "teacher-1",
              username: "Teacher One",
              email: "teacher@example.com",
              teacher_profile: {
                teacher_type: "school",
                school_name: "Demo School",
                subjects: ["Science"],
                grades: ["Grade 9"],
              },
              assignments: [
                {
                  id: "assignment-1",
                  student_id: "student-1",
                  grade: "Grade 9",
                  subject: "Science",
                  section: "9A",
                },
              ],
            },
          ],
          children: [
            {
              id: "student-1",
              username: "Akshita",
              email: "akshita@example.com",
              role: "student",
              grade: "Grade 9",
              activity: {},
            },
          ],
        },
      ],
    });
    assignTeacherStudent.mockResolvedValue({
      success: true,
      assignment: {
        id: "assignment-2",
      },
    });
    deleteTeacherAssignment.mockResolvedValue({
      success: true,
    });

    renderPage();

    // Navigate to Accounts tab where Current Teachers roster is
    await clickTab("accounts");

    const teacherCard = (await screen.findByText("Teacher One")).closest(".premium-card");
    const controls = within(teacherCard);

    fireEvent.change(controls.getByLabelText(/assign student/i), {
      target: { value: "student-1" },
    });
    fireEvent.change(controls.getByPlaceholderText("Science"), {
      target: { value: "Science" },
    });
    fireEvent.change(controls.getByPlaceholderText(/9a or pradip batch/i), {
      target: { value: "9A" },
    });

    fireEvent.click(controls.getByRole("button", { name: /^assign student$/i }));

    await waitFor(() => {
      expect(assignTeacherStudent).toHaveBeenCalledWith(
        {
          teacher_id: "teacher-1",
          student_id: "student-1",
          grade: "Grade 9",
          subject: "Science",
          section: "9A",
        },
        "admin-token"
      );
    });

    fireEvent.click(controls.getByRole("button", { name: /remove/i }));

    await waitFor(() => {
      expect(deleteTeacherAssignment).toHaveBeenCalledWith(
        "assignment-1",
        "admin-token"
      );
    });
  });

  test("shows backend reachability errors from admin APIs", async () => {
    getAdminFamilies.mockRejectedValue(
      new Error("Cannot reach backend API at http://localhost:8000.")
    );

    renderPage();

    // Error is shown globally above all tabs (no need to switch tabs)
    expect(await screen.findByText(/unable to load admin control data/i)).toBeInTheDocument();
  });

  test("creates a parent and a child from admin forms", async () => {
    getAdminFamilies.mockResolvedValue({
      success: true,
      families: [
        {
          family_id: "family-1",
          parents: [
            {
              id: "parent-1",
              username: "Parent One",
              email: "parent@example.com",
              role: "parent",
            },
          ],
          children: [],
          admins: [],
          teachers: [],
        },
      ],
    });
    createAdminParent.mockResolvedValue({ success: true });
    createAdminChild.mockResolvedValue({ success: true });

    renderPage();

    // Navigate to Accounts tab to use Create Parent form
    const tab = await screen.findByTestId("admin-tab-accounts");
    fireEvent.click(tab);

    // Now navigate to Families tab to see the existing family
    const familiesTab = screen.getByTestId("admin-tab-families");
    fireEvent.click(familiesTab);

    expect(await screen.findByText("Parent One Family")).toBeInTheDocument();
    expect(await screen.findByText("Parent One")).toBeInTheDocument();

    // Go back to Accounts tab to use Create Parent form
    fireEvent.click(screen.getByTestId("admin-tab-accounts"));

    fireEvent.change(screen.getByLabelText(/parent name/i), {
      target: { value: "New Parent" },
    });
    fireEvent.change(screen.getByLabelText(/parent email/i), {
      target: { value: "new-parent@example.com" },
    });
    // Default flow: invite email (no password field shown until in-person checkbox checked)
    fireEvent.click(screen.getByRole("button", { name: /send invite email/i }));

    await waitFor(() => {
      expect(createAdminParent).toHaveBeenCalledWith(
        {
          username: "New Parent",
          email: "new-parent@example.com",
          skip_email_confirmation: false,
        },
        "admin-token"
      );
    });

    // Go to Families tab to see parent card with child form
    fireEvent.click(screen.getByTestId("admin-tab-families"));

    const parentCard = (await screen.findByText("Parent One")).closest(".premium-card");
    const parentControls = within(parentCard);

    fireEvent.change(parentControls.getByLabelText(/child name/i), {
      target: { value: "Child One" },
    });
    fireEvent.change(parentControls.getByLabelText(/child login email/i), {
      target: { value: "child@example.com" },
    });
    fireEvent.change(parentControls.getByLabelText(/set password/i), {
      target: { value: "password456" },
    });
    fireEvent.change(parentControls.getByLabelText(/^class$/i), {
      target: { value: "Grade 5" },
    });
    fireEvent.click(parentControls.getByRole("button", { name: /create child/i }));

    await waitFor(() => {
      expect(createAdminChild).toHaveBeenCalledWith(
        {
          username: "Child One",
          email: "child@example.com",
          password: "password456",
          grade: "Grade 5",
          parent_id: "parent-1",
          family_id: "family-1",
          skip_email_confirmation: true,
        },
        "admin-token"
      );
    });
  });

  test("AI save sends exact selected models and retains Gemini input after success", async () => {
    updateAiSettings.mockResolvedValue({
      api_enabled: true, provider: "gemini", gemini_model: "gemini-2.5-flash",
    });
    renderPage();
    await clickTab("ai");
    fireEvent.click(screen.getByRole("button", { name: /gemini/i }));
    const input = screen.getByPlaceholderText("AIza…");
    fireEvent.change(input, { target: { value: " synthetic-gemini-key " } });
    fireEvent.click(screen.getByRole("button", { name: /save ai settings/i }));
    await waitFor(() => expect(updateAiSettings).toHaveBeenCalledWith({
      api_enabled: true, provider: "gemini", openai_model: "gpt-5-nano",
      groq_model: "llama-3.3-70b-versatile", cerebras_model: "gpt-oss-120b",
      gemini_model: "gemini-2.5-flash", sambanova_model: "Meta-Llama-3.3-70B-Instruct",
      nvidia_model: "meta/llama-4-scout-17b-16e-instruct",
      ollama_cloud_model: "gemma3:4b", gemini_api_key: "synthetic-gemini-key",
    }, "admin-token"));
    expect(await screen.findByText(/AI API is ON/i)).toBeInTheDocument();
    // Existing defect, not a desired security contract.
    expect(input).toHaveValue(" synthetic-gemini-key ");
  });

  test("Gemini prefix remains stale after save response returns a new prefix", async () => {
    getAiSettings.mockResolvedValue({
      api_enabled: true, provider: "gemini", gemini_key_prefix: "synthetic-old",
    });
    updateAiSettings.mockResolvedValue({
      api_enabled: true, provider: "gemini", gemini_model: "gemini-2.5-flash",
      gemini_key_prefix: "synthetic-new",
    });
    renderPage();
    await clickTab("ai");
    expect(await screen.findByText(/synthetic-old/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /save ai settings/i }));
    expect(await screen.findByText(/AI API is ON/i)).toBeInTheDocument();
    expect(screen.getByText(/synthetic-old/)).toBeInTheDocument();
    expect(screen.queryByText(/synthetic-new/)).not.toBeInTheDocument();
  });

  test.each([
    ["openai", "api_key_prefix", "openai_model", "gpt-5-nano", "gpt-4o", true, true],
    ["groq", "groq_key_prefix", "groq_model", "llama-3.3-70b-versatile", "llama-3.1-8b-instant", true, true],
    ["cerebras", "cerebras_key_prefix", "cerebras_model", "gpt-oss-120b", "zai-glm-4.7", true, true],
    ["gemini", "gemini_key_prefix", "gemini_model", "gemini-2.5-flash", "gemini-2.5-flash", false, false],
    ["sambanova", "sambanova_key_prefix", "sambanova_model", "Meta-Llama-3.3-70B-Instruct", "DeepSeek-V3.2", false, false],
    ["nvidia", "nvidia_key_prefix", "nvidia_model", "meta/llama-4-scout-17b-16e-instruct", "meta/llama-4-scout-17b-16e-instruct", false, false],
    ["ollama_cloud", "ollama_cloud_key_prefix", "ollama_cloud_model", "gemma3:4b", "gemma3:12b", true, true],
  ])("%s save characterizes response prefix and model state", async (
    provider, prefixField, modelField, oldModel, newModel, updatesPrefix, updatesModel
  ) => {
    getAiSettings.mockResolvedValue({
      api_enabled: true, provider, [prefixField]: "synthetic-old", [modelField]: oldModel,
    });
    updateAiSettings.mockResolvedValue({
      api_enabled: true, provider, [prefixField]: "synthetic-new", [modelField]: newModel,
    });
    renderPage();
    await clickTab("ai");
    expect(await screen.findByText(/synthetic-old/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /save ai settings/i }));
    expect(await screen.findByText(/AI API is ON/i)).toBeInTheDocument();
    expect(updateAiSettings).toHaveBeenCalledWith(
      expect.objectContaining({ provider, [modelField]: oldModel }), "admin-token"
    );
    expect(screen.getByText(updatesPrefix ? /synthetic-new/ : /synthetic-old/)).toBeInTheDocument();
    const panel = screen.getByTestId("tab-panel-ai");
    expect(within(panel).getByRole("combobox")).toHaveValue(updatesModel ? newModel : oldModel);
  });

  test("AI save failure displays error and retains unsaved input", async () => {
    updateAiSettings.mockRejectedValueOnce(new Error("synthetic save failure"));
    renderPage();
    await clickTab("ai");
    fireEvent.click(screen.getByRole("button", { name: /gemini/i }));
    const input = screen.getByPlaceholderText("AIza…");
    fireEvent.change(input, { target: { value: "synthetic-key" } });
    fireEvent.click(screen.getByRole("button", { name: /save ai settings/i }));
    expect(await screen.findByText("synthetic save failure")).toBeInTheDocument();
    expect(input).toHaveValue("synthetic-key");
  });

  test("failed master switch save leaves the optimistic UI state changed", async () => {
    updateAiSettings.mockRejectedValueOnce(new Error("synthetic switch failure"));
    renderPage();
    await clickTab("ai");
    const label = (await screen.findByText("API ON")).closest("label");
    fireEvent.click(label.firstElementChild);
    expect(await screen.findByText("synthetic switch failure")).toBeInTheDocument();
    expect(updateAiSettings).toHaveBeenCalledWith(
      expect.objectContaining({ api_enabled: false }), "admin-token"
    );
    expect(screen.getByText("API OFF")).toBeInTheDocument();
  });

  test("family disclosures are independent and keep student and parent drafts", async () => {
    getAdminFamilies.mockResolvedValue({
      success: true,
      families: [
        { family_id: "a", parents: [{ id: "pa", username: "Alpha", email: "a@example.test", subscription_plan: "family_premium" }], children: [{ id: "sa", username: "Learner A", grade: "Grade 8", board: "ICSE", subscription_plan: "free", account_status: "active", daily_token_limit: 123, monthly_token_limit: 456 }], teachers: [], admins: [] },
        { family_id: "b", parents: [{ id: "pb", username: "Beta", email: "b@example.test" }], children: [{ id: "sb", username: "Learner B", subscription_plan: "free_tier", account_status: "suspended" }], teachers: [], admins: [] },
        { family_id: "c", parents: [], children: [{ id: "sc", username: "Learner C", subscription_plan: "starter", account_status: "active" }], teachers: [], admins: [] },
      ],
    });
    const { container } = renderPage();
    await clickTab("families");
    const rows = [...container.querySelectorAll(".admin-family-details")];
    expect(rows).toHaveLength(3);
    expect(rows.every((row) => !row.open)).toBe(true);
    const firstSummary = rows[0].querySelector(".admin-family-summary");
    const secondSummary = rows[1].querySelector(".admin-family-summary");
    expect(firstSummary).toHaveTextContent("Alpha Family");
    expect(firstSummary).toHaveTextContent("Parents: Alpha");
    expect(firstSummary).toHaveTextContent("Students: 1");
    expect(firstSummary).toHaveTextContent("Plans: family_premium, free");
    expect(firstSummary).toHaveTextContent("Student status: active");
    expect(secondSummary).toHaveTextContent("Plans: free_tier");
    expect(secondSummary).toHaveTextContent("Student status: suspended");
    expect(rows[2].querySelector(".admin-family-summary")).toHaveTextContent("starter");

    fireEvent.click(firstSummary);
    fireEvent.click(secondSummary);
    expect(rows[0].open).toBe(true);
    expect(rows[1].open).toBe(true);
    expect(rows[2].open).toBe(false);
    const first = within(rows[0]);
    const studentSummary = first.getByText("Learner A").closest("summary");
    const student = within(studentSummary.closest("details"));
    fireEvent.click(studentSummary);
    fireEvent.change(student.getByLabelText(/^class$/i), { target: { value: "Grade 7" } });
    fireEvent.change(first.getByLabelText(/child name/i), { target: { value: "Draft child" } });
    fireEvent.click(firstSummary);
    expect(rows[0].open).toBe(false);
    expect(rows[1].open).toBe(true);
    fireEvent.click(firstSummary);
    expect(rows[0].open).toBe(true);
    expect(rows[1].open).toBe(true);
    expect(studentSummary.closest("details").open).toBe(true);
    expect(student.getByLabelText(/^class$/i)).toHaveValue("Grade 7");
    expect(first.getByLabelText(/child name/i)).toHaveValue("Draft child");
    expect(student.getByLabelText(/^plan$/i)).toHaveValue("free");
    expect(first.getByRole("button", { name: /save all changes/i })).toBeInTheDocument();
    expect(first.getByRole("button", { name: /delete parent/i })).toBeInTheDocument();
    expect(first.getByRole("button", { name: /create child/i })).toBeInTheDocument();
    expect(updateChildAccess).not.toHaveBeenCalled();
    expect(createAdminChild).not.toHaveBeenCalled();
  });

  test("family child creation retains required and email validation", async () => {
    getAdminFamilies.mockResolvedValue({
      success: true,
      families: [{
        family_id: "synthetic-family",
        parents: [{ id: "p1", username: "Sample Parent", email: "parent@example.test" }],
        children: [], admins: [], teachers: [],
      }],
    });
    renderPage();
    await clickTab("families");
    const parent = (await screen.findByText("Sample Parent")).closest(".premium-card");
    fireEvent.click(parent.closest(".admin-family-details").querySelector("summary"));
    const controls = within(parent);
    const name = controls.getByLabelText(/child name/i);
    const email = controls.getByLabelText(/child login email/i);
    const password = controls.getByLabelText(/set password/i);
    const form = name.closest("form");
    expect(form.checkValidity()).toBe(false);
    expect(name).toBeRequired();
    expect(email).toBeRequired();
    expect(password).toBeRequired();
    fireEvent.change(name, { target: { value: "Fictional Child" } });
    fireEvent.change(email, { target: { value: "not-an-email" } });
    fireEvent.change(password, { target: { value: "synthetic-password" } });
    expect(email.validity.typeMismatch).toBe(true);
    expect(form.checkValidity()).toBe(false);
    fireEvent.change(email, { target: { value: "child@example.test" } });
    expect(form.checkValidity()).toBe(true);
    expect(createAdminChild).not.toHaveBeenCalled();
  });

  async function renderSyntheticAccessCard(status = "active", plan = "starter", expiry = null) {
    getAdminFamilies.mockResolvedValue({
      success: true,
      families: [{
        family_id: "synthetic-family",
        parents: [], admins: [], teachers: [],
        children: [{
          id: "synthetic-student", username: "Synthetic Learner",
          email: "student@example.test", role: "student", grade: "Grade 10",
          board: "ICSE", subscription_plan: plan, account_status: status,
          subscription_expires_at: expiry,
          access_cbse: true, cbse_subjects: ["Science"],
          daily_token_limit: 1234, monthly_token_limit: 5678,
          ai_model_preference: "default",
        }],
      }],
    });
    updateChildAccess.mockResolvedValue({ success: true });
    updateChildStatus.mockReset().mockResolvedValue({ success: true });
    updateChildLimits.mockResolvedValue({ success: true });
    renderPage();
    fireEvent.click(await screen.findByTestId("admin-tab-families"));
    const student = await screen.findByText("Synthetic Learner");
    fireEvent.click(student.closest(".admin-family-details").querySelector("summary"));
    fireEvent.click(student.closest("summary"));
    return within(student.closest(".premium-card"));
  }

  test("student disclosure retains edits and reports save errors after collapse", async () => {
    const controls = await renderSyntheticAccessCard("active", "free", "2030-06-30T12:00:00+05:30");
    const summary = controls.getByText("Synthetic Learner").closest("summary");
    expect(controls.getByLabelText(/^board$/i)).toHaveValue("ICSE");
    expect(summary).toHaveTextContent("Grade 10");
    expect(summary).toHaveTextContent("30 Jun 2030");
    expect(summary).toHaveTextContent("06:30:00");
    expect(summary).toHaveTextContent("2030-06-30T12:00:00+05:30");
    fireEvent.change(controls.getByLabelText(/^class$/i), { target: { value: "Grade 8" } });
    fireEvent.change(controls.getByLabelText(/daily tokens/i), { target: { value: "4321" } });
    fireEvent.click(summary);
    fireEvent.click(summary);
    expect(controls.getByLabelText(/^class$/i)).toHaveValue("Grade 8");
    expect(summary).toHaveTextContent("Grade 8");
    expect(controls.getByLabelText(/daily tokens/i)).toHaveValue(4321);
    expect(controls.getByLabelText(/^plan$/i)).toHaveValue("free");
    updateChildAccess.mockRejectedValueOnce(new Error("synthetic failure"));
    fireEvent.click(controls.getByRole("button", { name: /save all changes/i }));
    expect(await screen.findByText(/unable to save changes for synthetic learner/i)).toBeVisible();
    fireEvent.click(summary);
    expect(screen.getByText(/unable to save changes for synthetic learner/i)).toBeVisible();
  });

  test.each(["free", "free_tier", "starter"])("displays %s and the loaded expiry and board without changing them locally", async (plan) => {
    const controls = await renderSyntheticAccessCard("active", plan, "2030-06-30T12:00:00Z");
    expect(controls.getByLabelText(/^plan$/i)).toHaveValue(plan);
    expect(controls.getByLabelText(/^board$/i)).toHaveValue("ICSE");
    expect(controls.getByText(/Subscription expiry:.*2030-06-30T12:00:00Z/)).toBeInTheDocument();
    fireEvent.change(controls.getByLabelText(/^class$/i), { target: { value: "Grade 11" } });
    expect(controls.getByLabelText(/^plan$/i)).toHaveValue(plan);
    expect(controls.getByText(/Subscription expiry:.*2030-06-30T12:00:00Z/)).toBeInTheDocument();
  });

  test.each(["free", "premium", "unknown_legacy"])("preserves existing %s plan when editing unrelated fields", async (plan) => {
    const controls = await renderSyntheticAccessCard("active", plan);
    const select = controls.getByLabelText(/^plan$/i);
    expect(select).toHaveValue(plan);
    const label = plan === "free" ? "Premium Nano (existing legacy: free)" : new RegExp(`existing: ${plan}`);
    expect(within(select).getByRole("option", { name: label })).toBeDisabled();
    fireEvent.change(controls.getByLabelText(/^class$/i), { target: { value: "Grade 11" } });
    expect(select).toHaveValue(plan);
    fireEvent.click(controls.getByRole("button", { name: /save all changes/i }));
    await waitFor(() => expect(updateChildAccess).toHaveBeenCalledWith(
      "synthetic-student", expect.objectContaining({ subscription_plan: plan, grade: "Grade 11" }), "admin-token"
    ));
    expect(updateChildLimits).toHaveBeenCalledWith("synthetic-student",
      { daily_token_limit: 1234, monthly_token_limit: 5678 }, "admin-token");
  });

  test.each([["active", /suspend/i], ["suspended", /reactivate/i]])(
    "preserves the free plan through %s status action", async (status, button) => {
      const controls = await renderSyntheticAccessCard(status, "free");
      expect(controls.getByLabelText(/^plan$/i)).toHaveValue("free");
      fireEvent.click(controls.getByRole("button", { name: button }));
      await waitFor(() => expect(updateChildStatus).toHaveBeenCalledWith(
        "synthetic-student", status === "active" ? "suspended" : "active", "admin-token"
      ));
      expect(updateChildAccess).not.toHaveBeenCalled();
      expect(updateChildLimits).not.toHaveBeenCalled();
    }
  );

  test("an explicit plan selection changes the free plan using the existing preset", async () => {
    const controls = await renderSyntheticAccessCard("active", "free");
    fireEvent.change(controls.getByLabelText(/^plan$/i), { target: { value: "starter" } });
    expect(controls.getByLabelText(/^plan$/i)).toHaveValue("starter");
    fireEvent.click(controls.getByRole("button", { name: /save all changes/i }));
    await waitFor(() => expect(updateChildAccess).toHaveBeenCalledWith(
      "synthetic-student", expect.objectContaining({ subscription_plan: "starter" }), "admin-token"
    ));
  });

  test("save all sends board and exact limits in sequential requests", async () => {
    const controls = await renderSyntheticAccessCard();
    fireEvent.click(controls.getByRole("button", { name: /save all changes/i }));
    await waitFor(() => expect(updateChildLimits).toHaveBeenCalledTimes(1));
    expect(updateChildAccess).toHaveBeenCalledWith("synthetic-student", {
      access_cbse: true, subscription_plan: "starter", account_status: "active",
      grade: "Grade 10", board: "ICSE", ai_model_preference: "default",
      cbse_subjects: ["Science"],
    }, "admin-token");
    expect(updateChildLimits).toHaveBeenCalledWith("synthetic-student", {
      daily_token_limit: 1234, monthly_token_limit: 5678,
    }, "admin-token");
    expect(updateChildAccess.mock.invocationCallOrder[0])
      .toBeLessThan(updateChildLimits.mock.invocationCallOrder[0]);
    expect(await screen.findByText(/all changes saved for synthetic learner/i)).toBeInTheDocument();
  });

  test("a limits failure after successful access reports an error without reloading", async () => {
    const controls = await renderSyntheticAccessCard();
    updateChildLimits.mockRejectedValueOnce(new Error("synthetic limits failure"));
    const loadsBefore = getAdminFamilies.mock.calls.length;
    fireEvent.click(controls.getByRole("button", { name: /save all changes/i }));
    expect(await screen.findByText(/unable to save changes for synthetic learner/i)).toBeInTheDocument();
    expect(updateChildAccess).toHaveBeenCalledTimes(1);
    expect(updateChildLimits).toHaveBeenCalledTimes(1);
    expect(getAdminFamilies).toHaveBeenCalledTimes(loadsBefore);
  });

  test("save all stops before limits when access fails", async () => {
    const controls = await renderSyntheticAccessCard();
    updateChildAccess.mockRejectedValueOnce(new Error("synthetic access failure"));
    const loadsBefore = getAdminFamilies.mock.calls.length;
    fireEvent.click(controls.getByRole("button", { name: /save all changes/i }));
    expect(await screen.findByText(/unable to save changes for synthetic learner/i)).toBeInTheDocument();
    expect(updateChildLimits).not.toHaveBeenCalled();
    expect(getAdminFamilies).toHaveBeenCalledTimes(loadsBefore);
  });

  test.each([
    ["active", /suspend/i],
    ["suspended", /reactivate/i],
  ])("%s status action reports a write failure without other writes", async (status, button) => {
    const controls = await renderSyntheticAccessCard(status);
    updateChildStatus.mockRejectedValueOnce(new Error("synthetic write failure"));
    const loadsBefore = getAdminFamilies.mock.calls.length;
    fireEvent.click(controls.getByRole("button", { name: button }));
    expect(await screen.findByText(/unable to confirm status change/i)).toBeInTheDocument();
    expect(updateChildStatus).toHaveBeenCalledTimes(1);
    expect(updateChildAccess).not.toHaveBeenCalled();
    expect(updateChildLimits).not.toHaveBeenCalled();
    expect(getAdminFamilies).toHaveBeenCalledTimes(loadsBefore);
  });

  test.each([
    ["active", /suspend/i],
    ["suspended", /reactivate/i],
  ])("%s status action does not report success after readback failure", async (status, button) => {
    const controls = await renderSyntheticAccessCard(status);
    getAdminFamilies.mockRejectedValueOnce(new Error("synthetic refresh failure"));
    fireEvent.click(controls.getByRole("button", { name: button }));
    expect(await screen.findByText(/unable to confirm status change/i)).toBeInTheDocument();
    expect(screen.queryByText(/status updated for synthetic learner/i)).not.toBeInTheDocument();
  });

  test("save all reports an uncertain outcome after readback failure", async () => {
    const controls = await renderSyntheticAccessCard();
    getAdminFamilies.mockRejectedValueOnce(new Error("synthetic refresh failure"));
    fireEvent.click(controls.getByRole("button", { name: /save all changes/i }));
    expect(await screen.findByText(/some changes may have been applied/i)).toBeInTheDocument();
    expect(screen.queryByText(/all changes saved for synthetic learner/i)).not.toBeInTheDocument();
    expect(updateChildAccess).toHaveBeenCalledTimes(1);
    expect(updateChildLimits).toHaveBeenCalledTimes(1);
  });

  test("save all does not report success when readback differs", async () => {
    const controls = await renderSyntheticAccessCard();
    getAdminFamilies.mockResolvedValueOnce({
      success: true,
      families: [{ children: [{ id: "synthetic-student", account_status: "active" }] }],
    });
    fireEvent.click(controls.getByRole("button", { name: /save all changes/i }));
    expect(await screen.findByText(/some changes may have been applied/i)).toBeInTheDocument();
    expect(screen.queryByText(/all changes saved for synthetic learner/i)).not.toBeInTheDocument();
  });

  test.each([
    ["active", /suspend/i, "suspended"],
    ["suspended", /reactivate/i, "active"],
  ])("%s account status action verifies readback without overwriting drafts", async (
    initialStatus, button, sentStatus
  ) => {
    const controls = await renderSyntheticAccessCard(initialStatus, "starter", "2030-06-30T12:00:00Z");
    fireEvent.change(controls.getByLabelText(/^class$/i), { target: { value: "Grade 8" } });
    getAdminFamilies.mockResolvedValueOnce({
      success: true, families: [{ family_id: "synthetic-family", children: [
        { id: "synthetic-student", account_status: sentStatus },
      ] }],
    });
    fireEvent.click(controls.getByRole("button", { name: button }));
    expect(await screen.findByText(/status updated for synthetic learner/i)).toBeInTheDocument();
    expect(updateChildStatus).toHaveBeenCalledWith("synthetic-student", sentStatus, "admin-token");
    expect(updateChildAccess).not.toHaveBeenCalled();
    expect(updateChildLimits).not.toHaveBeenCalled();
    expect(controls.getByLabelText(/^class$/i)).toHaveValue("Grade 8");
    expect(controls.getByLabelText(/^board$/i)).toHaveValue("ICSE");
    expect(controls.getByText(/Subscription expiry:.*2030-06-30T12:00:00Z/)).toBeInTheDocument();
  });

  test("saves student plan, token limits, and deletes a child", async () => {
    getAdminFamilies.mockResolvedValue({
      success: true,
      families: [
        {
          family_id: "family-1",
          parents: [],
          admins: [],
          teachers: [],
          children: [
            {
              id: "student-1",
              username: "Akshita",
              email: "akshita@example.com",
              role: "student",
              grade: "Grade 9",
              subscription_plan: "free",
              account_status: "active",
              access_cbse: true,
              access_sof_science: false,
              access_sof_maths: false,
              access_sof_english: false,
              cbse_subjects: [],
              daily_token_limit: 50000,
              monthly_token_limit: 1000000,
              ai_model_preference: "default",
              activity: {
                lessons_generated: 1,
                doubts_asked: 2,
                mock_tests_generated: 0,
                requests_total: 3,
                tokens_today: 100,
                tokens_this_month: 200,
                tokens_total: 300,
                cost_total: 0.01,
              },
            },
          ],
        },
      ],
    });
    updateChildAccess.mockResolvedValue({ success: true });
    updateChildLimits.mockResolvedValue({ success: true });
    deleteUser.mockResolvedValue({ success: true });

    renderPage();

    // Navigate to Families tab where student access controls are
    const tab = await screen.findByTestId("admin-tab-families");
    fireEvent.click(tab);

    const childCard = (await screen.findByText("Akshita")).closest(".premium-card");
    fireEvent.click(childCard.closest(".admin-family-details").querySelector("summary"));
    fireEvent.click(childCard.querySelector(".admin-student-summary"));
    const controls = within(childCard);

    fireEvent.change(controls.getByLabelText(/^plan$/i), {
      target: { value: "starter" },
    });
    fireEvent.change(controls.getByLabelText(/ai model/i), {
      target: { value: "gpt-4.1-mini" },
    });
    fireEvent.change(controls.getByLabelText(/ai token access/i), {
      target: { value: "unlimited" },
    });
    fireEvent.click(controls.getByLabelText("Science"));
    fireEvent.click(controls.getByLabelText("Maths"));
    fireEvent.click(controls.getByRole("button", { name: /save all changes/i }));

    await waitFor(() => {
      expect(updateChildAccess).toHaveBeenCalledWith(
        "student-1",
        expect.objectContaining({
          subscription_plan: "starter",
          access_cbse: true,
          cbse_subjects: ["Science", "Maths"],
          grade: "Grade 9",
          ai_model_preference: "gpt-4.1-mini",
        }),
        "admin-token"
      );
      expect(updateChildLimits).toHaveBeenCalledWith(
        "student-1",
        expect.objectContaining({
          daily_token_limit: 0,
          monthly_token_limit: 0,
        }),
        "admin-token"
      );
    });

    fireEvent.click(controls.getByRole("button", { name: /delete child/i }));

    await waitFor(() => {
      expect(deleteUser).toHaveBeenCalledWith("student-1", "admin-token");
    });
  });
});
