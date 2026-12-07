import { createServerFn } from "@tanstack/react-start";
import type { PageBundle } from "./digest-view.ts";

export const loadCityPages = createServerFn({ method: "GET" }).handler(
  async (): Promise<PageBundle> => {
    const { getCityPages } = await import("./city-feed.server.ts");
    return getCityPages();
  },
);
