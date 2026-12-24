/** Answers whether it held the step: it then stopped the event and put the address back. */
type Ask = (e: PopStateEvent) => boolean;
const asked: Ask[] = [];

/** Who is asked when the back button is pressed, until the returned function is called. `over`: something that lies over the page, asked before the forms under it. */
export function guardBack(ask: Ask, over = false) {
  if (over) asked.push(ask);
  else asked.unshift(ask);
  return () => {
    const i = asked.indexOf(ask);
    if (i >= 0) asked.splice(i, 1);
  };
}

/** The topmost one that has something to lose holds the step, so one press asks one question. */
export const askBack = (e: PopStateEvent) => [...asked].reverse().some((ask) => ask(e));
