import assert from "node:assert/strict";
import { describe, it } from "vite-plus/test";

import { ShopifyCartView } from "@/app/[mode]/[locale]/cart/shopify-cart-view";
import {
  cartData,
  cartLine,
  productByHandle,
  renderWithCart,
  visibleText,
} from "./harness";

function renderCart(discountCodes: { code: string; applicable: boolean }[]) {
  const product = productByHandle("weatherline-shell");
  const variant = product.variants[0];
  assert.ok(variant);
  const line = Object.assign(cartLine(product, variant), {
    cost: { totalAmount: { amount: "10.0", currencyCode: "USD" } },
  });
  const data = cartData([line]);
  Object.assign(data.cart ?? {}, { discountCodes });
  return visibleText(renderWithCart(<ShopifyCartView />, data).container);
}

describe("cart discount codes", () => {
  it("shows the codes that apply, and only those", () => {
    const text = renderCart([
      { code: "SAVE10", applicable: true },
      { code: "EXPIRED", applicable: false },
    ]);
    assert.match(text, /Discount ?SAVE10/);
    assert.doesNotMatch(text, /EXPIRED/);
  });

  it("shows no discount row without an applicable code", () => {
    assert.doesNotMatch(
      renderCart([{ code: "EXPIRED", applicable: false }]),
      /Discount/,
    );
  });
});
