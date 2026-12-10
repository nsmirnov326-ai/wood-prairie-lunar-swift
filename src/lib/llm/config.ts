import { readEnv } from "../env.server.ts";

export const DEFAULT_DEEPSEEK_MODEL = "deepseek-flash";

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
  systemPrompt?: string;
};

const DAY_MS = 24 * 60 * 60 * 1000;

function clampInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(value)));
}

/** Ключ не задан — редактура выключена. Пустые строки и заглушка сборки считаются отсутствием значения. */
export function readLlmConfig(source: NodeJS.ProcessEnv = process.env): LlmConfig {
  const apiKey = readEnv("DEEPSEEK_API_KEY", source) ?? null;
  const base = (readEnv("DEEPSEEK_BASE_URL", source) || "https://api.deepseek.com").replace(
    /\/+$/,
    "",
  );
  return {
    enabled: Boolean(apiKey),
    apiKey,
    baseUrl: base,
    model: readEnv("DEEPSEEK_MODEL", source) || DEFAULT_DEEPSEEK_MODEL,
    cronToken: readEnv("LLM_CRON_TOKEN", source) ?? null,
    intervalMs: clampInt(readEnv("LLM_INTERVAL_MS", source), 30 * 60 * 1000, 60_000, DAY_MS),
    dailyBudget: clampInt(readEnv("LLM_DAILY_BUDGET", source), 50, 0, 10_000),
    batchSize: clampInt(readEnv("LLM_BATCH_SIZE", source), 8, 1, 20),
    maxInputChars: clampInt(readEnv("LLM_MAX_INPUT_CHARS", source), 12_000, 500, 80_000),
    resultTtlMs: 7 * DAY_MS,
  };
}

/**
 * Долгий процесс Node (dev, RelaxDev, свой сервер) крутит интервал сам.
 * Vercel и Lambda — нет: их будит внешний крон через POST /api/llm/run.
 * LLM_SCHEDULER=on/off перекрывает угадывание.
 * Заглушка сборки не считается настоящим VERCEL.
 */
export function isLongRunningServer(source: NodeJS.ProcessEnv = process.env): boolean {
  const flag = readEnv("LLM_SCHEDULER", source)?.toLowerCase();
  if (flag === "0" || flag === "off" || flag === "false") return false;
  if (flag === "1" || flag === "on" || flag === "true") return true;
  if (readEnv("VERCEL", source)) return false;
  if (readEnv("AWS_LAMBDA_FUNCTION_NAME", source) || readEnv("LAMBDA_TASK_ROOT", source)) return false;
  return true;
}
