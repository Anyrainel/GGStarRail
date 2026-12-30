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

test("two parallel combat workers complete using the built team page modules", async ({
  page,
}) => {
  let url = "";
  page.on("response", async (response) => {
    if (
      response.request().resourceType() !== "script" ||
      !response.url().startsWith(`${new URL(page.url()).origin}/assets/`)
    )
      return;
    const code = await response.text().catch(() => "");
    const entry = code.match(/\/assets\/combat\.worker-[\w-]+\.js/);
    if (entry) url = entry[0];
  });
  await page.goto("/team-damage");
  await expect.poll(() => url, { timeout: 15000 }).not.toBe("");
  const results = await page.evaluate(
    async ({ url, request }) => {
      function run() {
        return new Promise<number>((resolve, reject) => {
          const worker = new Worker(url, { type: "module" });
          worker.onerror = (e) => {
            worker.terminate();
            reject(new Error(e.message));
          };
          worker.onmessage = ({ data }) => {
            worker.terminate();
            if (data.error) reject(new Error(data.error));
            else resolve(data.result?.report?.total);
          };
          worker.postMessage(request);
        });
      }
      return Promise.all([run(), run()]);
    },
    {
      url,
      request: {
        id: 1,
        beta: false,
        locale: "en",
        job: {
          kind: "simulate",
          request: {
            team: {
              id: "demo",
              members: [
                { characterId: "1102", options: {}, skill: "kit" },
                null,
                null,
                null,
              ],
              scenario: "singleBoss",
              cycles: 3,
              enemyLevel: 90,
            },
            sources: { account: null, builds: [], characterLightConeIds: {} },
          },
        },
      },
    }
  );
  expect(results[0]).toBeGreaterThan(0);
  expect(results[1]).toBe(results[0]);
});
