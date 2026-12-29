import { getRequest } from "@tanstack/react-start/server";
import { readEnv } from "../env.server.ts";
import {
  adminAccess,
  adminCookie,
  clearAdminCookie,
  passwordMatches,
  sessionSecret,
  signAdminSession,
} from "./session.ts";
import { loginAllowed } from "./store.ts";
import {
  deleteAdminPost,
  kickAdminRewrite,
  listAdminPosts,
  publishAdminPost,
  readAdminPost,
  retryAdminRewrite,
  runNowAdminRewrite,
  setManualHidden,
} from "./posts.ts";
import { readAdminSummary } from "./summary.ts";
import { readAdminMonitoring } from "./monitoring.ts";
import { readMedia, saveMedia } from "./media.ts";
import { checkPhotoFile } from "./photo.ts";
import { SYSTEM_PROMPT } from "../llm/prompt.ts";
import { publicLlmSettings, saveLlmSettings } from "../llm/settings.ts";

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
  return adminAccess(header, secret());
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
    await deleteAdminPost(id);
    if (url) {
      const { hideItem } = await import("./store.ts");
      await hideItem(id, url);
    }
  } catch {
    return Response.json({ error: "store" }, { status: 503 });
  }
  return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
}

export async function handleAdminPost(request: Request): Promise<Response> {
  const denied = await guard(request);
  if (denied) return denied;
  let input: {
    id?: string;
    headline: string;
    lead: string;
    body: string;
    category: string;
    imageUrl?: string;
    at?: string;
    eventDate?: string;
    eventTime?: string;
    venue?: string;
    address?: string;
    price?: string;
    organizerUrl?: string;
    zhkhKind?: string;
    places?: string;
  };
  try {
    input = (await request.json()) as typeof input;
  } catch {
    return Response.json({ error: "json" }, { status: 400 });
  }
  if (!input.headline?.trim() || !input.body?.trim()) {
    return Response.json({ error: "text" }, { status: 400 });
  }
  try {
    const id = await publishAdminPost(input);
    return Response.json({ ok: true, id }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "store";
    if (message === "text" || message === "image" || message === "missing" || message === "date" || message === "link") {
      return Response.json({ error: message }, { status: 400 });
    }
    return Response.json({ error: "store" }, { status: 503 });
  }
}

export async function handleAdminEdit(request: Request): Promise<Response> {
  const denied = await guard(request);
  if (denied) return denied;
  let payload: {
    id?: string;
    headline?: string;
    lead?: string;
    body?: string;
    category?: string;
    imageUrl?: string;
    eventDate?: string;
    eventTime?: string;
    venue?: string;
    address?: string;
    price?: string;
    organizerUrl?: string;
    zhkhKind?: string;
    places?: string;
  };
  try {
    payload = (await request.json()) as typeof payload;
  } catch {
    return Response.json({ error: "json" }, { status: 400 });
  }
  const id = typeof payload.id === "string" ? payload.id : "";
  const headline = typeof payload.headline === "string" ? payload.headline : "";
  const body = typeof payload.body === "string" ? payload.body : "";
  if (!id || !headline.trim() || !body.trim()) return Response.json({ error: "text" }, { status: 400 });
  try {
    await publishAdminPost({
      id,
      headline,
      lead: typeof payload.lead === "string" ? payload.lead : "",
      body,
      category: typeof payload.category === "string" ? payload.category : "news",
      imageUrl: typeof payload.imageUrl === "string" ? payload.imageUrl : undefined,
      eventDate: typeof payload.eventDate === "string" ? payload.eventDate : "",
      eventTime: typeof payload.eventTime === "string" ? payload.eventTime : "",
      venue: typeof payload.venue === "string" ? payload.venue : "",
      address: typeof payload.address === "string" ? payload.address : "",
      price: typeof payload.price === "string" ? payload.price : "",
      organizerUrl: typeof payload.organizerUrl === "string" ? payload.organizerUrl : "",
      zhkhKind: typeof payload.zhkhKind === "string" ? payload.zhkhKind : "",
      places: typeof payload.places === "string" ? payload.places : "",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "store";
    if (message === "text" || message === "image" || message === "missing" || message === "date" || message === "link") {
      return Response.json({ error: message }, { status: 400 });
    }
    return Response.json({ error: "store" }, { status: 503 });
  }
  return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
}

export async function handleAdminSummary(request: Request): Promise<Response> {
  const denied = await guard(request);
  if (denied) return denied;
  if (request.method !== "GET") {
    return Response.json({ error: "method" }, { status: 405, headers: { "cache-control": "no-store" } });
  }
  try {
    const summary = await readAdminSummary();
    return Response.json(summary, { headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json({ error: "store" }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}

export async function handleAdminMonitoring(request: Request): Promise<Response> {
  const denied = await guard(request);
  if (denied) return denied;
  if (request.method !== "GET") {
    return Response.json({ error: "method" }, { status: 405, headers: { "cache-control": "no-store" } });
  }
  try {
    const monitoring = await readAdminMonitoring();
    return Response.json(monitoring, { headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json({ error: "store" }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}

export async function handleAdminPosts(request: Request): Promise<Response> {
  const denied = await guard(request);
  if (denied) return denied;
  const url = new URL(request.url);
  if (request.method === "GET") {
    const id = url.searchParams.get("id") ?? "";
    if (id) {
      const item = await readAdminPost(id);
      if (!item) return Response.json({ error: "missing" }, { status: 404 });
      return Response.json({ item }, { headers: { "cache-control": "no-store" } });
    }
    const listed = await listAdminPosts({
      q: url.searchParams.get("q") ?? "",
      category: url.searchParams.get("category") ?? "",
      source: url.searchParams.get("source") ?? "",
      tab: url.searchParams.get("tab") ?? "published",
    });
    return Response.json(listed, { headers: { "cache-control": "no-store" } });
  }
  if (request.method === "POST") {
    let action = "";
    let id = "";
    let hidden: boolean | null = null;
    try {
      const body = (await request.json()) as { action?: unknown; id?: unknown; hidden?: unknown };
      action = typeof body.action === "string" ? body.action : "";
      id = typeof body.id === "string" ? body.id : "";
      hidden = typeof body.hidden === "boolean" ? body.hidden : null;
    } catch {
      return Response.json({ error: "json" }, { status: 400, headers: { "cache-control": "no-store" } });
    }
    const visibility = action === "hide" || action === "restore" || action === "visibility";
    if (
      (action !== "retry_llm" && action !== "run_now" && action !== "retry" && !visibility) ||
      !id
    ) {
      return Response.json({ error: "action" }, { status: 400, headers: { "cache-control": "no-store" } });
    }
    try {
      if (visibility) {
        const nextHidden = action === "hide" ? true : action === "restore" ? false : hidden;
        if (nextHidden === null) {
          return Response.json({ error: "action" }, { status: 400, headers: { "cache-control": "no-store" } });
        }
        await setManualHidden(id, nextHidden);
        return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
      }
      if (action === "retry_llm") await retryAdminRewrite(id);
      else await runNowAdminRewrite(id);
      const kick = kickAdminRewrite(id).catch((error: unknown) => {
        const message = error instanceof Error ? error.message : "error";
        console.error(`[llm] ручной запуск: ${message}`);
      });
      if (process.env["NODE_TEST_CONTEXT"]) await kick;
      return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
    } catch (error) {
      const message = error instanceof Error ? error.message : "store";
      if (message === "missing" || message === "manual" || message === "status") {
        return Response.json({ error: message }, { status: 400, headers: { "cache-control": "no-store" } });
      }
      return Response.json({ error: "store" }, { status: 503, headers: { "cache-control": "no-store" } });
    }
  }
  return Response.json({ error: "method" }, { status: 405, headers: { "cache-control": "no-store" } });
}

export async function handleAdminPhoto(request: Request): Promise<Response> {
  const denied = await guard(request);
  if (denied) return denied;
  let file: File | null = null;
  try {
    const form = await request.formData();
    const value = form.get("file");
    file = value instanceof File ? value : null;
  } catch {
    return Response.json({ error: "file" }, { status: 400 });
  }
  if (!file) return Response.json({ error: "file" }, { status: 400 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const checked = checkPhotoFile({ name: file.name, type: file.type, bytes });
  if (!checked.ok) return Response.json({ error: checked.error }, { status: 400 });
  try {
    const saved = await saveMedia(checked.bytes, checked.mime);
    return Response.json({ ok: true, url: saved.url }, { headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json({ error: "store" }, { status: 503 });
  }
}

export async function handleMedia(id: string): Promise<Response> {
  const file = await readMedia(id);
  if (!file) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(file.bytes), {
    headers: {
      "content-type": file.mime,
      "cache-control": "public, max-age=31536000, immutable",
    },
  });
}

export async function handleAdminSettings(request: Request): Promise<Response> {
  const denied = await guard(request);
  if (denied) return denied;
  const { imageStatus, saveCleanSettings } = await import("../photos/run.ts");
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
