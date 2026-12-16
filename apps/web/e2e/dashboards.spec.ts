import { expect, test } from "@playwright/test";
import { base, freshContext, publishedDashboard, seed, shareLink } from "./helpers";

const ws = () => seed().workspaceId;

test.describe("building", () => {
  test("template → edit → publish", async ({ page }) => {
    await page.goto(`/w/${ws()}/dashboards`);
    await page.getByRole("region", { name: "Templates" }).getByRole("button", { name: /Ads performance/ }).click();
    await page.getByRole("dialog").getByLabel("Name").fill("E2E ads dashboard");
    await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();

    await page.waitForURL(/\/dashboards\/[^/]+\/edit$/);
    await expect(page.locator("[data-widget]").first()).toBeVisible();
    // Autosave settles before publishing.
    await expect(page.getByRole("status").filter({ hasText: /saved|Saving/i })).toHaveText(/^(Draft saved|Saved · v\d+ live)$/);

    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Publish", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: /live/ })).toHaveText(/v1 live/);

    // What was published shows up in the list and opens as a viewer with real numbers.
    await page.goto(`/w/${ws()}/dashboards`);
    await expect(page.getByRole("link", { name: /E2E ads dashboard/ })).toBeVisible();
    await expect(page.getByText("Published v1")).toBeVisible();
    await page.getByRole("link", { name: /E2E ads dashboard/ }).click();
    await expect(page.getByRole("figure").first()).toBeVisible();
    await expect(page.getByText("Try again")).toHaveCount(0);
  });

  test("moving a widget with the keyboard only", async ({ page, request }) => {
    const id = await publishedDashboard(request, "E2E keyboard");
    await page.goto(`/w/${ws()}/dashboards/${id}/edit`);
    const spend = page.getByRole("group", { name: /Scorecard: Spend/ });
    await expect(spend).toBeVisible();
    const before = (await spend.boundingBox())!;

    await spend.focus(); // focusing a widget selects it
    await page.keyboard.press("ArrowRight");
    await expect(page.locator(".sr-only[aria-live=polite]")).toContainText("Moved to column 2, row 1");
    await expect.poll(async () => (await spend.boundingBox())!.x).toBeGreaterThan(before.x + 20);

    await page.keyboard.press("Shift+ArrowRight");
    await expect(page.locator(".sr-only[aria-live=polite]")).toContainText("Resized");
    // Autosave keeps the move, and a reload shows it where we put it.
    await expect(page.getByRole("status").filter({ hasText: /saved|Saving/i })).toHaveText(/^(Draft saved|Saved · v\d+ live)$/);
    const saved = await (await request.get(`${base()}/dashboards/${id}`)).json();
    const layout = saved.doc.pages[0].widgets.find((w: { id: string }) => w.id === "spend").layout;
    expect(layout.x).toBe(1);
  });
});

test.describe("sharing", () => {
  test("a password-protected link opens only with the password, in a signed-out browser", async ({ browser, request }) => {
    const id = await publishedDashboard(request, "E2E shared");
    const { token } = await shareLink(request, id, { password: "open sesame" });

    const ctx = await freshContext(browser);
    const page = await ctx.newPage();
    await page.goto(`/d/${token}`);
    await expect(page.getByText("This dashboard is protected")).toBeVisible();

    await page.getByLabel("Password", { exact: true }).fill("not the password");
    await page.getByRole("button", { name: "Open dashboard" }).click();
    await expect(page.getByText("That password isn't right.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "E2E shared" })).toHaveCount(0);

    await page.getByLabel("Password", { exact: true }).fill("open sesame");
    await page.getByRole("button", { name: "Open dashboard" }).click();
    await expect(page.getByRole("heading", { name: "E2E shared" })).toBeVisible();
    const spend = page.getByRole("figure", { name: /^Spend/ });
    await expect(spend).toBeVisible();
    await expect(spend).not.toHaveAccessibleName(/Spend\. Spend: 0\b/);
    await expect(page.getByText("Festive Sale")).toBeVisible();
    await ctx.close();
  });

  test("a turned-off link shows nothing", async ({ browser, request }) => {
    const id = await publishedDashboard(request, "E2E revoked");
    const link = (await (await request.post(`${base()}/dashboards/${id}/shares`, { data: { kind: "link" } })).json()) as { id: string; token: string };
    expect((await request.delete(`${base()}/dashboards/${id}/shares/${link.id}`)).status()).toBe(204);
    const ctx = await freshContext(browser);
    const page = await ctx.newPage();
    await page.goto(`/d/${link.token}`);
    await expect(page.getByText("This dashboard isn't available")).toBeVisible();
    await ctx.close();
  });

  test("the PDF download is a real PDF", async ({ browser, request }) => {
    const id = await publishedDashboard(request, "E2E pdf");
    const { token } = await shareLink(request, id, {});
    const ctx = await freshContext(browser);
    const res = await ctx.request.get(`/api/public/dashboards/${token}/pdf`);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("application/pdf");
    expect((await res.body()).subarray(0, 5).toString()).toBe("%PDF-");

    // The button on the page points at it, and clicking downloads the same.
    const page = await ctx.newPage();
    await page.goto(`/d/${token}`);
    const download = page.waitForEvent("download");
    await page.getByRole("link", { name: /Download PDF/ }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/\.pdf$/);
    await ctx.close();
  });
});

test.describe("phones", () => {
  test("the viewer reads in one column and filters live in a sheet", async ({ browser, request }) => {
    const id = await publishedDashboard(request, "E2E phone");
    const ctx = await browser.newContext({ baseURL: process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3250", storageState: "e2e/.auth/user.json", viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    await page.goto(`/w/${ws()}/dashboards/${id}`);
    const spend = page.getByRole("figure", { name: /^Spend/ });
    const table = page.getByRole("figure", { name: /^By campaign/ });
    await expect(spend).toBeVisible();
    await expect(table).toBeVisible();
    // One column: the table sits below the scorecard (scorecards go two across on a phone, tables use the full width).
    const a = (await spend.boundingBox())!;
    const b = (await table.boundingBox())!;
    expect(b.y).toBeGreaterThan(a.y + a.height - 1);
    expect(a.width).toBeGreaterThan(120);
    expect(b.width).toBeGreaterThan(300);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    // Filters collapse into a "Filters" button that opens a bottom sheet.
    await page.getByRole("button", { name: /^Filters/ }).click();
    const sheet = page.getByRole("dialog");
    await expect(sheet).toBeVisible();
    await expect(sheet.getByText("Platform")).toBeVisible();
    await ctx.close();
  });
});
