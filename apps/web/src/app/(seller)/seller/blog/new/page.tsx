import { NewPageScreen } from "../../pages/new-screen";

export const metadata = { title: "Tulis artikel — Bukalaris" };

export default async function Page({ searchParams }: PageProps<"/seller/blog/new">) {
  return <NewPageScreen kind="post" sp={await searchParams} />;
}
