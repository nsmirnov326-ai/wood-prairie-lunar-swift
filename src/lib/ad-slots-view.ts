export type AdPlace = "header" | "feed" | "side";
export type AdStatus = "active" | "paused" | "scheduled" | "expired";

export const AD_SLOTS: { id: AdPlace; label: string; ratio: string; hint: string }[] = [
  {
    id: "header",
    label: "Шапка сайта",
    ratio: "3:2",
    hint: "Стандарт 3:2 (1200×800 px) — карточка с фото и заголовком; без заголовка подойдёт 16:9 (1280×720 px)",
  },
  {
    id: "feed",
    label: "В ленте новостей",
    ratio: "3:2",
    hint: "Стандарт 3:2 (1200×800 px) или 16:9 (1280×720 px) — полноценная карточка в ленте",
  },
  {
    id: "side",
    label: "Боковая колонка",
    ratio: "1:1",
    hint: "Квадрат 1:1 (1080×1080 px) или вертикаль 2:3 (1000×1500 px) — без обрезки",
  },
];

export const AD_STATUS_LABEL: Record<AdStatus, string> = {
  active: "Активна",
  paused: "Пауза",
  scheduled: "Запланирована",
  expired: "Завершена",
};

export function isAdPlace(value: unknown): value is AdPlace {
  return value === "header" || value === "feed" || value === "side";
}

export function slotLabel(slot: AdPlace): string {
  return AD_SLOTS.find((item) => item.id === slot)?.label ?? slot;
}

export function moscowToday(now = Date.now()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Moscow" }).format(new Date(now));
}

export function adStatus(
  row: { active: boolean; startsOn: string | null; endsOn: string | null },
  today = moscowToday(),
): AdStatus {
  if (!row.active) return "paused";
  if (row.startsOn && today < row.startsOn) return "scheduled";
  if (row.endsOn && today > row.endsOn) return "expired";
  return "active";
}

export function publicSlotView<T extends { imageUrl?: string }>(creative: T | null | undefined): T | null {
  if (!creative?.imageUrl) return null;
  return creative;
}
