import { createFileRoute } from "@tanstack/react-router";
import { handleAdminPost } from "@/lib/admin/http";

export const Route = createFileRoute("/api/admin/post")({
  server: {
    handlers: {
      POST: ({ request }) => handleAdminPost(request),
    },
  },
});
