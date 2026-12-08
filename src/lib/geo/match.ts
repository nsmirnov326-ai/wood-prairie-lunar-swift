/**
 * Порт tools/geocoder/match.py. Справочник — tools/geocoder/geocoder.json,
 * его читают и Python, и этот модуль.
 */
import dictionaryJson from "../../../tools/geocoder/geocoder.json" with { type: "json" };

export type GeoMatch = {
  entity: string;
  category: string;
  weight: number;
  phrase: string;
};

export type GeoResult = {
  is_krasnoarmeysk: boolean;
  score: number;
  confidence: "high" | "medium" | "maybe" | "low";
  parts: {
    town_name: number;
    strong: number;
    weak: number;
    neighbor_settlement: boolean;
    penalty: number;
  };
  matches: GeoMatch[];
};

type DictItem = {
  name: string;
  variants?: string[];
  bare_variants?: string[];
  bare_weight?: number;
  bare_weights?: Record<string, number>;
  weight: number;
};

type Dictionary = {
  town_names: DictItem[];
  streets: DictItem[];
  districts: DictItem[];
  objects: DictItem[];
  people: DictItem[];
  transport_routes: DictItem[];
  transport_stops: DictItem[];
  synonyms: DictItem[];
  identifiers: DictItem[];
  exclusions: {
    markers: DictItem[];
    neighbor_settlements: { names: string[] };
  };
};

const dictionary = dictionaryJson as Dictionary;

const POS_CATS = [
  "town_names",
  "streets",
  "districts",
  "objects",
  "people",
  "transport_routes",
  "transport_stops",
  "synonyms",
  "identifiers",
] as const;

/** Тот же порядок, что sorted(..., key=len, reverse=True) в match.py. */
const ENDINGS = [
  "ыми",
  "ими",
  "ого",
  "его",
  "ому",
  "ему",
  "ами",
  "ями",
  "ов",
  "ев",
  "ей",
  "ом",
  "ем",
  "ах",
  "ях",
  "ую",
  "юю",
  "ая",
  "яя",
  "ое",
  "ее",
  "ые",
  "ие",
  "ый",
  "ий",
  "ой",
  "ым",
  "им",
  "ых",
  "их",
  "ам",
  "ям",
  "ою",
  "ею",
  "а",
  "я",
  "о",
  "е",
  "у",
  "ю",
  "и",
  "ы",
  "ь",
  "й",
];

const TOWN_NOUN = new Set(["красноармейск", "красноармейска", "красноармейске", "красноармейску"]);

/**
 * Формы местоимения «свой». Иначе лёгкий стеммер схлопывает «свою/своим/своей»
 * в токен «сво», и мягкий маркер ДНР (−2) срабатывает на обычном тексте.
 * Само слово «сво» (аббревиатура) сюда не входит.
 */
const POSSESSIVE_SVOY = new Set([
  "свой",
  "своя",
  "свое",
  "свою",
  "своей",
  "своею",
  "своим",
  "своего",
  "своему",
  "своем",
  "свои",
  "своих",
  "своими",
]);

const WORD = String.raw`[\p{L}\p{N}_]`;
const PRE = String.raw`(?<!${WORD})`;
const POST = String.raw`(?!${WORD})`;

function sub(text: string, pattern: string, replacement: string): string {
  return text.replace(new RegExp(pattern, "gu"), replacement);
}

/** Идентична normalize() в match.py, границы слов — юникодные. */
export function normalize(text: string): string {
  let t = text.toLowerCase().replaceAll("ё", "е");
  t = sub(t, `${PRE}пр[-\\s.]*(?:т|кт)${POST}\\.?`, " проспект ");
  t = sub(t, `${PRE}просп${POST}\\.?`, " проспект ");
  t = sub(t, `${PRE}пр-д${POST}\\.?`, " проезд ");
  t = sub(t, `${PRE}пр\\.`, " проспект ");
  t = sub(t, `${PRE}ул${POST}\\.?`, " улица ");
  t = sub(t, `${PRE}пер${POST}\\.?`, " переулок ");
  t = sub(t, `${PRE}туп${POST}\\.?`, " тупик ");
  t = sub(t, `${PRE}ш\\.`, " шоссе ");
  t = sub(t, `${PRE}пл${POST}\\.?`, " площадь ");
  t = sub(t, `${PRE}(?:б-р|бул)${POST}\\.?`, " бульвар ");
  t = sub(t, `${PRE}наб${POST}\\.?`, " набережная ");
  t = sub(t, `${PRE}(?:мкр-н|мкр|микр)${POST}\\.?`, " микрорайон ");
  t = sub(t, `(\\d+)\\s*-?\\s*(?:ая|ый|ой|ое|ий|ья|я|й|е|го|му|м)${POST}`, "$1");
  t = t.replaceAll("№", " ");
  t = sub(t, String.raw`[^\p{L}\p{N}_\s]`, " ");
  return t.replace(/\s+/gu, " ").trim();
}

export function stem(token: string): string {
  if (/^\d+$/u.test(token)) return token;
  if (POSSESSIVE_SVOY.has(token)) return token;
  if (token.startsWith("красноармейск")) return TOWN_NOUN.has(token) ? "красноармейск" : "красноармейск~adj";
  for (const ending of ENDINGS) {
    if (token.endsWith(ending) && token.length - ending.length >= 3) return token.slice(0, -ending.length);
  }
  return token;
}

export function stems(text: string): string[] {
  const normalized = normalize(text);
  if (!normalized) return [];
  return normalized.split(" ").map(stem);
}

function phraseKey(parts: string[]): string {
  return parts.join("\u0000");
}

type IndexedHit = { entity: string; category: string; weight: number };

class Geocoder {
  private readonly phrases = new Map<string, IndexedHit[]>();
  private readonly neighbors = new Set<string>();
  private maxLen = 1;

  constructor(dict: Dictionary = dictionary) {
    for (const category of POS_CATS) {
      for (const item of dict[category]) {
        if (item.weight <= 0) continue;
        const bareWeights = item.bare_weights ?? {};
        for (const form of [item.name, ...(item.variants ?? [])]) {
          const weight = Object.prototype.hasOwnProperty.call(bareWeights, form) ? bareWeights[form]! : item.weight;
          this.add(form, item.name, category, weight);
        }
        for (const form of item.bare_variants ?? []) {
          this.add(form, item.name, category, item.bare_weight ?? 1);
        }
      }
    }
    for (const item of dict.exclusions.markers) {
      for (const form of [item.name, ...(item.variants ?? [])]) {
        this.add(form, item.name, "exclusions", item.weight);
      }
    }
    for (const name of dict.exclusions.neighbor_settlements.names) {
      const key = stems(name);
      if (!key.length) continue;
      this.neighbors.add(phraseKey(key));
      this.maxLen = Math.max(this.maxLen, key.length);
    }
  }

  private add(phrase: string, entity: string, category: string, weight: number): void {
    const key = stems(phrase);
    if (!key.length) return;
    this.maxLen = Math.max(this.maxLen, key.length);
    const id = phraseKey(key);
    const list = this.phrases.get(id);
    const hit = { entity, category, weight };
    if (list) list.push(hit);
    else this.phrases.set(id, [hit]);
  }

  find(text: string): { hits: GeoMatch[]; neighbor: boolean } {
    const tokens = stems(text);
    const hits: GeoMatch[] = [];
    let neighbor = false;
    let i = 0;
    while (i < tokens.length) {
      let matched = false;
      const longest = Math.min(this.maxLen, tokens.length - i);
      for (let n = longest; n > 0; n--) {
        const slice = tokens.slice(i, i + n);
        const key = phraseKey(slice);
        const found = this.phrases.get(key);
        if (found) {
          const phrase = slice.join(" ");
          for (const hit of found) hits.push({ ...hit, phrase });
          i += n;
          matched = true;
          break;
        }
        if (this.neighbors.has(key)) {
          neighbor = true;
          i += n;
          matched = true;
          break;
        }
      }
      if (!matched) i += 1;
    }
    return { hits, neighbor };
  }

  classify(text: string, threshold = 3, assumeLocalSource = false): GeoResult {
    const { hits, neighbor } = this.find(text);
    const byPhrase = new Map<string, GeoMatch>();
    for (const hit of hits) {
      const key = `${hit.phrase}\u0000${hit.weight < 0}`;
      const prev = byPhrase.get(key);
      if (!prev || Math.abs(hit.weight) > Math.abs(prev.weight)) byPhrase.set(key, hit);
    }
    const byEntity = new Map<string, GeoMatch>();
    for (const hit of byPhrase.values()) {
      const key = `${hit.category}\u0000${hit.entity}`;
      const prev = byEntity.get(key);
      if (!prev || Math.abs(hit.weight) > Math.abs(prev.weight)) byEntity.set(key, hit);
    }
    const chosen = [...byEntity.values()];
    let town = chosen.filter((hit) => hit.category === "town_names").reduce((sum, hit) => sum + hit.weight, 0);
    if (assumeLocalSource && town === 2) town = 3;
    const strong = chosen
      .filter((hit) => hit.category !== "town_names" && hit.category !== "exclusions" && hit.weight >= 2)
      .reduce((sum, hit) => sum + hit.weight, 0);
    const weakCount = chosen.filter(
      (hit) => hit.category !== "town_names" && hit.category !== "exclusions" && hit.weight === 1,
    ).length;
    const anchor = town + strong;
    let weak = weakCount >= 2 || anchor >= 2 ? weakCount : 0;
    if (neighbor && anchor < 2) weak = 0;
    const penalty = Math.min(
      10,
      chosen.filter((hit) => hit.category === "exclusions").reduce((sum, hit) => sum + -hit.weight, 0),
    );
    const score = anchor + weak - penalty;
    const isKrasnoarmeysk = score >= threshold;
    const confidence = score >= 6 ? "high" : score >= threshold ? "medium" : score === threshold - 1 ? "maybe" : "low";
    return {
      is_krasnoarmeysk: isKrasnoarmeysk,
      score,
      confidence,
      parts: {
        town_name: town,
        strong,
        weak,
        neighbor_settlement: neighbor,
        penalty,
      },
      matches: chosen,
    };
  }
}

let shared: Geocoder | null = null;

export function classify(
  text: string,
  options: { threshold?: number; assume_local_source?: boolean } = {},
): GeoResult {
  if (!shared) shared = new Geocoder();
  return shared.classify(text, options.threshold ?? 3, options.assume_local_source ?? false);
}

/**
 * city — источник только про наш Красноармейск: текст проходит, пока это не чужой город.
 * district — Пушкинский округ или его лента: голого «Красноармейск» достаточно.
 * region / federal — прежний порог 3, голое название (2) не проходит.
 */
export type SourceScope = "city" | "district" | "region" | "federal";

const ADJECTIVE_STREET = new Set(["красноармейская улица", "красноармейский район"]);

/** ДНР/Покровск/Пушилин, другая область, чужая «красноармейская» улица, чужой населённый пункт. */
export function clearlyAnotherPlace(result: GeoResult): boolean {
  if (result.matches.some((match) => match.category === "exclusions" && match.weight <= -3)) return true;
  if (result.parts.penalty >= 2 && result.parts.town_name < 5 && result.parts.strong < 3) return true;
  if (
    result.parts.town_name < 2 &&
    result.matches.some((match) => match.category === "exclusions" && ADJECTIVE_STREET.has(match.entity))
  ) {
    return true;
  }
  return result.parts.neighbor_settlement && result.parts.town_name < 2 && result.parts.strong < 2;
}

export function acceptForScope(text: string, scope: SourceScope): boolean {
  const strict = classify(text);
  if (clearlyAnotherPlace(strict)) return false;
  if (scope === "city") return true;
  if (scope === "district") return classify(text, { assume_local_source: true }).is_krasnoarmeysk;
  return strict.is_krasnoarmeysk;
}

/** Голое название города, без штрафа и без других якорей: на районной ленте его надо дочитать. */
export function bareTownMention(text: string): boolean {
  const geo = classify(text);
  return geo.parts.town_name >= 2 && geo.parts.penalty === 0 && !geo.is_krasnoarmeysk && !clearlyAnotherPlace(geo);
}
