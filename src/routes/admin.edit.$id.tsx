import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AdminEditor, type EditorValue } from "@/components/admin/editor";

export const Route = createFileRoute("/admin/edit/$id")({
  component: EditPostPage,
});

function EditPostPage() {
  const { id } = Route.useParams();
  const [item, setItem] = useState<EditorValue | null>(null);
  const [note, setNote] = useState("");
  useEffect(() => {
    void fetch(`/api/admin/posts?id=${encodeURIComponent(id)}`)
      .then(async (response) => {
        if (!response.ok) throw new Error("missing");
        return response.json() as Promise<{
          item: {
            id: string;
            title: string;
            lead: string;
            body: string;
            category: string;
            image: string | null;
            sourceTitle: string;
            manual: boolean;
          };
        }>;
      })
      .then((data) =>
        setItem({
          id: data.item.id,
          title: data.item.title,
          lead: data.item.lead,
          body: data.item.body,
          category: data.item.category,
          image: data.item.image,
          sourceTitle: data.item.sourceTitle,
          manual: data.item.manual,
        }),
      )
      .catch(() => setNote("Публикация не найдена."));
  }, [id]);
  if (note) return <p className="admin-error">{note}</p>;
  if (!item) return <p className="admin-note">Открываем публикацию…</p>;
  return <AdminEditor mode="edit" initial={item} />;
}
