import { test, expect } from "@playwright/test";

const e2eEmail = process.env.E2E_EMAIL || "";
const e2ePassword = process.env.E2E_PASSWORD || "";
const hasE2eAuth = Boolean(e2eEmail && e2ePassword);

test.describe("checkout abandonment recovery", () => {
  test("pending email preview links Complete payment to the order account URL", async ({ page }) => {
    await page.goto("/api/email/preview?type=pending");

    await expect(page.getByRole("heading", { name: "Complete your payment" })).toBeVisible();
    const completePayment = page.getByRole("link", { name: "COMPLETE PAYMENT" });
    await expect(completePayment).toBeVisible();
    await expect(completePayment).toHaveAttribute("href", /\/account\?order=/);
  });

  test("signed-out account order deep link shows the sign-in gate", async ({ page }) => {
    await page.goto("/account?order=DG-1050");
    await expect(page.getByText("Loading account…")).toBeHidden();
    await expect(page.getByRole("heading", { name: "You're not signed in" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
  });

  test("signed-in unpaid order shows Complete payment and stubs Peach", async ({ page }) => {
    test.skip(!hasE2eAuth, "Set E2E_EMAIL and E2E_PASSWORD to exercise signed-in unpaid recovery");

    const orderNo = "DG-E2E-1";
    const dbId = "00000000-0000-4000-8000-000000000001";

    await page.route("**/rest/v1/orders*", async (route) => {
      const rows = [
        {
          id: dbId,
          order_no: orderNo,
          status: "pending",
          created_at: "2026-12-15T00:00:00Z",
          total_cents: 150000,
          shipping_cents: 0,
          subtotal_cents: 150000,
          delivery: {
            street: "6 Somerville Avenue",
            suburb: "Melrose Estate",
            city: "Johannesburg",
            province: "Gauteng",
            postal: "2196",
          },
          payment_provider: "peach",
          tracking_no: null,
          shipping_method: "standard",
          email: e2eEmail,
          order_items: [
            {
              product_name: "Little Prince",
              size_id: "300x400",
              material_id: "paper",
              frame_colour_id: null,
              colour: "colour",
              unit_price_cents: 150000,
              qty: 1,
            },
          ],
        },
      ];
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "Content-Range": "0-0/1" },
        body: JSON.stringify(rows),
      });
    });

    let peachCalled = false;
    await page.route("**/api/peach/checkout", async (route) => {
      peachCalled = true;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ redirectUrl: "https://example.com/peach-stub" }),
      });
    });

    await page.goto(`/account?order=${orderNo}`);
    await expect(page.getByText("Loading account…")).toBeHidden();
    await page.getByRole("button", { name: "Sign in", exact: true }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await dialog.getByPlaceholder("Email address").fill(e2eEmail);
    await dialog.getByPlaceholder("Password").fill(e2ePassword);
    await dialog.getByRole("button", { name: "Sign in", exact: true }).click();

    await expect(page.getByRole("heading", { name: orderNo })).toBeVisible();
    await expect(page.getByRole("button", { name: "Complete payment" })).toBeVisible();

    await page.getByRole("button", { name: "Complete payment" }).click();
    await expect.poll(() => peachCalled).toBeTruthy();
    await expect(page).toHaveURL(/example\.com\/peach-stub/);
  });
});
