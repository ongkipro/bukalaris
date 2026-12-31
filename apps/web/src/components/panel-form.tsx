import { cn } from "cn";
import type { ComponentProps } from "react";

/** The inside of a `SidePanel`: the fields scroll, the buttons stay at the bottom. */
export const panelFormClass = "flex min-h-0 flex-1 flex-col text-sm";
/** A `KeepForm` that fills a side panel: its refusal stands in line with the fields. */
export const keepPanelClass = `${panelFormClass} [&>[role=alert]]:mx-5 [&>[role=alert]]:mt-5`;
export const PanelBody = ({ className, ...props }: ComponentProps<"div">) => <div className={cn("grid min-h-0 flex-1 content-start gap-5 overflow-y-auto overscroll-contain px-5 py-5", className)} {...props} />;
export const PanelFooter = ({ className, ...props }: ComponentProps<"div">) => <div className={cn("flex flex-wrap items-center gap-2 border-t bg-background px-5 pt-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] max-sm:[&>button]:w-full max-sm:[&>a]:w-full", className)} {...props} />;
