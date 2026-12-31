"use client";

import { useSyncExternalStore, type ReactNode } from "react";

const subscribe = () => () => {};

/**
 * What a browser without JavaScript sees in place of a dialog, a menu or a panel. Not a `<noscript>`: a form with a server action can reach the page after the
 * rest of it, and the script that puts it in its place finds nothing inside a `<noscript>` ("Cannot read properties of null (reading 'parentNode')").
 * With JavaScript it is hidden, and gone as soon as React runs, so no field exists twice.
 */
export function NoScript({ children }: { children: ReactNode }) {
  const served = useSyncExternalStore(subscribe, () => false, () => true);
  return served && <div className="hidden noscript:block">{children}</div>;
}
