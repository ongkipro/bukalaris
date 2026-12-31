import { NewPageScreen } from "../new-screen";

export const metadata = { title: "Tambah halaman — Bukalaris" };

export default async function Page({ searchParams }: PageProps<"/seller/pages/new">) {
  return <NewPageScreen kind="page" sp={await searchParams} />;
}
