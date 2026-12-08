import { createFileRoute } from "@tanstack/react-router";
import { handleAdminDelete } from "@/lib/admin/http";

export const Route = createFileRoute("/api/admin/delete")({
  server: {
    handlers: {
      POST: ({ request }) => handleAdminDelete(request),
    },
  },
});
