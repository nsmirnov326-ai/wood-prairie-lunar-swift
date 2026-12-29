import { isAdminCookie } from "./http.ts";
import {
  pinCityStatus,
  readAdminCityStatus,
  resetCityStatus,
  saveManualCityStatus,
} from "../city-status.ts";

const NO_STORE = { "cache-control": "no-store" };

function denied(): Response {
  return Response.json({ error: "unauthorized" }, { status: 401, headers: NO_STORE });
}

function guard(request: Request): Response | null {
  if (!isAdminCookie(request.headers.get("cookie"))) return denied();
  return null;
}

async function liveSlots() {
  try {
    const { peekAutomaticCitySlots, getAutomaticCitySlots } = await import("../city-feed.server.ts");
    return peekAutomaticCitySlots() ?? (await getAutomaticCitySlots());
  } catch {
    return null;
  }
}

export async function handleAdminCityStatus(request: Request): Promise<Response> {
  const blocked = guard(request);
  if (blocked) return blocked;
  if (request.method === "GET") {
    try {
      const status = await readAdminCityStatus({ live: await liveSlots() });
      return Response.json(status, { headers: NO_STORE });
    } catch {
      return Response.json({ error: "store" }, { status: 503, headers: NO_STORE });
    }
  }
  if (request.method !== "POST") {
    return Response.json({ error: "method" }, { status: 405, headers: NO_STORE });
  }
  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "json" }, { status: 400, headers: NO_STORE });
  }
  const action = typeof body.action === "string" ? body.action : "";
  try {
    if (action === "save") {
      await saveManualCityStatus({
        id: body.id,
        state: body.state,
        line: body.line,
        pinned: body.pinned,
        expiresAt: body.expiresAt,
      });
    } else if (action === "pin") {
      await pinCityStatus({
        id: body.id,
        pinned: body.pinned !== false,
        expiresAt: body.expiresAt,
      });
    } else if (action === "unpin") {
      await pinCityStatus({ id: body.id, pinned: false });
    } else if (action === "reset") {
      await resetCityStatus({ id: body.id ?? "all" });
    } else {
      return Response.json({ error: "action" }, { status: 400, headers: NO_STORE });
    }
    const status = await readAdminCityStatus({ live: await liveSlots() });
    return Response.json({ ok: true, ...status }, { headers: NO_STORE });
  } catch (error) {
    const message = error instanceof Error ? error.message : "store";
    if (message === "text" || message === "id" || message === "date") {
      return Response.json({ error: message }, { status: 400, headers: NO_STORE });
    }
    return Response.json({ error: "store" }, { status: 503, headers: NO_STORE });
  }
}
