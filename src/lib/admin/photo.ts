const MAX_BYTES = 2_500_000;

const JPEG = [0xff, 0xd8, 0xff];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export type PhotoKind = "image/jpeg" | "image/png" | "image/webp";

export type PhotoCheck =
  | { ok: true; mime: PhotoKind; bytes: Uint8Array }
  | { ok: false; error: string };

function startsWith(bytes: Uint8Array, sig: number[]): boolean {
  if (bytes.length < sig.length) return false;
  return sig.every((value, index) => bytes[index] === value);
}

function webp(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  const riff = bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46;
  const mark = bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
  return riff && mark;
}

export function sniffPhoto(bytes: Uint8Array): PhotoKind | null {
  if (startsWith(bytes, JPEG)) return "image/jpeg";
  if (startsWith(bytes, PNG)) return "image/png";
  if (webp(bytes)) return "image/webp";
  return null;
}

/** Проверка файла до записи в базу. Ссылки и чужие форматы не принимаем. */
export function checkPhotoFile(input: {
  name?: string;
  type?: string;
  bytes: Uint8Array;
}): PhotoCheck {
  if (!input.bytes.length) return { ok: false, error: "Файл пустой." };
  if (input.bytes.length > MAX_BYTES) return { ok: false, error: "Файл больше 2,5 МБ." };
  const mime = sniffPhoto(input.bytes);
  if (!mime) return { ok: false, error: "Нужен файл jpg, png или webp." };
  const declared = (input.type ?? "").toLowerCase();
  if (declared && declared !== "application/octet-stream" && declared !== mime) {
    return { ok: false, error: "Тип файла не совпадает с содержимым." };
  }
  return { ok: true, mime, bytes: input.bytes };
}

export function mediaPath(id: string): string {
  return `/api/media/${id}`;
}

export function mediaIdOf(url: string | null | undefined): string | null {
  const match = /^\/api\/media\/([A-Za-z0-9_-]+)$/.exec((url ?? "").trim());
  return match?.[1] ?? null;
}

export const PHOTO_MAX_BYTES = MAX_BYTES;
