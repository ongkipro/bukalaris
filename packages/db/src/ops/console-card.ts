/** One part of a console page with its own source: hidden (no capability), failed (its own error, never an empty or zero value) or read. */
export type Card<T> = { state: "hidden" } | { state: "error" } | { state: "ok"; data: T };
export async function card<T>(visible: boolean, load: () => Promise<T>): Promise<Card<T>> {
  if (!visible) return { state: "hidden" };
  try {
    return { state: "ok", data: await load() };
  } catch {
    return { state: "error" };
  }
}
