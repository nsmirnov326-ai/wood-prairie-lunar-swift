import { createFileRoute } from "@tanstack/react-router";
import { handleAdminPhotos } from "@/lib/admin/photos-http";

export const Route = createFileRoute("/api/admin/photos")({
  server: {
    handlers: {
      GET: ({ request }) => handleAdminPhotos(request),
      POST: ({ request }) => handleAdminPhotos(request),
    },
  },
});
