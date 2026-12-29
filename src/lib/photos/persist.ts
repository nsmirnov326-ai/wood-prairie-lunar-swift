export type PhotoSql = {
  query: <T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    params?: unknown[],
  ) => Promise<{ rows: T[] }>;
};

export const CLEAN_NOTE_CROPPED = "Обрезана нижняя плашка + очистка и улучшение Cloudflare";
export const CLEAN_NOTE_DIRECT = "Очистка и улучшение качества Cloudflare";

export function photoCleanNote(cropped: boolean): string {
  return cropped ? CLEAN_NOTE_CROPPED : CLEAN_NOTE_DIRECT;
}

/** Сохраняет исходный кадр до любой обработки, чтобы «До» и «После» не совпали. */
export async function rememberPhotoOriginal(sql: PhotoSql, id: string): Promise<void> {
  await sql.query(
    `UPDATE archive_items
     SET image_original = COALESCE(NULLIF(image_original, ''), image_url)
     WHERE id = $1
       AND image_url IS NOT NULL
       AND COALESCE(image_original, '') = ''`,
    [id],
  );
}

export async function saveCleanedPhoto(
  sql: PhotoSql,
  input: { id: string; data: string; note: string; at: Date | string | number },
): Promise<void> {
  const at = input.at instanceof Date ? input.at.toISOString() : new Date(input.at).toISOString();
  await sql.query(
    `UPDATE archive_items
     SET image_original = COALESCE(NULLIF(image_original, ''), image_url),
         image_clean = $2,
         image_clean_state = 'ok',
         image_clean_attempts = image_clean_attempts + 1,
         image_clean_error = NULL,
         image_cleaned_at = $3::timestamptz,
         image_clean_note = $4
     WHERE id = $1`,
    [input.id, input.data, at, input.note],
  );
}

export function formatMoscowCleanedAt(value: string | Date | null | undefined): string {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("ru-RU", {
    timeZone: "Europe/Moscow",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  const month = pick("month").replace(/\./g, "");
  return `${pick("day")} ${month}, ${pick("hour")}:${pick("minute")}`;
}

export function photoThumbUrl(id: string, side: "original" | "clean"): string {
  return `/api/admin/photos/image?id=${encodeURIComponent(id)}&side=${side}`;
}
