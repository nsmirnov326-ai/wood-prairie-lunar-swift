import { isAdminCookie } from "./http.ts";
import {
  adsDb,
  listAdminAds,
  readAd,
  removeAd,
  saveAdRecord,
  setAdActive,
  slotLabel,
  adStatus,
  moscowToday,
  type AdRecord,
} from "../ad-slots.ts";

const NO_STORE = { "cache-control": "no-store" };

function denied(): Response {
  return Response.json({ error: "unauthorized" }, { status: 401, headers: NO_STORE });
}

function guard(request: Request): Response | null {
  if (!isAdminCookie(request.headers.get("cookie"))) return denied();
  return null;
}

function asAdmin(row: AdRecord) {
  return { ...row, status: adStatus(row, moscowToday()), slotLabel: slotLabel(row.slot) };
}

export async function handleAdminAds(request: Request): Promise<Response> {
  const blocked = guard(request);
  if (blocked) return blocked;
  const sql = await adsDb();
  if (request.method === "GET") {
    const url = new URL(request.url);
    const id = url.searchParams.get("id") ?? "";
    if (id) {
      const item = await readAd(sql, id);
      if (!item) return Response.json({ error: "missing" }, { status: 404, headers: NO_STORE });
      return Response.json({ item: asAdmin(item) }, { headers: NO_STORE });
    }
    return Response.json({ items: await listAdminAds(sql) }, { headers: NO_STORE });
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
  const action = typeof body.action === "string" ? body.action : "save";
  const id = typeof body.id === "string" ? body.id : "";
  try {
    if (action === "save") {
      const item = await saveAdRecord(sql, {
        id: id || undefined,
        slot: body.slot,
        imageUrl: typeof body.imageUrl === "string" ? body.imageUrl : "",
        link: typeof body.link === "string" ? body.link : "",
        headline: typeof body.headline === "string" ? body.headline : "",
        mark: typeof body.mark === "string" ? body.mark : "",
        active: body.active !== false,
        startsOn: typeof body.startsOn === "string" ? body.startsOn : "",
        endsOn: typeof body.endsOn === "string" ? body.endsOn : "",
      });
      return Response.json({ ok: true, item: asAdmin(item) }, { headers: NO_STORE });
    }
    if (!id) return Response.json({ error: "id" }, { status: 400, headers: NO_STORE });
    if (action === "pause") {
      const item = await setAdActive(sql, id, false);
      return Response.json({ ok: true, item: asAdmin(item) }, { headers: NO_STORE });
    }
    if (action === "resume") {
      const item = await setAdActive(sql, id, true);
      return Response.json({ ok: true, item: asAdmin(item) }, { headers: NO_STORE });
    }
    if (action === "delete") {
      await removeAd(sql, id);
      return Response.json({ ok: true }, { headers: NO_STORE });
    }
    return Response.json({ error: "action" }, { status: 400, headers: NO_STORE });
  } catch (error) {
    const message = error instanceof Error ? error.message : "store";
    if (message === "image" || message === "link" || message === "date" || message === "slot") {
      return Response.json({ error: message }, { status: 400, headers: NO_STORE });
    }
    if (message === "missing") {
      return Response.json({ error: "missing" }, { status: 404, headers: NO_STORE });
    }
    return Response.json({ error: "store" }, { status: 503, headers: NO_STORE });
  }
}
