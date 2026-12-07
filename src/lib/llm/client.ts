import type { LlmConfig } from "./config.ts";
import { SYSTEM_PROMPT, type PromptPayload } from "./prompt.ts";
import { parseModelContent, type ParsedBatch } from "./schema.ts";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type ModelOutcome =
  | { kind: "ok"; batch: ParsedBatch }
  | { kind: "invalid" }
  | { kind: "http"; status: number }
  | { kind: "network" };

export async function requestEdit(options: {
  config: LlmConfig;
  payload: PromptPayload;
  fetchImpl: FetchLike;
  maxTokens: number;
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
          { role: "system", content: SYSTEM_PROMPT },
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
    return { kind: "invalid" };
  }
  const content = readContent(body);
  if (!content) return { kind: "invalid" };
  const batch = parseModelContent(content);
  if (!batch) return { kind: "invalid" };
  return { kind: "ok", batch };
}

function readContent(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const choices = (body as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || !choices[0] || typeof choices[0] !== "object") return null;
  const message = (choices[0] as { message?: unknown }).message;
  if (!message || typeof message !== "object") return null;
  const content = (message as { content?: unknown }).content;
  return typeof content === "string" && content.trim() ? content : null;
}
