import { expect, test } from "@playwright/test";

for (const chunk of ["index", "I18nContext", "FeedbackPage"]) {
  test(`rollout recovers a missing ${chunk} on a deep link`, async ({
    page,
  }) => {
    let misses = 0;
    await page.route(new RegExp(`/assets/${chunk}-[\\w-]+\\.js$`), (route) => {
      if (misses++ === 0) return route.fulfill({ status: 404 });
      return route.continue();
    });
    await page.route("**/api/feedback/v1/submissions**", (route) =>
      route.fulfill({ json: { items: [], nextCursor: null } })
    );
    await page.addInitScript(() => {
      if (!sessionStorage.getItem("ggstarrail:seeded")) {
        localStorage.setItem("ggstarrail:rollout-sentinel", "saved");
        sessionStorage.setItem("ggstarrail:seeded", "1");
      }
    });
    await page.goto("/feedback?source=fixture#posts");
    await expect.poll(() => misses, { timeout: 12000 }).toBe(2);
    await expect(
      page.getByRole("heading", { name: "Feedback" }).first()
    ).toBeVisible();
    await expect(page).toHaveURL("/feedback?source=fixture#posts");
    expect(
      await page.evaluate(() =>
        localStorage.getItem("ggstarrail:rollout-sentinel")
      )
    ).toBe("saved");
  });
}
test("rollout stops after one automatic retry and provides manual reload", async ({
  page,
}) => {
  let attempts = 0;
  await page.route(/\/assets\/index-[\w-]+\.js$/, (route) => {
    attempts++;
    return route.fulfill({ status: 404 });
  });
  await page.goto("/");
  await expect.poll(() => attempts, { timeout: 10000 }).toBe(2);
  await expect(page.getByRole("button", { name: /Reload/ })).toBeVisible();
  await page.waitForTimeout(2500);
  expect(attempts).toBe(2);
});

test("production routes work without import map support", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/feedback", async (route) => {
    const response = await route.fetch();
    const html = await response.text();
    expect(html).toContain('<script type="importmap">');
    await route.fulfill({
      response,
      body: html.replace(/<script type="importmap">[^<]*<\/script>/, ""),
    });
  });
  await page.goto("/feedback");
  await expect(
    page.getByRole("heading", { name: "Feedback" }).first()
  ).toBeVisible();
  expect(errors).toEqual([]);
});
