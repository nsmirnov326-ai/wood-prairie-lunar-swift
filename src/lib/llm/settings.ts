import pg from "pg";
import { readEnv } from "../env.server.ts";
import { sharedStore } from "../archive/store.ts";

const PROMPT_KEY = "llm_prompt";
const API_KEY = "llm_api_key";

function poolOf(url: string): pg.Pool {
  const host = globalThis as unknown as { __ksLlmPool?: pg.Pool; __ksLlmUrl?: string };
  if (host.__ksLlmPool && host.__ksLlmUrl === url) return host.__ksLlmPool;
  host.__ksLlmPool = new pg.Pool({ connectionString: url, max: 1 });
  host.__ksLlmUrl = url;
  return host.__ksLlmPool;
}

async function pool(): Promise<pg.Pool | null> {
  const url = readEnv("DATABASE_URL");
  if (!url) return null;
  const store = sharedStore();
  if (!store) return null;
  await store.migrate();
  return poolOf(url);
}

export async function storedLlmExtras(): Promise<{ apiKey: string | null; prompt: string | null }> {
  const db = await pool();
  if (!db) return { apiKey: null, prompt: null };
  const rows = await db.query<{ key: string; value: string }>(
    "SELECT key, value FROM admin_settings WHERE key = ANY($1::text[])",
    [[PROMPT_KEY, API_KEY]],
  );
  let apiKey: string | null = null;
  let prompt: string | null = null;
  for (const row of rows.rows) {
    if (row.key === API_KEY && row.value.trim()) apiKey = row.value.trim();
    if (row.key === PROMPT_KEY && row.value.trim()) prompt = row.value;
  }
  return { apiKey, prompt };
}

export function maskKey(value: string | null): { state: "задан" | "не задан"; mask: string | null } {
  if (!value) return { state: "не задан", mask: null };
  const tail = value.slice(-4);
  return { state: "задан", mask: `••••${tail}` };
}

export async function publicLlmSettings(fallbackPrompt: string): Promise<{
  prompt: string;
  customized: boolean;
  keyState: "задан" | "не задан";
  keyMask: string | null;
}> {
  const extra = await storedLlmExtras();
  const masked = maskKey(extra.apiKey);
  return {
    prompt: extra.prompt || fallbackPrompt,
    customized: Boolean(extra.prompt),
    keyState: masked.state,
    keyMask: masked.mask,
  };
}

export async function saveLlmSettings(input: {
  prompt?: string;
  apiKey?: string;
  resetPrompt?: boolean;
}): Promise<void> {
  const db = await pool();
  if (!db) throw new Error("архив не подключён");
  if (input.resetPrompt) {
    await db.query("DELETE FROM admin_settings WHERE key = $1", [PROMPT_KEY]);
  } else if (typeof input.prompt === "string" && input.prompt.trim()) {
    await db.query(
      `INSERT INTO admin_settings (key, value) VALUES ($1, $2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [PROMPT_KEY, input.prompt],
    );
  }
  if (typeof input.apiKey === "string" && input.apiKey.trim()) {
    await db.query(
      `INSERT INTO admin_settings (key, value) VALUES ($1, $2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [API_KEY, input.apiKey.trim()],
    );
  }
}
