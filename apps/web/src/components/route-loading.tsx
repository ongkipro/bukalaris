import { HashTarget } from "@/components/hash-target";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "cn";
import { headers } from "next/headers";
import { Suspense, type ReactNode } from "react";

const panel = "rounded-xl bg-card p-4 sm:p-6";
const SHAPE = {
  list: (
    <>
      <Skeleton className="h-8 w-64 max-w-full" />
      <div className={cn(panel, "grid gap-4")}>
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex h-9 items-center gap-4">
            <Skeleton className="h-4 min-w-0 flex-1" />
            <Skeleton className="h-4 w-20 max-sm:hidden" />
            <Skeleton className="h-4 w-24" />
          </div>
        ))}
      </div>
    </>
  ),
  form: (
    <div className={cn(panel, "grid max-w-3xl gap-6")}>
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="grid gap-2">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-9 w-full" />
        </div>
      ))}
    </div>
  ),
  dashboard: (
    <>
      <div className={cn(panel, "grid grid-cols-2 gap-6 lg:grid-cols-4")}>
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="grid gap-2">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-7 w-28 max-w-full" />
          </div>
        ))}
      </div>
      <div className={panel}><Skeleton className="h-56 w-full" /></div>
    </>
  ),
};
export type LoadingShape = keyof typeof SHAPE;

/**
 * The grey shape of the coming page, for a `loading.tsx`. Only a segment without a `notFound()` or redirect below it may have one: a Suspense boundary
 * above such a page answers 200 before the page can say 404 (docs/tracks/catalog.md). Every other page uses `Streamed` below its header.
 */
export function RouteLoading({ shape = "list", header = true }: { shape?: LoadingShape; header?: boolean }) {
  return (
    <div role="status" aria-label="Memuat halaman" className="grid gap-6">
      {header && <Skeleton className="h-8 w-48" />}
      {SHAPE[shape]}
    </div>
  );
}

/**
 * The slow part of a page, under a header that is already there: `<Streamed shape="list">{rows(scope, query)}</Streamed>`, where `rows` is an async function
 * that returns the content. Ask for access, and answer 404 or redirect, before it. A page opened by its address waits and arrives whole, so it reads
 * without JavaScript; only a click inside the console shows the shape first.
 */
export async function Streamed({ shape, children }: { shape: LoadingShape; children: Promise<Awaited<ReactNode>> }) {
  const inside = (await headers()).get("sec-fetch-dest") === "empty";
  const content = inside ? children : await children;
  // One shape for both: the answer to an action comes as `inside`, and another shape would mount the content anew: the refusal and what was typed would be lost.
  return <Suspense fallback={<RouteLoading shape={shape} header={false} />}>{content}<HashTarget /></Suspense>;
}
