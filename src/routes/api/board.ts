import { createFileRoute } from "@tanstack/react-router";
import { handleBoard } from "@/lib/board-http";

export const Route = createFileRoute("/api/board")({
  server: {
    handlers: {
      GET: ({ request }) => handleBoard(request),
      POST: ({ request }) => handleBoard(request),
    },
  },
});
