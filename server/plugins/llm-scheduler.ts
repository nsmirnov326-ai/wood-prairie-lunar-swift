import { startLlmScheduler } from "../../src/lib/llm/scheduler.ts";

/**
 * Долгий Node-сервер (не Vercel) крутит редактуру сам.
 * На serverless плагин только отмечает, что интервал выключен: будит крон.
 * Во время пререндера таймер не ставим.
 */
export default function llmSchedulerPlugin() {
  const prerender = (import.meta as ImportMeta & { prerender?: boolean }).prerender;
  if (prerender) return;
  startLlmScheduler();
}
