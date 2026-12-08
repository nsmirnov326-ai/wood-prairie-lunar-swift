import { createServerFn } from "@tanstack/react-start";

export const loadAdminFlag = createServerFn({ method: "GET" }).handler(async () => {
  const { requestIsAdmin } = await import("./http.ts");
  return requestIsAdmin();
});
