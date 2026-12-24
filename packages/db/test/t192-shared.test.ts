import { afterEach, describe, expect, it } from "vitest";
import { askBack, guardBack } from "../../../apps/web/src/lib/back-guard.mts";

// T-192 (U5): one press of the back button asks one question, the open panel before the form under it, whichever of the two was drawn first.
describe("back button guard", () => {
  const off: (() => void)[] = [];
  const asked: string[] = [];
  const guard = (name: string, holds: () => boolean, over?: boolean) => {
    const stop = guardBack(() => holds() && asked.push(name) > 0, over);
    off.push(stop);
    return stop;
  };
  const press = () => {
    asked.length = 0;
    const held = askBack({} as PopStateEvent);
    return { held, asked: [...asked] };
  };
  afterEach(() => { for (const stop of off.splice(0)) stop(); });

  it.each([["the panel first", true], ["the form first", false]])("the panel is asked, then the form (drawn: %s)", (_, panelFirst) => {
    let typed = true;
    const panel = () => guard("panel", () => typed, true);
    if (panelFirst) panel();
    guard("form", () => true);
    if (!panelFirst) panel();
    expect(press()).toEqual({ held: true, asked: ["panel"] });
    typed = false; // "Buang": the next step is the form's
    expect(press()).toEqual({ held: true, asked: ["form"] });
  });

  it("lets the step through when nothing would be lost, and forgets who has left the page", () => {
    guard("form", () => false);
    const stop = guard("panel", () => true, true);
    expect(press().held).toBe(true);
    stop();
    expect(press()).toEqual({ held: false, asked: [] });
  });
});
