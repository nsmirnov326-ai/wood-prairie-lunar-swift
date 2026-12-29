import { createFileRoute } from "@tanstack/react-router";
import { isAdminCookie } from "@/lib/admin/http";
import { handleLlmStatus } from "@/lib/llm/http";

export const Route = createFileRoute("/api/llm/status")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (!isAdminCookie(request.headers.get("cookie"))) {
          return Response.json({ error: "unauthorized" }, { status: 401, headers: { "cache-control": "no-store" } });
        }
        return handleLlmStatus();
      },
    },
  },
});
