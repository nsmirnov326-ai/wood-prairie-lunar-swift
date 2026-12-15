import { createHmac, timingSafeEqual } from "node:crypto";

export const ADMIN_COOKIE = "ks_admin";
export const ADMIN_MAX_AGE_SEC = 30 * 24 * 60 * 60;

function mac(secret: string, body: string): string {
  return createHmac("sha256", secret).update(body).digest("base64url");
}

/** Сравнение пароля без утечки длины: оба значения сначала хешируются. */
export function passwordMatches(given: string, expected: string): boolean {
  const left = createHmac("sha256", "krasno-admin-pw").update(given).digest();
  const right = createHmac("sha256", "krasno-admin-pw").update(expected).digest();
  return timingSafeEqual(left, right);
}

export function sessionSecret(source: { ADMIN_PASSWORD?: string; ADMIN_SESSION_SECRET?: string }): string | null {
  const password = source.ADMIN_PASSWORD?.trim();
  if (!password) return null;
  return source.ADMIN_SESSION_SECRET?.trim() || password;
}

export function signAdminSession(secret: string, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ exp: now + ADMIN_MAX_AGE_SEC * 1000 })).toString("base64url");
  return `${body}.${mac(secret, body)}`;
}

export function adminSessionValid(token: string, secret: string, now = Date.now()): boolean {
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return false;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expect = mac(secret, body);
  const left = Buffer.from(sig);
  const right = Buffer.from(expect);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { exp?: unknown };
    return typeof parsed.exp === "number" && parsed.exp > now;
  } catch {
    return false;
  }
}

/** Сценарий и ключ: только живая служебная сессия. Без пароля на сервере доступа нет. */
export function adminAccess(cookieHeader: string | null, secret: string | null, now = Date.now()): boolean {
  if (!secret || !cookieHeader) return false;
  const token = readCookie(cookieHeader, ADMIN_COOKIE);
  return Boolean(token && adminSessionValid(token, secret, now));
}

export function readCookie(header: string, name: string): string | null {
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

export function adminCookie(token: string, secure: boolean): string {
  const flags = ["HttpOnly", "SameSite=Strict", "Path=/", `Max-Age=${ADMIN_MAX_AGE_SEC}`];
  if (secure) flags.push("Secure");
  return `${ADMIN_COOKIE}=${encodeURIComponent(token)}; ${flags.join("; ")}`;
}

export function clearAdminCookie(secure: boolean): string {
  const flags = ["HttpOnly", "SameSite=Strict", "Path=/", "Max-Age=0"];
  if (secure) flags.push("Secure");
  return `${ADMIN_COOKIE}=; ${flags.join("; ")}`;
}
