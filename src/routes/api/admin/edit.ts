import { createFileRoute } from "@tanstack/react-router";
import { handleAdminEdit } from "@/lib/admin/http";

export const Route = createFileRoute("/api/admin/edit")({
  server: {
    handlers: {
      POST: ({ request }) => handleAdminEdit(request),
    },
  },
});
