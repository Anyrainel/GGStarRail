import { expect, test } from "@playwright/test";
import fixture from "../fixtures/scanner/hsr-scanner-v4.json" with {
  type: "json",
};

test("background sync survives closing import and navigation, then stops from the global bar", async ({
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
  await page.goto("/account-data/inventory");
  await page
    .getByRole("main")
    .getByRole("button", { name: "Import game account", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("switch", { name: "Background inventory sync" })
    .check();
  await expect(
    dialog.getByText("Inventory synced", { exact: true })
  ).toBeVisible();
  await expect(
    dialog.getByText("Review the inventory before starting sync.")
  ).toHaveCount(0);
  await dialog.screenshot({
    path: testInfo.outputPath("continuous-started.png"),
  });
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toBeHidden();
  const syncBar = page.getByRole("region", {
    name: "Background inventory sync",
  });
  await expect(syncBar.getByText("Syncing", { exact: true })).toBeVisible();
  await syncBar.getByRole("button", { name: "Details", exact: true }).click();
  await expect(
    dialog.getByText("Inventory synced", { exact: true })
  ).toBeVisible();
  revision = 2;
  await expect.poll(() => polls).toBeGreaterThan(1);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const value = localStorage.getItem("ggstarrail:workspace:v1");
        return value
          ? JSON.parse(value).state.account?.relics[0]?.locked
          : undefined;
      })
    )
    .toBe(false);
  uid = "600000002";
  revision = 3;
  await expect
    .poll(() =>
      page.evaluate(() => {
        const value = localStorage.getItem("ggstarrail:workspace:v1");
        const profiles = value ? JSON.parse(value).state.accountProfiles : {};
        return Object.values(profiles)
          .map((account: unknown) => (account as { uid?: string }).uid)
          .sort();
      })
    )
    .toEqual(["600000001", "600000002"]);
  await expect(
    dialog.getByRole("combobox", { name: "Account profile", exact: true })
  ).toHaveValue("uid:600000001");
  await dialog
    .getByRole("combobox", { name: "Account profile", exact: true })
    .selectOption("uid:600000002");
  await expect
    .poll(() =>
      page.evaluate(() => {
        const value = localStorage.getItem("ggstarrail:workspace:v1");
        return value ? JSON.parse(value).state.account?.uid : null;
      })
    )
    .toBe("600000002");
  await dialog.screenshot({
    path: testInfo.outputPath("continuous-synced.png"),
  });
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(syncBar.getByRole("status")).toBeVisible();
  expect(
    await syncBar
      .getByText("Syncing", { exact: true })
      .evaluate((element) => element.scrollWidth <= element.clientWidth)
  ).toBe(true);
  const continuedAt = polls;
  await page.getByRole("link", { name: "GGArtifact", exact: true }).click();
  await expect.poll(() => polls).toBeGreaterThan(continuedAt);
  await page.getByRole("button", { name: "Details", exact: true }).click();
  await expect(
    dialog.getByRole("switch", { name: "Background inventory sync" })
  ).toBeChecked();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Turn off", exact: true }).click();
  await expect(syncBar).toBeHidden();
  const stoppedAt = polls;
  await page.waitForTimeout(3300);
  expect(polls).toBe(stoppedAt);
});
