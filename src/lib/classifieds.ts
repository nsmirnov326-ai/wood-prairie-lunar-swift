import pg from "pg";
import { sharedStore } from "./archive/store.ts";
import { readEnv } from "./env.server.ts";

export type ContactKind = "phone" | "email" | "social";
export type ClassifiedStatus = "active" | "hidden" | "expired";
export type ClassifiedFilter = "all" | ClassifiedStatus;

export { CLASSIFIED_CATEGORIES } from "./classifieds-view.ts";

export const CLASSIFIED_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const CLASSIFIED_DAY_MS = 24 * 60 * 60 * 1000;

export type ClassifiedRecord = {
  id: string;
  title: string;
  category: string;
  body: string;
  price: string;
  contactKind: ContactKind;
  contact: string;
  consent: boolean;
  hidden: boolean;
  createdAt: string;
  expiresAt: string;
};

export type AdminClassified = ClassifiedRecord & {
  status: ClassifiedStatus;
  remainingDays: number;
  displayTitle: string;
};

export type ClassifiedCounts = {
  all: number;
  active: number;
  hidden: number;
  expired: number;
};

export type PublicClassified = {
  id: string;
  category: string;
  body: string;
  contactKind: ContactKind;
  contact: string;
  createdAt: string;
};

export type SqlClient = {
  query: <T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    params?: unknown[],
  ) => Promise<{ rows: T[] }>;
};

type MemoryRow = ClassifiedRecord;

const memory: MemoryRow[] = [];

type DbRow = {
  id: string;
  title: string | null;
  category: string;
  body: string;
  price: string | null;
  contact_kind: ContactKind;
  contact: string;
  consent: boolean | null;
  hidden: boolean | null;
  created_at: Date | string;
  expires_at: Date | string | null;
};

function poolOf(url: string): pg.Pool {
  const host = globalThis as unknown as { __ksClassifieds?: pg.Pool; __ksClassifiedsUrl?: string };
  if (host.__ksClassifieds && host.__ksClassifiedsUrl === url) return host.__ksClassifieds;
  host.__ksClassifieds = new pg.Pool({ connectionString: url, max: 1 });
  host.__ksClassifiedsUrl = url;
  return host.__ksClassifieds;
}

export async function classifiedsDb(): Promise<pg.Pool | null> {
  const url = readEnv("DATABASE_URL");
  const store = sharedStore();
  if (!url || !store) return null;
  await store.migrate();
  return poolOf(url);
}

function iso(value: Date | string | null | undefined): string {
  if (!value) return "";
  if (value instanceof Date) return value.toISOString();
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : "";
}

export function classifiedExpiry(createdAt: string, expiresAt?: string | null): string {
  if (expiresAt) {
    const parsed = Date.parse(expiresAt);
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  }
  const created = Date.parse(createdAt);
  const base = Number.isFinite(created) ? created : Date.now();
  return new Date(base + CLASSIFIED_TTL_MS).toISOString();
}

export function classifiedStatus(
  row: { hidden: boolean; createdAt: string; expiresAt?: string | null },
  now = Date.now(),
): ClassifiedStatus {
  if (row.hidden) return "hidden";
  if (Date.parse(classifiedExpiry(row.createdAt, row.expiresAt)) <= now) return "expired";
  return "active";
}

export function remainingDays(expiresAt: string, now = Date.now()): number {
  const left = Date.parse(expiresAt) - now;
  if (!Number.isFinite(left) || left <= 0) return 0;
  return Math.ceil(left / CLASSIFIED_DAY_MS);
}

export function classifiedTitle(row: { title: string; body: string }): string {
  const title = row.title.trim();
  if (title) return title;
  const line = row.body.trim().split(/\n/)[0] ?? "";
  return line.slice(0, 80);
}

export function publicClassifiedVisible(
  row: { hidden: boolean; createdAt: string; expiresAt?: string | null },
  now = Date.now(),
): boolean {
  return classifiedStatus(row, now) === "active";
}

export function asContactKind(value: unknown): ContactKind {
  return value === "email" || value === "social" ? value : "phone";
}

function fromDb(row: DbRow): ClassifiedRecord {
  const createdAt = iso(row.created_at) || new Date().toISOString();
  return {
    id: row.id,
    title: row.title ?? "",
    category: row.category,
    body: row.body,
    price: row.price ?? "",
    contactKind: asContactKind(row.contact_kind),
    contact: row.contact,
    consent: row.consent !== false,
    hidden: row.hidden === true,
    createdAt,
    expiresAt: classifiedExpiry(createdAt, iso(row.expires_at) || null),
  };
}

function fromMemory(row: MemoryRow): ClassifiedRecord {
  return { ...row, expiresAt: classifiedExpiry(row.createdAt, row.expiresAt) };
}

export function toAdminClassified(row: ClassifiedRecord, now = Date.now()): AdminClassified {
  const expiresAt = classifiedExpiry(row.createdAt, row.expiresAt);
  return {
    ...row,
    expiresAt,
    status: classifiedStatus({ ...row, expiresAt }, now),
    remainingDays: remainingDays(expiresAt, now),
    displayTitle: classifiedTitle(row),
  };
}

export function toPublicClassified(row: ClassifiedRecord): PublicClassified {
  return {
    id: row.id,
    category: row.category,
    body: row.body,
    contactKind: row.contactKind,
    contact: row.contactKind === "phone" ? "" : row.contact,
    createdAt: row.createdAt,
  };
}

function matchesQuery(row: ClassifiedRecord, q: string): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  return [row.title, row.category, row.body, row.price, row.contact, classifiedTitle(row)]
    .join("\n")
    .toLowerCase()
    .includes(needle);
}

export function filterClassifieds(
  rows: ClassifiedRecord[],
  input: { status?: string; q?: string; now?: number } = {},
): { items: AdminClassified[]; counts: ClassifiedCounts } {
  const now = input.now ?? Date.now();
  const searched = rows.filter((row) => matchesQuery(row, input.q ?? "")).map((row) => toAdminClassified(row, now));
  const counts: ClassifiedCounts = {
    all: searched.length,
    active: searched.filter((row) => row.status === "active").length,
    hidden: searched.filter((row) => row.status === "hidden").length,
    expired: searched.filter((row) => row.status === "expired").length,
  };
  const status = input.status === "active" || input.status === "hidden" || input.status === "expired" ? input.status : "all";
  const items = status === "all" ? searched : searched.filter((row) => row.status === status);
  return { items, counts };
}

const SELECT_SQL = `SELECT id, title, category, body, price, contact_kind, contact, consent, hidden, created_at, expires_at
  FROM classifieds`;

export async function readClassifieds(sql: SqlClient | null): Promise<ClassifiedRecord[]> {
  if (!sql) return memory.map(fromMemory);
  const rows = await sql.query<DbRow>(`${SELECT_SQL} ORDER BY created_at DESC`);
  return rows.rows.map(fromDb);
}

export async function readClassified(sql: SqlClient | null, id: string): Promise<ClassifiedRecord | null> {
  if (!sql) return memory.find((row) => row.id === id) ?? null;
  const rows = await sql.query<DbRow>(`${SELECT_SQL} WHERE id = $1`, [id]);
  return rows.rows[0] ? fromDb(rows.rows[0]) : null;
}

export async function listPublicClassifieds(sql: SqlClient | null, now = Date.now()): Promise<PublicClassified[]> {
  const rows = (await readClassifieds(sql)).filter((row) => publicClassifiedVisible(row, now));
  return rows.slice(0, 80).map(toPublicClassified);
}

export async function revealPublicPhone(sql: SqlClient | null, id: string, now = Date.now()): Promise<string | null> {
  const row = await readClassified(sql, id);
  if (!row || row.contactKind !== "phone" || !publicClassifiedVisible(row, now)) return null;
  return row.contact;
}

export async function insertClassified(
  sql: SqlClient | null,
  input: {
    category: string;
    body: string;
    contactKind: ContactKind;
    contact: string;
    title?: string;
    price?: string;
    consent?: boolean;
  },
  now = Date.now(),
): Promise<string> {
  const id = `ad/${crypto.randomUUID()}`;
  const createdAt = new Date(now).toISOString();
  const expiresAt = new Date(now + CLASSIFIED_TTL_MS).toISOString();
  const row: ClassifiedRecord = {
    id,
    title: input.title?.trim() ?? "",
    category: input.category,
    body: input.body,
    price: input.price ?? "",
    contactKind: input.contactKind,
    contact: input.contact,
    consent: input.consent !== false,
    hidden: false,
    createdAt,
    expiresAt,
  };
  if (!sql) {
    memory.unshift(row);
    return id;
  }
  await sql.query(
    `INSERT INTO classifieds (id, category, body, contact_kind, contact, title, price, consent, hidden, created_at, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,FALSE,$9,$10)`,
    [
      row.id,
      row.category,
      row.body,
      row.contactKind,
      row.contact,
      row.title,
      row.price || null,
      row.consent,
      row.createdAt,
      row.expiresAt,
    ],
  );
  return id;
}

export async function updateClassified(
  sql: SqlClient | null,
  id: string,
  input: {
    title: string;
    category: string;
    body: string;
    price: string;
    contactKind: ContactKind;
    contact: string;
  },
): Promise<ClassifiedRecord> {
  const current = await readClassified(sql, id);
  if (!current) throw new Error("missing");
  const next = {
    ...current,
    title: input.title.trim(),
    category: input.category.trim(),
    body: input.body.trim(),
    price: input.price,
    contactKind: input.contactKind,
    contact: input.contact.trim(),
  };
  if (!next.category || next.body.length < 8 || next.contact.length < 4) throw new Error("text");
  if (!sql) {
    const index = memory.findIndex((row) => row.id === id);
    if (index < 0) throw new Error("missing");
    memory[index] = next;
    return next;
  }
  await sql.query(
    `UPDATE classifieds
     SET title = $2, category = $3, body = $4, price = $5, contact_kind = $6, contact = $7
     WHERE id = $1`,
    [id, next.title, next.category, next.body, next.price || null, next.contactKind, next.contact],
  );
  return next;
}

export async function setClassifiedHidden(sql: SqlClient | null, id: string, hidden: boolean): Promise<ClassifiedRecord> {
  const current = await readClassified(sql, id);
  if (!current) throw new Error("missing");
  const next = { ...current, hidden };
  if (!sql) {
    const index = memory.findIndex((row) => row.id === id);
    if (index < 0) throw new Error("missing");
    memory[index] = next;
    return next;
  }
  await sql.query(`UPDATE classifieds SET hidden = $2 WHERE id = $1`, [id, hidden]);
  return next;
}

export async function extendClassified(sql: SqlClient | null, id: string, now = Date.now()): Promise<ClassifiedRecord> {
  const current = await readClassified(sql, id);
  if (!current) throw new Error("missing");
  const expiresAt = new Date(now + CLASSIFIED_TTL_MS).toISOString();
  const next = { ...current, expiresAt };
  if (!sql) {
    const index = memory.findIndex((row) => row.id === id);
    if (index < 0) throw new Error("missing");
    memory[index] = next;
    return next;
  }
  await sql.query(`UPDATE classifieds SET expires_at = $2 WHERE id = $1`, [id, expiresAt]);
  return next;
}

export async function removeClassified(sql: SqlClient | null, id: string): Promise<void> {
  if (!sql) {
    const index = memory.findIndex((row) => row.id === id);
    if (index >= 0) memory.splice(index, 1);
    return;
  }
  await sql.query(`DELETE FROM classifieds WHERE id = $1`, [id]);
}

export function resetClassifiedMemory(): void {
  memory.length = 0;
}
