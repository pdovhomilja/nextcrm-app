import { test, expect } from "@playwright/test";

// The sheet puts the focus in an empty required field. Clicking a date button or picker blurs it; an error shown at that moment
// moved the button down between mouse down and up, so the click was lost and the calendar or picker did not open.
test.describe("First click on a picker in a new record form", () => {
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

  test("opens the assigned user picker of a new contact on the first click", async ({ page }) => {
    await page.goto("/en/crm/contacts");
    await page.waitForLoadState("networkidle", { timeout: 15000 });
    await page.getByTestId("add-contact-btn").first().click();
    await page.waitForSelector('[role="dialog"][data-state="open"]', { timeout: 10000 });
    await page.getByLabel("Last name").focus();

    await page.getByText("Assigned user", { exact: true }).locator("..").getByRole("combobox").click();
    await expect(page.locator("[cmdk-input]")).toBeVisible({ timeout: 3000 });
  });
});
