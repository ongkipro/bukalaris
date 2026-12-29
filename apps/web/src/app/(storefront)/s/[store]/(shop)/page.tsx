import type { Metadata } from "next";
import { coverImages } from "@bukalaris/db";
import { GRID_PAGE, gridCursor, gridHref, gridRobots, gridShown, homeGrid, shareMeta, storeShell } from "./_lib";
import { HomeView } from "./_themes";
import { homeData } from "./_themes/parts";

export async function generateMetadata({ params, searchParams }: PageProps<"/s/[store]">): Promise<Metadata> {
  const { cursor, tampil } = await searchParams;
  const { store } = await params;
  const [{ scope }, page] = await Promise.all([storeShell(store), homeGrid(store, gridCursor(cursor), gridShown(tampil))]);
  const covers = await coverImages(scope, page.products.map((p) => p.id));
  return {
    // A cursor page is a page of its own (D-51 item 5).
    ...(await shareMeta(store, { title: scope.storeName, path: gridHref("", "default", page.cursor), image: page.products.map((p) => covers.get(p.id)).find(Boolean) })),
    robots: gridRobots(page.notice !== undefined || page.shown > GRID_PAGE),
  };
}

export default async function StoreHome({ params, searchParams }: PageProps<"/s/[store]">) {
  const { store } = await params;
  const { scope, base, profile, collections } = await storeShell(store);
  // SF-01 (D-51): one bounded page, newest products first, the cursor in `?cursor=`.
  const { cursor, tampil } = await searchParams;
  const page = await homeGrid(store, gridCursor(cursor), gridShown(tampil));
  return (
    <HomeView
      base={base}
      storeName={scope.storeName}
      description={profile.description}
      collections={collections}
      page={page}
      data={await homeData(scope, page, profile, collections)}
      view={profile}
    />
  );
}
