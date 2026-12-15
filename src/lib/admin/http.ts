import { getRequest } from "@tanstack/react-start/server";
import { readEnv } from "../env.server.ts";
import {
  ADMIN_COOKIE,
  adminCookie,
  adminSessionValid,
  clearAdminCookie,
  passwordMatches,
  readCookie,
  sessionSecret,
  signAdminSession,
} from "./session.ts";
import { hideItem, loginAllowed, saveManual, saveOverride, type ManualInput } from "./store.ts";
import { SYSTEM_PROMPT } from "../llm/prompt.ts";
import { publicLlmSettings, saveLlmSettings } from "../llm/settings.ts";
import { imageStatus, saveCleanSettings } from "../photos/run.ts";

function secret(): string | null {
  return sessionSecret({
    ADMIN_PASSWORD: readEnv("ADMIN_PASSWORD"),
    ADMIN_SESSION_SECRET: readEnv("ADMIN_SESSION_SECRET"),
  });
}

function requestOf(): Request | null {
  try {
    return getRequest();
  } catch {
    return null;
  }
}

function secureRequest(request: Request): boolean {
  return request.url.startsWith("https:") || request.headers.get("x-forwarded-proto") === "https";
}

function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || "local";
}

export function isAdminCookie(header: string | null): boolean {
  const key = secret();
  if (!key || !header) return false;
  const token = readCookie(header, ADMIN_COOKIE);
  return Boolean(token && adminSessionValid(token, key));
}

export async function requestIsAdmin(): Promise<boolean> {
  const request = requestOf();
  if (!request) return false;
  return isAdminCookie(request.headers.get("cookie"));
}

export async function handleAdminLogin(request: Request): Promise<Response> {
  const key = secret();
  const password = readEnv("ADMIN_PASSWORD");
  if (!key || !password) {
    return Response.json({ error: "disabled" }, { status: 404 });
  }
  if (!loginAllowed(clientIp(request))) {
    return Response.json({ error: "rate" }, { status: 429 });
  }
  let given = "";
  try {
    const body = (await request.json()) as { password?: unknown };
    given = typeof body.password === "string" ? body.password : "";
  } catch {
    given = "";
  }
  if (!passwordMatches(given, password)) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const headers = new Headers({ "cache-control": "no-store" });
  headers.append("set-cookie", adminCookie(signAdminSession(key), secureRequest(request)));
  return Response.json({ ok: true }, { headers });
}

export async function handleAdminLogout(request: Request): Promise<Response> {
  const headers = new Headers({ "cache-control": "no-store" });
  headers.append("set-cookie", clearAdminCookie(secureRequest(request)));
  return Response.json({ ok: true }, { headers });
}

async function guard(request: Request): Promise<Response | null> {
  if (!isAdminCookie(request.headers.get("cookie"))) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  return null;
}

export async function handleAdminDelete(request: Request): Promise<Response> {
  const denied = await guard(request);
  if (denied) return denied;
  let id = "";
  let url = "";
  try {
    const body = (await request.json()) as { id?: unknown; url?: unknown };
    id = typeof body.id === "string" ? body.id : "";
    url = typeof body.url === "string" ? body.url : "";
  } catch {
    id = "";
  }
  if (!id) return Response.json({ error: "id" }, { status: 400 });
  try {
    await hideItem(id, url);
  } catch {
    return Response.json({ error: "store" }, { status: 503 });
  }
  return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
}

export async function handleAdminPost(request: Request): Promise<Response> {
  const denied = await guard(request);
  if (denied) return denied;
  let input: ManualInput;
  try {
    const body = (await request.json()) as ManualInput;
    input = body;
  } catch {
    return Response.json({ error: "json" }, { status: 400 });
  }
  if (!input.headline?.trim() || !input.body?.trim()) {
    return Response.json({ error: "text" }, { status: 400 });
  }
  try {
    const id = await saveManual(input);
    return Response.json({ ok: true, id }, { headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json({ error: "store" }, { status: 503 });
  }
}

export async function handleAdminEdit(request: Request): Promise<Response> {
  const denied = await guard(request);
  if (denied) return denied;
  let id = "";
  let headline = "";
  let lead = "";
  let body = "";
  let category = "news";
  try {
    const payload = (await request.json()) as {
      id?: unknown;
      headline?: unknown;
      lead?: unknown;
      body?: unknown;
      category?: unknown;
    };
    id = typeof payload.id === "string" ? payload.id : "";
    headline = typeof payload.headline === "string" ? payload.headline : "";
    lead = typeof payload.lead === "string" ? payload.lead : "";
    body = typeof payload.body === "string" ? payload.body : "";
    category = typeof payload.category === "string" ? payload.category : "news";
  } catch {
    return Response.json({ error: "json" }, { status: 400 });
  }
  if (!id || !headline.trim() || !body.trim()) return Response.json({ error: "text" }, { status: 400 });
  try {
    await saveOverride({ id, headline, lead, body, category });
  } catch {
    return Response.json({ error: "store" }, { status: 503 });
  }
  return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
}

export async function handleAdminSettings(request: Request): Promise<Response> {
  const denied = await guard(request);
  if (denied) return denied;
  if (request.method === "GET") {
    const [view, images] = await Promise.all([publicLlmSettings(SYSTEM_PROMPT), imageStatus().catch(() => null)]);
    return Response.json({ ...view, ...images }, { headers: { "cache-control": "no-store" } });
  }
  let prompt: string | undefined;
  let apiKey: string | undefined;
  let resetPrompt = false;
  let cfAccount: string | undefined;
  let cfToken: string | undefined;
  let cfEnabled: boolean | undefined;
  let cfCap: number | undefined;
  try {
    const payload = (await request.json()) as {
      prompt?: unknown;
      apiKey?: unknown;
      resetPrompt?: unknown;
      cfAccount?: unknown;
      cfToken?: unknown;
      cfEnabled?: unknown;
      cfCap?: unknown;
    };
    if (typeof payload.prompt === "string") prompt = payload.prompt;
    if (typeof payload.apiKey === "string") apiKey = payload.apiKey;
    resetPrompt = payload.resetPrompt === true;
    if (typeof payload.cfAccount === "string") cfAccount = payload.cfAccount;
    if (typeof payload.cfToken === "string") cfToken = payload.cfToken;
    if (typeof payload.cfEnabled === "boolean") cfEnabled = payload.cfEnabled;
    if (typeof payload.cfCap === "number") cfCap = payload.cfCap;
  } catch {
    return Response.json({ error: "json" }, { status: 400 });
  }
  try {
    await saveLlmSettings({ prompt, apiKey, resetPrompt });
    if (cfAccount || cfToken || cfEnabled !== undefined || cfCap !== undefined) {
      await saveCleanSettings({ account: cfAccount, token: cfToken, enabled: cfEnabled, cap: cfCap });
    }
  } catch {
    return Response.json({ error: "store" }, { status: 503 });
  }
  const [view, images] = await Promise.all([publicLlmSettings(SYSTEM_PROMPT), imageStatus().catch(() => null)]);
  return Response.json({ ...view, ...images }, { headers: { "cache-control": "no-store" } });
}
