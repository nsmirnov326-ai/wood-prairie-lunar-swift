import { createFileRoute } from "@tanstack/react-router";
import { handleAdminSummary } from "@/lib/admin/http";

export const Route = createFileRoute("/api/admin/summary")({
  server: {
    handlers: {
      GET: ({ request }) => handleAdminSummary(request),
    },
  },
});
