import { peekCachedDigest } from "../city-feed.server.ts";
import { readEnv } from "../env.server.ts";
import { archiveConfigured, sharedStore } from "./store.ts";

const STARTED = Symbol.for("krasno.archive.started");

/**
 * Миграции и первый импорт кэша. Две копии при деплое без простоя
 * ждут друг друга на advisory lock внутри migrate().
 */
export async function startArchiveStore(): Promise<void> {
  const host = globalThis as unknown as Record<symbol, boolean | undefined>;
  if (host[STARTED]) return;
  if (readEnv("npm_lifecycle_event") === "build") return;
  if (!archiveConfigured()) return;
  host[STARTED] = true;
  try {
    const store = sharedStore();
    if (!store) return;
    const migrated = await store.migrate();
    const imported = await store.importIfEmpty(peekCachedDigest());
    console.info(
      migrated.applied.length
        ? `[archive] применены миграции: ${migrated.applied.join(", ")}`
        : "[archive] миграции уже применены",
    );
    console.info(`[archive] из кэша перенесено: ${imported}`);
  } catch (error) {
    host[STARTED] = false;
    const message = error instanceof Error ? error.message : "error";
    console.error(`[archive] старт: ${message}`);
  }
}
