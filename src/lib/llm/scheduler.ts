import { readEnv } from "../env.server.ts";
import { isLongRunningServer, readLlmConfig } from "./config.ts";
import { runLlmCycle } from "./run.ts";

const SCHEDULER_STARTED = Symbol.for("krasno.llm.schedulerStarted");

/** Интервал внутри долгого процесса. На serverless функция сразу выходит. */
export function startLlmScheduler(): boolean {
  const host = globalThis as unknown as Record<symbol, boolean | undefined>;
  if (host[SCHEDULER_STARTED]) return true;
  if (readEnv("npm_lifecycle_event") === "build") return false;
  if (!isLongRunningServer()) {
    console.info("[llm] interval off, external cron can POST /api/llm/run");
    return false;
  }
  host[SCHEDULER_STARTED] = true;
  const interval = readLlmConfig().intervalMs;
  const enabled = readLlmConfig().enabled;
  const tick = () => {
    void runLlmCycle().catch((error: unknown) => {
      const message = error instanceof Error ? error.message : "error";
      console.error(`[llm] cycle error: ${message}`);
    });
  };
  const boot = setTimeout(tick, 15_000);
  boot.unref?.();
  const timer = setInterval(tick, interval);
  timer.unref?.();
  console.info(
    enabled
      ? `[llm] scheduler every ${interval}ms`
      : "[llm] scheduler waiting, editing stays off until DEEPSEEK_API_KEY is set",
  );
  return true;
}
