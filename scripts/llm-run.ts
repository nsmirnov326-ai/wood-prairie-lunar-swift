/**
 * Один проход редактуры. Для крона на той же машине, где лежит кэш:
 *   npm run llm:run
 * На Vercel кэш другой: туда ходит POST /api/llm/run с заголовком
 * Authorization: Bearer <LLM_CRON_TOKEN>.
 * Без DEEPSEEK_API_KEY запрос к модели не отправляется, код выхода 0.
 */
import { runLlmCycle } from "../src/lib/llm/run.ts";

const report = await runLlmCycle();
console.log(
  JSON.stringify({
    enabled: report.enabled,
    requested: report.requested,
    sent: report.sent,
    attempts: report.attempts,
    requestsUsedToday: report.requestsUsedToday,
    dailyBudget: report.dailyBudget,
    pending: report.pending,
    skipped: report.skipped,
    hidden: report.hidden,
    error: report.error,
  }),
);
if (report.error) process.exitCode = 1;
