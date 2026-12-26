"use client";

import type { TrafficSource, TrafficStep } from "@bukalaris/db";
import { useEffect } from "react";
import { trafficSourceOf } from "./traffic-source.mts";

// The browser's half of the store's visit counters (T-180, D-96). The tab session is the visit: `sessionStorage` keeps, per store, the source word and what was
// already counted, and nothing leaves the tab but the step itself. Without session storage a reload cannot be told from a new visit, so nothing is counted.
// Apart from the ad pixels: this runs in every store, and changes no ad event.

type Visit = { source: TrafficSource; steps: TrafficStep[]; product: string[]; cart: string[]; /** Missing in a tab opened before T-204. */ landing?: string[] };
/** Set by `/r/<token>` for a minute: the referral redirect carries no query, so the landing page could not know. */
const FROM_AFFILIATE = /(?:^|; )bl_from=affiliate(?:;|$)/;
const keyOf = (store: string) => `bl_visit:${store}`;

function read(store: string): Visit | null {
  const v = sessionStorage.getItem(keyOf(store));
  return v ? (JSON.parse(v) as Visit) : null;
}

/** Counts a step once per visit, and a product or landing page (`item`) once per visit and step; the first call of a tab session counts the visit too. Never throws. */
export function countStep(store: string, step: TrafficStep, item?: string, cartSource?: TrafficSource | null) {
  try {
    const known = read(store);
    const v = known ?? { source: cartSource ?? trafficSourceOf(location.search, document.referrer, location.hostname, FROM_AFFILIATE.test(document.cookie)), steps: [], product: [], cart: [] };
    const sends: { step: TrafficStep; product?: string; page?: string; again?: true }[] = [];
    if (!v.steps.includes("visit")) sends.push({ step: "visit" });
    const again = v.steps.includes(step);
    if (step === "product" || step === "cart") {
      if (item && !v[step].includes(item)) {
        v[step].push(item);
        sends.push({ step, product: item, ...(again ? { again } : {}) });
      }
    } else if (step === "landing") {
      if (item && !v.landing?.includes(item)) {
        (v.landing ??= []).push(item);
        sends.push({ step, page: item });
      }
    } else if (step === "checkout" && !again) sends.push({ step });
    if (sends.length === 0) return;
    v.steps.push(...sends.filter((s) => !s.again).map((s) => s.step));
    sessionStorage.setItem(keyOf(store), JSON.stringify(v)); // before sending: a lost request is one visit too few, never one too many
    for (const s of sends)
      void fetch("/api/visits", { method: "POST", headers: { "content-type": "application/json" }, keepalive: true, body: JSON.stringify({ store, source: v.source, ...s }) }).catch(() => {});
  } catch {
    // storage blocked
  }
}

/**
 * One step of the visit, once the page is really shown (a prerendered page is not a visit yet). `cartSource` starts a visit that begins at the checkout: on
 * another host this tab has no source of its own. While mounted, a form that puts a variant in the cart also carries the visit's source word.
 */
export function VisitCounter({ store, step = "visit", product, landing, cartSource }: { store: string; step?: TrafficStep; product?: string; /** Address of the landing page this is, counted besides `step`. */ landing?: string; cartSource?: TrafficSource | null }) {
  useEffect(() => {
    const count = () => {
      countStep(store, step, product, cartSource);
      if (landing) countStep(store, "landing", landing);
    };
    if ((document as { prerendering?: boolean }).prerendering) document.addEventListener("prerenderingchange", count, { once: true });
    else count();
    const addSource = (e: FormDataEvent) => {
      if (!e.formData.has("variantId")) return;
      try {
        const v = read(store);
        if (v) e.formData.set("source", v.source);
      } catch {
        // storage blocked: the cart's source stays unknown
      }
    };
    document.addEventListener("formdata", addSource);
    return () => {
      document.removeEventListener("prerenderingchange", count);
      document.removeEventListener("formdata", addSource);
    };
  }, [store, step, product, landing, cartSource]);
  return null;
}
