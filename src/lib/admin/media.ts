import { sharedStore } from "../archive/store.ts";
import { readEnv } from "../env.server.ts";
import pg from "pg";
import { checkPhotoFile, mediaPath } from "./photo.ts";

function poolOf(url: string): pg.Pool {
  const host = globalThis as unknown as { __ksAdminPool?: pg.Pool; __ksAdminUrl?: string };
  if (host.__ksAdminPool && host.__ksAdminUrl === url) return host.__ksAdminPool;
  host.__ksAdminPool = new pg.Pool({ connectionString: url, max: 2 });
  host.__ksAdminUrl = url;
  return host.__ksAdminPool;
}

async function readyPool(): Promise<pg.Pool | null> {
  const url = readEnv("DATABASE_URL");
  if (!url) return null;
  const store = sharedStore();
  if (!store) return null;
  await store.migrate();
  return poolOf(url);
}

export async function saveMedia(bytes: Uint8Array, declaredType = ""): Promise<{ id: string; url: string; mime: string }> {
  const checked = checkPhotoFile({ type: declaredType, bytes });
  if (!checked.ok) throw new Error(checked.error);
  const pool = await readyPool();
  if (!pool) throw new Error("архив не подключён");
  const id = crypto.randomUUID().replace(/-/g, "");
  await pool.query(`INSERT INTO admin_media (id, mime, bytes) VALUES ($1, $2, $3)`, [
    id,
    checked.mime,
    Buffer.from(checked.bytes),
  ]);
  return { id, url: mediaPath(id), mime: checked.mime };
}

export async function readMedia(id: string): Promise<{ mime: string; bytes: Buffer } | null> {
  if (!/^[A-Za-z0-9_-]+$/.test(id)) return null;
  const pool = await readyPool();
  if (!pool) return null;
  const result = await pool.query<{ mime: string; bytes: Buffer }>(
    `SELECT mime, bytes FROM admin_media WHERE id = $1`,
    [id],
  );
  const row = result.rows[0];
  if (!row) return null;
  return { mime: row.mime, bytes: Buffer.from(row.bytes) };
}
