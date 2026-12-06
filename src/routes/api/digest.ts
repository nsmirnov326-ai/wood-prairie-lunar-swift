import { createFileRoute } from "@tanstack/react-router";
import { getCityDigest } from "@/lib/city-feed.server";

export const Route = createFileRoute("/api/digest")({
  server: {
    handlers: {
      GET: async () => {
        const data = await getCityDigest();
        return Response.json(data, {
          headers: { "cache-control": "public, max-age=300" },
        });
      },
    },
  },
});
