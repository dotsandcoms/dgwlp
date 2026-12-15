import { test, expect } from "@playwright/test";
import {
  addProductToCart,
  clearCartStorage,
  openCart,
  PRODUCT_NAME,
} from "./helpers/cart";

test.describe("shopping cart", () => {
  test.beforeEach(async ({ page }) => {
    await clearCartStorage(page);
  });

  test("shows empty cart drawer", async ({ page }) => {
    await page.goto("/");
    await openCart(page);
    await expect(page.getByText("Your cart is empty.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Keep browsing" })).toBeVisible();
  });

  test("adds a print and opens the cart drawer", async ({ page }) => {
    const { drawer } = await addProductToCart(page);
    await expect(drawer.getByText(/YOUR CART \(1\)/)).toBeVisible();
    await expect(drawer.getByTestId("cart-line-qty")).toHaveText("1");
  });

  test("updates quantity with plus and minus", async ({ page }) => {
    const { drawer } = await addProductToCart(page);
    const qty = drawer.getByTestId("cart-line-qty");

    await drawer.getByRole("button", { name: `Increase quantity for ${PRODUCT_NAME}` }).click();
    await expect(qty).toHaveText("2");
    await expect(drawer.getByText(/YOUR CART \(2\)/)).toBeVisible();

    await drawer.getByRole("button", { name: `Decrease quantity for ${PRODUCT_NAME}` }).click();
    await expect(qty).toHaveText("1");
    await expect(drawer.getByText(/YOUR CART \(1\)/)).toBeVisible();
  });

  test("removes a line and returns to empty state", async ({ page }) => {
    const { drawer } = await addProductToCart(page);
    await drawer.getByRole("button", { name: `Remove ${PRODUCT_NAME} from cart` }).click();
    await expect(page.getByText("Item removed")).toBeVisible();
    await expect(drawer.getByText("Your cart is empty.")).toBeVisible();
  });

  test("persists cart contents after reload", async ({ page }) => {
    await addProductToCart(page);
    await page.reload({ waitUntil: "domcontentloaded" });
    const drawer = await openCart(page);
    await expect(drawer.getByText(PRODUCT_NAME)).toBeVisible();
    await expect(drawer.getByText(/YOUR CART \(1\)/)).toBeVisible();
  });

  test("navigates to checkout with the cart line", async ({ page }) => {
    const { drawer } = await addProductToCart(page);
    await Promise.all([
      page.waitForURL(/\/checkout/),
      drawer.getByRole("button", { name: "Secure checkout →" }).click(),
    ]);
    await expect(page.getByRole("heading", { name: /checkout|order/i }).or(page.getByText(/Secure checkout|Delivery|Payment/i)).first()).toBeVisible();
    await expect(page.locator("main").getByText(PRODUCT_NAME).first()).toBeVisible();
  });
});
