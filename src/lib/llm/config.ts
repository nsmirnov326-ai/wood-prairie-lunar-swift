export type LlmConfig = {
  enabled: boolean;
  apiKey: string | null;
  baseUrl: string;
  model: string;
  cronToken: string | null;
  intervalMs: number;
  dailyBudget: number;
  batchSize: number;
  maxInputChars: number;
  resultTtlMs: number;
};

const DAY_MS = 24 * 60 * 60 * 1000;

function clampInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (!raw?.trim()) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(value)));
}

/** Ключ не задан — редактура выключена. Пустые строки считаются отсутствием значения. */
export function readLlmConfig(env: NodeJS.ProcessEnv = process.env): LlmConfig {
  const apiKey = env.DEEPSEEK_API_KEY?.trim() || null;
  const base = (env.DEEPSEEK_BASE_URL?.trim() || "https://api.deepseek.com").replace(/\/+$/, "");
  return {
    enabled: Boolean(apiKey),
    apiKey,
    baseUrl: base,
    model: env.DEEPSEEK_MODEL?.trim() || "deepseek-chat",
    cronToken: env.LLM_CRON_TOKEN?.trim() || null,
    intervalMs: clampInt(env.LLM_INTERVAL_MS, 30 * 60 * 1000, 60_000, DAY_MS),
    dailyBudget: clampInt(env.LLM_DAILY_BUDGET, 50, 0, 10_000),
    batchSize: clampInt(env.LLM_BATCH_SIZE, 8, 1, 20),
    maxInputChars: clampInt(env.LLM_MAX_INPUT_CHARS, 12_000, 500, 80_000),
    resultTtlMs: 7 * DAY_MS,
  };
}

/**
 * Долгий процесс Node (dev, свой сервер) крутит интервал сам.
 * Vercel и Lambda — нет: их будит внешний крон через POST /api/llm/run.
 * LLM_SCHEDULER=on/off перекрывает угадывание.
 */
export function isLongRunningServer(env: NodeJS.ProcessEnv = process.env): boolean {
  const flag = env.LLM_SCHEDULER?.trim().toLowerCase();
  if (flag === "0" || flag === "off" || flag === "false") return false;
  if (flag === "1" || flag === "on" || flag === "true") return true;
  if (env.VERCEL) return false;
  if (env.AWS_LAMBDA_FUNCTION_NAME || env.LAMBDA_TASK_ROOT) return false;
  return true;
}
