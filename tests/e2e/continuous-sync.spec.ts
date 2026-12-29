import { expect, test } from "@playwright/test";
import fixture from "../fixtures/scanner/hsr-scanner-v4.json" with {
  type: "json",
};

test("one Accounts switch starts background sync and remains the only stop control", async ({
  page,
}, testInfo) => {
  if (testInfo.project.name === "mobile")
    await page.setViewportSize({ width: 320, height: 740 });
  let revision = 1;
  let uid = "600000001";
  let polls = 0;
  await page.route("http://127.0.0.1:8765/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/continuous") {
      polls += 1;
      await route.fulfill({
        json: {
          sessionId: "e2e-session",
          revision,
          updatedAt: 1793900000000,
          data: {
            ...fixture,
            metadata: {
              ...fixture.metadata,
              uid,
              nickname: uid === "600000001" ? "Main" : "Alt",
            },
            relics: fixture.relics.map((item) => ({
              ...item,
              lock: revision === 1,
            })),
          },
        },
      });
    } else
      await route.fulfill({
        json: {
          game: "star-rail",
          jobId: null,
          kind: null,
          phase: "idle",
          count: 0,
          progress: { message: null, steps: [] },
        },
      });
  });
  const manager = page.getByRole("dialog", {
    name: "Manage Profiles",
    exact: true,
  });
  async function openAccounts() {
    if (testInfo.project.name === "mobile") {
      await page.getByRole("button", { name: "More", exact: true }).click();
      await page
        .getByRole("menuitem", { name: "Accounts", exact: true })
        .click();
    } else
      await page.getByRole("button", { name: "Accounts", exact: true }).click();
  }
  await page.goto("/account-data/inventory");
  await openAccounts();
  const toggle = manager.getByRole("switch", {
    name: "Continuous Sync (Capture)",
    exact: true,
  });
  await expect(toggle).toBeVisible();
  await expect(toggle).not.toBeChecked();
  await expect(
    manager.getByRole("spinbutton", { name: "Port", exact: true })
  ).toHaveValue("8765");
  await expect(
    manager.getByText(
      "Sync to the matching UID. New UIDs first link an unbound Default profile. Scans without a UID update Default."
    )
  ).toBeVisible();
  await expect(manager.getByRole("button", { name: "Start sync" })).toHaveCount(
    0
  );
  expect(polls).toBe(0);
  await toggle.click();
  await expect(toggle).toBeChecked();
  await expect(
    manager.getByText("Inventory synced", { exact: true })
  ).toBeVisible();
  await manager.screenshot({
    path: testInfo.outputPath("continuous-started.png"),
  });
  await manager.getByRole("button", { name: "Close", exact: true }).click();
  const syncBar = page.getByRole("region", {
    name: "Continuous Sync (Capture)",
  });
  await expect(syncBar).toContainText("Port 8765");
  await expect(syncBar.locator("time")).toContainText(/Last sync: \d+[sm] ago/);
  await expect(syncBar.getByRole("switch")).toHaveCount(0);
  await expect(syncBar.getByRole("button", { name: "Turn off" })).toHaveCount(
    0
  );
  revision = 2;
  await expect
    .poll(() =>
      page.evaluate(() => {
        const saved = localStorage.getItem("ggstarrail:workspace:v1");
        return saved
          ? JSON.parse(saved).state.account?.relics[0]?.locked
          : null;
      })
    )
    .toBe(false);
  uid = "600000002";
  revision = 3;
  await expect
    .poll(() =>
      page.evaluate(() => {
        const saved = localStorage.getItem("ggstarrail:workspace:v1");
        return saved
          ? Object.values(JSON.parse(saved).state.accountProfiles)
              .map((account: unknown) => (account as { uid?: string }).uid)
              .sort()
          : [];
      })
    )
    .toEqual(["600000001", "600000002"]);
  const continuedAt = polls;
  await page.getByRole("link", { name: "GGArtifact", exact: true }).click();
  await expect.poll(() => polls).toBeGreaterThan(continuedAt);
  await syncBar
    .getByRole("button", { name: "Connection settings", exact: true })
    .click();
  await expect(manager).toBeVisible();
  await expect(toggle).toBeChecked();
  await manager.getByRole("button", { name: /Alt.*600000002/ }).click();
  await expect(manager).toBeHidden();
  await syncBar
    .getByRole("button", { name: "Connection settings", exact: true })
    .click();
  await manager.screenshot({
    path: testInfo.outputPath("continuous-synced.png"),
  });
  await manager.getByRole("button", { name: "Close", exact: true }).click();
  expect(
    await syncBar
      .getByRole("status")
      .evaluate((element) => element.scrollWidth <= element.clientWidth)
  ).toBe(true);
  await syncBar.screenshot({
    path: testInfo.outputPath("continuous-banner.png"),
  });
  await syncBar
    .getByRole("button", { name: "Connection settings", exact: true })
    .click();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await manager.getByRole("button", { name: "Close", exact: true }).click();
  await expect(syncBar).toBeHidden();
  const stoppedAt = polls;
  await page.waitForTimeout(3300);
  expect(polls).toBe(stoppedAt);
});
