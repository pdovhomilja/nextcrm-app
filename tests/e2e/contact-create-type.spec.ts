import { test, expect } from "@playwright/test";
import { Pool } from "pg";

// The contact type is a row of crm_Contact_Types (CRM settings); the form must send its id.
test.describe("New contact with a contact type", () => {
  test.use({ storageState: "playwright/.auth/user.json" });

  test("is created with the chosen type", async ({ page }) => {
    const lastName = `Typed ${Date.now()}`;
    await page.goto("/en/crm/contacts");
    await page.waitForLoadState("networkidle", { timeout: 15000 });
    await page.getByTestId("add-contact-btn").first().click();
    await page.waitForSelector('[role="dialog"][data-state="open"]', { timeout: 10000 });

    await page.getByLabel("Last name").fill(lastName);
    await page.getByLabel("Contact type").click();
    await page.locator('[role="listbox"][data-state="open"] [role="option"]').filter({ hasText: "Partner" }).first().click();
    await page.getByTestId("contact-submit-btn").click();

    await expect(page.locator('[data-sonner-toast][data-type="success"]').first()).toBeVisible({ timeout: 15000 });
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    try {
      const { rows } = await pool.query(
        `SELECT t.name FROM "crm_Contacts" c JOIN "crm_Contact_Types" t ON t.id = c.contact_type_id WHERE c.last_name = $1`,
        [lastName],
      );
      expect(rows).toEqual([{ name: "Partner" }]);
    } finally {
      await pool.end();
    }
  });
});
