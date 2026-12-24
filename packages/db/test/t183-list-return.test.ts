import { describe, expect, it } from "vitest";
import { listReturn } from "../../../apps/web/src/lib/list-return.mts";

// T-183 (F-05): the back link of a record keeps the list's query and can lead nowhere else. No database rows are used here.
const LIST = "/seller/orders";
const back = (v: unknown) => listReturn(v, LIST, ["tab", "q", "page"]);

describe("T-183 back to the list", () => {
  it("keeps the tab, the search and the page", () => {
    expect(back("/seller/orders?tab=dikirim&q=budi+santoso&page=3")).toBe("/seller/orders?tab=dikirim&q=budi+santoso&page=3");
    expect(back("/seller/orders")).toBe(LIST);
  });

  it("ignores an address that is not this list", () => {
    for (const foreign of ["https://jahat.example/seller/orders?tab=x", "//jahat.example?tab=x", "/seller/ordersx?tab=x", "/seller/orders/../../admin?tab=x", "/seller/products?tab=x", "javascript:alert(1)", "\\\\jahat.example", "", undefined, null, ["/seller/orders?tab=x"]]) {
      expect(back(foreign), String(foreign)).toBe(LIST);
    }
  });

  it("drops parameters the list does not know, also messages of an earlier save", () => {
    expect(back("/seller/orders?tab=dikirim&next=https://jahat.example&next=2&saved=1&error=x")).toBe("/seller/orders?tab=dikirim");
    expect(back("/seller/orders?panel=impor")).toBe(LIST);
    expect(listReturn("/seller/orders?panel=impor&saved=1", LIST)).toBe("/seller/orders?panel=impor"); // without a list of names only the messages go
  });
});
