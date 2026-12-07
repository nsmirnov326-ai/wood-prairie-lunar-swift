import { unlinkSync } from "node:fs";
import { cacheFile, readJson, writeJson } from "./disk.ts";

/** Чужой замок старше этого срока считаем брошенным (процесс умер) и забираем. */
export const LOCK_STALE_MS = 10 * 60 * 1000;

export type RunLock = {
  tryAcquire(now: number): boolean;
  release(): void;
};

type LockBody = { token: string; startedAt: number };

function parseLock(value: unknown): LockBody | null {
  if (!value || typeof value !== "object") return null;
  const body = value as { token?: unknown; startedAt?: unknown };
  if (typeof body.token !== "string" || typeof body.startedAt !== "number") return null;
  return { token: body.token, startedAt: body.startedAt };
}

export function createMemoryLock(): RunLock {
  let heldUntil = 0;
  return {
    tryAcquire(now) {
      if (heldUntil > now) return false;
      heldUntil = now + LOCK_STALE_MS;
      return true;
    },
    release() {
      heldUntil = 0;
    },
  };
}

export function createFileLock(file = cacheFile("llm-lock.json")): RunLock {
  const token = `${process.pid}-${Math.random().toString(16).slice(2)}`;
  let memoryHeld = false;
  return {
    tryAcquire(now) {
      if (memoryHeld) return false;
      const existing = readJson(file, parseLock);
      if (existing && existing.token !== token && now - existing.startedAt < LOCK_STALE_MS) {
        return false;
      }
      writeJson(file, { token, startedAt: now } satisfies LockBody);
      memoryHeld = true;
      return true;
    },
    release() {
      memoryHeld = false;
      const existing = readJson(file, parseLock);
      if (existing && existing.token !== token) return;
      try {
        unlinkSync(file);
      } catch {
        // Файл уже исчез или каталог только для чтения. Память процесса замок отпустила.
      }
    },
  };
}

let singleton: RunLock | null = null;

export function lockStore(): RunLock {
  if (!singleton) singleton = createFileLock();
  return singleton;
}
