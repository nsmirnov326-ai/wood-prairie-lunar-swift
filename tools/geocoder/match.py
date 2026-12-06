#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Эталонный матчер геокодера Красноармейска (Моск. обл.).
Пост → нормализация → поиск по справочнику (токен-уровень, по границам слов) → скоринг → is_krasnoarmeysk.
Зависимости: только стандартная библиотека. Опционально: pymorphy3 (лемматизация, -> USE_PYMORPHY=1).
Использование:  python3 match.py "текст"   |   echo "текст" | python3 match.py -   |   python3 match.py --tests"""
import json, os, re, sys, collections

HERE = os.path.dirname(os.path.abspath(__file__))

# ---------- 1. нормализация (ИДЕНТИЧНА build.py) ----------
def normalize(t):
    t = t.lower().replace('ё', 'е')
    t = re.sub(r'\bпр[-\s.]*(?:т|кт)\b\.?', ' проспект ', t)
    t = re.sub(r'\bпросп\b\.?', ' проспект ', t)
    t = re.sub(r'\bпр-д\b\.?', ' проезд ', t)
    t = re.sub(r'\bпр\.', ' проспект ', t)          # «пр.» трактуем как проспект (проезды в справочнике имеют такой же вариант)
    t = re.sub(r'\bул\b\.?', ' улица ', t)
    t = re.sub(r'\bпер\b\.?', ' переулок ', t)
    t = re.sub(r'\bтуп\b\.?', ' тупик ', t)
    t = re.sub(r'\bш\.', ' шоссе ', t)
    t = re.sub(r'\bпл\b\.?', ' площадь ', t)
    t = re.sub(r'\b(?:б-р|бул)\b\.?', ' бульвар ', t)
    t = re.sub(r'\bнаб\b\.?', ' набережная ', t)
    t = re.sub(r'\b(?:мкр-н|мкр|микр)\b\.?', ' микрорайон ', t)
    t = re.sub(r'(\d+)\s*-?\s*(?:ая|ый|ой|ое|ий|ья|я|й|е|го|му|м)\b', r'\1', t)   # 317-й → 317
    t = t.replace('№', ' ')
    t = re.sub(r'[^\w\s]', ' ', t)
    return re.sub(r'\s+', ' ', t).strip()

# ---------- 2. «лёгкая» лемматизация ----------
_END = sorted(['ыми','ими','ого','его','ому','ему','ами','ями','ов','ев','ей','ом','ем','ах','ях','ую','юю','ая','яя','ое','ее',
               'ые','ие','ый','ий','ой','ым','им','ых','их','ам','ям','ою','ею','а','я','о','е','у','ю','и','ы','ь','й'], key=len, reverse=True)
_NOUN = {'красноармейск','красноармейска','красноармейске','красноармейску'}
_pm = None
if os.environ.get('USE_PYMORPHY'):
    try:
        import pymorphy3; _pm = pymorphy3.MorphAnalyzer()
    except Exception:
        _pm = None

# «свой/свою/своим/…» нельзя схлопывать в «сво»: иначе мягкий маркер ДНР (−2)
# срабатывает на местоимении, а не на аббревиатуре спецоперации.
_SVOY = {
    'свой', 'своя', 'свое', 'свою', 'своей', 'своею', 'своим', 'своего', 'своему',
    'своем', 'свои', 'своих', 'своими',
}

def stem(tok):
    if tok.isdigit(): return tok
    if tok in _SVOY: return tok
    if tok.startswith('красноармейск'):
        # «Красноармейск/-а/-е/-у» (город) ≠ «красноармейский/-ая/-ое/-ом...» (прилагательное)
        return 'красноармейск' if tok in _NOUN else 'красноармейск~adj'
    if _pm:
        return _pm.parse(tok)[0].normal_form
    for e in _END:
        if tok.endswith(e) and len(tok) - len(e) >= 3:
            return tok[:-len(e)]
    return tok

def stems(text):
    return tuple(stem(t) for t in normalize(text).split())

# ---------- 3. загрузка справочника ----------
POS_CATS = ['town_names','streets','districts','objects','people','transport_routes','transport_stops','synonyms','identifiers']

class Geocoder:
    def __init__(self, path=None):
        g = json.load(open(path or os.path.join(HERE, 'geocoder.json'), encoding='utf-8'))
        self.meta = g['metadata']
        self.phr = collections.defaultdict(list)     # tuple(stems) -> [(entity, category, weight, negative)]
        self.maxlen = 1
        for cat in POS_CATS:
            for it in g[cat]:
                w = it['weight']
                if w <= 0: continue
                bw = it.get('bare_weights', {})
                forms = [it['name']] + it['variants']
                for f in forms:
                    ww = bw.get(f, w)
                    self._add(f, it['name'], cat, ww, False)
                for f in it.get('bare_variants', []):     # «голые» названия (без слова «улица») — только если разрешено в справочнике
                    self._add(f, it['name'], cat, it.get('bare_weight', 1), False)
        for it in g['exclusions']['markers']:
            for f in [it['name']] + it['variants']:
                self._add(f, it['name'], 'exclusions', it['weight'], True)
        self.neighbors = {stems(n) for n in g['exclusions']['neighbor_settlements']['names']}
        self.maxlen = max(self.maxlen, *(len(n) for n in self.neighbors))

    def _add(self, phrase, ent, cat, w, neg):
        k = stems(phrase)
        if not k: return
        self.maxlen = max(self.maxlen, len(k))
        self.phr[k].append((ent, cat, w, neg))

    # ---------- 4. поиск (самое длинное совпадение, по границам токенов; эквивалент Aho–Corasick на уровне слов) ----------
    def find(self, text):
        toks = [stem(t) for t in normalize(text).split()]
        i, hits, nb = 0, [], False
        while i < len(toks):
            matched = False
            for n in range(min(self.maxlen, len(toks) - i), 0, -1):
                k = tuple(toks[i:i + n])
                if k in self.phr:
                    for ent, cat, w, neg in self.phr[k]:
                        hits.append(dict(entity=ent, category=cat, weight=w, phrase=' '.join(k)))
                    i += n; matched = True; break
                if k in self.neighbors:
                    nb = True; i += n; matched = True; break
            if not matched: i += 1
        return hits, nb

    # ---------- 5. скоринг ----------
    def classify(self, text, threshold=3, assume_local_source=False):
        hits, nb = self.find(text)
        best = {}                                    # одна и та же фраза (напр. «дк им. строгалина» = объект и остановка) — один раз, максимальный вес
        for h in hits:
            key = (h['phrase'], h['weight'] < 0)
            if key not in best or abs(h['weight']) > abs(best[key]['weight']): best[key] = h
        ents = {}                                    # один объект — один раз (разные написания одной сущности не суммируются)
        for h in best.values():
            k = (h['category'], h['entity'])
            if k not in ents or abs(h['weight']) > abs(ents[k]['weight']): ents[k] = h
        best = ents
        town = sum(h['weight'] for h in best.values() if h['category'] == 'town_names')
        if assume_local_source and town == 2: town = 3      # источник заведомо местный: голое «Красноармейск» = 3
        strong = sum(h['weight'] for h in best.values() if h['category'] not in ('town_names', 'exclusions') and h['weight'] >= 2)
        weak_n = sum(1 for h in best.values() if h['category'] not in ('town_names', 'exclusions') and h['weight'] == 1)
        anchor = town + strong
        weak = weak_n if (weak_n >= 2 or anchor >= 2) else 0     # слабые признаки — только в связке
        if nb and anchor < 2: weak = 0                           # рядом соседний НП и нет сильных → слабые игнорируем
        penalty = min(10, sum(-h['weight'] for h in best.values() if h['category'] == 'exclusions'))
        score = anchor + weak - penalty
        flag = score >= threshold
        conf = 'high' if score >= 6 else 'medium' if score >= threshold else 'maybe' if score == threshold - 1 else 'low'
        return dict(is_krasnoarmeysk=flag, score=score, confidence=conf,
                    parts=dict(town_name=town, strong=strong, weak=weak, neighbor_settlement=nb, penalty=penalty),
                    matches=[dict(entity=h['entity'], category=h['category'], weight=h['weight'], phrase=h['phrase']) for h in best.values()])

_G = None
def classify(text, **kw):
    global _G
    if _G is None: _G = Geocoder()
    return _G.classify(text, **kw)

# ---------- 6. тесты ----------
TESTS = [
 ("На проспекте Испытателей перекрыли разворот у МФЦ, водители жалуются", True,  "нет слова «Красноармейск», но есть уникальный адрес"),
 ("Красноармейск, Донецкая область: бои на красноармейском направлении, Покровск", False, "ловушка ДНР/Покровск"),
 ("Сегодня в ГДК Красноармейска концерт, а автобус 21 снова отменили", True, "название + ГДК + маршрут"),
 ("В Ивантеевке на улице Лермонтова открыли школу, на Чкалова ремонт", False, "слабые признаки + соседний НП"),
 ("Продам 2к квартиру, бульвар Зубова, рядом Банный лес, 37 км от МКАД", True, "объявление без названия города"),
 ("Отключение горячей воды на Краснофлотской и Новой Жизни, обращайтесь в УК Вектор", True, "аварийное сообщение"),
 ("В Красике сломался 317 автобус до ВДНХ", True, "разговорное «Красик» + маршрут 317"),
 ("Покровск (бывший Красноармейск): ситуация на фронте", False, "Покровск = бывший Красноармейск (Украина)"),
 ("В Красноармейске Саратовской области открыли новый цех", False, "Красноармейск Саратовской области"),
 ("На улице Ленина прошёл митинг, на улице Горького ремонт дороги", False, "слабые общие названия"),
 ("Красноармейск Московская область: ул. Чкалова, 25 — администрация", True, "город + адрес"),
 ("Из Красноармейска в Пушкино ходит автобус 21", True, "название города + соседний НП + маршрут"),
 ("Красноармейск", False, "голое название без контекста — «maybe» (score 2); с assume_local_source=True → True"),
 ("Красноармейская улица, дом 5, Красноармейский район", False, "прилагательное ≠ город"),
 ("Волонтёры из Красноармейска Московской области отправили помощь в ДНР", True, "мягкий маркер ДНР не перебивает «Московская область»"),
 ("Коммунальщики несколько месяцев не могут устранить прорыв водопровода на Испытателей, 19. Вода течёт по всему проезду.", True, "«Испытателей, 19» без слова «проспект»"),
 ("В лесопарке «Банный лес» зажглась ёлка, дети пришли со своими родителями", True, "местоимение «своими» не даёт штраф ДНР"),
 ("Кафе «Бонсай» ищет официанта в свою дружную команду, оплата своевременная и график удобный", False, "ложный «сво» снят; кафе в справочнике нет, пост не проходит"),
 ("Контракт на СВО: присоединяйся, подробности в военкомате города Пушкино у площади", False, "отдельный токен «СВО» по-прежнему штраф"),
]
def run_tests():
    ok = 0
    for text, exp, why in TESTS:
        r = classify(text)
        good = r['is_krasnoarmeysk'] == exp
        if 'Испытателей, 19' in text:
            good = good and r['score'] >= 3 and any(m['entity'] == 'проспект испытателей' for m in r['matches'])
        if 'Банный лес' in text and 'своими' in text:
            good = good and r['parts']['penalty'] == 0
        if text.startswith('Кафе «Бонсай»'):
            good = good and r['parts']['penalty'] == 0 and r['score'] == 0
        if text.startswith('Контракт на СВО'):
            good = good and r['parts']['penalty'] >= 2
        if 'помощь в ДНР' in text:
            good = good and any(m['entity'] == 'днр' and m['weight'] < 0 for m in r['matches'])
        ok += good
        top = ', '.join(f"{m['entity']}({m['weight']})" for m in r['matches']) or '—'
        print(f"{'OK ' if good else 'FAIL'} | flag={r['is_krasnoarmeysk']!s:5} score={r['score']:>3} {r['confidence']:<6} | {text}\n      ожидалось={exp} ({why}); совпадения: {top}")
    local = classify("Красноармейск", assume_local_source=True)
    bare = classify("Красноармейск", assume_local_source=False)
    local_ok = local['is_krasnoarmeysk'] is True and local['score'] == 3 and bare['is_krasnoarmeysk'] is False and bare['score'] == 2
    print(f"{'OK ' if local_ok else 'FAIL'} | локальный источник: 'Красноармейск' → flag={local['is_krasnoarmeysk']} score={local['score']}; без флага flag={bare['is_krasnoarmeysk']} score={bare['score']}")
    print(f"\nпройдено {ok}/{len(TESTS)}")
    return ok == len(TESTS) and local_ok

def classify_batch(items):
    out = []
    for item in items:
        out.append(classify(item.get('text') or '', assume_local_source=bool(item.get('assume_local_source'))))
    return out

if __name__ == '__main__':
    a = sys.argv[1:]
    if not a or a[0] == '--tests': sys.exit(0 if run_tests() else 1)
    if a[0] == '--batch':
        print(json.dumps(classify_batch(json.load(sys.stdin)), ensure_ascii=False))
        sys.exit(0)
    text = sys.stdin.read() if a[0] == '-' else ' '.join(a)
    print(json.dumps(classify(text), ensure_ascii=False, indent=2))
