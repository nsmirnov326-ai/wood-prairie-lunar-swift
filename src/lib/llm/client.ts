import type { LlmConfig } from "./config.ts";
import { SYSTEM_PROMPT, type PromptPayload } from "./prompt.ts";
import { parseModelContent, parseTriageContent, type ParsedBatch, type TriageResult } from "./schema.ts";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** Триаж короткий, но reasoning-модели съедают лимит раньше JSON. */
export const TRIAGE_MAX_TOKENS = 2048;

export type ModelFailure = {
  finishReason: string | null;
  bytes: number;
  detail: string;
};

export type ModelOutcome =
  | { kind: "ok"; batch: ParsedBatch }
  | ({ kind: "invalid" } & ModelFailure)
  | ({ kind: "truncated" } & ModelFailure)
  | { kind: "http"; status: number }
  | { kind: "network" };

export async function requestEdit(options: {
  config: LlmConfig;
  payload: PromptPayload;
  fetchImpl: FetchLike;
  maxTokens: number;
  systemPrompt?: string;
  note?: string;
}): Promise<ModelOutcome> {
  const key = options.config.apiKey;
  if (!key) return { kind: "network" };
  const url = `${options.config.baseUrl}/chat/completions`;
  let response: Response;
  try {
    response = await options.fetchImpl(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model: options.config.model,
        temperature: 0.2,
        max_tokens: options.maxTokens,
        stream: false,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: options.systemPrompt?.trim() || SYSTEM_PROMPT },
          { role: "user", content: JSON.stringify(options.payload) },
          ...(options.note ? [{ role: "user", content: options.note }] : []),
        ],
      }),
      signal: AbortSignal.timeout(45_000),
    });
  } catch {
    return { kind: "network" };
  }
  if (!response.ok) return { kind: "http", status: response.status };
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return { kind: "invalid", finishReason: null, bytes: 0, detail: "response is not json" };
  }
  const choice = readChoice(body);
  if (!choice.content) {
    return {
      kind: "invalid",
      finishReason: choice.finishReason,
      bytes: 0,
      detail: "empty content",
    };
  }
  const bytes = choice.content.length;
  const cutOff = choice.finishReason === "length" || choice.finishReason === "max_tokens";
  if (cutOff) {
    return {
      kind: "truncated",
      finishReason: choice.finishReason ?? "length",
      bytes,
      detail: "output cut off",
    };
  }
  const batch = parseModelContent(choice.content);
  if (!batch) {
    return { kind: "invalid", finishReason: choice.finishReason, bytes, detail: "json parse" };
  }
  return { kind: "ok", batch };
}

function readChoice(body: unknown): { content: string | null; finishReason: string | null } {
  if (!body || typeof body !== "object") return { content: null, finishReason: null };
  const choices = (body as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || !choices[0] || typeof choices[0] !== "object") {
    return { content: null, finishReason: null };
  }
  const choice = choices[0] as { finish_reason?: unknown; message?: unknown };
  const finishReason = typeof choice.finish_reason === "string" ? choice.finish_reason : null;
  const message = choice.message;
  if (!message || typeof message !== "object") return { content: null, finishReason };
  const content = (message as { content?: unknown }).content;
  return {
    content: typeof content === "string" && content.trim() ? content : null,
    finishReason,
  };
}

export async function requestTriage(options: {
  config: LlmConfig;
  payload: Record<string, string>;
  fetchImpl: FetchLike;
  systemPrompt: string;
}): Promise<ModelOutcome | { kind: "triage"; triage: TriageResult }> {
  const key = options.config.apiKey;
  if (!key) return { kind: "network" };
  const url = `${options.config.baseUrl}/chat/completions`;
  let response: Response;
  try {
    response = await options.fetchImpl(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model: options.config.model,
        temperature: 0.1,
        max_tokens: TRIAGE_MAX_TOKENS,
        stream: false,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: options.systemPrompt },
          { role: "user", content: JSON.stringify(options.payload) },
        ],
      }),
      signal: AbortSignal.timeout(45_000),
    });
  } catch {
    return { kind: "network" };
  }
  if (!response.ok) return { kind: "http", status: response.status };
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return { kind: "invalid", finishReason: null, bytes: 0, detail: "response is not json" };
  }
  const choice = readChoice(body);
  if (!choice.content) {
    return { kind: "invalid", finishReason: choice.finishReason, bytes: 0, detail: "empty content" };
  }
  const cutOff = choice.finishReason === "length" || choice.finishReason === "max_tokens";
  if (cutOff) {
    return {
      kind: "truncated",
      finishReason: choice.finishReason ?? "length",
      bytes: choice.content.length,
      detail: "output cut off",
    };
  }
  const triage = parseTriageContent(choice.content);
  if (!triage) {
    return { kind: "invalid", finishReason: choice.finishReason, bytes: choice.content.length, detail: "triage json" };
  }
  return { kind: "triage", triage };
}

/** Строка для лога: причина, длина, finish_reason. Ключ и текст новости сюда не входят. */
export function failureLine(failure: ModelFailure): string {
  const detail = failure.detail.replace(/\s+/g, " ").slice(0, 80);
  return `finish=${failure.finishReason ?? "-"} bytes=${failure.bytes} ${detail}`;
}
