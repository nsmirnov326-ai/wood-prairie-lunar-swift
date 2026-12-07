import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { readEnv } from "../env.server.ts";
import type { SeenRecord, SeenStore } from "./types.ts";

/**
 * Память между обходами: один и тот же сюжет, увиденный вчера и пересланный сегодня.
 *
 * Файл JSON живёт, пока каталог проекта доступен на запись (локальный обход, долгоживущий процесс).
 * На Vercel файловая система функции только для чтения, кроме короткого /tmp: запись в проект
 * не удаётся, запасной файл в /tmp живёт, пока жив экземпляр, дальше остаётся память процесса.
 * Секретов здесь нет — только адреса, заголовки и признаки уже показанных постов.
 */

type FileBody = { version: 1; savedAt: string; records: SeenRecord[] };

export function createMemorySeenStore(initial: SeenRecord[] = []): SeenStore {
  let records = initial.map((record) => ({ ...record }));
  return {
    load: () => records.map((record) => ({ ...record })),
    save(next) {
      records = next.map((record) => ({ ...record }));
    },
  };
}

export function createJsonSeenStore(file = defaultSeenPath()): SeenStore {
  let memory: SeenRecord[] | null = null;
  let target = file;
  let triedFallback = false;
  return {
    load() {
      if (memory) return memory.map((record) => ({ ...record }));
      memory = readRecords(target);
      return memory.map((record) => ({ ...record }));
    },
    save(records) {
      memory = records.map((record) => ({ ...record }));
      if (writeRecords(target, memory)) return;
      if (!triedFallback) {
        triedFallback = true;
        const fallback = join(tmpdir(), "krasno-dedup-seen.json");
        if (fallback !== target && writeRecords(fallback, memory)) {
          target = fallback;
          return;
        }
      }
    },
  };
}

function defaultSeenPath(): string {
  return readEnv("DEDUP_STORE_PATH") || join(process.cwd(), ".cache", "dedup-seen.json");
}

function readRecords(file: string): SeenRecord[] {
  try {
    if (!existsSync(file)) return [];
    const parsed = JSON.parse(readFileSync(file, "utf8")) as FileBody;
    return Array.isArray(parsed.records) ? parsed.records : [];
  } catch {
    return [];
  }
}

function writeRecords(file: string, records: SeenRecord[]): boolean {
  try {
    mkdirSync(dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    const body: FileBody = { version: 1, savedAt: new Date().toISOString(), records };
    writeFileSync(tmp, JSON.stringify(body));
    renameSync(tmp, file);
    return true;
  } catch {
    return false;
  }
}
