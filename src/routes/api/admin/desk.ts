import { createFileRoute } from "@tanstack/react-router";
import { handleDesk } from "@/lib/board-http";

export const Route = createFileRoute("/api/admin/desk")({
  server: {
    handlers: {
      GET: ({ request }) => handleDesk(request),
      POST: ({ request }) => handleDesk(request),
    },
  },
});
