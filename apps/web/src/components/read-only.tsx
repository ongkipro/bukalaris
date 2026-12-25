"use client";

import { createContext, useContext, type ReactNode } from "react";

/** Where a save would be refused because the subscription ran out: the page to renew it. The server refuses on its own; this only stops a form from promising a save. */
const RenewHref = createContext<string | null>(null);
export const useRenewHref = () => useContext(RenewHref);
export const ReadOnlyProvider = ({ renewHref, children }: { renewHref: string | null; children: ReactNode }) => <RenewHref value={renewHref}>{children}</RenewHref>;
