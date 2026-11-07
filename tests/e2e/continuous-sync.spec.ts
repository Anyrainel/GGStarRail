import { expect, test } from "@playwright/test";
import fixture from "../fixtures/scanner/hsr-scanner-v4.json" with {
  type: "json",
};

test("continuous sync reviews a baseline and stops when the import dialog closes", async ({
  page,
}, testInfo) => {
  let revision = 1;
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
  await dialog.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(
    dialog.getByText("GGScanner · connected", { exact: true })
  ).toBeVisible();
  await dialog
    .getByRole("checkbox", { name: "Continuous inventory sync" })
    .check();
  await expect(
    dialog.getByText("Review the inventory before starting sync.")
  ).toBeVisible();
  await dialog.screenshot({
    path: testInfo.outputPath("continuous-review.png"),
  });
  await dialog
    .getByRole("button", { name: "Apply reviewed data", exact: true })
    .click();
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
  await dialog.screenshot({
    path: testInfo.outputPath("continuous-synced.png"),
  });
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  const stoppedAt = polls;
  await page.waitForTimeout(3300);
  expect(polls).toBe(stoppedAt);
});
