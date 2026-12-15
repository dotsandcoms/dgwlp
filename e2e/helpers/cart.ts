import { expect, type Page } from "@playwright/test";

const PRODUCT_PATH = "/product/little-prince";
const PRODUCT_NAME = "Little Prince";

/**
 * Clear the persisted cart for this browser context once.
 * Uses sessionStorage as a guard so later reloads keep `dg_cart`.
 */
export async function clearCartStorage(page: Page) {
  await page.addInitScript(() => {
    try {
      if (sessionStorage.getItem("dg_e2e_cart_cleared") === "1") return;
      localStorage.removeItem("dg_cart");
      sessionStorage.setItem("dg_e2e_cart_cleared", "1");
    } catch {
      // ignore private-mode failures
    }
  });
}

/**
 * Assert the cart drawer finished its open transition.
 */
async function expectDrawerOpen(page: Page) {
  const drawer = page.getByTestId("cart-drawer");
  await expect(drawer.getByText(/YOUR CART/)).toBeVisible();
  await expect
    .poll(async () => drawer.getAttribute("style") || "")
    .toMatch(/translateX\(0(px)?\)/);
  return drawer;
}

/**
 * Open the cart drawer from the header cart button.
 */
export async function openCart(page: Page) {
  await page.getByRole("button", { name: "Open cart" }).first().click();
  return expectDrawerOpen(page);
}

/**
 * Add the Little Prince print to the cart and wait for the drawer to open.
 */
export async function addProductToCart(page: Page) {
  await page.goto(PRODUCT_PATH, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: PRODUCT_NAME })).toBeVisible();
  await page.getByRole("button", { name: "Add to cart" }).click();
  const drawer = await expectDrawerOpen(page);
  await expect(drawer.getByText(PRODUCT_NAME)).toBeVisible();
  return { drawer, productName: PRODUCT_NAME };
}

export { PRODUCT_NAME, PRODUCT_PATH };
