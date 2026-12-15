import { createServerFn } from "@tanstack/react-start";

export const loadAdminSettings = createServerFn({ method: "GET" }).handler(async () => {
  const { requestIsAdmin } = await import("./http.ts");
  if (!(await requestIsAdmin())) return null;
  const { publicLlmSettings } = await import("../llm/settings.ts");
  const { SYSTEM_PROMPT } = await import("../llm/prompt.ts");
  const { imageStatus } = await import("../photos/run.ts");
  const [view, images] = await Promise.all([
    publicLlmSettings(SYSTEM_PROMPT),
    imageStatus().catch(() => null),
  ]);
  return { ...view, ...images };
});
