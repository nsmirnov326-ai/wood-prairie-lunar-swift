import { createFileRoute } from "@tanstack/react-router";
import { handleLlmStatus } from "@/lib/llm/http";

export const Route = createFileRoute("/api/llm/status")({
  server: {
    handlers: {
      GET: async () => handleLlmStatus(),
    },
  },
});
