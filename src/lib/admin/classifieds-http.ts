import { isAdminCookie } from "./http.ts";
import {
  asContactKind,
  classifiedsDb,
  extendClassified,
  filterClassifieds,
  readClassifieds,
  removeClassified,
  setClassifiedHidden,
  toAdminClassified,
  updateClassified,
} from "../classifieds.ts";

const NO_STORE = { "cache-control": "no-store" };

function denied(): Response {
  return Response.json({ error: "unauthorized" }, { status: 401, headers: NO_STORE });
}

function guard(request: Request): Response | null {
  if (!isAdminCookie(request.headers.get("cookie"))) return denied();
  return null;
}

export async function handleAdminClassifieds(request: Request): Promise<Response> {
  const blocked = guard(request);
  if (blocked) return blocked;
  const sql = await classifiedsDb();
  if (request.method === "GET") {
    const url = new URL(request.url);
    const listed = filterClassifieds(await readClassifieds(sql), {
      status: url.searchParams.get("status") ?? "all",
      q: url.searchParams.get("q") ?? "",
    });
    return Response.json(listed, { headers: NO_STORE });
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
  const id = typeof body.id === "string" ? body.id : "";
  if (!id) return Response.json({ error: "id" }, { status: 400, headers: NO_STORE });
  try {
    if (action === "edit") {
      const item = await updateClassified(sql, id, {
        title: typeof body.title === "string" ? body.title : "",
        category: typeof body.category === "string" ? body.category : "",
        body: typeof body.body === "string" ? body.body : "",
        price: typeof body.price === "string" ? body.price : "",
        contactKind: asContactKind(body.contactKind),
        contact: typeof body.contact === "string" ? body.contact : "",
      });
      return Response.json({ ok: true, item: toAdminClassified(item) }, { headers: NO_STORE });
    }
    if (action === "hide") {
      const item = await setClassifiedHidden(sql, id, true);
      return Response.json({ ok: true, item: toAdminClassified(item) }, { headers: NO_STORE });
    }
    if (action === "restore") {
      const item = await setClassifiedHidden(sql, id, false);
      return Response.json({ ok: true, item: toAdminClassified(item) }, { headers: NO_STORE });
    }
    if (action === "extend") {
      const item = await extendClassified(sql, id);
      return Response.json({ ok: true, item: toAdminClassified(item) }, { headers: NO_STORE });
    }
    if (action === "delete") {
      await removeClassified(sql, id);
      return Response.json({ ok: true }, { headers: NO_STORE });
    }
    return Response.json({ error: "action" }, { status: 400, headers: NO_STORE });
  } catch (error) {
    const message = error instanceof Error ? error.message : "store";
    if (message === "text" || message === "missing") {
      return Response.json({ error: message }, { status: message === "missing" ? 404 : 400, headers: NO_STORE });
    }
    return Response.json({ error: "store" }, { status: 503, headers: NO_STORE });
  }
}
