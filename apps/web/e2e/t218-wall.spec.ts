import { expect, test } from "@playwright/test";
import { layWall } from "../src/app/(storefront)/s/[store]/(shop)/_components/wall";

// T-218 (D-116): the wall of the theme Galeri. The function runs on a page of its own, so the cards' heights are known here.

const CSS = `ul { --cols: 3; display: grid; grid-template-columns: repeat(var(--cols), 100px); gap: 10px; align-items: start; margin: 0; padding: 0; list-style: none }
  @supports (display: grid-lanes) { ul { display: grid-lanes } }`;
const card = (height: number) => `<li style="height:${height}px"></li>`;

test("each card stands in the shortest column, and a longer list or a narrower page leaves no overlap", async ({ page }) => {
  await page.setContent(`<style>${CSS}</style><ul>${[300, 100, 180, 100, 50].map(card).join("")}</ul>`);
  const list = page.locator("ul");
  const places = () => list.evaluate((ul) => [...ul.children].map((c) => [(c as HTMLElement).offsetLeft - (ul as HTMLElement).offsetLeft, (c as HTMLElement).offsetTop - (ul as HTMLElement).offsetTop]));
  await list.evaluate(layWall);
  const first = [[0, 0], [110, 0], [220, 0], [110, 110], [220, 190]];
  expect(await places()).toEqual(first);

  // "Muat lagi": the cards already shown stay.
  await list.evaluate((ul, html) => ul.insertAdjacentHTML("beforeend", html), card(80) + card(80));
  await list.evaluate(layWall);
  expect(await places()).toEqual([...first, [110, 220], [220, 250]]);

  // Two columns: none keeps a third one alive.
  await list.evaluate((ul) => ul.style.setProperty("--cols", "2"));
  await list.evaluate(layWall);
  expect(await places()).toEqual([[0, 0], [110, 0], [110, 110], [0, 310], [110, 300], [110, 360], [0, 420]]);
});
