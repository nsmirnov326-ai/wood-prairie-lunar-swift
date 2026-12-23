import { createFileRoute } from "@tanstack/react-router";
import { handleAdminPhoto } from "@/lib/admin/http";

export const Route = createFileRoute("/api/admin/photo")({
  server: {
    handlers: {
      POST: ({ request }) => handleAdminPhoto(request),
    },
  },
});
