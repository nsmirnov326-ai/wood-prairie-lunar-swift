import { createFileRoute } from "@tanstack/react-router";
import { handleLlmRun } from "@/lib/llm/http";

export const Route = createFileRoute("/api/llm/run")({
  server: {
    handlers: {
      POST: async ({ request }) => handleLlmRun(request),
    },
  },
});
