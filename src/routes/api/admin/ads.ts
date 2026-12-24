import { createFileRoute } from "@tanstack/react-router";
import { handleAdminAds } from "@/lib/admin/ads-http";

export const Route = createFileRoute("/api/admin/ads")({
  server: {
    handlers: {
      GET: ({ request }) => handleAdminAds(request),
      POST: ({ request }) => handleAdminAds(request),
    },
  },
});
