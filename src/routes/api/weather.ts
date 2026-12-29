import { createFileRoute } from "@tanstack/react-router";
import { loadCityWeather } from "@/lib/weather";

export const Route = createFileRoute("/api/weather")({
  server: {
    handlers: {
      GET: async () => {
        const weather = await loadCityWeather();
        if (!weather) {
          return Response.json({ ok: false }, { headers: { "cache-control": "public, max-age=120" } });
        }
        return Response.json(weather, { headers: { "cache-control": "public, max-age=600" } });
      },
    },
  },
});
