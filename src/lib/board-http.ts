import { getRequest } from "@tanstack/react-start/server";
import { isAdminCookie } from "./admin/http.ts";
import {
  addClassified,
  boardAllowed,
  deleteClassified,
  deleteRoute,
  deskItems,
  listClassifieds,
  listRoutes,
  liveAds,
  requeue,
  revealPhone,
  saveAd,
  saveRoute,
  setEventDate,
  setHidden,
  setPhoto,
  type AdPlace,
  type ContactKind,
} from "./board.ts";

function ipOf(request: Request): string {
  const parts = (request.headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.at(-1) || "local";
}

export async function handleBoard(request: Request): Promise<Response> {
  if (request.method === "GET") {
    const [classifieds, ads, routes] = await Promise.all([listClassifieds(), liveAds(), listRoutes()]);
    return Response.json({ classifieds, ads, routes }, { headers: { "cache-control": "no-store" } });
  }
  if (!boardAllowed(ipOf(request))) return Response.json({ error: "rate" }, { status: 429 });
  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "json" }, { status: 400 });
  }
  if (typeof body.website === "string" && body.website.trim()) return Response.json({ ok: true });
  if (body.action === "phone" && typeof body.id === "string") {
    const phone = await revealPhone(body.id);
    return Response.json({ phone });
  }
  if (body.consent !== true) return Response.json({ error: "consent" }, { status: 400 });
  const category = typeof body.category === "string" ? body.category.trim() : "";
  const text = typeof body.body === "string" ? body.body.trim() : "";
  const kind = body.contactKind === "email" || body.contactKind === "social" ? body.contactKind : "phone";
  const contact = typeof body.contact === "string" ? body.contact.trim() : "";
  if (!category || text.length < 8 || contact.length < 4) return Response.json({ error: "text" }, { status: 400 });
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const price = typeof body.price === "string" ? body.price : "";
  const id = await addClassified({
    category,
    body: text,
    contactKind: kind as ContactKind,
    contact,
    consent: true,
    title,
    price,
  });
  return Response.json({ ok: true, id }, { headers: { "cache-control": "no-store" } });
}

async function guard(request: Request): Promise<Response | null> {
  if (!isAdminCookie(request.headers.get("cookie"))) return Response.json({ error: "unauthorized" }, { status: 401 });
  return null;
}

export async function handleDesk(request: Request): Promise<Response> {
  const denied = await guard(request);
  if (denied) return denied;
  if (request.method === "GET") {
    return Response.json({ items: await deskItems() }, { headers: { "cache-control": "no-store" } });
  }
  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "json" }, { status: 400 });
  }
  const action = typeof body.action === "string" ? body.action : "";
  const id = typeof body.id === "string" ? body.id : "";
  const { rerunImage, setImageChoice } = await import("./photos/run.ts");
  try {
    if (action === "delete") {
      const { hideItem } = await import("./admin/store.ts");
      await hideItem(id, "");
    } else if (action === "delete-note") {
      await deleteClassified(id);
    } else if (action === "hide") {
      await setHidden(id, true);
    } else if (action === "show") {
      await setHidden(id, false);
    } else if (action === "event-date") {
      await setEventDate(id, typeof body.date === "string" ? body.date : "");
    } else if (action === "rewrite") {
      await requeue(id);
    } else if (action === "photo") {
      await setPhoto(id, typeof body.image === "string" ? body.image : "");
    } else if (action === "photo-show") {
      await setImageChoice(id, body.show === "original" ? "original" : "clean");
    } else if (action === "photo-clean") {
      await rerunImage(id);
    } else if (action === "route-save") {
      const route = body.route;
      if (!route || typeof route !== "object") return Response.json({ error: "route" }, { status: 400 });
      await saveRoute(route as never);
    } else if (action === "route-delete") {
      await deleteRoute(id);
    } else if (action === "ad") {
      const slot = body.slot === "header" || body.slot === "side" ? body.slot : "feed";
      await saveAd({
        id: id || `slot/${crypto.randomUUID()}`,
        slot: slot as AdPlace,
        imageUrl: typeof body.image === "string" ? body.image : "",
        link: typeof body.link === "string" ? body.link : "",
        headline: typeof body.headline === "string" ? body.headline : "",
        mark: typeof body.mark === "string" ? body.mark : "",
        active: body.active !== false,
        startsOn: typeof body.startsOn === "string" && body.startsOn ? body.startsOn : null,
        endsOn: typeof body.endsOn === "string" && body.endsOn ? body.endsOn : null,
      });
    } else {
      return Response.json({ error: "action" }, { status: 400 });
    }
  } catch {
    return Response.json({ error: "store" }, { status: 503 });
  }
  return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
}

export function deskRequest(): Request | null {
  try {
    return getRequest();
  } catch {
    return null;
  }
}
