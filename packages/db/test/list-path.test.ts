import { describe, expect, it } from "vitest";
import { listPath } from "../../../apps/web/src/lib/list-path.mts";

// F-11: where another store opens after a switch. The address comes from the browser, so anything but a plain Seller Admin path falls back to the home page.
describe("listPath", () => {
  it.each([
    ["/seller", "/seller"],
    ["/seller/orders", "/seller/orders"],
    ["/seller/promotions/flash-sales", "/seller/promotions/flash-sales"],
    ["/seller/products/new", "/seller/products/new"],
    ["/seller/orders/123", "/seller/orders"],
    ["/seller/landing-pages/9/preview", "/seller/landing-pages"],
    ["/seller/billing/invoices/12", "/seller/billing"],
    ["/seller/orders/print", "/seller/orders"],
  ])("%s opens %s", (from, to) => expect(listPath(from)).toBe(to));

  it.each([undefined, null, "", "/admin", "/seller/../admin", "//evil.example/seller", "https://evil.example", "/seller/orders?status=new", "/sellerx", "/seller/orders/"])("refuses %s", (from) => expect(listPath(from)).toBe("/seller"));
});
