import pg from "pg";
import { sharedStore } from "../archive/store.ts";
import { readEnv } from "../env.server.ts";

export type SqlClient = {
  query: <T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    params?: unknown[],
  ) => Promise<{ rows: T[] }>;
};

let boundSql: SqlClient | null = null;

export function bindAdminSql(sql: SqlClient | null): void {
  boundSql = sql;
}

function poolOf(url: string): pg.Pool {
  const host = globalThis as unknown as { __ksAdminPool?: pg.Pool; __ksAdminUrl?: string };
  if (host.__ksAdminPool && host.__ksAdminUrl === url) return host.__ksAdminPool;
  host.__ksAdminPool = new pg.Pool({ connectionString: url, max: 2 });
  host.__ksAdminUrl = url;
  return host.__ksAdminPool;
}

export async function adminSql(): Promise<SqlClient | null> {
  if (boundSql) return boundSql;
  const url = readEnv("DATABASE_URL");
  if (!url) return null;
  const store = sharedStore();
  if (!store) return null;
  await store.migrate();
  return poolOf(url);
}
