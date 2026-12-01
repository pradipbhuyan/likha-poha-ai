import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { BarChart3, ClipboardList, Link2, ListChecks, UploadCloud, Users, UsersRound } from "lucide-react";
import { ADMIN_CONTROL_DESTINATIONS, ADMIN_PAGE_KEYS } from "../utils/adminNavigation";
import { ADMIN_PAGE_ICONS, ADMIN_TAB_ICONS } from "../utils/pageIcons";

describe("Admin destination icons", () => {
  test("every registered destination has a renderable Lucide icon", () => {
    for (const page of ADMIN_PAGE_KEYS) {
      const Icon = ADMIN_PAGE_ICONS[page];
      expect(Icon, page).toBeTruthy();
      expect(renderToStaticMarkup(<Icon />)).toContain("lucide");
    }
    for (const { tab } of ADMIN_CONTROL_DESTINATIONS) {
      const Icon = ADMIN_TAB_ICONS[tab];
      expect(Icon, tab).toBeTruthy();
      expect(renderToStaticMarkup(<Icon />)).toContain("lucide");
    }
  });

  test("the requested workspaces use their intended icons", () => {
    expect(ADMIN_PAGE_ICONS.syllabusReview).toBe(ListChecks);
    expect(ADMIN_PAGE_ICONS.ragUpload).toBe(UploadCloud);
    expect(ADMIN_TAB_ICONS.associations).toBe(Link2);
    expect(ADMIN_TAB_ICONS.families).toBe(Users);
    expect(ADMIN_TAB_ICONS.accounts).toBe(UsersRound);
    expect(ADMIN_TAB_ICONS.analytics).toBe(BarChart3);
    expect(ADMIN_TAB_ICONS.logging).toBe(ClipboardList);
  });
});
