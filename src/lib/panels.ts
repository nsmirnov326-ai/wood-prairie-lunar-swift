export type PanelKind = "water" | "power" | "road";

export type PanelHit = { id: string; at: string; title: string; text: string; url: string };

const DAY = 24 * 60 * 60 * 1000;

const INCLUDE: Record<PanelKind, RegExp> = {
  water: /водоснаб|хвс|гвс|котельн|водоканал|качеств\p{L}*\s+вод|мутн\p{L}*\s+вод|нет воды|отключ\p{L}*.{0,24}вод|авария.{0,24}вод|вода.{0,16}отключ/iu,
  power: /электро|обесточ|лэп|подстанц|напряжен|отключ\p{L}*.{0,20}свет|свет.{0,16}отключ|авари\p{L}*.{0,20}сет/iu,
  road: /дтп|пробк|перекрыт|дорожн\p{L}*\s+работ|ремонт\s+дорог|ограничен\p{L}*\s+движен/iu,
};

const ROAD_OUT = /голол[её]д|тротуар|остановоч|подъезд|праздник|сказк|ёлк|елк|дед\s+мороз/iu;

export function panelMatch(kind: PanelKind, text: string): boolean {
  if (kind === "road" && ROAD_OUT.test(text)) return false;
  return INCLUDE[kind].test(text);
}

export function panelFacts(text: string): string {
  const place = text.match(
    /(?:ул\.|улиц[аеуы]|проспект|пр-т|переулок|шоссе|дом[ае]?\s+\d+)\s*[^,.\n]{0,36}/i,
  )?.[0];
  const time = text.match(/\b\d{1,2}:\d{2}\b/)?.[0];
  const bits = [place?.replace(/\s+/g, " ").trim(), time].filter(Boolean);
  if (bits.length) return bits.join(", ");
  const line = text.split("\n").map((part) => part.trim()).find(Boolean) ?? "Сообщение";
  return line.slice(0, 90);
}

export function activePanels(items: readonly PanelHit[], now: number): Record<PanelKind, PanelHit[]> {
  const fresh = items.filter((item) => {
    const at = Date.parse(item.at);
    return !Number.isNaN(at) && now - at >= 0 && now - at <= DAY;
  });
  return {
    water: fresh.filter((item) => panelMatch("water", `${item.title}\n${item.text}`)),
    power: fresh.filter((item) => panelMatch("power", `${item.title}\n${item.text}`)),
    road: fresh.filter((item) => panelMatch("road", `${item.title}\n${item.text}`)),
  };
}
