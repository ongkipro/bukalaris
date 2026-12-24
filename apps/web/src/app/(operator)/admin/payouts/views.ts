/** The statuses behind the two views of the payout queue, per kind. */
export const TRANSFER_VIEW = {
  open: { payout: ["requested", "processing"], refund: ["pending", "processing"] },
  done: { payout: ["paid", "rejected"], refund: ["completed", "failed"] },
} as const;
