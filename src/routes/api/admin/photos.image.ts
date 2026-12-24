import { createFileRoute } from "@tanstack/react-router";
import { handleAdminPhotoImage } from "@/lib/admin/photos-http";

export const Route = createFileRoute("/api/admin/photos/image")({
  server: {
    handlers: {
      GET: ({ request }) => handleAdminPhotoImage(request),
    },
  },
});
