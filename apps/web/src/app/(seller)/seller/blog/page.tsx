import { PagesScreen } from "../pages/list-screen";

export const metadata = { title: "Blog — Bukalaris" };

export default async function Page({ searchParams }: PageProps<"/seller/blog">) {
  return <PagesScreen kind="post" sp={await searchParams} />;
}
