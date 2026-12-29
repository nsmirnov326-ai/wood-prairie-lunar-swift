import sharp from "sharp";

export const EDITORIAL_JPEG_QUALITY = 88;

/**
 * Лёгкая газетная доводка после Cloudflare: резкость, чуть яркости и цвета,
 * мягкий контраст. Без «инстаграм»-перекраса.
 */
export async function editorialFinish(input: Buffer): Promise<Buffer> {
  const meta = await sharp(input, { failOn: "none" }).metadata();
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (width < 1 || height < 1) throw new Error("empty");
  return sharp(input, { failOn: "none" })
    .sharpen({ sigma: 0.9 })
    .modulate({ brightness: 1.02, saturation: 1.05 })
    .linear(1.04, -5)
    .jpeg({ quality: EDITORIAL_JPEG_QUALITY })
    .toBuffer();
}
