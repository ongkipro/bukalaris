/** Who is asked first when the back button is pressed: an open panel with typed text (components/side-panel.tsx). `stopImmediatePropagation` keeps the step from the router. */
export const backGuard: { ask: ((e: PopStateEvent) => void) | null } = { ask: null };
