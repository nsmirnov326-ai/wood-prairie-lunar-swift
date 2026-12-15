import sharp from "sharp";

export type SquarePad = {
  jpeg: Buffer;
  width: number;
  height: number;
  sentSide: number;
  left: number;
  top: number;
  boxWidth: number;
  boxHeight: number;
};

const MAX_INPUT = 511;

/** Квадрат с размытым фоном. Сторона не больше 511: так просит модель. */
export async function padToSquare(input: Buffer): Promise<SquarePad> {
  const meta = await sharp(input).metadata();
  const width = meta.width ?? 1;
  const height = meta.height ?? 1;
  const side = Math.max(width, height);
  const left = Math.floor((side - width) / 2);
  const top = Math.floor((side - height) / 2);
  const background = await sharp(input).resize(side, side, { fit: "cover" }).blur(24).jpeg().toBuffer();
  const square = await sharp(background)
    .composite([{ input, left, top }])
    .jpeg()
    .toBuffer();
  const sentSide = Math.min(side, MAX_INPUT);
  const jpeg = sentSide === side ? square : await sharp(square).resize(sentSide, sentSide).jpeg().toBuffer();
  const scale = sentSide / side;
  return {
    jpeg,
    width,
    height,
    sentSide,
    left: Math.round(left * scale),
    top: Math.round(top * scale),
    boxWidth: Math.max(1, Math.round(width * scale)),
    boxHeight: Math.max(1, Math.round(height * scale)),
  };
}

/** Вырезает исходную область из ответа 1024×1024 и возвращает старый размер. */
export async function cropSquare(result: Buffer, pad: SquarePad): Promise<Buffer> {
  const meta = await sharp(result).metadata();
  const out = meta.width ?? 1024;
  const scale = out / pad.sentSide;
  let left = Math.round(pad.left * scale);
  let top = Math.round(pad.top * scale);
  let width = Math.max(1, Math.round(pad.boxWidth * scale));
  let height = Math.max(1, Math.round(pad.boxHeight * scale));
  if (left + width > out) width = out - left;
  if (top + height > out) height = out - top;
  if (left < 0) left = 0;
  if (top < 0) top = 0;
  return sharp(result).extract({ left, top, width, height }).resize(pad.width, pad.height).jpeg({ quality: 85 }).toBuffer();
}
