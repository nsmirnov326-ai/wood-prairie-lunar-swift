const STOCK =
  /shutterstock|gettyimages|istockphoto|depositphotos|dreamstime|freepik|alamy|watermark|stock-photo|stockphoto/i;

export function likelyWatermark(url: string | null | undefined): boolean {
  if (!url) return false;
  return STOCK.test(url);
}

export function usableImage(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (likelyWatermark(trimmed)) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^\/api\/media\/[A-Za-z0-9_-]+$/.test(trimmed)) return trimmed;
  if (/^data:image\/(?:jpeg|png|webp);base64,/i.test(trimmed) && trimmed.length < 1_600_000) return trimmed;
  return null;
}
