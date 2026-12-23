import { createFileRoute } from "@tanstack/react-router";
import { AdminEditor } from "@/components/admin/editor";

export const Route = createFileRoute("/admin/new")({
  component: NewPostPage,
});

function NewPostPage() {
  return (
    <AdminEditor
      mode="new"
      initial={{
        title: "",
        lead: "",
        body: "",
        category: "news",
        image: null,
        sourceTitle: "Красноармейск Сегодня",
        manual: true,
      }}
    />
  );
}
