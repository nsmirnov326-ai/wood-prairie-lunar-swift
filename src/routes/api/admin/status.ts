import { createFileRoute } from "@tanstack/react-router";
import { handleAdminCityStatus } from "@/lib/admin/city-status-http";

export const Route = createFileRoute("/api/admin/status")({
  server: {
    handlers: {
      GET: ({ request }) => handleAdminCityStatus(request),
      POST: ({ request }) => handleAdminCityStatus(request),
    },
  },
});
