const RU_LATIN: Record<string, string> = {
  а: "a",
  б: "b",
  в: "v",
  г: "g",
  д: "d",
  е: "e",
  ё: "e",
  ж: "zh",
  з: "z",
  и: "i",
  й: "y",
  к: "k",
  л: "l",
  м: "m",
  н: "n",
  о: "o",
  п: "p",
  р: "r",
  с: "s",
  т: "t",
  у: "u",
  ф: "f",
  х: "kh",
  ц: "ts",
  ч: "ch",
  ш: "sh",
  щ: "shch",
  ъ: "",
  ы: "y",
  ь: "",
  э: "e",
  ю: "yu",
  я: "ya",
};

const MD5_S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

const MD5_K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0);

/** Чистый MD5 по UTF-8 (совпадает с PostgreSQL md5(text)), возвращает первые 8 hex-символов. */
export function md5Hex8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = (((bytes.length + 8) >> 6) + 1) << 6;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, bitLen >>> 0, true);
  view.setUint32(paddedLen - 4, Math.floor(bitLen / 0x100000000) >>> 0, true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  for (let offset = 0; offset < paddedLen; offset += 64) {
    const M = new Uint32Array(16);
    for (let j = 0; j < 16; j++) M[j] = view.getUint32(offset + j * 4, true);

    let A = a0;
    let B = b0;
    let C = c0;
    let D = d0;

    for (let i = 0; i < 64; i++) {
      let F = 0;
      let g = 0;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) % 16;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) % 16;
      }
      const sum = (F + A + MD5_K[i]! + M[g]!) >>> 0;
      const s = MD5_S[i]!;
      const rot = ((sum << s) | (sum >>> (32 - s))) >>> 0;
      A = D;
      D = C;
      C = B;
      B = (B + rot) >>> 0;
    }

    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  const out = new Uint8Array(4);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, a0, true);
  return Array.from(out, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function transliterateRu(input: string): string {
  let out = "";
  for (const ch of input.toLowerCase()) {
    if (ch in RU_LATIN) out += RU_LATIN[ch];
    else out += ch;
  }
  return out;
}

export function slugifyTitle(title?: string | null): string {
  if (!title) return "novost";
  const latin = transliterateRu(title)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!latin) return "novost";
  const words = latin.split("-").filter(Boolean);
  const picked: string[] = [];
  let len = 0;
  for (const word of words) {
    if (picked.length >= 6) break;
    const nextLen = len + (picked.length ? 1 : 0) + word.length;
    if (picked.length > 0 && nextLen > 56) break;
    picked.push(word);
    len = nextLen;
  }
  return picked.join("-") || "novost";
}

export function archiveSlug(id: string, title?: string | null): string {
  return `${slugifyTitle(title)}-${md5Hex8(id)}`;
}

export function extractSlugHash(param: string): string | null {
  if (!param || param.includes("/") || param.includes(":")) return null;
  const match = /(?:^|-)([0-9a-f]{8})$/.exec(param.toLowerCase());
  return match ? match[1]! : null;
}
