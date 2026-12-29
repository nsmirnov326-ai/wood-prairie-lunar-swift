import { readEnv } from "../env.server.ts";
import { maskKey } from "../llm/settings.ts";
import { editorialFinish } from "./finish.ts";
import { cropSquare, padToSquare } from "./square.ts";

export const CLEAN_PROMPT =
  "Using image 0, clean the image by removing only extraneous overlays added on top of the original content: semi-transparent or corner watermarks, channel or media logos, @handles and website stamps, colored headline bars and banners, added frames or borders, stickers, emoji, and UI/social icons (share, like, arrows, play buttons, screenshot controls). Do NOT remove anything that is part of the original scene or artwork itself: keep all people, faces, objects, street signs, building signs, posters, movie or event titles, and native graphic design intact. Seamlessly reconstruct only the pixels underneath the removed overlays to match the surrounding texture, lighting, and perspective. After cleaning, apply subtle editorial photo enhancement like classic Photoshop retouching for a newspaper: gentle exposure and white-balance correction, balanced natural contrast, mild sharpening and clarity, and reduction of compression noise or slight haze. Do not over-saturate, do not hallucinate or invent details, and do not alter faces. Keep the original composition, keep people and faces unchanged, and do not invent or add new objects.";

export const DEFAULT_CF_ACCOUNT = "ae30efe1cbde5fa4009b0c602e0c14e9";

export type CleanConfig = {
  enabled: boolean;
  accountId: string;
  token: string | null;
  cap: number;
  used: number;
  errors: number;
};

export function cleanConfigFrom(source: {
  account?: string | null;
  token?: string | null;
  enabled?: string | null;
  cap?: string | null;
  used?: number;
  errors?: number;
  env?: NodeJS.ProcessEnv;
}): CleanConfig {
  const env = source.env ?? process.env;
  const account = source.account?.trim() || readEnv("CLOUDFLARE_ACCOUNT_ID", env) || DEFAULT_CF_ACCOUNT;
  const token = source.token?.trim() || readEnv("CLOUDFLARE_API_TOKEN", env) || null;
  const capRaw = Number(source.cap ?? readEnv("CLOUDFLARE_IMAGE_CAP", env) ?? 1000);
  const cap = Number.isFinite(capRaw) ? Math.min(100_000, Math.max(0, Math.floor(capRaw))) : 1000;
  const enabled = source.enabled === "0" ? false : source.enabled === "1" ? true : Boolean(token);
  return { enabled: enabled && Boolean(token) && cap > 0, accountId: account, token, cap, used: source.used ?? 0, errors: source.errors ?? 0 };
}

export function parseModelImage(body: unknown, contentType: string | null): Buffer | null {
  if (contentType?.includes("image/") && body instanceof Uint8Array) return Buffer.from(body);
  const record = body as { result?: { image?: string }; image?: string } | null;
  const raw = record?.result?.image ?? record?.image;
  if (typeof raw !== "string" || raw.length < 4) return null;
  const data = raw.includes(",") ? raw.slice(raw.indexOf(",") + 1) : raw;
  return Buffer.from(data, "base64");
}

export const CLEAN_TIMEOUT_MS = 45_000;

export async function cleanOneImage(input: Buffer, config: CleanConfig, fetchImpl: typeof fetch): Promise<Buffer> {
  if (!config.token) throw new Error("token");
  const pad = await padToSquare(input);
  const form = new FormData();
  form.append("prompt", CLEAN_PROMPT);
  form.append("width", "768");
  form.append("height", "768");
  form.append("input_image_0", new Blob([new Uint8Array(pad.jpeg)], { type: "image/jpeg" }), "photo.jpg");
  const response = await fetchImpl(
    `https://api.cloudflare.com/client/v4/accounts/${config.accountId}/ai/run/@cf/black-forest-labs/flux-2-klein-9b`,
    {
      method: "POST",
      headers: { authorization: `Bearer ${config.token}` },
      body: form,
      signal: AbortSignal.timeout(CLEAN_TIMEOUT_MS),
    },
  );
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 80);
    throw new Error(`${response.status} ${response.statusText || "Cloudflare"} ${detail}`.trim());
  }
  const type = response.headers.get("content-type");
  const parsed = type?.includes("image/")
    ? parseModelImage(new Uint8Array(await response.arrayBuffer()), type)
    : parseModelImage(await response.json(), type);
  if (!parsed) throw new Error("empty");
  const cropped = await cropSquare(parsed, pad);
  return editorialFinish(cropped);
}

export function tokenSource(adminToken: string | null | undefined, env: NodeJS.ProcessEnv = process.env): string {
  if (adminToken?.trim()) return "настройки админки";
  if (readEnv("CLOUDFLARE_API_TOKEN", env)) return "переменная сервера (RelaxDev)";
  return "не задан";
}

export function sanitizeCleanError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  const cleaned = raw
    .replace(/Bearer\s+\S+/gi, "Bearer")
    .replace(/[A-Za-z0-9_-]{20,}/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  if (/timeout|aborted|AbortError/i.test(raw)) return "timeout";
  return cleaned || "ошибка";
}

/** Человеческая причина для редактора. Сырой JSON и секреты сюда не попадают. */
export function humanCleanError(raw: string | null | undefined): string {
  const text = (raw ?? "").replace(/\s+/g, " ").trim();
  if (!text) return "Не удалось очистить фото";
  if (/flagged|safety|nsfw|moderation|фильтр безопасности/i.test(text)) {
    return "Фильтр безопасности Cloudflare отклонил фото (часто на постерах и крупных лицах)";
  }
  if (/timeout|aborted|AbortError|время ожидания/i.test(text)) {
    return "Превышено время ожидания Cloudflare";
  }
  if (/\b429\b|rate.?limit|too many|quota|дневной лимит|частот/i.test(text)) {
    return "Превышен дневной лимит или частота запросов Cloudflare";
  }
  if (/\bfetch\b|network|econn|enotfound|socket|сетев/i.test(text)) {
    return "Сетевая ошибка при обращении к Cloudflare";
  }
  if (/\b401\b|\b403\b|unauthorized|forbidden|\btoken\b|ключ/i.test(text)) {
    return "Cloudflare отклонил ключ доступа";
  }
  if (/\bempty\b|пустой ответ/i.test(text)) {
    return "Cloudflare вернул пустой ответ";
  }
  if (/^[А-Яа-яЁё]/.test(text) && !/[{[]/.test(text)) return text.slice(0, 180);
  return "Не удалось очистить фото";
}

export function storedCleanError(error: unknown): string {
  return humanCleanError(sanitizeCleanError(error));
}

export function publicClean(config: CleanConfig): {
  cfAccount: string;
  cfEnabled: boolean;
  cfCap: number;
  cfToday: number;
  cfErrors: number;
  cfKeyState: "задан" | "не задан";
  cfKeyMask: string | null;
} {
  const masked = maskKey(config.token);
  return {
    cfAccount: config.accountId,
    cfEnabled: config.enabled,
    cfCap: config.cap,
    cfToday: config.used,
    cfErrors: config.errors,
    cfKeyState: masked.state,
    cfKeyMask: masked.mask,
  };
}
