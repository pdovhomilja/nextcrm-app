import { test, expect } from "@playwright/test";

// The sheet puts the focus in the empty name field. Clicking a date button blurs it; an error shown at that moment
// moved the button down between mouse down and up, so the click was lost and the calendar did not open.
test.describe("New opportunity date picker", () => {
  test.use({ storageState: "playwright/.auth/user.json" });

  test("opens the calendar on the first click, before anything is filled in", async ({ page }) => {
    await page.goto("/en/crm/opportunities");
    await page.waitForLoadState("networkidle", { timeout: 15000 });
    await page.getByTestId("add-opportunity-btn").click();
    await page.waitForSelector('[role="dialog"][data-state="open"]', { timeout: 10000 });
    await expect(page.getByLabel("Opportunity name")).toBeFocused();

    await page.getByLabel("Expected close date").click();
    await expect(page.locator('[role="dialog"] table')).toBeVisible({ timeout: 3000 });
  });
});
