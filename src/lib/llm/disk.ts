import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { readEnv } from "../env.server.ts";

/**
 * JSON на диске, как кэш сводки и дедупа.
 * Сначала файл проекта (.cache или LLM_CACHE_DIR). Если каталог только для чтения
 * (Vercel), пишем в /tmp. Если и это нельзя — остаётся память процесса.
 *
 * Nitro кладёт плагин таймера и страницы в разные бандлы, у каждого своя копия
 * модуля. Слот на globalThis (Symbol.for) — одна память на процесс. Чужой процесс
 * и устаревшая копия перечитывают файл, когда меняется mtime или размер.
 */

const STORE_SLOTS = Symbol.for("krasno.llm.persistentStores");

type Slot<T> = {
  memory: T | null;
  stamp: string;
  file: string;
  triedTmp: boolean;
};

export function cacheFile(name: string): string {
  const root = readEnv("LLM_CACHE_DIR") || join(process.cwd(), ".cache");
  return join(root, name);
}

export function readJson<T>(file: string, parse: (value: unknown) => T | null): T | null {
  try {
    if (!existsSync(file)) return null;
    return parse(JSON.parse(readFileSync(file, "utf8")) as unknown);
  } catch {
    return null;
  }
}

export function writeJson(file: string, value: unknown): boolean {
  try {
    mkdirSync(dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(value));
    renameSync(tmp, file);
    return true;
  } catch {
    return false;
  }
}

/** Один объект на процесс, даже если бандл продублировал модуль. */
export function globalSlot<T>(key: symbol, create: () => T): T {
  const host = globalThis as unknown as Record<symbol, T | undefined>;
  const existing = host[key];
  if (existing !== undefined) return existing;
  const created = create();
  host[key] = created;
  return created;
}

function storeSlots(): Map<string, Slot<unknown>> {
  return globalSlot(STORE_SLOTS, () => new Map<string, Slot<unknown>>());
}

function slotFor<T>(key: string, file: string): Slot<T> {
  const slots = storeSlots();
  const found = slots.get(key);
  if (found) return found as Slot<T>;
  const created: Slot<T> = { memory: null, stamp: "", file, triedTmp: false };
  slots.set(key, created as Slot<unknown>);
  return created;
}

function fileStamp(file: string): string {
  try {
    const stat = statSync(file);
    return `${stat.mtimeMs}:${stat.size}`;
  } catch {
    return "missing";
  }
}

export function createPersistentStore<T>(options: {
  name: string;
  file?: string;
  fallback: T;
  parse: (value: unknown) => T | null;
}) {
  const initial = options.file ?? cacheFile(options.name);
  const slot = slotFor<T>(initial, initial);
  return {
    read(): T {
      const stamp = fileStamp(slot.file);
      if (slot.memory !== null && stamp === slot.stamp) return structuredClone(slot.memory);
      const fromDisk = readJson(slot.file, options.parse);
      if (fromDisk) {
        slot.memory = fromDisk;
        slot.stamp = fileStamp(slot.file);
        return structuredClone(slot.memory);
      }
      if (slot.memory !== null) {
        slot.stamp = stamp;
        return structuredClone(slot.memory);
      }
      slot.memory = structuredClone(options.fallback);
      slot.stamp = stamp;
      return structuredClone(slot.memory);
    },
    write(value: T) {
      slot.memory = structuredClone(value);
      if (writeJson(slot.file, slot.memory)) {
        slot.stamp = fileStamp(slot.file);
        return;
      }
      if (!slot.triedTmp) {
        slot.triedTmp = true;
        const alt = join(tmpdir(), `krasno-${options.name}`);
        if (alt !== slot.file && writeJson(alt, slot.memory)) {
          slot.file = alt;
          slot.stamp = fileStamp(alt);
          return;
        }
      }
      // Диск отстал от памяти. Фиксируем отметку, чтобы следующий read не затёр правку старым файлом.
      slot.stamp = fileStamp(slot.file);
    },
  };
}
