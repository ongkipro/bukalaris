import { EditPageScreen } from "../edit-screen";

export default async function Page({ params, searchParams }: PageProps<"/seller/pages/[id]">) {
  return <EditPageScreen kind="page" id={(await params).id} sp={await searchParams} />;
}
