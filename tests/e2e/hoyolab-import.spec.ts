import { expect, test } from "@playwright/test";
import fixture from "../fixtures/hoyolab-hsr-avatar-info.json" with {
  type: "json",
};

test("CN import needs only cookies while Global requires its device fingerprint", async ({
  page,
}, testInfo) => {
  const requests: Array<{ region: string; body: Record<string, unknown> }> = [];
  await page.route("**/api/hoyolab/*/avatar/info", async (route) => {
    const region = new URL(route.request().url()).pathname.split("/")[3];
    const body = route.request().postDataJSON() as Record<string, unknown>;
    requests.push({ region, body });
    await route.fulfill({
      json: {
        source: {
          kind: "hoyolab-hkrpg-avatar-info",
          region,
          transport: region === "cn" ? "cn-primary" : "global-primary",
        },
        data: fixture,
      },
    });
  });
  await page.goto("/account-data/inventory");
  await page
    .getByRole("main")
    .getByRole("button", { name: "Import game account", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: /credential import/ }).click();
  await dialog.getByLabel("Account service").selectOption("cn");
  await expect(dialog.getByLabel("Device ID")).toHaveCount(0);
  await expect(dialog.getByLabel("Device fingerprint")).toHaveCount(0);
  await dialog.getByLabel("Star Rail UID").fill("100000001");
  await dialog.getByLabel("Cookie header").fill("ltoken_v2=e2e-transient-cn");
  const submit = dialog.getByRole("button", {
    name: "Review equipped account data",
  });
  await expect(submit).toBeEnabled();
  await submit.scrollIntoViewIfNeeded();
  await dialog.screenshot({ path: testInfo.outputPath("cn-cookie-only.png") });
  await submit.click();
  await expect(
    dialog.getByText("Review before import", { exact: true })
  ).toBeVisible();
  expect(requests).toEqual([
    {
      region: "cn",
      body: {
        uid: "100000001",
        credentials: {
          kind: "raw-cookie",
          rawCookie: "ltoken_v2=e2e-transient-cn",
        },
      },
    },
  ]);

  await dialog
    .getByRole("button", { name: "Cancel review", exact: true })
    .click();
  await expect(dialog.getByLabel("Cookie header")).toHaveValue("");
  await dialog.getByLabel("Account service").selectOption("os");
  await dialog.getByLabel("Star Rail UID").fill("600000001");
  await dialog
    .getByLabel("Cookie header")
    .fill("ltoken_v2=e2e-transient-global");
  await expect(submit).toBeDisabled();
  await dialog.getByLabel("Device ID").fill("e2e-device");
  await expect(submit).toBeDisabled();
  await dialog.getByLabel("Device fingerprint").fill("1234567890123");
  await expect(submit).toBeEnabled();
  await submit.scrollIntoViewIfNeeded();
  await dialog.screenshot({
    path: testInfo.outputPath("global-device-fields.png"),
  });
  await submit.click();
  await expect(
    dialog.getByText("Review before import", { exact: true })
  ).toBeVisible();
  expect(requests[1]).toMatchObject({
    region: "os",
    body: { device: { deviceId: "e2e-device", deviceFp: "1234567890123" } },
  });
  const stored = await page.evaluate(() => JSON.stringify(localStorage));
  expect(stored).not.toContain("e2e-transient");
  expect(stored).not.toContain("e2e-device");
});
