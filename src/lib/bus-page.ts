import { createServerFn } from "@tanstack/react-start";

export const loadBusRoute = createServerFn({ method: "GET" })
  .validator((input: unknown) => {
    const body = input && typeof input === "object" ? (input as { id?: unknown }) : {};
    return { id: typeof body.id === "string" ? body.id : "" };
  })
  .handler(async ({ data }) => {
    const { getRoute } = await import("./board.ts");
    return getRoute(data.id);
  });
