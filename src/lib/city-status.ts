import pg from "pg";
import { sharedStore } from "./archive/store.ts";
import type { SlotLine } from "./digest-view.ts";
import { readEnv } from "./env.server.ts";

export const CITY_SLOT_IDS = ["water", "power", "road"] as const;
export const CITY_STATUS_IDS = ["water", "power", "road", "urgent"] as const;

export type CitySlotId = (typeof CITY_SLOT_IDS)[number];
export type CityStatusId = (typeof CITY_STATUS_IDS)[number];
export type CitySlotState = "yes" | "no" | "unknown";
export type CityStatusMode = "auto" | "manual";
export type CitySlotLine = { text: string; href?: string };

export type PublicCitySlots = {
  water: SlotLine;
  power: SlotLine;
  road: SlotLine;
};

export type CityStatusRecord = {
  id: CityStatusId;
  state: CitySlotState;
  line: string;
  lines: CitySlotLine[];
  url: string | null;
  mode: CityStatusMode;
  pinned: boolean;
  expiresAt: string | null;
  updatedAt: string;
  updatedBy: CityStatusMode;
  autoState: CitySlotState;
  autoLine: string;
  autoLines: CitySlotLine[];
  autoUrl: string | null;
  autoUpdatedAt: string | null;
};

export type AdminCitySlot = {
  id: CityStatusId;
  title: string;
  state: CitySlotState;
  line: string;
  lines: CitySlotLine[];
  mode: CityStatusMode;
  modeLabel: string;
  pinned: boolean;
  expired: boolean;
  expiresAt: string | null;
  updatedAt: string | null;
  updatedBy: CityStatusMode;
  automatic: { state: CitySlotState; line: string; updatedAt: string | null };
};

export type AdminCityStatus = {
  updatedAt: string | null;
  slots: AdminCitySlot[];
  urgent: AdminCitySlot;
};

export type SqlClient = {
  query: <T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    params?: unknown[],
  ) => Promise<{ rows: T[] }>;
};

const TITLES: Record<CityStatusId, string> = {
  water: "Вода",
  power: "Свет",
  road: "Дороги",
  urgent: "Срочный статус",
};

const QUIET: Record<CitySlotId, string> = {
  water: "Свежих сообщений о воде нет",
  power: "Свежих сообщений о свете нет",
  road: "Свежих сообщений о дорогах нет",
};

const memory = new Map<CityStatusId, CityStatusRecord>();
let boundSql: SqlClient | null = null;

export function bindCitySql(sql: SqlClient | null): void {
  boundSql = sql;
}

export function resetCityStatusMemory(): void {
  memory.clear();
}

export function isCityStatusId(value: unknown): value is CityStatusId {
  return value === "water" || value === "power" || value === "road" || value === "urgent";
}

export function isCitySlotId(value: unknown): value is CitySlotId {
  return value === "water" || value === "power" || value === "road";
}

export function asCityState(value: unknown): CitySlotState {
  return value === "yes" || value === "no" ? value : "unknown";
}

function poolOf(url: string): pg.Pool {
  const host = globalThis as unknown as { __ksCityStatus?: pg.Pool; __ksCityStatusUrl?: string };
  if (host.__ksCityStatus && host.__ksCityStatusUrl === url) return host.__ksCityStatus;
  host.__ksCityStatus = new pg.Pool({ connectionString: url, max: 1 });
  host.__ksCityStatusUrl = url;
  return host.__ksCityStatus;
}

export async function cityStatusDb(): Promise<SqlClient | null> {
  if (boundSql) return boundSql;
  const url = readEnv("DATABASE_URL");
  const store = sharedStore();
  if (!url || !store) return null;
  await store.migrate();
  return poolOf(url);
}

function iso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

function asLines(value: unknown): CitySlotLine[] {
  const raw = typeof value === "string" ? safeJson(value) : value;
  if (!Array.isArray(raw)) return [];
  return raw
    .map((row) => {
      if (!row || typeof row !== "object") return null;
      const item = row as { text?: unknown; href?: unknown };
      const text = typeof item.text === "string" ? item.text.trim() : "";
      if (!text) return null;
      const href = typeof item.href === "string" && item.href.trim() ? item.href.trim() : undefined;
      return href ? { text, href } : { text };
    })
    .filter((row): row is CitySlotLine => Boolean(row));
}

function safeJson(value: string): unknown {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return [];
  }
}

function quietRecord(id: CityStatusId, now: number): CityStatusRecord {
  const line = id === "urgent" ? "" : QUIET[id];
  const at = new Date(now).toISOString();
  return {
    id,
    state: id === "urgent" ? "unknown" : "no",
    line,
    lines: [],
    url: null,
    mode: "auto",
    pinned: false,
    expiresAt: null,
    updatedAt: at,
    updatedBy: "auto",
    autoState: id === "urgent" ? "unknown" : "no",
    autoLine: line,
    autoLines: [],
    autoUrl: null,
    autoUpdatedAt: null,
  };
}

function slotFromLive(id: CitySlotId, slot: SlotLine | undefined, now: number): CityStatusRecord {
  const current = quietRecord(id, now);
  if (!slot) return current;
  return {
    ...current,
    state: asCityState(slot.state),
    line: (slot.line ?? "").trim() || QUIET[id],
    lines: asLines(slot.lines),
    url: slot.url?.trim() || null,
    autoState: asCityState(slot.state),
    autoLine: (slot.line ?? "").trim() || QUIET[id],
    autoLines: asLines(slot.lines),
    autoUrl: slot.url?.trim() || null,
    autoUpdatedAt: new Date(now).toISOString(),
    updatedAt: new Date(now).toISOString(),
  };
}

function pinActive(row: CityStatusRecord, now: number): boolean {
  if (!row.pinned) return false;
  if (!row.expiresAt) return true;
  const until = Date.parse(row.expiresAt);
  return Number.isFinite(until) && until > now;
}

function manualActive(row: CityStatusRecord, now: number): boolean {
  if (pinActive(row, now)) return true;
  if (row.mode !== "manual") return false;
  if (!row.expiresAt) return true;
  const until = Date.parse(row.expiresAt);
  return Number.isFinite(until) && until > now;
}

function toSlotLine(row: CityStatusRecord): SlotLine {
  const slot: SlotLine = { state: row.state, line: row.line };
  if (row.url) slot.url = row.url;
  if (row.lines.length) slot.lines = row.lines;
  return slot;
}

function autoSlotLine(row: CityStatusRecord, fallback: SlotLine | undefined, id: CitySlotId): SlotLine {
  if (row.autoUpdatedAt) {
    const slot: SlotLine = { state: row.autoState, line: row.autoLine || QUIET[id] };
    if (row.autoUrl) slot.url = row.autoUrl;
    if (row.autoLines.length) slot.lines = row.autoLines;
    return slot;
  }
  if (fallback) return fallback;
  return { state: "no", line: QUIET[id] };
}

type DbRow = {
  id: string;
  state: string;
  line: string;
  lines: unknown;
  url: string | null;
  mode: string;
  pinned: boolean;
  expires_at: Date | string | null;
  updated_at: Date | string;
  updated_by: string;
  auto_state: string;
  auto_line: string;
  auto_lines: unknown;
  auto_url: string | null;
  auto_updated_at: Date | string | null;
};

function fromDb(row: DbRow, now: number): CityStatusRecord | null {
  if (!isCityStatusId(row.id)) return null;
  const fallback = quietRecord(row.id, now);
  return {
    id: row.id,
    state: asCityState(row.state),
    line: row.line ?? fallback.line,
    lines: asLines(row.lines),
    url: row.url?.trim() || null,
    mode: row.mode === "manual" ? "manual" : "auto",
    pinned: row.pinned === true,
    expiresAt: iso(row.expires_at),
    updatedAt: iso(row.updated_at) || fallback.updatedAt,
    updatedBy: row.updated_by === "manual" ? "manual" : "auto",
    autoState: asCityState(row.auto_state),
    autoLine: row.auto_line ?? fallback.autoLine,
    autoLines: asLines(row.auto_lines),
    autoUrl: row.auto_url?.trim() || null,
    autoUpdatedAt: iso(row.auto_updated_at),
  };
}

async function readAll(sql: SqlClient | null, now: number): Promise<Map<CityStatusId, CityStatusRecord>> {
  const found = new Map<CityStatusId, CityStatusRecord>();
  if (!sql) {
    for (const id of CITY_STATUS_IDS) found.set(id, memory.get(id) ?? quietRecord(id, now));
    return found;
  }
  const rows = await sql.query<DbRow>(
    `SELECT id, state, line, lines, url, mode, pinned, expires_at, updated_at, updated_by,
            auto_state, auto_line, auto_lines, auto_url, auto_updated_at
     FROM city_status`,
  );
  for (const row of rows.rows) {
    const parsed = fromDb(row, now);
    if (parsed) found.set(parsed.id, parsed);
  }
  for (const id of CITY_STATUS_IDS) {
    if (!found.has(id)) found.set(id, quietRecord(id, now));
  }
  return found;
}

async function writeRow(sql: SqlClient | null, row: CityStatusRecord): Promise<void> {
  memory.set(row.id, row);
  if (!sql) return;
  await sql.query(
    `INSERT INTO city_status (
       id, state, line, lines, url, mode, pinned, expires_at, updated_at, updated_by,
       auto_state, auto_line, auto_lines, auto_url, auto_updated_at
     ) VALUES (
       $1, $2, $3, $4::jsonb, $5, $6, $7, $8, $9, $10,
       $11, $12, $13::jsonb, $14, $15
     )
     ON CONFLICT (id) DO UPDATE SET
       state = EXCLUDED.state,
       line = EXCLUDED.line,
       lines = EXCLUDED.lines,
       url = EXCLUDED.url,
       mode = EXCLUDED.mode,
       pinned = EXCLUDED.pinned,
       expires_at = EXCLUDED.expires_at,
       updated_at = EXCLUDED.updated_at,
       updated_by = EXCLUDED.updated_by,
       auto_state = EXCLUDED.auto_state,
       auto_line = EXCLUDED.auto_line,
       auto_lines = EXCLUDED.auto_lines,
       auto_url = EXCLUDED.auto_url,
       auto_updated_at = EXCLUDED.auto_updated_at`,
    [
      row.id,
      row.state,
      row.line,
      JSON.stringify(row.lines),
      row.url,
      row.mode,
      row.pinned,
      row.expiresAt,
      row.updatedAt,
      row.updatedBy,
      row.autoState,
      row.autoLine,
      JSON.stringify(row.autoLines),
      row.autoUrl,
      row.autoUpdatedAt,
    ],
  );
}

function cleanLine(value: unknown): string {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
}

function cleanExpiry(value: unknown): string | null {
  if (value == null || value === "") return null;
  if (typeof value !== "string") throw new Error("date");
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) throw new Error("date");
  return new Date(parsed).toISOString();
}

export async function rememberAutomaticCityStatus(
  slots: PublicCitySlots,
  now = Date.now(),
  sql?: SqlClient | null,
): Promise<void> {
  const db = sql === undefined ? await cityStatusDb() : sql;
  const current = await readAll(db, now);
  const at = new Date(now).toISOString();
  for (const id of CITY_SLOT_IDS) {
    const live = slotFromLive(id, slots[id], now);
    const previous = current.get(id) ?? quietRecord(id, now);
    const frozen = pinActive(previous, now) || previous.mode === "manual";
    const next: CityStatusRecord = {
      ...previous,
      autoState: live.autoState,
      autoLine: live.autoLine,
      autoLines: live.autoLines,
      autoUrl: live.autoUrl,
      autoUpdatedAt: at,
    };
    if (!frozen) {
      next.state = live.state;
      next.line = live.line;
      next.lines = live.lines;
      next.url = live.url;
      next.mode = "auto";
      next.pinned = false;
      next.expiresAt = null;
      next.updatedAt = at;
      next.updatedBy = "auto";
    } else if (previous.pinned && previous.expiresAt && !pinActive(previous, now) && previous.mode !== "manual") {
      next.pinned = false;
    }
    await writeRow(db, next);
  }
}

export async function saveManualCityStatus(input: {
  id: unknown;
  state?: unknown;
  line?: unknown;
  pinned?: unknown;
  expiresAt?: unknown;
  now?: number;
  sql?: SqlClient | null;
}): Promise<CityStatusRecord> {
  const id = input.id;
  if (!isCityStatusId(id)) throw new Error("id");
  const line = cleanLine(input.line);
  if (line.length < 3) throw new Error("text");
  const now = input.now ?? Date.now();
  const db = input.sql === undefined ? await cityStatusDb() : input.sql;
  const current = (await readAll(db, now)).get(id) ?? quietRecord(id, now);
  const next: CityStatusRecord = {
    ...current,
    state:
      input.state === undefined
        ? id === "urgent" || current.state === "unknown"
          ? "yes"
          : current.state
        : asCityState(input.state),
    line,
    lines: [],
    url: null,
    mode: "manual",
    pinned: input.pinned === undefined ? current.pinned : input.pinned === true,
    expiresAt: input.expiresAt === undefined ? current.expiresAt : cleanExpiry(input.expiresAt),
    updatedAt: new Date(now).toISOString(),
    updatedBy: "manual",
  };
  if (next.state === "unknown" && id !== "urgent") next.state = "yes";
  await writeRow(db, next);
  return next;
}

export async function pinCityStatus(input: {
  id: unknown;
  pinned: boolean;
  expiresAt?: unknown;
  now?: number;
  sql?: SqlClient | null;
}): Promise<CityStatusRecord> {
  const id = input.id;
  if (!isCityStatusId(id)) throw new Error("id");
  const now = input.now ?? Date.now();
  const db = input.sql === undefined ? await cityStatusDb() : input.sql;
  const current = (await readAll(db, now)).get(id) ?? quietRecord(id, now);
  const line = current.line.trim() || current.autoLine.trim();
  if (input.pinned && line.length < 3) throw new Error("text");
  const next: CityStatusRecord = {
    ...current,
    state: current.mode === "manual" ? current.state : current.autoState,
    line: current.mode === "manual" ? current.line : current.autoLine || current.line,
    lines: current.mode === "manual" ? current.lines : current.autoLines,
    url: current.mode === "manual" ? current.url : current.autoUrl,
    mode: "manual",
    pinned: input.pinned,
    expiresAt: input.expiresAt === undefined ? current.expiresAt : cleanExpiry(input.expiresAt),
    updatedAt: new Date(now).toISOString(),
    updatedBy: "manual",
  };
  if (!input.pinned) next.expiresAt = current.expiresAt;
  await writeRow(db, next);
  return next;
}

export async function resetCityStatus(input: {
  id?: unknown;
  now?: number;
  sql?: SqlClient | null;
} = {}): Promise<void> {
  const now = input.now ?? Date.now();
  const db = input.sql === undefined ? await cityStatusDb() : input.sql;
  const current = await readAll(db, now);
  const ids = input.id == null || input.id === "" || input.id === "all" ? [...CITY_STATUS_IDS] : [input.id];
  for (const id of ids) {
    if (!isCityStatusId(id)) throw new Error("id");
    const previous = current.get(id) ?? quietRecord(id, now);
    const quiet = quietRecord(id, now);
    const next: CityStatusRecord = {
      ...previous,
      state: previous.autoUpdatedAt ? previous.autoState : quiet.state,
      line: previous.autoUpdatedAt ? previous.autoLine || quiet.line : quiet.line,
      lines: previous.autoUpdatedAt ? previous.autoLines : [],
      url: previous.autoUpdatedAt ? previous.autoUrl : null,
      mode: "auto",
      pinned: false,
      expiresAt: null,
      updatedAt: new Date(now).toISOString(),
      updatedBy: "auto",
    };
    await writeRow(db, next);
  }
}

function urgentActive(row: CityStatusRecord | undefined, now: number): row is CityStatusRecord {
  return Boolean(row && manualActive(row, now) && row.line.trim());
}

export async function overlayCitySlots(
  live: PublicCitySlots | null | undefined,
  now = Date.now(),
  sql?: SqlClient | null,
  options: { remember?: boolean } = {},
): Promise<PublicCitySlots> {
  const db = sql === undefined ? await cityStatusDb() : sql;
  if (live && options.remember !== false) {
    try {
      await rememberAutomaticCityStatus(live, now, db);
    } catch {
      // Живая сводка всё равно может показаться, даже если запись статуса не удалась.
    }
  }
  let stored: Map<CityStatusId, CityStatusRecord>;
  try {
    stored = await readAll(db, now);
  } catch {
    return live ?? {
      water: { state: "no", line: QUIET.water },
      power: { state: "no", line: QUIET.power },
      road: { state: "no", line: QUIET.road },
    };
  }
  const urgent = stored.get("urgent");
  const next = {} as PublicCitySlots;
  for (const id of CITY_SLOT_IDS) {
    const row = stored.get(id) ?? quietRecord(id, now);
    if (manualActive(row, now)) {
      next[id] = toSlotLine(row);
      continue;
    }
    if (urgentActive(urgent, now) && !manualActive(row, now)) {
      next[id] = { state: "yes", line: urgent.line };
      continue;
    }
    if (live?.[id] && options.remember !== false) {
      next[id] = live[id];
      continue;
    }
    next[id] = autoSlotLine(row, live?.[id], id);
  }
  return next;
}

export async function overlayCityPages<T extends { origin?: string; updatedAt?: string | null; slots: PublicCitySlots }>(
  pages: T,
  now = Date.now(),
): Promise<T> {
  const remember = pages.origin !== "static";
  const live = remember ? pages.slots : null;
  let stored: Map<CityStatusId, CityStatusRecord> | null = null;
  try {
    stored = await readAll(await cityStatusDb(), now);
  } catch {
    stored = null;
  }
  const hasStored = Boolean(
    stored &&
      [...stored.values()].some(
        (row) => row.mode === "manual" || row.pinned || Boolean(row.autoUpdatedAt),
      ),
  );
  if (!remember && !hasStored) return pages;
  const slots = await overlayCitySlots(live, now, undefined, { remember });
  let updatedAt = pages.updatedAt ?? null;
  if (stored) {
    const stamps = [...stored.values()]
      .map((row) => Date.parse(row.updatedAt))
      .filter((value) => Number.isFinite(value));
    if (stamps.length) updatedAt = new Date(Math.max(...stamps)).toISOString();
  }
  return { ...pages, slots, updatedAt };
}

function adminSlot(row: CityStatusRecord, now: number): AdminCitySlot {
  const expired = Boolean(row.expiresAt && Date.parse(row.expiresAt) <= now);
  const pinned = pinActive(row, now);
  const manual = manualActive(row, now);
  return {
    id: row.id,
    title: TITLES[row.id],
    state: manual ? row.state : row.autoUpdatedAt ? row.autoState : row.state,
    line: manual ? row.line : row.autoUpdatedAt ? row.autoLine || row.line : row.line,
    lines: manual ? row.lines : row.autoUpdatedAt ? row.autoLines : row.lines,
    mode: manual ? "manual" : "auto",
    modeLabel: pinned ? "Закреплено вручную" : manual ? "Задано вручную" : "Автоматически",
    pinned,
    expired,
    expiresAt: row.expiresAt,
    updatedAt: row.updatedAt,
    updatedBy: row.updatedBy,
    automatic: {
      state: row.autoState,
      line: row.autoLine,
      updatedAt: row.autoUpdatedAt,
    },
  };
}

export async function readAdminCityStatus(input: {
  live?: PublicCitySlots | null;
  now?: number;
  sql?: SqlClient | null;
} = {}): Promise<AdminCityStatus> {
  const now = input.now ?? Date.now();
  const db = input.sql === undefined ? await cityStatusDb() : input.sql;
  if (input.live) {
    try {
      await rememberAutomaticCityStatus(input.live, now, db);
    } catch {
      // Админка всё равно покажет последнюю сохранённую картину.
    }
  }
  const stored = await readAll(db, now);
  const slots = CITY_SLOT_IDS.map((id) => adminSlot(stored.get(id) ?? quietRecord(id, now), now));
  const urgent = adminSlot(stored.get("urgent") ?? quietRecord("urgent", now), now);
  const stamps = [...slots, urgent]
    .map((row) => (row.updatedAt ? Date.parse(row.updatedAt) : NaN))
    .filter((value) => Number.isFinite(value));
  return {
    updatedAt: stamps.length ? new Date(Math.max(...stamps)).toISOString() : null,
    slots,
    urgent,
  };
}

export async function readPublicCitySlots(
  live: PublicCitySlots,
  now = Date.now(),
  sql?: SqlClient | null,
): Promise<PublicCitySlots> {
  return overlayCitySlots(live, now, sql, { remember: true });
}
