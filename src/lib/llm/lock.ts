import { closeSync, mkdirSync, openSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { cacheFile, globalSlot, readJson } from "./disk.ts";
import type { Kv } from "./kv.ts";
import { sharedKv } from "./redis-client.ts";

/** Чужой замок старше этого срока считаем брошенным (процесс умер) и забираем. */
export const LOCK_STALE_MS = 10 * 60 * 1000;

export type RunLock = {
  tryAcquire(now: number): boolean | Promise<boolean>;
  release(): void | Promise<void>;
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

type CreateResult = "ok" | "busy" | "fail";

/** Exclusive create so two processes cannot both pass the check-then-write race. */
function tryCreate(file: string, body: LockBody): CreateResult {
  let fd: number | null = null;
  try {
    mkdirSync(dirname(file), { recursive: true });
    fd = openSync(file, "wx");
    writeFileSync(fd, JSON.stringify(body));
    return "ok";
  } catch (error) {
    if (fd !== null) {
      try {
        unlinkSync(file);
      } catch {
        // The exclusive file could not be finished. The next attempt may recreate it.
      }
    }
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "EEXIST") return "busy";
    return "fail";
  } finally {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {
        // The create result already says whether the file is ours.
      }
    }
  }
}

export function createFileLock(file = cacheFile("llm-lock.json")): RunLock {
  const token = `${process.pid}-${Math.random().toString(16).slice(2)}`;
  let memoryHeld = false;
  let ownsFile = false;
  const claim = (now: number): boolean => {
    const created = tryCreate(file, { token, startedAt: now });
    if (created === "busy") return false;
    ownsFile = created === "ok";
    memoryHeld = true;
    return true;
  };
  return {
    tryAcquire(now) {
      if (memoryHeld) return false;
      if (claim(now)) return true;
      const existing = readJson(file, parseLock);
      if (existing && existing.token !== token && now - existing.startedAt < LOCK_STALE_MS) {
        return false;
      }
      try {
        unlinkSync(file);
      } catch {
        // Another process already removed the stale lock, or the disk is read-only.
      }
      return claim(now);
    },
    release() {
      memoryHeld = false;
      if (!ownsFile) return;
      ownsFile = false;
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

export function createRedisLock(kv: Kv, name: string, token = `${process.pid}-${name}`): RunLock {
  const key = `krasno:${name}:lock`;
  let held = false;
  return {
    async tryAcquire() {
      if (held) return false;
      held = await kv.set(key, token, { nx: true, px: LOCK_STALE_MS });
      return held;
    },
    async release() {
      if (!held) return;
      held = false;
      try {
        await kv.compareDel(key, token);
      } catch {
        // Срок ключа всё равно снимет замок.
      }
    },
  };
}

/**
 * Redis lock when REDIS_URL is set (two copies during a deploy share it).
 * Otherwise an exclusive file lock. A disk we cannot lock does not block the run.
 */
export function createDurableLock(name: string, file = cacheFile(`${name}-lock.json`)): RunLock {
  const disk = createFileLock(file);
  let redis: RunLock | null = null;
  let mode: "redis" | "file" = "file";
  return {
    async tryAcquire(now) {
      const kv = await sharedKv();
      if (kv) {
        try {
          redis ??= createRedisLock(kv, name);
          mode = "redis";
          return await redis.tryAcquire(now);
        } catch {
          redis = null;
          mode = "file";
          return disk.tryAcquire(now);
        }
      }
      mode = "file";
      return disk.tryAcquire(now);
    },
    async release() {
      if (mode === "redis" && redis) await redis.release();
      else disk.release();
    },
  };
}

const LOCK_SINGLETON = Symbol.for("krasno.llm.lockStore");

export function lockStore(): RunLock {
  return globalSlot(LOCK_SINGLETON, () => createDurableLock("llm"));
}
