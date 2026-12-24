import { createFileRoute } from "@tanstack/react-router";
import { handleAdminPosts } from "@/lib/admin/http";

export const Route = createFileRoute("/api/admin/posts")({
  server: {
    handlers: {
      GET: ({ request }) => handleAdminPosts(request),
      POST: ({ request }) => handleAdminPosts(request),
    },
  },
});
