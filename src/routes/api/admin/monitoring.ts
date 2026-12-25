import { createFileRoute } from "@tanstack/react-router";
import { handleAdminMonitoring } from "@/lib/admin/http";

export const Route = createFileRoute("/api/admin/monitoring")({
  server: {
    handlers: {
      GET: ({ request }) => handleAdminMonitoring(request),
    },
  },
});
