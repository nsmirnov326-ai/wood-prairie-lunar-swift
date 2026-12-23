import { createFileRoute } from "@tanstack/react-router";
import { handleMedia } from "@/lib/admin/http";

export const Route = createFileRoute("/api/media/$id")({
  server: {
    handlers: {
      GET: ({ params }) => handleMedia(params.id),
    },
  },
});
