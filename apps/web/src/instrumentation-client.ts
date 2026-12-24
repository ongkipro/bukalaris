import { backGuard } from "@/lib/back-guard.mts";

// Runs before the page becomes interactive, so this listener stands before the router's own: a later one hears of the back button when the page has already changed.
window.addEventListener("popstate", (e) => backGuard.ask?.(e));
