export const metadata = { title: "Status pesanan", robots: { index: false, follow: false } }; // T-103: served on indexable store hosts

// Platform-owned, read-only buyer page reached from e-mail links (T-36): no storefront theme, no navigation, nothing beyond the
// one order the signed link grants. The page draws `BuyerFrame` with the order's store (D-65).
export default function OrderStatusLayout({ children }: LayoutProps<"/o">) {
  return children;
}
