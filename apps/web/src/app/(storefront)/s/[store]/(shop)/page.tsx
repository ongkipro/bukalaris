import { coverImages } from "@bukalaris/db";
import type { Metadata } from "next";
import { HomeView } from "./_components/home-view";
import { gridCursor, gridRobots, homeGrid, storeShell } from "./_lib";

export async function generateMetadata({ params, searchParams }: PageProps<"/s/[store]">): Promise<Metadata> {
  const page = await homeGrid((await params).store, gridCursor((await searchParams).cursor));
  return { robots: gridRobots(page.notice !== undefined) };
}

export default async function StoreHome({ params, searchParams }: PageProps<"/s/[store]">) {
  const { store } = await params;
  const { scope, base, profile, collections } = await storeShell(store);
  // SF-01 (D-51): one bounded page, newest products first, the cursor in `?cursor=`.
  const page = await homeGrid(store, gridCursor((await searchParams).cursor));
  const covers = await coverImages(scope, page.products.map((p) => p.id));
  return (
    <HomeView base={base} description={profile.description} collections={collections} page={page} covers={covers} />
  );
}
