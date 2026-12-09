import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import Sidebar from "../components/Sidebar";

const areas = {
  "Overview": [["Admin Dashboard", "adminControl", "overview"], ["Analytics", "adminControl", "analytics"]],
  "Users & Support": [["Accounts", "adminControl", "accounts"], ["Families & Access", "adminControl", "families"], ["Associations", "adminControl", "associations"], ["Support & Approvals", "adminControl", "support"]],
  "Content & Learning": [["Lesson Lab", "adminControl", "lessonlab"], ["Future Skills Studio", "futureSkillsStudio"], ["Cache & Question Bank", "cacheManagement"], ["RAG Upload", "ragUpload"], ["Syllabus Review", "syllabusReview"], ["Lesson Repair", "lessonRepair"], ["Lesson Experience", "lessonExperience"], ["Exam Prep Center", "examPrep"], ["Leaderboard", "leaderboard"]],
  "Issues & Quality": [["Logging Settings", "adminControl", "logging"], ["Product Bugs", "adminIssues"], ["User Feedback", "adminFeedback"], ["Tech Debt Backlog", "adminTechDebt"], ["Platform QA Center", "adminQACenter"], ["Learning Simulation", "learningSimulation"], ["Performance Tests", "performanceTests"]],
  "AI": [["AI Configuration", "adminControl", "ai"], ["AI Learning Review", "unansweredReview"], ["AI Studio", "aiStudio"], ["AI Usage", "usage"]],
  "Commercial & Sales": [["Offers", "adminControl", "offers"], ["Subscription Settings", "subscriptionSettings"], ["Pricing Calculator", "pricingCalculator"], ["Product Catalogue", "productCatalogue"], ["Payment Logs", "paymentLogs"], ["Lead Claims", "salesLeads"], ["Sales Incentives", "salesIncentives"], ["School Outreach", "adminSchoolOutreach"], ["Product Demo", "salesDemo"], ["Sales Collaterals", "salesCollaterals"]],
  "Settings": [["Operations", "adminControl", "operations"], ["Bulk Tools", "adminControl", "bulk"], ["Lesson Card Style", "lessonCardStyle"], ["Likha Poha AI Guide", "guideThemes"], ["Platform Chat", "adminChat"]],
};

function setup(activePage = "adminControl", mobileNavOpen = false) {
  const props = {
    activePage,
    setActivePage: vi.fn(),
    user: { role: "admin", username: "Synthetic Admin" },
    onLogout: vi.fn(),
    mobileNavOpen,
    setMobileNavOpen: vi.fn(),
  };
  return { props, ...render(<Sidebar {...props} />) };
}

describe("admin navigation", () => {
  test("maps every existing destination to its intended area and page key", () => {
    const { props } = setup();
    const nav = screen.getByRole("navigation", { name: "Main navigation" });
    for (const [area, destinations] of Object.entries(areas)) {
      const toggle = within(nav).getByRole("button", { name: area, exact: true });
      if (toggle.getAttribute("aria-expanded") === "false") fireEvent.click(toggle);
      const panel = document.getElementById(toggle.getAttribute("aria-controls"));
      for (const [label, key, tab] of destinations) {
        fireEvent.click(within(panel).getByRole("button", { name: label, exact: true }));
        if (tab) {
          expect(props.setActivePage).toHaveBeenLastCalledWith(key, { tab });
        } else {
          expect(props.setActivePage).toHaveBeenLastCalledWith(key);
        }
      }
    }
  });

  test("allows the active group to collapse without changing page and reopens it on navigation", () => {
    const { props, rerender } = setup("salesCollaterals");
    const commercial = screen.getByRole("button", { name: "Commercial & Sales" });
    const panel = document.getElementById(commercial.getAttribute("aria-controls"));
    expect(commercial).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: "Sales Collaterals" })).toHaveAttribute("aria-current", "page");

    fireEvent.click(commercial);
    expect(commercial).toHaveAttribute("aria-expanded", "false");
    expect(panel).toHaveAttribute("hidden");
    expect(props.setActivePage).not.toHaveBeenCalled();
    rerender(<Sidebar {...props} />);
    expect(commercial).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(commercial);
    expect(commercial).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: "Sales Collaterals" })).toHaveAttribute("aria-current", "page");
    fireEvent.click(commercial);

    rerender(<Sidebar {...props} activePage="aiStudio" />);
    expect(screen.getByRole("button", { name: "AI", exact: true })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: "AI Studio" })).toHaveAttribute("aria-current", "page");
    rerender(<Sidebar {...props} activePage="salesDemo" />);
    expect(commercial).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: "Product Demo" })).toHaveAttribute("aria-current", "page");
  });

  test.each([
    ["adminControl", "Overview"],
    ["futureSkillsStudio", "Content & Learning"],
    ["cacheManagement", "Content & Learning"],
    ["adminIssues", "Issues & Quality"],
    ["aiStudio", "AI"],
    ["salesCollaterals", "Commercial & Sales"],
    ["adminChat", "Settings"],
  ])("allows the active %s area to collapse and reopen", (page, area) => {
    const { props } = setup(page);
    const toggle = screen.getByRole("button", { name: area, exact: true });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(props.setActivePage).not.toHaveBeenCalled();
  });

  test("selects Logging Settings under Issues & Quality for direct links and history", () => {
    window.history.replaceState({}, "", "/?tab=logging");
    setup();
    const issues = screen.getByRole("button", { name: "Issues & Quality" });
    expect(issues).toHaveAttribute("aria-expanded", "true");
    const panel = document.getElementById(issues.getAttribute("aria-controls"));
    expect(within(panel).getByRole("button", { name: "Logging Settings" })).toHaveAttribute("aria-current", "page");
    act(() => {
      window.history.replaceState({}, "", "/?tab=ai");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(screen.getByRole("button", { name: "AI Configuration" })).toHaveAttribute("aria-current", "page");
    expect(within(panel).getByRole("button", { name: "Logging Settings" })).not.toHaveAttribute("aria-current");
    act(() => {
      window.history.replaceState({}, "", "/?tab=logging");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(within(panel).getByRole("button", { name: "Logging Settings" })).toHaveAttribute("aria-current", "page");
    window.history.replaceState({}, "", "/");
  });

  test("tracks the support tab and popstate without collapsing independently expanded groups", () => {
    window.history.replaceState({ marker: 1 }, "", "/?tab=overview&other=keep#anchor");
    setup();
    const issues = screen.getByRole("button", { name: "Issues & Quality" });
    fireEvent.click(issues);
    expect(screen.getByRole("button", { name: "Admin Dashboard" })).toHaveAttribute("aria-current", "page");
    act(() => {
      window.history.replaceState({ marker: 1 }, "", "/?tab=support&other=keep#anchor");
      window.dispatchEvent(new Event("admin-tab-navigation"));
    });
    expect(screen.getByRole("button", { name: "Support & Approvals" })).toHaveAttribute("aria-current", "page");
    expect(issues).toHaveAttribute("aria-expanded", "true");
    fireEvent.change(screen.getByRole("searchbox", { name: "Search navigation" }), { target: { value: "support" } });
    expect(screen.getByRole("button", { name: "Support & Approvals" })).toHaveAttribute("aria-current", "page");
    fireEvent.change(screen.getByRole("searchbox", { name: "Search navigation" }), { target: { value: "" } });
    act(() => {
      window.history.replaceState({ marker: 1 }, "", "/?tab=overview&other=keep#anchor");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(screen.getByRole("button", { name: "Admin Dashboard" })).toHaveAttribute("aria-current", "page");
    expect(issues).toHaveAttribute("aria-expanded", "true");
    expect(window.location.search).toBe("?tab=overview&other=keep");
    expect(window.location.hash).toBe("#anchor");
    window.history.replaceState({}, "", "/");
  });

  test("collapses inactive groups and exposes account actions", () => {
    const { props } = setup();
    const issues = screen.getByRole("button", { name: "Issues & Quality" });
    fireEvent.click(issues);
    expect(issues).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(issues);
    expect(issues).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(screen.getByRole("button", { name: "Account" }));
    fireEvent.click(screen.getByRole("button", { name: "Change Password" }));
    expect(props.setActivePage).toHaveBeenCalledWith("changePassword");
    fireEvent.click(screen.getByRole("button", { name: "Logout" }));
    expect(props.onLogout).toHaveBeenCalledTimes(1);
  });

  test("searches visible destinations case-insensitively and keeps account available", () => {
    const { props } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Issues & Quality" }));
    fireEvent.click(screen.getByRole("button", { name: "AI", exact: true }));
    const search = screen.getByRole("searchbox", { name: "Search navigation" });
    fireEvent.change(search, { target: { value: "  aI StUdIo  " } });
    fireEvent.click(screen.getByRole("button", { name: "AI Studio" }));
    expect(props.setActivePage).toHaveBeenCalledWith("aiStudio");
    expect(props.setMobileNavOpen).toHaveBeenCalledWith(false);
    expect(screen.getByRole("button", { name: "Account" })).toBeInTheDocument();
    fireEvent.change(search, { target: { value: "teacher dashboard" } });
    expect(screen.getByText("No destinations found.")).toBeInTheDocument();
    fireEvent.change(search, { target: { value: "" } });
    expect(screen.getByRole("button", { name: "Issues & Quality" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: "AI", exact: true })).toHaveAttribute("aria-expanded", "true");
  });

  test("search selects the distinct Users & Support tab shortcut", () => {
    const { props } = setup();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search navigation" }), { target: { value: "SUPPORT" } });
    fireEvent.click(screen.getByRole("button", { name: "Support & Approvals" }));
    expect(props.setActivePage).toHaveBeenCalledWith("adminControl", { tab: "support" });
  });

  test("includes the search input in the mobile focus trap", () => {
    setup("adminControl", true);
    const search = screen.getByRole("searchbox", { name: "Search navigation" });
    const close = screen.getByRole("button", { name: "Close navigation menu" });
    const rects = vi.spyOn(HTMLElement.prototype, "getClientRects").mockImplementation(function () {
      return this === close || this === search ? [{ width: 1, height: 1 }] : [];
    });
    try {
      search.focus();
      fireEvent.keyDown(window, { key: "Tab" });
      expect(close).toHaveFocus();
      fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
      expect(search).toHaveFocus();
    } finally {
      rects.mockRestore();
    }
  });

  test("mobile selection and Escape close the drawer", () => {
    const { props } = setup("adminControl", true);
    fireEvent.click(screen.getByRole("button", { name: "Issues & Quality" }));
    fireEvent.click(screen.getByRole("button", { name: "Product Bugs" }));
    expect(props.setActivePage).toHaveBeenCalledWith("adminIssues");
    expect(props.setMobileNavOpen).toHaveBeenCalledWith(false);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(props.setMobileNavOpen).toHaveBeenCalledWith(false);
  });

  test.each(["student", "parent", "teacher", "principal", "sales"])(
    "does not show admin groups for %s",
    (role) => {
      render(<Sidebar activePage="dashboard" setActivePage={vi.fn()} user={{ role, username: "Synthetic" }} onLogout={vi.fn()} mobileNavOpen={false} setMobileNavOpen={vi.fn()} />);
      expect(screen.queryByRole("searchbox", { name: "Search navigation" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Issues & Quality" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Admin Control" })).not.toBeInTheDocument();
    }
  );
});
