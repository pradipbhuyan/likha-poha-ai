import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("../api/supabaseClient", () => ({
  supabase: { auth: {
    onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    getSession: vi.fn(),
    refreshSession: vi.fn(),
  } },
}));
vi.mock("../api/capacitorAuth", () => ({ registerNativeAuthListener: vi.fn() }));
vi.mock("../components/Sidebar", () => ({ default: ({ activePage, setActivePage, user }) => <>
  <div data-testid="saved-active-page">{activePage}</div>
  {user?.role === "admin" && <button onClick={() => setActivePage("adminControl", { tab: "support" })}>Support shortcut</button>}
  {user?.role === "admin" && <button onClick={() => setActivePage("aiStudio")}>AI Studio shortcut</button>}
</> }));
vi.mock("../components/ChatWidget", () => ({ default: () => null }));
vi.mock("../components/PlatformChat", () => ({ default: () => null }));
vi.mock("../components/FirstTimeGuide", () => ({ default: () => null }));
vi.mock("../context/FeedbackPromptContext", () => ({ FeedbackPromptProvider: ({ children }) => children }));
vi.mock("../context/ToastContext", () => ({ ToastProvider: ({ children }) => children }));
vi.mock("../pages/LoginPage", () => ({ default: () => <div data-testid="signed-out" /> }));
vi.mock("../pages/ParentDashboardPage", () => ({ default: () => <div data-testid="parent-dashboard" /> }));
vi.mock("../pages/TeacherDashboardPage", () => ({ default: () => <div data-testid="teacher-dashboard" /> }));
vi.mock("../pages/PrincipalDashboardPage", () => ({ default: () => <div data-testid="principal-dashboard" /> }));
vi.mock("../pages/SalesLeadPage", () => ({ default: () => <div data-testid="sales-leads" /> }));
vi.mock("../pages/StudentDashboardPage", () => ({ default: () => <div data-testid="student-dashboard" /> }));
vi.mock("../pages/AdminControlPage", () => ({ default: () => <div data-testid="admin-control" /> }));
vi.mock("../pages/AdminAIStudioPage", () => ({ default: () => <div data-testid="ai-studio" /> }));
vi.mock("../pages/AdminSchoolOutreachPage", () => ({ default: () => <div data-testid="school-outreach" /> }));
vi.mock("../pages/LessonsPage", () => ({ default: () => <div data-testid="lessons" /> }));
vi.mock("framer-motion", () => ({
  AnimatePresence: ({ children }) => children,
  motion: { section: ({ children, ...props }) => {
    const { initial, animate, exit, transition, ...domProps } = props;
    void initial; void animate; void exit; void transition;
    return <section {...domProps}>{children}</section>;
  } },
}));

import App from "../App";
import { supabase } from "../api/supabaseClient";

function saveUser(role, page, extra = {}) {
  localStorage.setItem("tutor_user", JSON.stringify({
    id: "synthetic-id", username: "Synthetic User", role,
    grade: "Grade 9", accessToken: "synthetic-token", ...extra,
  }));
  if (page !== null) localStorage.setItem("tutor_active_page", page);
}

describe("App saved page baseline", () => {
  beforeEach(() => {
    localStorage.clear();
    window.history.replaceState({}, "", "/");
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: { access_token: "synthetic-token" } }, error: null });
    vi.mocked(supabase.auth.refreshSession).mockResolvedValue({ data: { session: { access_token: "synthetic-token" } } });
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false })));
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  test.each([
    ["adminControl", "admin-control"],
    ["aiStudio", "ai-studio"],
    ["adminSchoolOutreach", "school-outreach"],
  ])("restores admin saved key %s", async (key, marker) => {
    saveUser("admin", key);
    render(<App />);
    expect(await screen.findByTestId(marker)).toBeInTheDocument();
    expect(screen.getByTestId("saved-active-page")).toHaveTextContent(key);
    expect(localStorage.getItem("tutor_active_page")).toBe(key);
  });

  test.each([
    ["overview", "Admin Dashboard"],
    ["accounts", "Accounts"],
    ["families", "Families & Access"],
    ["associations", "Associations"],
    ["offers", "Offers"],
    ["ai", "AI Configuration"],
    ["operations", "Operations"],
    ["bulk", "Bulk Tools"],
    ["analytics", "Analytics"],
    ["support", "Support & Approvals"],
    ["lessonlab", "Lesson Lab"],
    ["logging", "Logging Settings"],
  ])("restores legacy %s link with heading %s", async (tab, title) => {
    saveUser("admin", "aiStudio");
    window.history.replaceState({}, "", `/?tab=${tab}`);
    const { unmount } = render(<App />);
    expect(await screen.findByTestId("admin-control")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: title })).toBeInTheDocument();
    expect(localStorage.getItem("tutor_active_page")).toBe("adminControl");
    unmount();
    render(<App />);
    expect(await screen.findByRole("heading", { level: 1, name: title })).toBeInTheDocument();
  });

  test("browser history restores a standalone page and support heading", async () => {
    saveUser("admin", "aiStudio");
    window.history.replaceState({}, "", "/?adminPage=aiStudio");
    render(<App />);
    expect(await screen.findByTestId("ai-studio")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Support shortcut" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Support & Approvals" })).toBeInTheDocument();
    window.history.back();
    await waitFor(() => expect(screen.getByTestId("ai-studio")).toBeInTheDocument());
    window.history.forward();
    expect(await screen.findByRole("heading", { level: 1, name: "Support & Approvals" })).toBeInTheDocument();
  });

  test("support shortcut preserves page key and other URL parameters on restoration", async () => {
    saveUser("admin", "aiStudio");
    window.history.replaceState({ marker: "kept" }, "", "/?source=review&adminPage=aiStudio#section");
    const { unmount } = render(<App />);
    expect(await screen.findByTestId("ai-studio")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Support shortcut" }));
    expect(await screen.findByTestId("admin-control")).toBeInTheDocument();
    expect(localStorage.getItem("tutor_active_page")).toBe("adminControl");
    expect(window.location.search).toBe("?source=review&tab=support");
    expect(window.location.hash).toBe("#section");
    expect(window.history.state).toEqual({ marker: "kept", adminPage: "adminControl" });
    unmount();
    render(<App />);
    expect(await screen.findByTestId("admin-control")).toBeInTheDocument();
    expect(window.location.search).toBe("?source=review&tab=support");
  });

  test.each([
    ["admin", "dashboard", "adminControl"],
    ["parent", "dashboard", "parentDashboard"],
    ["teacher", null, "teacherDashboard"],
    ["principal", null, "principalDashboard"],
    ["sales", null, "salesLeads"],
  ])("uses role default for %s when saved key is %s", async (role, key, expected) => {
    saveUser(role, key);
    render(<App />);
    await waitFor(() => expect(screen.getByTestId("saved-active-page")).toHaveTextContent(expected));
  });

  test("does not render a protected admin page restored for a student", async () => {
    saveUser("student", "adminControl");
    render(<App />);
    await waitFor(() => expect(screen.getByTestId("saved-active-page")).toHaveTextContent("adminControl"));
    expect(screen.queryByTestId("admin-control")).not.toBeInTheDocument();
  });

  test.each(["student", "parent", "teacher", "principal", "sales"])(
    "does not render School Outreach restored for %s",
    async (role) => {
      saveUser(role, "adminSchoolOutreach");
      render(<App />);
      await waitFor(() => expect(screen.getByTestId("saved-active-page")).toHaveTextContent("adminSchoolOutreach"));
      expect(screen.queryByTestId("school-outreach")).not.toBeInTheDocument();
      expect(localStorage.getItem("tutor_active_page")).toBe("adminSchoolOutreach");
    }
  );

  test("clears saved user and page when session has expired", async () => {
    saveUser("admin", "adminControl");
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: null }, error: null });
    render(<App />);
    await waitFor(() => {
      expect(localStorage.getItem("tutor_user")).toBeNull();
      expect(localStorage.getItem("tutor_active_page")).toBeNull();
    });
    expect(await screen.findByTestId("signed-out")).toBeInTheDocument();
  });
});
