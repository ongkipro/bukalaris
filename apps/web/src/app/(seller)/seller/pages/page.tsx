import { PagesScreen } from "./list-screen";

export const metadata = { title: "Halaman — Bukalaris" };

export default async function Page({ searchParams }: PageProps<"/seller/pages">) {
  return <PagesScreen kind="page" sp={await searchParams} />;
}
