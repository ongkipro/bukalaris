import { BOOKABLE, LABEL_FORMAT_LABEL, LABEL_FORMATS, type BulkStep, type OrderFulfilment, type OrderStatus } from "@bukalaris/db";

/** What a ticked row can be part of. */
export type BulkJob = BulkStep | "book" | "labels" | "slips";

/** The jobs one row can follow, as `OrderPicks` reads them from `data-step`. A parcel whose earlier booking ended is booked again from its own page. */
export const jobsOf = (status: OrderStatus, parcel: Pick<OrderFulfilment, "selectable" | "ownAccount" | "shipmentStatus"> | undefined, step?: BulkStep): BulkJob[] => [
  ...(step ? [step] : []),
  ...(parcel?.selectable
    ? [
        ...(BOOKABLE.includes(status) && !parcel.shipmentStatus ? ["book" as const] : []),
        ...(parcel.ownAccount && parcel.shipmentStatus === "booked" ? ["labels" as const] : []),
        "slips" as const,
      ]
    : []),
];

export const LABEL_SIZES = LABEL_FORMATS.map((value) => ({ value, label: LABEL_FORMAT_LABEL[value] }));
