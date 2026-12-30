import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import App from "@/app/App";
import { AppShell } from "@/app/AppShell";
import { STORAGE_KEYS } from "@/config/identity";
import { APP_PATHS } from "@/config/navigation";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { emptyTeam } from "@/domain/team/schemas";
import { I18nProvider } from "@/i18n/I18nContext";
import { DEFAULT_TEAM_STORE } from "@/stores/teamSchemas";
import { useTeamStore } from "@/stores/useTeamStore";

function LocationProbe() {
  const location = useLocation();
  return (
    <output data-testid="location">{`${location.pathname}${location.search}`}</output>
  );
}

function renderApp(path: string) {
  return render(
    <ThemeProvider>
      <I18nProvider>
        <MemoryRouter initialEntries={[path]}>
          <App />
          <LocationProbe />
        </MemoryRouter>
      </I18nProvider>
    </ThemeProvider>
  );
}

describe("GGArtifact family shell", () => {
  beforeEach(() => {
    localStorage.clear();
  });
  afterEach(() => {
    useTeamStore.setState(structuredClone(DEFAULT_TEAM_STORE));
  });

  it("offers the scanner page from the account menu on every route", async () => {
    const user = userEvent.setup();
    renderApp(APP_PATHS.home);
    await user.click(screen.getByRole("button", { name: "Account" }));
    expect(
      screen.getByRole("menuitem", { name: "Sign in" })
    ).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Feedback" })).toHaveAttribute(
      "href",
      "/feedback"
    );
    expect(
      screen.getByRole("menuitem", { name: "Support development" })
    ).toHaveAttribute("href", "/account/support");
    expect(
      screen.queryByRole("menuitem", { name: /cloud|upload|backup/i })
    ).toBeNull();
    await user.click(
      screen.getByRole("menuitem", { name: "Download GGScanner" })
    );
    expect(
      await screen.findByRole("heading", { name: "GGScanner", level: 1 })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Download GGScanner" })
    ).toHaveAttribute(
      "href",
      expect.stringContaining(
        "/GGScanner/releases/latest/download/GGScanner.exe"
      )
    );
    expect(
      screen.getByRole("link", { name: "Download GGScannerOCR" })
    ).toHaveAttribute(
      "href",
      expect.stringContaining(
        "/GGScanner/releases/latest/download/GGScannerOCR.exe"
      )
    );
    expect(
      screen.getByRole("link", { name: /Game reference data/ })
    ).toHaveAttribute("href", "/good/hsr_scanner_data.json");
    expect(
      screen.getByRole("link", { name: /Achievement reference/ })
    ).toHaveAttribute("href", "/good/mapping_achievements.json");

    await user.click(screen.getByRole("button", { name: "Account" }));
    expect(
      screen.getByRole("menuitem", { name: "Feedback" })
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole("menuitem", { name: "Import game account" })
    );
    const dialog = screen.getByRole("dialog", {
      name: "Import game account data",
    });
    expect(
      await within(dialog).findByRole("link", { name: "Download GGScanner" })
    ).toHaveAttribute("href", APP_PATHS.scannerDownload);
    expect(
      within(dialog)
        .getAllByRole("link")
        .some((link) => /\.exe|\/good\//.test(link.getAttribute("href") ?? ""))
    ).toBe(false);
  });

  it("opens the home guide and shows the site disclaimer", async () => {
    const user = userEvent.setup();
    renderApp(APP_PATHS.home);

    expect(screen.getByText(/manage your Star Rail roster/)).toBeVisible();
    expect(screen.getByText(/Thanks to HoYoWiki and Nanoka/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Quick Guide" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Quick guide · 1 / 5");
    expect(screen.queryByRole("link", { name: "Data Sources" })).toBeNull();
  });

  it("owns tier file actions in the appbar and clears them on route changes", async () => {
    const user = userEvent.setup();
    renderApp("/tier-list/characters");
    const appbar = screen.getByRole("banner");
    expect(
      await within(appbar).findByRole(
        "button",
        { name: "Import" },
        { timeout: 15000 }
      )
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("main")).queryByRole("button", {
        name: "Import",
      })
    ).toBeNull();
    await user.click(within(appbar).getByRole("button", { name: "More" }));
    expect(
      screen.getByRole("menuitem", { name: "Export" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("menuitem", { name: "Download image" })
    ).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("link", { name: "Light Cone Priority" }));
    await screen.findByRole("tab", { name: "Destruction" }, { timeout: 15000 });
    expect(
      screen.getByRole("heading", { name: "Light Cone Priority" })
    ).toBeInTheDocument();
    expect(
      within(appbar).getAllByRole("button", { name: "Import" })
    ).toHaveLength(1);
    await user.click(screen.getByRole("link", { name: "Archive" }));
    await waitFor(() =>
      expect(
        within(appbar).queryByRole("button", { name: "Import" })
      ).toBeNull()
    );
    await user.click(within(appbar).getByRole("button", { name: "More" }));
    expect(screen.queryByRole("menuitem", { name: "Export" })).toBeNull();
    expect(
      screen.queryByRole("menuitem", { name: "Download image" })
    ).toBeNull();
  });

  it("exposes a selected Star Rail site and a plain Genshin site link", async () => {
    const user = userEvent.setup();
    renderApp(APP_PATHS.archiveCharacters);

    expect(screen.getByRole("link", { name: "GGArtifact" })).toHaveAttribute(
      "href",
      APP_PATHS.home
    );

    await user.click(screen.getByRole("button", { name: "Switch game site" }));

    expect(screen.queryByText("Switch game site")).toBeNull();

    expect(
      screen.getByRole("menuitem", { name: "Genshin Impact" })
    ).toHaveAttribute("href", "https://ggartifact.com");
    expect(
      screen.getByRole("menuitem", { name: "Genshin Impact" })
    ).toHaveAttribute("target", "_blank");
    const starRailItem = screen.getByRole("menuitem", {
      name: "Honkai: Star Rail",
    });
    expect(starRailItem).toHaveAttribute("href", APP_PATHS.home);
    expect(starRailItem).toHaveAttribute("aria-current", "true");
    expect(starRailItem.querySelector(".lucide-check")).not.toBeNull();
  });

  it("derives the active top-level section and archive tab from the route", () => {
    renderApp(APP_PATHS.archiveAchievements);

    const archiveTabs = screen.getByRole("navigation", {
      name: "Archive catalogs",
    });
    expect(
      within(archiveTabs).getByRole("link", { name: "Achievements" })
    ).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Archive" })).toHaveClass(
      "text-primary"
    );
  });

  it("keeps all Account Data destinations in the shared tab strip", () => {
    renderApp(APP_PATHS.characters);
    const accountTabs = screen.getByRole("navigation", {
      name: "Account Data",
    });

    for (const label of [
      "Characters",
      "Inventory",
      "Resources",
      "Relic Triage",
    ]) {
      expect(
        within(accountTabs).getByRole("link", { name: label })
      ).toBeVisible();
    }
    for (const obsolete of ["Light Cones", "Relics", "Planar Ornaments"]) {
      expect(
        within(accountTabs).queryByRole("link", { name: obsolete })
      ).toBeNull();
    }
  });

  it("opens account import directly from the Account Data app bar", async () => {
    const user = userEvent.setup();
    renderApp(APP_PATHS.inventory);

    const appBarImport = within(screen.getByRole("banner")).getByRole(
      "button",
      {
        name: "Import",
      }
    );
    await user.click(appBarImport);

    expect(
      screen.getByRole("dialog", { name: "Import game account data" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: /UID profile showcase/ })
    ).toBeInTheDocument();

    const importDialog = () =>
      within(screen.getByRole("dialog", { name: "Import game account data" }));
    await user.click(
      importDialog().getByRole("button", { name: /credential import/ })
    );
    const cookie = screen.getByLabelText("Cookie header");
    await user.type(cookie, "ltoken_v2=transient-only");
    await user.click(importDialog().getByRole("button", { name: "Close" }));
    await user.click(appBarImport);
    expect(
      importDialog().getByRole("button", { name: /JSON file import/ })
    ).toHaveAttribute("aria-expanded", "true");
    await user.click(
      importDialog().getByRole("button", { name: /credential import/ })
    );
    expect(screen.getByLabelText("Cookie header")).toHaveValue("");
  });

  it("groups every section in the mobile navigation dialog", async () => {
    const user = userEvent.setup();
    renderApp(APP_PATHS.characters);

    await user.click(screen.getByRole("button", { name: "Menu" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Account Data")).toBeVisible();
    expect(within(dialog).getByText("Team DMG")).toBeVisible();
    expect(within(dialog).getByText("Builds")).toBeVisible();
    expect(within(dialog).getByText("Tier List")).toBeVisible();
    expect(within(dialog).getByText("Archive")).toBeVisible();
    expect(
      within(dialog).queryByRole("link", { name: "Data Sources" })
    ).toBeNull();
    expect(
      within(dialog).getByRole("link", { name: "Relic Triage" })
    ).toHaveAttribute("href", APP_PATHS.triage);
    expect(
      within(dialog).getByRole("link", { name: "Analysis" })
    ).toHaveAttribute("href", APP_PATHS.teamDamage);
    expect(
      within(dialog).queryByRole("link", { name: "Light Cone & Relic Choice" })
    ).not.toBeInTheDocument();
  });

  it("hides the redundant section tabs at mobile widths", () => {
    renderApp(APP_PATHS.builds);

    expect(screen.getByTestId("section-tabs")).toHaveClass(
      "hidden",
      "md:block"
    );
    const buildTabs = screen.getByRole("navigation", { name: "Builds" });
    expect(within(buildTabs).getAllByRole("link")).toHaveLength(2);
    expect(
      within(buildTabs).queryByRole("link", { name: "DMG Optimizer" })
    ).toBeNull();
    expect(
      within(buildTabs).queryByRole("link", { name: "Relic Triage" })
    ).toBeNull();
    expect(
      within(buildTabs).queryByRole("link", { name: "Scoring" })
    ).toBeNull();
  });

  it("shows one Analysis site tab for the legacy investment destination", async () => {
    renderApp(APP_PATHS.teamInvestment);
    expect(
      await screen.findByRole("heading", { level: 1, name: "Team Analysis" })
    ).toBeInTheDocument();
    const teamTabs = screen.getByRole("navigation", { name: "Team DMG" });
    expect(
      within(teamTabs)
        .getAllByRole("link")
        .map((link) => link.textContent)
    ).toEqual(["Analysis"]);
    expect(screen.getByRole("link", { name: "Team DMG" })).toHaveClass(
      "text-primary"
    );
  });

  it.each(["/builds/team-damage", "/team-damage", "/team-damage/frozen"])(
    "redirects %s to the DMG Optimizer and keeps the open team",
    async (path) => {
      const team = emptyTeam("team:redirect");
      team.members[0] = { characterId: "1102", options: {}, skill: "kit" };
      useTeamStore.setState({ teams: [team], activeTeamId: null });
      renderApp(`${path}?team=${encodeURIComponent(team.id)}`);
      await waitFor(() =>
        expect(screen.getByTestId("location")).toHaveTextContent(
          `${APP_PATHS.teamDamage}?team=${encodeURIComponent(team.id)}`
        )
      );
      expect(
        await screen.findByRole("button", { name: "Back to teams" })
      ).toBeInTheDocument();
    }
  );

  it("keeps the app shell bounded so page layouts own content scrolling", () => {
    const { unmount } = renderApp(APP_PATHS.characters);

    expect(screen.getByRole("main")).toHaveClass("overflow-hidden", "min-h-0");
    expect(screen.getByTestId("app-content")).toHaveClass("flex-1", "min-h-0");

    unmount();
    render(
      <ThemeProvider>
        <I18nProvider>
          <MemoryRouter initialEntries={[APP_PATHS.home]}>
            <AppShell>Home</AppShell>
          </MemoryRouter>
        </I18nProvider>
      </ThemeProvider>
    );
    expect(screen.getByRole("main")).toHaveClass("overflow-hidden", "min-h-0");
    expect(screen.getByTestId("app-content")).toHaveClass("flex-1", "min-h-0");
  });

  it("switches locale through the GGArtifact-style utility menu", async () => {
    const user = userEvent.setup();
    renderApp(APP_PATHS.archiveCharacters);

    await user.click(screen.getByRole("button", { name: "More" }));
    await user.click(screen.getByRole("menuitem", { name: "Language" }));
    await user.click(
      await screen.findByRole("menuitemradio", { name: "简体中文" })
    );

    expect(
      await screen.findByRole("heading", { level: 1, name: "角色图鉴" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "切换游戏站点" })
    ).toBeInTheDocument();
  });

  it("shows separate home utilities and keeps build actions in the app bar", async () => {
    const user = userEvent.setup();
    const home = renderApp(APP_PATHS.home);
    expect(
      screen.getByRole("button", { name: "Language" })
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Theme" })).toBeInTheDocument();
    home.unmount();
    renderApp(APP_PATHS.builds);
    const header = document.querySelector("header");
    expect(header).not.toBeNull();
    expect(
      await within(header!).findByRole("button", { name: "Import" })
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Build workspace backup")
    ).not.toBeInTheDocument();
    await user.click(within(header!).getByRole("button", { name: "More" }));
    expect(
      screen.getByRole("menuitem", { name: "Export" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("menuitem", { name: "Clear all" })
    ).toBeInTheDocument();
  });

  it("keeps team export in More for both empty and populated workspaces", async () => {
    const user = userEvent.setup();
    renderApp(APP_PATHS.teamDamage);
    const appbar = document.querySelector("header")!;
    expect(
      await within(appbar).findByRole(
        "button",
        { name: "Import" },
        { timeout: 15000 }
      )
    ).toBeInTheDocument();
    expect(within(appbar).queryByRole("button", { name: "Export" })).toBeNull();
    await user.click(within(appbar).getByRole("button", { name: "More" }));
    expect(screen.getByRole("menuitem", { name: "Export" })).toHaveAttribute(
      "aria-disabled",
      "true"
    );
    await user.keyboard("{Escape}");
    act(() => {
      useTeamStore.getState().createTeam("end");
    });
    await user.click(within(appbar).getByRole("button", { name: "More" }));
    expect(
      screen.getByRole("menuitem", { name: "Export" })
    ).not.toHaveAttribute("aria-disabled", "true");
  });

  it("persists an explicitly selected theme", async () => {
    const user = userEvent.setup();
    renderApp(APP_PATHS.characters);

    await user.click(screen.getByRole("button", { name: "More" }));
    expect(screen.queryByRole("menuitemradio")).toBeNull();
    await user.click(screen.getByRole("menuitem", { name: "Theme" }));
    await user.click(
      await screen.findByRole("menuitemradio", {
        name: "Penacony",
      })
    );

    expect(document.documentElement.dataset.theme).toBe("dreamscape");
    expect(localStorage.getItem(STORAGE_KEYS.theme)).toBe("dreamscape");
  });

  it("does not show section tabs or active state on an invalid prefixed route", () => {
    renderApp("/archive/not-a-route");

    expect(
      screen.queryByRole("navigation", { name: "Archive catalogs" })
    ).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Archive" })).not.toHaveAttribute(
      "aria-current"
    );
  });
});
