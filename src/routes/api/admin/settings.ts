import { createFileRoute } from "@tanstack/react-router";
import { handleAdminSettings } from "@/lib/admin/http";

export const Route = createFileRoute("/api/admin/settings")({
  server: {
    handlers: {
      GET: ({ request }) => handleAdminSettings(request),
      POST: ({ request }) => handleAdminSettings(request),
    },
  },
});
