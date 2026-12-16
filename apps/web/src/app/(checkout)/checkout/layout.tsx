export const metadata = { title: "Checkout", robots: { index: false, follow: false } }; // T-103: served on indexable store hosts

// Platform-owned pages: no storefront theme, header or scripts (ARCH-7, UX-12). Each page draws `BuyerFrame` itself, because only
// the page knows the store whose name leads it (D-65).
export default function CheckoutLayout({ children }: LayoutProps<"/checkout">) {
  return children;
}
