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
            eventDate: string;
            eventTime: string;
            venue: string;
            address: string;
            price: string;
            organizerUrl: string;
            zhkhKind: string;
            places: string;
            statusLabel: string;
            statusReason: string | null;
            photoLabel: string;
            hiddenReason: string | null;
            status: string;
            imageOriginal: string | null;
            imageClean: string | null;
            imageShow: "clean" | "original";
            imageCleanState: string | null;
            imageCleanedAt: string | null;
            imageCleanNote: string | null;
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
          eventDate: data.item.eventDate,
          eventTime: data.item.eventTime,
          venue: data.item.venue,
          address: data.item.address,
          price: data.item.price,
          organizerUrl: data.item.organizerUrl,
          zhkhKind: data.item.zhkhKind,
          places: data.item.places,
          statusLabel: data.item.statusLabel,
          statusReason: data.item.statusReason,
          photoLabel: data.item.photoLabel,
          hiddenReason: data.item.hiddenReason,
          status: data.item.status,
          imageOriginal: data.item.imageOriginal,
          imageClean: data.item.imageClean,
          imageShow: data.item.imageShow,
          imageCleanState: data.item.imageCleanState,
          imageCleanedAt: data.item.imageCleanedAt,
          imageCleanNote: data.item.imageCleanNote,
        }),
      )
      .catch(() => setNote("Публикация не найдена."));
  }, [id]);
  if (note) return <p className="admin-error">{note}</p>;
  if (!item) return <p className="admin-note">Открываем публикацию…</p>;
  return <AdminEditor mode="edit" initial={item} />;
}
