import { createServerFn } from "@tanstack/react-start";
import type { ArchiveCard } from "./map.ts";

export const loadArchiveFlag = createServerFn({ method: "GET" }).handler(async () => {
  const { archiveConfigured } = await import("./store.ts");
  return archiveConfigured();
});

export const loadArchivePage = createServerFn({ method: "GET" })
  .validator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { listArchive } = await import("./store.ts");
    const page = await listArchive(data);
    try {
      const { paintCards } = await import("../admin/store.ts");
      page.items = await paintCards(page.items);
    } catch {
      // Правка не обязательна для списка.
    }
    return page;
  });

export const loadSearchPage = createServerFn({ method: "GET" })
  .validator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { searchArchive } = await import("./store.ts");
    const page = await searchArchive(data);
    try {
      const { paintCards } = await import("../admin/store.ts");
      page.items = await paintCards(page.items);
    } catch {
      // Правка не обязательна для поиска.
    }
    return page;
  });

export const loadArchiveItem = createServerFn({ method: "GET" })
  .validator((input: unknown) => {
    const body = input && typeof input === "object" ? (input as { id?: unknown }) : {};
    return { id: typeof body.id === "string" ? body.id : "" };
  })
  .handler(async ({ data }) => {
    const { archiveItemHidden, readArchiveItem } = await import("./store.ts");
    const { articleFromCache, expandArchiveCard } = await import("./live.ts");
    const { paintCards } = await import("../admin/store.ts");
    const paint = async (item: ArchiveCard | null) => {
      if (!item) return item;
      try {
        return (await paintCards([item]))[0] ?? item;
      } catch {
        return item;
      }
    };
    const found = await readArchiveItem(data.id);
    const publish = (item: ArchiveCard | null) => {
      if (!item) return null;
      if (item.rewritten || item.sourceTitle === "Красноармейск Сегодня") return item;
      return null;
    };
    if (found.item) {
      try {
        return { ...found, item: publish(await paint(await expandArchiveCard(found.item))) };
      } catch {
        return { ...found, item: publish(await paint(found.item)) };
      }
    }
    if (found.enabled && (await archiveItemHidden(data.id))) {
      return { ...found, item: null };
    }
    try {
      const live = await articleFromCache(data.id);
      if (live) return { enabled: true, unavailable: false, item: await paint(live) };
    } catch {
      // Кэш ленты необязателен: ниже остаётся ответ архива.
    }
    return found;
  });
