import { EditPageScreen } from "../../pages/edit-screen";

export default async function Page({ params, searchParams }: PageProps<"/seller/blog/[id]">) {
  return <EditPageScreen kind="post" id={(await params).id} sp={await searchParams} />;
}
