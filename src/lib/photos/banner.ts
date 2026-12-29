import sharp from "sharp";

export type BannerCropResult = {
  buffer: Buffer;
  cropped: boolean;
  cutY: number | null;
};

/**
 * Автоматически обнаруживает и обрезает фирменную нижнюю графическую полосу
 * (как у Krasno Online: сплошная белая подложка с крупной красной плашкой-заголовком
 * и иконкой в нижней части кадра). На обычных фотографиях (включая снег) не срабатывает.
 */
export async function cropBottomBanner(input: Buffer): Promise<BannerCropResult> {
  const { data, info } = await sharp(input).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  if (width < 200 || height < 200 || channels < 3) {
    return { buffer: input, cropped: false, cutY: null };
  }

  const scanStart = Math.floor(height * 0.65);
  const redRatio = new Float32Array(height);
  const whiteRatio = new Float32Array(height);

  for (let y = scanStart; y < height; y += 1) {
    let red = 0;
    let white = 0;
    const rowOffset = y * width * channels;
    for (let x = 0; x < width; x += 1) {
      const idx = rowOffset + x * channels;
      const r = data[idx]!;
      const g = data[idx + 1]!;
      const b = data[idx + 2]!;
      if (r > 170 && g < 80 && b < 80) red += 1;
      else if (r > 230 && g > 230 && b > 230) white += 1;
    }
    redRatio[y] = red / width;
    whiteRatio[y] = white / width;
  }

  const isBannerRow = (y: number): boolean => redRatio[y]! >= 0.25 || whiteRatio[y]! >= 0.85;

  // Поднимаемся снизу вверх, пропуская до 3% возможной тонкой нижней рамки/отступа.
  const bottomSkip = Math.max(4, Math.floor(height * 0.03));
  let y = height - 1;
  while (y > scanStart && height - 1 - y <= bottomSkip && !isBannerRow(y)) y -= 1;

  let bannerBottom = y;
  let bannerRows = 0;
  let redSum = 0;
  let nonBannerStreak = 0;
  let bannerTop = y;

  for (; y >= scanStart; y -= 1) {
    if (isBannerRow(y)) {
      bannerTop = y;
      bannerRows += 1;
      redSum += redRatio[y]!;
      nonBannerStreak = 0;
    } else {
      nonBannerStreak += 1;
      if (nonBannerStreak >= 5) break;
    }
  }

  const bandHeight = bannerBottom - bannerTop + 1;
  const minBand = Math.floor(height * 0.12);
  const maxBand = Math.floor(height * 0.32);
  if (bandHeight < minBand || bandHeight > maxBand || bannerRows / bandHeight < 0.85) {
    return { buffer: input, cropped: false, cutY: null };
  }

  const avgRed = redSum / Math.max(1, bannerRows);
  if (avgRed < 0.28) {
    return { buffer: input, cropped: false, cutY: null };
  }

  // Проверяем, что прямо над полосой идёт обычное фото (не сплошной красный/белый).
  const aboveStart = Math.max(scanStart, bannerTop - 10);
  const aboveEnd = Math.max(scanStart, bannerTop - 2);
  if (aboveEnd > aboveStart) {
    let aboveRed = 0;
    for (let ay = aboveStart; ay < aboveEnd; ay += 1) aboveRed += redRatio[ay]!;
    if (aboveRed / (aboveEnd - aboveStart) >= 0.2) {
      return { buffer: input, cropped: false, cutY: null };
    }
  }

  const cutY = Math.max(Math.floor(height * 0.65), bannerTop - 2);
  const buffer = await sharp(input)
    .extract({ left: 0, top: 0, width, height: cutY })
    .jpeg({ quality: 88 })
    .toBuffer();

  return { buffer, cropped: true, cutY };
}
