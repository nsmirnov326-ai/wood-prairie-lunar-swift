import { createFileRoute } from "@tanstack/react-router";
import { handleAdminClassifieds } from "@/lib/admin/classifieds-http";

export const Route = createFileRoute("/api/admin/classifieds")({
  server: {
    handlers: {
      GET: ({ request }) => handleAdminClassifieds(request),
      POST: ({ request }) => handleAdminClassifieds(request),
    },
  },
});
