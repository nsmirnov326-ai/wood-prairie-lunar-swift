import { isAdminCookie } from "./http.ts";
import {
  asPhotoTab,
  photoLedgerDb,
  readLedgerImage,
  readPhotoLedger,
  retryLedgerPhoto,
  setLedgerShow,
} from "../photos/ledger.ts";

const NO_STORE = { "cache-control": "no-store" };

function denied(): Response {
  return Response.json({ error: "unauthorized" }, { status: 401, headers: NO_STORE });
}

function guard(request: Request): Response | null {
  if (!isAdminCookie(request.headers.get("cookie"))) return denied();
  return null;
}

export async function handleAdminPhotos(request: Request): Promise<Response> {
  const blocked = guard(request);
  if (blocked) return blocked;
  const sql = await photoLedgerDb();
  if (request.method === "GET") {
    if (!sql) {
      return Response.json(
        { counts: { all: 0, pending: 0, ok: 0, failed: 0, original: 0 }, items: [] },
        { headers: NO_STORE },
      );
    }
    const url = new URL(request.url);
    const listed = await readPhotoLedger(sql, {
      tab: asPhotoTab(url.searchParams.get("tab")),
      q: url.searchParams.get("q") ?? "",
      limit: Number(url.searchParams.get("limit") ?? 150),
      offset: Number(url.searchParams.get("offset") ?? 0),
    });
    return Response.json(listed, { headers: NO_STORE });
  }
  if (request.method !== "POST") {
    return Response.json({ error: "method" }, { status: 405, headers: NO_STORE });
  }
  if (!sql) return Response.json({ error: "store" }, { status: 503, headers: NO_STORE });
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
    if (action === "show") {
      const show = body.show === "original" ? "original" : "clean";
      await setLedgerShow(sql, id, show);
      return Response.json({ ok: true, show }, { headers: NO_STORE });
    }
    if (action === "retry") {
      const ok = await retryLedgerPhoto(sql, id, true);
      if (!ok) return Response.json({ error: "missing" }, { status: 404, headers: NO_STORE });
      return Response.json({ ok: true }, { headers: NO_STORE });
    }
    return Response.json({ error: "action" }, { status: 400, headers: NO_STORE });
  } catch {
    return Response.json({ error: "store" }, { status: 503, headers: NO_STORE });
  }
}

export async function handleAdminPhotoImage(request: Request): Promise<Response> {
  const blocked = guard(request);
  if (blocked) return blocked;
  const sql = await photoLedgerDb();
  if (!sql) return new Response("Not found", { status: 404, headers: NO_STORE });
  const url = new URL(request.url);
  const id = url.searchParams.get("id") ?? "";
  const side = url.searchParams.get("side") === "clean" ? "clean" : "original";
  if (!id) return new Response("Not found", { status: 404, headers: NO_STORE });
  const file = await readLedgerImage(sql, id, side);
  if (!file) return new Response("Not found", { status: 404, headers: NO_STORE });
  if ("redirect" in file) {
    return Response.redirect(new URL(file.redirect, url.origin), 302);
  }
  return new Response(new Uint8Array(file.bytes), {
    headers: {
      "content-type": file.mime,
      "cache-control": "no-store",
    },
  });
}
