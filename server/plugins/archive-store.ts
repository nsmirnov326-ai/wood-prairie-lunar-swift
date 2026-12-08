import { startArchiveStore } from "../../src/lib/archive/startup.ts";

/**
 * На долгом Node-сервере архив поднимается сам: миграции и перенос кэша.
 * Во время пререндера к базе не ходим.
 */
export default function archiveStorePlugin() {
  const prerender = (import.meta as ImportMeta & { prerender?: boolean }).prerender;
  if (prerender) return;
  void startArchiveStore();
}
