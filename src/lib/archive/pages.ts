import { createServerFn } from "@tanstack/react-start";

export const loadArchiveFlag = createServerFn({ method: "GET" }).handler(async () => {
  const { archiveConfigured } = await import("./store.ts");
  return archiveConfigured();
});

export const loadArchivePage = createServerFn({ method: "GET" })
  .validator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { listArchive } = await import("./store.ts");
    return listArchive(data);
  });

export const loadSearchPage = createServerFn({ method: "GET" })
  .validator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { searchArchive } = await import("./store.ts");
    return searchArchive(data);
  });

export const loadArchiveItem = createServerFn({ method: "GET" })
  .validator((input: unknown) => {
    const body = input && typeof input === "object" ? (input as { id?: unknown }) : {};
    return { id: typeof body.id === "string" ? body.id : "" };
  })
  .handler(async ({ data }) => {
    const { readArchiveItem } = await import("./store.ts");
    const { articleFromCache, expandArchiveCard } = await import("./live.ts");
    const found = await readArchiveItem(data.id);
    if (found.item) {
      try {
        return { ...found, item: await expandArchiveCard(found.item) };
      } catch {
        return found;
      }
    }
    try {
      const live = await articleFromCache(data.id);
      if (live) return { enabled: true, unavailable: false, item: live };
    } catch {
      // Кэш ленты необязателен: ниже остаётся ответ архива.
    }
    return found;
  });
