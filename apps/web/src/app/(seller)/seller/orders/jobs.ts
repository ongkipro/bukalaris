import { BOOKABLE, LABEL_FORMAT_LABEL, LABEL_FORMATS, type BulkStep, type BulkStop, type OrderFulfilment, type OrderStatus } from "@bukalaris/db";

/** What a ticked row can be part of. */
export type BulkJob = BulkStep | BulkStop | "book" | "labels" | "slips";

/** How one order may be stopped together with others: a new COD order, and an unpaid one without a proof to look at (`stopOrders` checks it again). */
export const stopOf = (o: { status: OrderStatus; proofWaiting: boolean }): BulkStop | undefined => (o.status === "awaiting_confirmation" ? "reject" : o.status === "awaiting_payment" && !o.proofWaiting ? "cancel" : undefined);

/** The jobs one row can follow, as `OrderPicks` reads them from `data-step`. A parcel whose earlier booking ended is booked again from its own page. */
export const jobsOf = (status: OrderStatus, parcel: Pick<OrderFulfilment, "selectable" | "ownAccount" | "shipmentStatus"> | undefined, step?: BulkStep, stop?: BulkStop): BulkJob[] => [
  ...(step ? [step] : []),
  ...(parcel?.selectable
    ? [
        ...(BOOKABLE.includes(status) && !parcel.shipmentStatus ? ["book" as const] : []),
        ...(parcel.ownAccount && parcel.shipmentStatus === "booked" ? ["labels" as const] : []),
        "slips" as const,
      ]
    : []),
  ...(stop ? [stop] : []),
];

export const LABEL_SIZES = LABEL_FORMATS.map((value) => ({ value, label: LABEL_FORMAT_LABEL[value] }));
