# -*- coding: utf-8 -*-
"""Сборка geocoder.json / geocoder_flat.json для г. Красноармейск (Московская обл.).
Все записи — из подтверждённых источников (см. sources.md). Запуск: python3 build.py"""
import json, re, os, collections
HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, 'raw')

S = dict(
 OSM_TOWN='https://www.openstreetmap.org/way/157532237',
 WIKI='https://ru.wikipedia.org/wiki/Красноармейск_(Московская_область)',
 WIKI_DAB='https://ru.wikipedia.org/wiki/Красноармейск',
 WIKI_SD='https://ru.wikipedia.org/wiki/Совет_депутатов_городского_округа_Пушкинский',
 HK='https://historykrasno.ru/places/',
 HK_SEVER='https://historykrasno.ru/places/sever/',
 HK_MINDER='https://historykrasno.ru/places/minder-house/',
 LIB_ALLEIKA='http://library.krasno.ru/Pages/Kraevedenie/Alleika.htm',
 LIB_MINDER='http://library.krasno.ru/Pages/Kraevedenie/Minders%20House.htm',
 LIB_VOZN='http://library.krasno.ru/Pages/Kraevedenie/Voznesenka19.htm',
 RIAMO_WALK='https://riamo.ru/articles/istorii/progulka-po-krasnoarmejsku-legendy-i-prizraki-krasnogo-goroda-xl/',
 GDK_ABOUT='http://krasnogdk.ru/o_kompanii',
 GDK_ADDR='http://krasnogdk.ru/address',
 GDK_ADM='http://krasnogdk.ru/administracia',
 CULTURE='https://www.culture.ru/institutes/33061/krasnoarmeiskii-gorodskoi-dvorec-kultury',
 ADM_GOSREGION='https://www.gosregion.ru/orgs/view/26',
 ADM_2GIS='https://2gis.ru/krasnoarmejsk-moscow-region/firm/4504127908639681',
 MFC_GOSREGION='https://gosregion.ru/orgs/view/3736',
 MFC_AMOSKVA='https://amoskva.com/organ/mfc-mo/krasnoarmejsk',
 MSCH='https://msch154.ru/kontakty/',
 MSCH_HEAD='https://www.msch154.ru/o-msch-154/rukovoditel/',
 BANNY_REGIONS='https://regions.ru/pushkino/blagoustroystvo/skeyt-park-velodorozhki-i-vorkaut-zona-v-krasnoarmeyske-otkryli-obnovlennyy-lesopark-bannyy-les',
 BANNY_5V='https://5verst.ru/banniyles/',
 YOUTH_REGIONS='https://regions.ru/pushkino/obshchestvo/podrostki-okruga-srazyatsya-v-nastolnye-i-intellektualnye-igry',
 YOUTH_RUBR='https://rubrikator.org/russia/krasnoarmeysk/molodezhnyi-centr-gorodskogo-okruga',
 SCH1='https://goodschools.ru/mo/shkola/ogrn-1035007550808/',
 SCH2='https://goodschools.ru/mo/shkola/ogrn-1025004918938/',
 SCH1_CHECKO='https://checko.ru/company/mgkco1-1035007550808',
 SCH2_REGIONS='https://regions.ru/pushkino/obrazovanie/pochti-200-pervoklassnikov-vpervye-seli-za-party-v-krasnoarmejske',
 GYM6='https://gosregion.ru/orgs/view/3423',
 DS_BEREZKA='https://gosregion.ru/orgs/view/3415',
 DS_SVET='https://gosregion.ru/orgs/view/3416',
 DS_RODN='https://gosregion.ru/orgs/view/3417',
 DS_BEL='https://gosregion.ru/orgs/view/3418',
 DS_KORABLIK='https://spravochnika.ru/org/id-2797580',
 PALATA_BUS='https://palata-pushkinskiy.ru/novosti/obshchestvennaya-palata-podvela-itogi-monitoringa-avtobusov-v-krasnoarmeyske-za/',
 PALATA_VOTE='https://palata-pushkinskiy.ru/novosti/obshchestvennaya-palata-podvela-itogi-vyborov-v-pushkinskom-okruge/',
 REGIONS_BUS2024='https://regions.ru/pushkino/transport/dopolnitelnye-avtobusy-mogut-dobavit-na-problemnye-marshruty-v-krasnoarmeyske',
 PROTRANSPORT317='https://protransport.msk.ru/mezhgor/krasnoarmeysk/moskva-m.-vdnh/info/317_24_f9799847t9860432_44',
 RTING_STATION='https://rting.ru/krasnoarmejsk/co/krasnoarmejsk/1356974',
 OSM_REL317='https://www.openstreetmap.org/relation/2107516',
 WEBTM_VOTE='https://youlang-av.webtm.ru/news/politika-vlast-gosudarstvo/184116/',
 NEWSMOSOBL='https://newsmosobl.ru/society/2026/09/18/79571.html',
 NBO_VOTE='https://nbo-tv.ru/deputaty-dmitrij-kulkov-i-mihail-suharev-progolosovali-v-krasnoarmejske/',
 REGIONS_VOTE='https://regions.ru/pushkino/obshchestvo/v-pushkinskom-okruge-podveli-itogi-vyborov-v-mestnyj-sovet-deputatov',
 RIAMO_SNOW='https://riamo.ru/news/transport/kommunalnye-sluzhby-krasnoarmejska-usilili-rabotu-iz-za-snegopada/',
 TG_ALEKSEEVA='https://t.me/alekseevaovadm',
 TG_KRAFT='https://t.me/kraftyou',
 TG_KRASNONEWS='https://t.me/krasnonews',
 UK_VEKTOR='https://gkh.openaddress.ru/company/1135038002670-5038097801',
 UK_VOSTOK='https://flatinfo.ru/uk.html?id=4296',
 UK_VOSTOK2='https://regoperatory.ru/uk-zhkh-krasnoarmeisk-2079/uk-vostok-is',
 MOSAVTO='https://t.me/kraftyou/53364',
)
def tg(i): return f'https://t.me/kraftyou/{i}'
def osmw(i): return f'https://www.openstreetmap.org/way/{i}'
def osmn(i): return f'https://www.openstreetmap.org/node/{i}'

# ---------- нормализация (та же, что в match.py) ----------
def norm(t):
    t = t.lower().replace('ё', 'е')
    t = re.sub(r'\bпр[-\s.]*(?:т|кт)\b\.?', ' проспект ', t)
    t = re.sub(r'\bпросп\b\.?', ' проспект ', t)
    t = re.sub(r'\bпр-д\b\.?', ' проезд ', t)
    t = re.sub(r'\bпр\.', ' проспект ', t)
    t = re.sub(r'\bул\b\.?', ' улица ', t)
    t = re.sub(r'\bпер\b\.?', ' переулок ', t)
    t = re.sub(r'\bтуп\b\.?', ' тупик ', t)
    t = re.sub(r'\bш\.', ' шоссе ', t)
    t = re.sub(r'\bпл\b\.?', ' площадь ', t)
    t = re.sub(r'\b(?:б-р|бул)\b\.?', ' бульвар ', t)
    t = re.sub(r'\bнаб\b\.?', ' набережная ', t)
    t = re.sub(r'\b(?:мкр-н|мкр|микр)\b\.?', ' микрорайон ', t)
    t = re.sub(r'(\d+)\s*-?\s*(?:ая|ый|ой|ое|ий|ья|я|й|е|го|му|м)\b', r'\1', t)  # 1-я, 1-ая, 1-ый, 1-ой, 1-ий
    t = t.replace('№', ' ')
    t = re.sub(r'[^\w\s]', ' ', t)
    return re.sub(r'\s+', ' ', t).strip()

TYPES = {'ул': 'улица', 'пр-т': 'проспект', 'пр': 'проспект/проезд', 'пер': 'переулок', 'туп': 'тупик', 'ш': 'шоссе', 'пл': 'площадь'}

def mk(name, variants=(), sources=(), weight=2, note='', **kw):
    d = dict(name=norm(name), variants=sorted({norm(v) for v in variants if norm(v) != norm(name)}),
             sources=list(dict.fromkeys(sources)), weight=weight)
    if note: d['note'] = note
    d.update(kw); return d

# ---------- УЛИЦЫ ----------
# (тип, ядро, аббревиатуры, weight, bare_weight, osm_way_ids, доп. источники, примечание)
H = json.load(open(os.path.join(RAW, 'osm_highways.json')))['elements']
osm_ids = collections.defaultdict(list)
for e in H: osm_ids[e['tags']['name']].append(e['id'])

def md(slug):
    return f'https://mapdata.ru/moskovskaya-oblast/krasnoarmeysk/{slug}/'

def street(osm_name, typ, core, abbr, weight, bare_weight=0, extra=(), note='', ambiguous=False, adj=False, osm_key=None, addr_only=False, extra_variants=(), extra_bare=(), **kw):
    full = f'{core} {typ}' if adj else f'{typ} {core}'
    alt = f'{typ} {core}' if adj else f'{core} {typ}'
    vs = [alt, full] + [f'{a} {core}' for a in abbr] + ([f'{core} {a}' for a in abbr] if adj else []) + list(extra_variants)
    ids = osm_ids.get(osm_key or osm_name, [])
    src = [osmw(ids[0])] if ids else []
    if addr_only: src = ['https://www.openstreetmap.org/#map=16/56.1117/38.1404 (addr:street в зданиях внутри полигона города)']
    src += list(extra)
    d = mk(full, vs, src, weight, note, type=typ, core=core, osm_way_ids=ids[:6], ambiguous=ambiguous, bare_weight=bare_weight, **kw)
    bare = list(extra_bare) + ([core] if bare_weight else [])
    if bare: d['bare_variants'] = sorted({norm(x) for x in bare if norm(x)})
    return d

def ord_vars(num, word, typ, core, abbr):
    """Варианты для «1-ая Парковая», «2-ой Лесной переулок» и т.п."""
    forms = [
        f'{num} {core} {typ}', f'{typ} {num} {core}',
        f'{num}-я {core} {typ}', f'{num}-й {core} {typ}', f'{num}-е {core} {typ}',
        f'{num}-ая {core} {typ}', f'{num}-ый {core} {typ}', f'{num}-ой {core} {typ}', f'{num}-ий {core} {typ}',
        f'{word} {core} {typ}', f'{typ} {word} {core}',
        f'{core} {typ} {num}', f'{num} {core}', f'{word} {core}',
    ]
    for a in abbr:
        forms += [f'{a} {num} {core}', f'{a} {word} {core}', f'{num} {core} {a}', f'{word} {core} {a}']
    return forms

U = ['ул', 'ул.']
streets = [
 street('проспект Испытателей','проспект','испытателей',['пр-т','пр-кт','просп.','пр.'],3,3,[S['HK'],S['MFC_GOSREGION']],'главная магистраль города. Голое «Испытателей, 19» без слова «проспект» — обычная местная запись, ядро уникально, поэтому bare_weight=3'),
 street('проспект Ленина','проспект','ленина',['пр-т','пр-кт','пр.'],1,0,[S['HK']],'первая улица посёлка (дома с 1934 г.); имя «Ленина» массовое', ambiguous=True),
 street('улица Академика Янгеля','улица','академика янгеля',U,3,2,[S['GDK_ADDR'],S['WIKI']],'ГДК — ул. Академика Янгеля, 33; Янгель начинал работу на фабрике КРАФ'),
 street('улица Чкалова','улица','чкалова',U,1,0,[S['LIB_ALLEIKA'],S['HK']],'бывшая «Аллейка»; здесь администрация (д. 25), Московские ворота, УК «Вектор» (д. 14)', ambiguous=True),
 street('улица Свердлова','улица','свердлова',U,1,0,[S['HK']],'', ambiguous=True),
 street('улица Новая Жизнь','улица','новая жизнь',U,3,1,[S['HK'],S['SCH1']],'ЦО №1 — ул. Новая Жизнь, 1А; OSM-имя «улица Новая Жизнь»'),
 street('улица Морозова','улица','морозова',U,2,0,[S['HK'],tg(52621)],'в OSM только в addr:street зданий (17 шт.), как way не размечена; название присвоено в 1968 г.',addr_only=True,osm_key='__none__'),
 street('Краснофлотская улица','улица','краснофлотская',U,2,1,[S['HK'],S['WIKI']],'«Краснофлотский» — прежнее имя посёлка (до 1929); одноимённые улицы есть и вне города',adj=True,ambiguous=False),
 street('улица Лермонтова','улица','лермонтова',U,1,0,[S['HK']],'', ambiguous=True),
 street('Заречный тупик','тупик','заречный',['туп','туп.'],2,0,[S['HK']],'южная часть, у реки Вори (плотина)',adj=True),
 street('Дачная улица','улица','дачная',U,1,0,[S['HK']],'', ambiguous=True, adj=True),
 street('Комсомольская улица','улица','комсомольская',U,1,0,[S['HK'],S['SCH2']],'ЦО №2 / школа №3 — Комсомольская, 3; ДК им. Ленина — Комсомольская, 5А', ambiguous=True, adj=True),
 street('улица Горького','улица','горького',U,1,0,[S['HK']],'', ambiguous=True),
 street('Пионерская улица','улица','пионерская',U,1,0,[S['HK']],'', ambiguous=True, adj=True),
 street('улица Строителей','улица','строителей',U,1,0,[S['HK'],S['YOUTH_REGIONS']],'молодёжный центр «Точка притяжения» — ул. Строителей, 7', ambiguous=True),
 street('улица Гагарина','улица','гагарина',U,1,0,[S['HK']],'', ambiguous=True),
 street('Спортивная улица','улица','спортивная',U,1,0,[S['HK']],'гостиница КНИИМ — Спортивная, 4', ambiguous=True, adj=True),
 street('Трудовая улица','улица','трудовая',U,1,0,[S['HK']],'', ambiguous=True, adj=True),
 street('бульвар Зубова','бульвар','зубова',['б-р','бул.'],3,0,[tg(53467)],'вход в лесопарк «Банный лес» со стороны бульвара Зубова'),
 street('улица Белинского','улица','белинского',U,1,0,[],'только OSM (11 addr), ', ambiguous=True),
 street('улица Тимирязева','улица','тимирязева',U,1,0,[],'только OSM', ambiguous=True),
 street('Школьная улица','улица','школьная',U,1,0,[],'только OSM', ambiguous=True, adj=True),
 street('Школьный тупик','тупик','школьный',['туп','туп.'],1,0,[],'в OSM есть «Школьный тупик»; на mapdata.ru вместо него указан «Школьный проезд» (добавлен отдельно). Только OSM, на mapdata.ru страницы нет', ambiguous=True, adj=True),
 street('Садовая улица','улица','садовая',U,1,0,[],'только OSM', ambiguous=True, adj=True),
 street('Зелёная улица','улица','зеленая',U,1,0,[],'только OSM', ambiguous=True, adj=True),
 street('Западная улица','улица','западная',U,1,0,[],'только OSM', ambiguous=True, adj=True),
 street('Клубная улица','улица','клубная',U,1,0,[],'только OSM', ambiguous=True, adj=True),
 street('1-я Парковая улица','улица','1 парковая',U,1,0,[],'OSM + mapdata.ru («1-ая Парковая улица»)', ambiguous=True, extra_variants=ord_vars(1,'первая','улица','парковая',U)),
 street('2-я Парковая улица','улица','2 парковая',U,1,0,[],'OSM + mapdata.ru («2-ая Парковая улица»)', ambiguous=True, extra_variants=ord_vars(2,'вторая','улица','парковая',U)),
 street('Красноворинская улица','улица','красноворенская',U,3,2,[],'только OSM + mapdata.ru. Канон — «Красноворенская/ий» (mapdata.ru; этимологически от р. Воря). В OSM улица и тупик написаны через «и» («Красноворинская», «Красноворинский»), проезд — через «е». Обе формы хранятся как варианты; официальный реестр улиц не сверялся (adm-pushkino.ru недоступен).',adj=True, extra_variants=['красноворинская улица','улица красноворинская','ул. красноворинская','ул красноворинская'], extra_bare=['красноворинская']),
 street('Красноворинский тупик','тупик','красноворенский',['туп','туп.'],3,2,[],'только OSM + mapdata.ru. Канон — «Красноворенская/ий» (mapdata.ru; этимологически от р. Воря). В OSM улица и тупик написаны через «и» («Красноворинская», «Красноворинский»), проезд — через «е». Обе формы хранятся как варианты; официальный реестр улиц не сверялся (adm-pushkino.ru недоступен).',adj=True, extra_variants=['красноворинский тупик','тупик красноворинский','туп. красноворинский','туп красноворинский'], extra_bare=['красноворинский']),
 street('Красноворенский проезд','проезд','красноворенский',['пр-д','пр.'],3,2,[],'только OSM + mapdata.ru. Канон — «Красноворенская/ий» (mapdata.ru; этимологически от р. Воря). В OSM улица и тупик написаны через «и» («Красноворинская», «Красноворинский»), проезд — через «е». Обе формы хранятся как варианты; официальный реестр улиц не сверялся (adm-pushkino.ru недоступен).',adj=True, extra_variants=['красноворинский проезд','проезд красноворинский','пр-д красноворинский'], extra_bare=['красноворинский']),
 street('Гранитный проезд','проезд','гранитный',['пр-д','пр.'],2,0,[],'OSM: «Империя» (ресторан) — Гранитный проезд, 1; только OSM',adj=True),
 street('Привокзальный проезд','проезд','привокзальный',['пр-д','пр.'],2,0,[],'только OSM; в окрестностях есть «Привокзальная улица»',adj=True),
 street('Южный проезд','проезд','южный',['пр-д','пр.'],1,0,[],'только OSM', ambiguous=True, adj=True),
 street('Сосновый переулок','переулок','сосновый',['пер','пер.'],1,0,[],'только OSM', ambiguous=True, adj=True),
 street('Звёздный тупик','тупик','звездный',['туп','туп.'],1,0,[],'только OSM; на mapdata.ru страницы нет', ambiguous=True, adj=True),
 street('Муромское шоссе','шоссе','муромское',['ш.','ш'],1,0,[],'от ист. села Муромцево; шоссе проходит и через соседние НП, поэтому вес 1 (не уникальный признак)',adj=True, ambiguous=True),
 street('Боровой переулок','переулок','боровой',['пер','пер.'],1,0,[],'только OSM addr', ambiguous=True, adj=True, osm_key='__none__', addr_only=True),
 street('Стадионная улица','улица','стадионная',U,1,0,[S['HK']],'упомянута в историческом разделе («Стадион Зенит и Стадионная улица»); в OSM внутри города и на mapdata.ru не найдена', ambiguous=True, adj=True, osm_key='__none__'),
]
# --- улицы с mapdata.ru, которых не было в предыдущей версии (часть — западнее полигона OSM, у дер. Лепёшки) ---
EDGE = 'mapdata.ru; координаты западнее полигона OSM города (у дер. Лепёшки / ж/д). Заказчик включил их в список улиц Красноармейска; вес 1 (имена распространены, район пограничный).'
streets += [
 street('улица Ватутина','улица','ватутина',U,1,0,[],'ватутина — распространённое имя; '+EDGE, ambiguous=True, osm_key='__none__'),
 street('улица Ворошилова','улица','ворошилова',U,1,0,[],EDGE, ambiguous=True, osm_key='__none__'),
 street('улица Гоголя','улица','гоголя',U,1,0,[],'mapdata.ru; координаты у южной кромки города (рядом с ул. Мичурина / Лобачевского)', ambiguous=True, osm_key='__none__'),
 street('Железнодорожная улица','улица','железнодорожная',U,1,0,[],EDGE, ambiguous=True, adj=True, osm_key='__none__'),
 street('Железнодорожный проезд','проезд','железнодорожный',['пр-д','пр.'],1,0,[],EDGE, ambiguous=True, adj=True, osm_key='__none__'),
 street('Западный тупик','тупик','западный',['туп','туп.'],1,0,[],EDGE, ambiguous=True, adj=True, osm_key='__none__'),
 street('улица Калинина','улица','калинина',U,1,0,[],EDGE, ambiguous=True, osm_key='__none__'),
 street('Лесная улица','улица','лесная',U,1,0,[],EDGE, ambiguous=True, adj=True, osm_key='__none__'),
 street('улица Лесничество','улица','лесничество',U,3,0,[],'mapdata.ru; имя сравнительно уникальное (юг города, у границы полигона OSM). Не путать с лесничеством как учреждением', osm_key='__none__'),
 street('Лесной проезд','проезд','лесной',['пр-д','пр.'],1,0,[],EDGE, ambiguous=True, adj=True, osm_key='__none__'),
 street('улица Лобачевского','улица','лобачевского',U,1,0,[],'mapdata.ru; координаты внутри/у кромки полигона OSM, в одной группе с ул. Мичурина (ранее относили к дер. Лепёшки по постам в «Крафте»)', ambiguous=True, osm_key='__none__'),
 street('Луговая улица','улица','луговая',U,1,0,[],'mapdata.ru; внутри полигона OSM', ambiguous=True, adj=True, osm_key='__none__'),
 street('улица Маяковского','улица','маяковского',U,1,0,[],EDGE, ambiguous=True, osm_key='__none__'),
 street('улица Мичурина','улица','мичурина',U,1,0,[],'mapdata.ru; у южной кромки полигона OSM, в группе с ул. Лобачевского / Пушкина. В «Крафте» упоминается вместе с Первомайской и Барково', ambiguous=True, osm_key='__none__'),
 street('улица Некрасова','улица','некрасова',U,1,0,[],EDGE, ambiguous=True, osm_key='__none__'),
 street('Первомайская улица','улица','первомайская',U,1,0,[],EDGE+' В «Крафте» (23.09.2026) — «от улицы Академика Янгеля» / «со стороны Барково».', ambiguous=True, adj=True, osm_key='__none__'),
 street('Площадь Победы','площадь','победы',['пл','пл.'],1,0,[S['HK']],'mapdata.ru + historykrasno.ru («Площадь Победы», южная часть). Имя очень распространённое', ambiguous=True, adj=True, osm_key='__none__'),
 street('Полевая улица','улица','полевая',U,1,0,[],'mapdata.ru; у южной кромки полигона OSM', ambiguous=True, adj=True, osm_key='__none__'),
 street('Приовражная улица','улица','приовражная',U,1,0,[],EDGE, ambiguous=True, adj=True, osm_key='__none__'),
 street('улица Пушкина','улица','пушкина',U,1,0,[],'mapdata.ru; у южной кромки (рядом с Мичурина). «Пушкина» есть почти в каждом городе', ambiguous=True, osm_key='__none__'),
 street('Речная улица','улица','речная',U,1,0,[],'mapdata.ru; внутри полигона OSM (юг, у Вори)', ambiguous=True, adj=True, osm_key='__none__'),
 street('Школьный проезд','проезд','школьный',['пр-д','пр.'],1,0,[],'mapdata.ru (отдельно от «Школьного тупика» в OSM); в OSM встречался как addr:street', ambiguous=True, adj=True, osm_key='__none__'),
 street('улица Трудовой поселок','улица','трудовой поселок',U,3,0,[],'mapdata.ru; координаты внутри города (рядом с Красноворенским проездом). Не путать с ул. Трудопосёлок в с. Царёво (загородный отель «Ателика»)', osm_key='__none__', extra_variants=['улица трудовой посёлок','ул. трудовой поселок','ул трудовой поселок','улица трудопоселок','ул. трудопоселок','трудовой посёлок улица']),
 street('1-й Лесной переулок','переулок','1 лесной',['пер','пер.'],1,0,[],EDGE, ambiguous=True, extra_variants=ord_vars(1,'первый','переулок','лесной',['пер','пер.'])),
 street('2-й Лесной переулок','переулок','2 лесной',['пер','пер.'],1,0,[],EDGE, ambiguous=True, extra_variants=ord_vars(2,'второй','переулок','лесной',['пер','пер.'])),
 street('3-й Лесной переулок','переулок','3 лесной',['пер','пер.'],1,0,[],EDGE, ambiguous=True, extra_variants=ord_vars(3,'третий','переулок','лесной',['пер','пер.'])),
]

# «Красноармейское шоссе» — историческое/окрестное название трассы Пушкино–Красноармейск
streets.append(mk('Красноармейское шоссе', ['красноармейское шоссе'], [S['LIB_ALLEIKA'], S['RIAMO_WALK']], 2,
   'трасса Пушкино — Красноармейск (проложена в 1888 г., см. дату на воротах); в тексте встречается и как «Красноармейское шоссе у д. Лепёшки»', type='шоссе', core='красноармейское', ambiguous=False, bare_weight=0))

MAPDATA_STREETS = [
 ('Улица Академика Янгеля','ulica-akademika-yangelya'),
 ('Улица Белинского','ulica-belinskogo'),
 ('Боровой переулок','borovoy-pereulok'),
 ('Улица Ватутина','ulica-vatutina'),
 ('Улица Ворошилова','ulica-voroshilova'),
 ('Улица Гагарина','ulica-gagarina'),
 ('Улица Гоголя','ulica-gogolya'),
 ('Улица Горького','ulica-gorkogo'),
 ('Гранитный проезд','granitniy-proezd'),
 ('Дачная улица','dachnaya-ulica'),
 ('Железнодорожная улица','zheleznodorozhnaya-ulica'),
 ('Железнодорожный проезд','zheleznodorozhniy-proezd'),
 ('Западная улица','zapadnaya-ulica'),
 ('Западный тупик','zapadniy-tupik'),
 ('Заречный тупик','zarechniy-tupik'),
 ('Зеленая улица','zelenaya-ulica'),
 ('Бульвар Зубова','bulvar-zubova'),
 ('Проспект Испытателей','prospekt-ispitateley'),
 ('Улица Калинина','ulica-kalinina'),
 ('Клубная улица','klubnaya-ulica'),
 ('Комсомольская улица','komsomolskaya-ulica'),
 ('Красноворенская улица','krasnovorenskaya-ulica'),
 ('Красноворенский тупик','krasnovorenskiy-tupik'),
 ('Красноворенский проезд','krasnovorenskiy-proezd'),
 ('Краснофлотская улица','krasnoflotskaya-ulica'),
 ('Проспект Ленина','prospekt-lenina'),
 ('Улица Лермонтова','ulica-lermontova'),
 ('Лесная улица','lesnaya-ulica'),
 ('Улица Лесничество','ulica-lesnichestvo'),
 ('Лесной проезд','lesnoy-proezd'),
 ('Улица Лобачевского','ulica-lobachevskogo'),
 ('Луговая улица','lugovaya-ulica'),
 ('Улица Маяковского','ulica-mayakovskogo'),
 ('Улица Мичурина','ulica-michurina'),
 ('Улица Морозова','ulica-morozova'),
 ('Муромское шоссе','muromskoe-shosse'),
 ('Улица Некрасова','ulica-nekrasova'),
 ('Улица Новая Жизнь','ulica-novaya-zhizn'),
 ('Первомайская улица','pervomayskaya-ulica'),
 ('Пионерская улица','pionerskaya-ulica'),
 ('Площадь Победы','ploschad-pobedi'),
 ('Полевая улица','polevaya-ulica'),
 ('Привокзальный проезд','privokzalniy-proezd'),
 ('Приовражная улица','priovrazhnaya-ulica'),
 ('Улица Пушкина','ulica-pushkina'),
 ('Речная улица','rechnaya-ulica'),
 ('Садовая улица','sadovaya-ulica'),
 ('Улица Свердлова','ulica-sverdlova'),
 ('Сосновый переулок','sosnoviy-pereulok'),
 ('Спортивная улица','sportivnaya-ulica'),
 ('Улица Строителей','ulica-stroiteley'),
 ('Улица Тимирязева','ulica-timiryazeva'),
 ('Трудовая улица','trudovaya-ulica'),
 ('Улица Трудовой поселок','ulica-trudovoy-poselok'),
 ('Улица Чкалова','ulica-chkalova'),
 ('Школьная улица','shkolnaya-ulica'),
 ('Школьный проезд','shkolniy-proezd'),
 ('Южный проезд','yuzhniy-proezd'),
 ('1-ая Парковая улица','1-aya-parkovaya-ulica'),
 ('1-ый Лесной переулок','1-iy-lesnoy-pereulok'),
 ('2-ая Парковая улица','2-aya-parkovaya-ulica'),
 ('2-ой Лесной переулок','2-oy-lesnoy-pereulok'),
 ('3-ий Лесной переулок','3-iy-lesnoy-pereulok'),
]
_md_attached, _md_missing = [], []
for official, slug in MAPDATA_STREETS:
    url = md(slug)
    n = norm(official)
    hit = None
    for st in streets:
        forms = [st['name']] + st.get('variants', []) + st.get('bare_variants', [])
        if n in forms:
            hit = st; break
    if hit:
        if url not in hit['sources']:
            hit['sources'].append(url)
        _md_attached.append(official)
    else:
        _md_missing.append((official, slug, n))
if _md_missing:
    raise SystemExit('mapdata не сопоставлено: ' + repr(_md_missing))
print('mapdata attached', len(_md_attached), 'of', len(MAPDATA_STREETS))
for st in streets:
    if not any('mapdata.ru' in x for x in st['sources']):
        continue
    n=st.get('note') or ''
    n=n.replace('только OSM + mapdata.ru.', 'OSM + mapdata.ru.')
    n=n.replace('только OSM addr', 'OSM (addr:street) + mapdata.ru')
    n=n.replace('только OSM;', 'OSM + mapdata.ru;')
    n=n.replace('только OSM', 'OSM + mapdata.ru')
    st['note']=n

# ---------- МИКРОРАЙОНЫ / ЧАСТИ ГОРОДА ----------
districts = [
 mk('микрорайон Северный', ['северный микрорайон','мкр северный','мкр-н северный','мкр. северный','микрорайон северный','микр. северный','м-н северный'], [osmn(9144683336), S['HK_SEVER'], S['MSCH']], 2,
    'МСЧ-154 — мкр. Северный, 1а; бывший «Красный посёлок» (1920-е); гимназия №6 и д/с «Белочка», «Родничок» — тут же', kind='microdistrict'),
 mk('Полигон', ['посёлок полигона','район полигона','на полигоне','жители полигона','полигон красноармейск'], [S['WIKI'], tg(53270), tg(52621)], 1,
    'разговорное название северной части (посёлок Софринского полигона/НИИ «Геодезия»). Слово «полигон» очень многозначно → низкий вес', kind='colloquial', ambiguous=True),
 mk('Фабрика', ['район фабрики','южная часть города','фабричная часть'], [S['HK'], tg(53270)], 1,
    'разговорное название южной части (посёлок фабрики КРАФ), противопоставляется «Полигону»; многозначно → низкий вес', kind='colloquial', ambiguous=True),
 mk('Низочек', ['низок','бывшая улица бережная','улица бережная'], ['https://historykrasno.ru/places/nizok/'], 2,
    'бывшая улица Бережная, северная часть города', kind='microdistrict'),
 mk('Балсуниха', ['на балсунихе','дп балсуниха','балсунихе'], [osmw(121364400), tg(53568)], 2,
    'дачный посёлок «Балсуниха» (OSM: allotments, внутри полигона города), остановка «Балсуниха» маршрута 317; жители используют как район', kind='microdistrict'),
 mk('Заречье', ['заречье красноармейск'], [S['HK']], 1,
    'ПОЛЬЗОВАТЕЛЬ указал «Заречье»: самостоятельный микрорайон с таким названием в источниках НЕ найден; подтверждён только «Заречный тупик» (южная часть, у Вори). Название «Заречье» — массовое → низкий вес, включено по запросу заказчика', kind='user_provided_unverified', ambiguous=True),
 mk('посёлок УКС', ['пос. укс','поселок укс','остановка укс','укса'], [osmn(3677261336), S['PROTRANSPORT317']], 2,
    'остановка «пос. УКС» / «УКСа»', kind='microdistrict'),
 mk('Муромцево', ['село муромцево','муромцевские ворота'], [S['WIKI'], S['LIB_VOZN']], 1,
    'историческое село (до 1928 г.), на территории полигона церковь Николая Чудотворца в Муромцеве; Муромцево — топоним, встречается и в других регионах', kind='historical', ambiguous=True),
]

# ---------- ОБЪЕКТЫ ----------
objects = [
 mk('Московские ворота Вознесенской мануфактуры', ['московские ворота красноармейск','красные ворота красноармейск','красные ворота вознесенской мануфактуры','ворота вознесенской мануфактуры','московские красные ворота','арка 1878','кирпичная арка фабрики','красные ворота'],
    [S['WIKI'], S['LIB_ALLEIKA'], S['RIAMO_WALK'], osmn(1373837098)], 3,
    'ПОДТВЕРЖДЕНО: кирпичная арка южного въезда на территорию Вознесенской мануфактуры, вензель «В.М.», даты 1878 (год образования Товарищества; снаружи) и 1888 (дорога/шоссе до Пушкино; изнутри). Изображены на гербе города. Второе имя — «Красные ворота». Голое «красные ворота» — метро и ТЦ в Москве → у голого варианта вес 1', kind='landmark', status='confirmed', address='начало ул. Чкалова',
    bare_weights={'красные ворота':1}),
 mk('Вознесенская мануфактура', ['фабрика краф','краф','текстильная фабрика имени красной армии и флота','красноармейская прядильно ткацкая фабрика','вознесенская бумагопрядильная фабрика','товарищество вознесенской мануфактуры','вознесенская фабрика'],
    [S['WIKI'], S['LIB_VOZN'], tg(50018), osmw(5921784) if False else 'https://www.openstreetmap.org/relation/5921784'], 3,
    'основана в 1834 г. (бумагопрядильная фабрика), после 1917 — «Текстильная фабрика им. Красной Армии и Флота» (КРАФ), ликвидирована в 2014 г.', kind='landmark', status='confirmed', bare_weights={'краф':2}),
 mk('Дом Миндера', ['усадьба миндера','особняк миндера','миндерский дом','усадьба управляющего вознесенской мануфактурой'],
    [S['LIB_MINDER'], S['HK_MINDER'], S['RIAMO_WALK']], 3, 'дом управляющего Е. Ф. Миндера; сгорел 29–30.01.1996', kind='landmark', status='confirmed'),
 mk('Городской дворец культуры (ГДК, ДК им. Строгалина)', ['городской дворец культуры красноармейск','красноармейский гдк','гдк красноармейск','гдк красноармейска','дк им строгалина','дк имени строгалина','дк строгалина','дом культуры им в а строгалина','дом культуры строгалина','дворец культуры красноармейска','дворец культуры им строгалина','маук гдк','мау красноармейский гдк','остановка дк им строгалина','центр культуры и досуга красноармейск'],
    [S['GDK_ABOUT'], S['GDK_ADDR'], S['CULTURE'], osmn(3677252183)], 3,
    'ПОДТВЕРЖДЕНО, УТОЧНЕНО: «ДК им. Строгалина» и «ГДК» — ОДНО учреждение. Клуб имени В. А. Строгалина (1925) → здание 1939 → «Дом культуры» (1988) → «Городской дворец культуры» (1995). Адрес: ул. Академика Янгеля, 33. Голое «ГДК» — аббревиатура многих городов → вес 1', kind='culture', status='confirmed', address='ул. Академика Янгеля, 33', bare_weights={'гдк':1}),
 mk('Дом культуры имени Ленина', ['дк им ленина','дк имени ленина','маук дк им в и ленина'], [osmw(118265834), 'https://historykrasno.ru/places/'], 2,
    'отдельный (старый) ДК на Комсомольской, 5А; не путать с ГДК / ДК Строгалина', kind='culture', status='confirmed', address='ул. Комсомольская, 5А'),
 mk('Молодёжный центр «Точка притяжения»', ['точка притяжения','кмдц точка притяжения','пушкинский комплексный молодёжно досуговый центр','молодёжный центр красноармейск','молодежный центр красноармейск','мбу молодёжный центр красноармейск'],
    [S['YOUTH_REGIONS'], S['YOUTH_RUBR']], 3,
    'УТОЧНЕНО: сейчас в Красноармейске — площадка Пушкинского КМДЦ «Точка притяжения», ул. Строителей, 7 (regions.ru, 24.02.2025). Старый «Молодёжный центр г.о. Красноармейск» (МБУ МЦ, ИНН 5038131210) указан по адресу пр-т Испытателей, 16 (каталог rubrikator, без даты) — вероятно, исторический адрес. Адрес в запросе заказчика не указан', kind='youth', status='confirmed_with_discrepancy', address='ул. Строителей, 7 (устар.: пр-т Испытателей, 16)'),
 mk('лесопарк «Банный лес»', ['банный лес','лесопарк банный лес','в банном лесу','банного леса','банном лесу'],
    [S['BANNY_REGIONS'], S['BANNY_5V'], tg(53467)], 3,
    'ПОДТВЕРЖДЕНО: лесопарк 27,3 га, благоустроен и открыт 07.10.2025 (скейт-парк, велодорожки, воркаут, лыжные трассы, забег 5 вёрст); вход со стороны бульвара Зубова, ориентир — мкр. Северный', kind='park', status='confirmed', address='бульвар Зубова / мкр. Северный'),
 mk('река Воря', ['реке воре','реки вори','реку воре','река воря красноармейск','река вори','на реке воре'],
    ['https://www.openstreetmap.org/way/116342540', S['WIKI']], 2, 'левый приток Клязьмы; город «расположен на реке Воре»; Воря — ещё и река ниже по течению в соседних районах', kind='water', status='confirmed'),
 mk('набережная Воры', ['набережная реки воря','набережная вори','набережная красноармейск'], [], 0,
    'НЕ ПОДТВЕРЖДЕНО: формального объекта/адреса «Набережная Воры» в Красноармейске не найдено (ни в OSM, ни в новостях); проекта благоустройства набережной нет. Найдены только: уборка берега у ул. Гагарина (бывший пляж), деревянный мост у ул. Чкалова, 25. Вес 0 = выключено, оставлено по запросу заказчика', kind='water', status='unverified'),
 mk('администрация (территориальное управление) Красноармейск', ['администрация красноармейска','администрация городского округа красноармейск','горсовет красноармейск','городской совет красноармейск','территориальное управление красноармейск','тер управление красноармейск','остановка горсовет','чкалова 25','улица чкалова 25','улица чкалова д 25','здание администрации красноармейск'],
    [S['LIB_ALLEIKA'], S['ADM_GOSREGION'], S['ADM_2GIS']], 3,
    'ПОДТВЕРЖДЕНО: ул. Чкалова, д. 25 («Английский дом» 1880-х, ныне администрация и Горсовет). Нюанс: самостоятельная «Администрация г.о. Красноармейск» упразднена в 2020–2021 (вошла в г.о. Пушкинский); сейчас здесь территориальное подразделение администрации Пушкинского округа/уполномоченный главы. Сайт adm-pushkino.ru закрыт антибот-защитой — актуальное название подразделения с него не получено', kind='government', status='confirmed', address='ул. Чкалова, 25', postcode='141290', bare_weights={'чкалова 25':1,'улица чкалова 25':1,'улица чкалова д 25':1}),
 mk('МФЦ Красноармейск', ['мфц красноармейск','мфц на испытателей','мфц проспект испытателей 7','проспект испытателей 7','проспект испытателей д 7','мфц испытателей 7','мфц мои документы красноармейск','отделение мфц красноармейск'],
    [S['MFC_GOSREGION'], S['MFC_AMOSKVA'], tg(53594)], 3,
    'ПОДТВЕРЖДЕНО: пр-т Испытателей, 7 (индекс 141292). Упоминается 05.12.2026 («поворот к МФЦ на Испытателей, 7»). Организационно — бывш. МАУ «МФЦ г.о. Красноармейск», сейчас отделение МФЦ г.о. Пушкинский', kind='government', status='confirmed', address='пр-т Испытателей, 7', postcode='141292'),
 mk('МСЧ-154 ФМБА (поликлиника и стационар)', ['мсч 154','медсанчасть 154','медсанчасть красноармейск','мсч красноармейск','фгбуз мсч 154','медико санитарная часть 154','мсч 154 фмба','поворот на медсанчасть','остановка медсанчасть','медсанчасти'],
    [S['MSCH'], S['MSCH_HEAD'], osmw(766562337)], 3,
    'ПОДТВЕРЖДЕНО: ФГБУЗ МСЧ №154 ФМБА России, мкр. Северный, д. 1а — единственное ЛПУ города (с 1991 г.); регистратура +7 (496) 538-25-07', kind='health', status='confirmed', address='мкр. Северный, 1а', bare_weights={'медсанчасть':1}),
 mk('детская поликлиника (педиатрическое отделение МСЧ-154)', ['детская поликлиника красноармейск','педиатрическое отделение мсч 154','остановка детская поликлиника'],
    [osmw(1031136245), 'https://2gis.ru/krasnoarmejsk-moscow-region/firm/70000001025168425'], 2, 'пр-т Испытателей, 3 (по 2ГИС); остановка «Детская поликлиника» есть в OSM и на маршруте 317', kind='health', status='confirmed', address='пр-т Испытателей, 3'),
 mk('Центр образования №1', ['цо 1 красноармейск','центр образования 1 красноармейск','мбоу г красноармейск центр образования 1','школа 1 красноармейск','школа 4 красноармейск','школа №4 красноармейск'],
    [S['SCH1'], tg(52475) if False else S['TG_ALEKSEEVA']], 3, 'ул. Новая Жизнь, 1А (капремонт 2025–26, открыт после ремонта осенью 2026). Исторически школы №1 (Академика Янгеля, 31 в OSM) и №4 — по OSM', kind='school', status='confirmed', address='ул. Новая Жизнь, 1А'),
 mk('Центр образования №2', ['цо 2 красноармейск','центр образования 2 красноармейск','мбоу г красноармейск центр образования 2','школа 2 красноармейск','школа 3 красноармейск','школа №3 красноармейск'],
    [S['SCH2'], S['SCH2_REGIONS'], osmw(547478350)], 3, 'три корпуса (корпус №2 — 1939 г., здание «советской неоклассики», где учился А. Легков); по агрегатору адрес Комсомольская, 3 (там же прежде школа №3)', kind='school', status='confirmed', address='ул. Комсомольская, 3'),
 mk('гимназия №6', ['гимназия 6 красноармейск','мбоу гимназия 6 красноармейск'], [S['GYM6']], 1,
    'мкр. Северный, 24; по реестру юрлицо присоединено 03.05.2023 (данные агрегаторов устарели)', kind='school', status='historical', ambiguous=True),
 mk('школа-пансион «НОП-центр»', ['нoп центр','ноп центр красноармейск','школа пансион ноп центр'], [osmw(547478374), S['WIKI']], 2, '', kind='school', status='confirmed'),
 mk('школа искусств / музыкальная школа Красноармейска', ['красноармейская школа искусств','детская школа искусств красноармейск','детская музыкальная школа красноармейск','музыкальная школа красноармейск'], [osmn(2656647738), S['WIKI'], tg(53467)], 2, 'Комсомольская, 8 (музыкальная школа, OSM)', kind='school', status='confirmed'),
 mk('детский сад «Берёзка»', ['дс берёзка красноармейск','детский сад березка красноармейск','мбдоу 2 берёзка'], [S['DS_BEREZKA'], 'https://vsadik.com/mo/places/32970'], 2, 'ул. Морозова, 15 (подтверждено vsadik.com; корпус Краснофлотская, 7А — по выдержке поиска); нумерация сада в источниках расходится (№1/№2)', kind='kindergarten', status='confirmed'),
 mk('детский сад «Кораблик»', ['дс кораблик красноармейск','детский сад кораблик красноармейск'], [S['DS_KORABLIK'], osmw(671052027)], 2, 'ул. Морозова, 13А', kind='kindergarten', status='confirmed'),
 mk('детский сад «Светлячок»', ['дс светлячок красноармейск','детский сад светлячок красноармейск','мбдоу 3 светлячок'], [S['DS_SVET'], osmw(116342544)], 2, 'ул. Чкалова, 11', kind='kindergarten', status='confirmed'),
 mk('детский сад «Родничок»', ['дс родничок красноармейск','детский сад родничок красноармейск'], [S['DS_RODN'], S['HK_SEVER']], 2, 'мкр. Северный, 36', kind='kindergarten', status='confirmed'),
 mk('детский сад «Белочка»', ['дс белочка красноармейск','детский сад белочка красноармейск'], [S['DS_BEL'], S['HK_SEVER']], 2, 'мкр. Северный, 34', kind='kindergarten', status='confirmed'),
 mk('Красноармейская картинная галерея', ['картинная галерея красноармейска','красноармейская картинная галерея'], [S['WIKI'], 'https://www.openstreetmap.org/node/3670575655'], 3, 'с 1994 г.', kind='culture', status='confirmed'),
 mk('автовокзал Красноармейск', ['автостанция красноармейск','автовокзал красноармейска','автостанция пр испытателей 2а'], [osmw(100784524), S['RTING_STATION']], 3, 'пр-т Испытателей, 2А; рейсы 21, 43, 317', kind='transport', status='confirmed', address='пр-т Испытателей, 2А'),
 mk('железнодорожная станция Красноармейск', ['станция красноармейск','жд станция красноармейск','ст красноармейск','платформа красноармейск','ветка софрино красноармейск'], [osmn(8372575397), S['WIKI']], 3, 'тупиковая ветка Софрино — Красноармейск (1956–58); Wikidata Q14927513', kind='transport', status='confirmed'),
 mk('Вознесенский храм', ['церковь вознесения господня красноармейск','вознесенский храм красноармейск'], [osmw(121794867), S['WIKI']], 3, 'Краснофлотская ул., 4 (деревянный)', kind='religion', status='confirmed', address='ул. Краснофлотская, 4'),
 mk('церковь Александра Невского', ['храм александра невского красноармейск'], [osmw(1011377570)], 2, 'ул. Лермонтова, 24', kind='religion', status='confirmed'),
 mk('НИИ «Геодезия»', ['фкп нии геодезия','нии геодезия','остановка нии геодезии','нии геодезии','софринский полигон'], [S['WIKI'], S['PALATA_BUS']], 3, 'ФКП «НИИ «Геодезия» — градообразующее предприятие, остановка маршрута 21 (ноябрь 2026); «Софринский полигон» — историческое имя', kind='industry', status='confirmed'),
 mk('КНИИМ', ['красноармейский научно исследовательский институт механизации','ао книим','книим'], [S['WIKI'], osmw(116342557)], 3, 'Красноармейский НИИ механизации; гостиница АО КНИИМ — Спортивная, 4', kind='industry', status='confirmed'),
 mk('Вознесенский пищевой комбинат', [], [osmw(1322972917), S['WIKI']], 2, '', kind='industry', status='confirmed'),
 mk('торговый центр «Красные Ворота»', ['тц красные ворота красноармейск'], [osmw(766655915)], 2, 'ул. Академика Янгеля, 43 (не путать с метро «Красные ворота» в Москве)', kind='retail', status='confirmed', address='ул. Академика Янгеля, 43'),
 mk('торговый центр «Берёзка»', ['тц берёзка красноармейск','тц березка северный 17'], [osmw(128444151), tg(53401) if False else tg(53404)], 2, 'мкр. Северный, 17', kind='retail', status='confirmed'),
 mk('торговый центр «Олимп»', ['тц олимп красноармейск'], [osmw(118265832)], 2, 'пр-т Ленина, 19А', kind='retail', status='confirmed'),
 mk('рынок Красноармейск', ['красноармейск рынок','остановка рынок красноармейск','рынок красноармейска'], ['https://www.openstreetmap.org/node/1698553996', S['PROTRANSPORT317']], 1, 'конечная/остановка «Красноармейск – Рынок»', kind='retail', status='confirmed', ambiguous=True),
 mk('Красноармейский Крафт', ['красноармейский крафт','крафт красноармейск','kraftyou','красноармейский краф'], [S['TG_KRAFT'], tg(53594)], 3, 'местный Telegram-канал/интернет-журнал (с 2012), 18 тыс. подписчиков', kind='media', status='confirmed'),
 mk('газета «Городок»', ['газета городок красноармейск','городок красноармейск'], [S['WIKI']], 2, 'издаётся с 1995', kind='media', status='confirmed'),
]

# ---------- дополнение 08.12.2026: библиотеки, спорт, сад «Солнышко» ----------
# Голые «центральная библиотека», «детская библиотека», «дюсш», «детский сад солнышко»
# есть и в других городах округа — вес 1, без якоря не проходят.
# «Улица Детская» и «Улица Набережная» в OSM — служебные проезды, в справочник не брались.
objects += [
 mk('центральная библиотека города красноармейск', [
    'центральная городская библиотека красноармейска','красноармейская цбс','цбс красноармейск',
    'мбу центральная библиотека города красноармейск','центральная библиотека красноармейска',
    'детская библиотека красноармейска','детское отделение центральной библиотеки красноармейска',
    'центральная городская библиотека','центральная библиотека','детская библиотека'],
    ['http://www.library.krasno.ru/Pages/Adreses.htm','https://krasno-bibl.ru/',
     'https://www.culture.ru/institutes/39719/detskoe-otdelenie-centralnoi-biblioteki-g-krasnoarmeiska',
     'https://www.openstreetmap.org/way/1031136244',
     'https://2gis.ru/krasnoarmejsk-moscow-region/firm/70000001025988772'], 3,
    'МБУ «Центральная библиотека города Красноармейск» (Красноармейская ЦБС): мкр. Северный, 31. Детское отделение — тот же дом, 2-й этаж. Голые «центральная библиотека» и «детская библиотека» многозначны в округе → вес 1',
    kind='library', status='confirmed', address='мкр. Северный, 31',
    bare_weights={'центральная городская библиотека':1,'центральная библиотека':1,'детская библиотека':1}),
 mk('спорткомплекс красноармейск', [
    'спорткомплекс красноармейска','стадион красноармейск','стадион красноармейска',
    'фок красноармейск','физкультурно оздоровительный комплекс красноармейск'],
    ['https://www.openstreetmap.org/way/121789383','https://footballfakts.ru/stadium/1830-stadionkrasnoarmeysk',
     'https://ffmo.ru/club5778'], 3,
    'OSM: «Спорткомплекс Красноармейск» у ул. Академика Янгеля, 35, рядом со стадионами. Голое «спорткомплекс» и «стадион» не добавлялись: так жители говорят и о чужих площадках',
    kind='sport', status='confirmed', address='ул. Академика Янгеля, 35'),
 mk('спорткомплекс корпус', ['спорткомплекс корпус красноармейск','корпус спорт','бассейн корпус'],
    ['https://corpussport.ru/','https://rting.ru/krasnoarmejsk/co/corpus/1188232'], 3,
    'Спорткомплекс «Корпус», ул. Академика Янгеля, 35: бассейн 25 м, залы. Голое «корпус» не используется (школьный корпус, корпусная мебель)',
    kind='sport', status='confirmed', address='ул. Академика Янгеля, 35'),
 mk('дюсш красноармейск', [
    'дюсш красноармейска','спортивная школа красноармейска','мбу до сш красноармейск',
    'детско юношеская спортивная школа красноармейска','сш красноармейск','дюсш'],
    ['https://ffmo.ru/club5778','https://dushakrasno.edumsko.ru'], 3,
    'МБУ ДО «СШ Красноармейск» (ДЮСШ), ул. Академика Янгеля, 35. Голое «ДЮСШ» есть в каждом городе округа → вес 1',
    kind='sport', status='confirmed', address='ул. Академика Янгеля, 35',
    bare_weights={'дюсш':1}),
 mk('детский сад солнышко красноармейск', [
    'детский сад солнышко','дс солнышко красноармейск','мбдоу 5 солнышко красноармейск','детский сад 5 солнышко'],
    ['https://2gis.ru/krasnoarmejsk-moscow-region/firm/70000001025988242',
     'https://www.oshkolah.ru/rossiya/moskva/sadik/5-solnyshko-detskiy-sad/'], 3,
    'Детский сад №5 «Солнышко», ул. Спортивная, 14 (2ГИС: площадка при центре образования №2). Имя «Солнышко» массовое → голое сочетание вес 1',
    kind='kindergarten', status='confirmed', address='ул. Спортивная, 14',
    bare_weights={'детский сад солнышко':1,'детский сад 5 солнышко':1}),
 mk('спортивный центр 7 небо', ['7 небо','7небо','спортивный центр 7 небо красноармейск'],
    ['https://www.openstreetmap.org/node/6559489285'], 1,
    'Частный зал йоги «7 небо» в северной части города, только OSM, второго источника нет → вес 1',
    kind='sport', status='confirmed_osm_only', ambiguous=True),
]

# ---------- УК / РСО ----------
objects += [
 mk('УК «Вектор»', ['ук вектор','ооо ук вектор','управляющая компания вектор','вектор красноармейск','krasno vektor'], [S['UK_VEKTOR'], tg(52943)], 2,
    'ООО «УК Вектор» (ИНН 5038097801), ул. Чкалова, 14; ~53 дома; 777-е место из 793 в рейтинге УК МО за III кв. 2026. Голое «Вектор» — многозначно (есть УК «Вектор Восток» в Омске — НЕ наша)', kind='uk', status='confirmed', address='ул. Чкалова, 14'),
 mk('УК «МКД Восток»', ['ук мкд восток','ук восток красноармейск','ооо ук мкд восток'], [S['UK_VOSTOK'], S['UK_VOSTOK2']], 2, 'обслуживает дома на пр-те Испытателей (№1,3,5,7,9,…), тел. 8 (496) 523-35-85; по агрегаторам (даты не указаны)', kind='uk', status='confirmed_aggregator'),
 mk('МУП «Пушкинские коммунальные системы» (ПКС)', ['муп пкс','пушкинские коммунальные системы','муп пушкинские коммунальные системы'], [tg(52621)], 1, 'принимает водоснабжение/канализацию Красноармейска от ООО «ТВС» (передача — декабрь 2026); обслуживает весь округ → низкий вес', kind='utility', status='confirmed', ambiguous=True),
 mk('ООО «ТВС»', ['ооо твс','твс красноармейск'], [tg(52621)], 2, 'до передачи в МУП ПКС — частный оператор холодной воды и канализации Красноармейска (с 09.2020)', kind='utility', status='confirmed'),
 mk('ООО «ТермоТрон»', ['термотрон','ооо термотрон'], [tg(52621)], 2, 'с 01.01.2026 тепло и горячая вода в Красноармейске (владелец с 08.2025 — «Теплоцентраль»)', kind='utility', status='confirmed'),
 mk('ООО «Теплоцентраль»', ['теплоцентраль красноармейск','ооо теплоцентраль'], [tg(52621)], 2, 'арендатор котельных с 2017', kind='utility', status='confirmed'),
 mk('МУП «Системы коммунальной инфраструктуры» (СКИ)', ['муп ски','системы коммунальной инфраструктуры'], [tg(52621)], 2, 'создано в 2009, банкрот с 2018', kind='utility', status='confirmed_historical'),
 mk('УК «Максимум Сервис»', ['ук максимум сервис'], [tg(52621)], 1, 'упоминается в истории коммунальных долгов (2011–2012)', kind='uk', status='historical', ambiguous=True),
 mk('КС «Городское хозяйство»', ['коммунальная служба городское хозяйство','кс городское хозяйство'], [S['RIAMO_SNOW']], 1, 'окружная служба; начальник — С. Каптилкин; обслуживает весь округ', kind='utility', status='confirmed', ambiguous=True),
]

# ---------- ЛЮДИ ----------
def person(name, variants, role, sources, weight, asof, note='', status='current', **kw):
    d = mk(name, variants, sources, weight, note, role=role, as_of=asof, status=status, **kw)
    if weight == 1: d['ambiguous'] = True
    return d
people = [
 person('Максим Валерьевич Красноцветов', ['максим красноцветов','красноцветов','м в красноцветов','красноцветов м в','глава пушкинского округа красноцветов'],
        'глава городского округа Пушкинский (в т.ч. Красноармейска)', [S['WIKI'], S['REGIONS_VOTE'], S['RIAMO_SNOW'].replace('kommunalnye-sluzhby-krasnoarmejska-usilili-rabotu-iz-za-snegopada','kommunalnye-sluzhby-krasnoarmejska-usilili-rabotu-iz-za-snegopada'), tg(52621)], 1, '2026-12',
        'руководит всем округом, не только городом → слабый признак; вес 1'),
 person('Ольга Викторовна Алексеева', ['ольга алексеева','алексеева о в','алексеева ольга викторовна','уполномоченный главы по красноармейску','уполномоченный главы красноармейск','уполномоченная главы красноармейск','ольга викторовна алексеева'],
        'уполномоченный главы г.о. Пушкинский по г. Красноармейск (а также пос. Царевское, пос. Лесной); депутат Совета депутатов г.о. Пушкинский (округ №1, 6 911 голосов, ЕР)',
        [S['TG_ALEKSEEVA'], S['WEBTM_VOTE'], tg(53467), S['NBO_VOTE']], 2, '2026-12', 'ПОДТВЕРЖДЕНО'),
 person('Дмитрий Кульков', ['дмитрий е кульков','кульков д е','д е кульков','депутат кульков'],
        'депутат Совета депутатов г.о. Пушкинский, избирательный округ №1 (Красноармейск), 7 704 голоса; голосовал на УИК №1149 в Красноармейском ГДК; отчество не установлено (инициалы «Д. Е.»)',
        [S['WEBTM_VOTE'], S['NBO_VOTE'], S['NEWSMOSOBL']], 2, '2026-09'),
 person('Михаил Сухарев', ['михаил м сухарев','сухарев м м','м м сухарев','депутат сухарев'],
        'депутат Совета депутатов г.о. Пушкинский, округ №1; голосовал на УИК №1149 в Красноармейске', [S['WEBTM_VOTE'], S['NBO_VOTE'], S['NEWSMOSOBL']], 2, '2026-09'),
 person('Александр Брынцев', ['брынцев а е','а е брынцев','александр е брынцев'], 'депутат Совета депутатов г.о. Пушкинский, округ №1 («Новые люди»), в составе 5-мандатного округа, включающего Красноармейск',
        [S['WEBTM_VOTE']], 1, '2026-09', 'связь именно с Красноармейском подтверждена только номером округа'),
 person('Михаил Борзых', ['борзых м н','м н борзых','михаил н борзых'], 'депутат Совета депутатов г.о. Пушкинский, округ №1 («Зелёные»)', [S['WEBTM_VOTE']], 1, '2026-09', 'то же ограничение, что у А. Брынцева'),
 person('Александр Легков', ['александр легков','легков александр','олимпийский чемпион легков'], 'олимпийский чемпион по лыжным гонкам, депутат Мособлдумы; учился в школе Красноармейска (ЦО №2)',
        [S['SCH2_REGIONS'], S['TG_ALEKSEEVA']], 1, '2026-04', 'известный человек; упоминается далеко за пределами города → вес 1'),
 person('Иван Иванович Богомолов', ['иван богомолов','богомолов и и','и и богомолов','главный врач мсч 154','начальник мсч 154'], 'начальник (главный врач) ФГБУЗ МСЧ №154 ФМБА России', [S['MSCH_HEAD'], tg(52877)], 2, '2026'),
 person('Татьяна Владимировна Комарова', ['татьяна комарова','комарова т в','т в комарова','директор гдк комарова'], 'директор МАУК «Красноармейский ГДК»', [S['GDK_ADM']], 2, 'по сайту ГДК (дата страницы не указана)', 'сайт krasnogdk.ru не датирует страницу; подтвердить перед использованием'),
 person('Лидия Ивановна Михайлова', ['лидия михайлова','михайлова л и','л и михайлова'], 'директор МБОУ «Центр образования №1»', [S['SCH1'], S['SCH1_CHECKO']], 2, 'с 2024-08-01 (по ЕГРЮЛ-агрегаторам)'),
 person('Елена Владимировна Горькая', ['елена горькая','горькая е в','е в горькая'], 'директор МБОУ «Центр образования №2»', [S['SCH2'], S['SCH2_REGIONS']], 2, '2026-09-01 (регионы.ру: линейка 1 сентября)'),
 person('Станислав Каптилкин', ['станислав каптилкин','каптилкин с'], 'начальник коммунальной службы «Городское хозяйство» (г.о. Пушкинский)', [S['RIAMO_SNOW']], 1, '2026-12-04'),
 person('Андрей Фрегатов', ['андрей фрегатов','фрегатов а','заместитель председателя общественной палаты фрегатов'], 'заместитель председателя Общественной палаты г.о. Пушкинский; ведёт ежемесячный мониторинг автобусов в Красноармейске', [S['PALATA_BUS'], S['PALATA_VOTE']], 1, '2026-12-04'),
 person('Александр Борисович Фёдоров', ['александр федоров глава красноармейска','а б федоров глава красноармейска','фёдоров а б'], 'бывший глава г.о. Красноармейск (избран в 08.2020, до объединения в 12.2020)', [S['WIKI']], 1, '2020', 'исторически', status='historical'),
 person('Кирилл Александрович Тимашков', ['кирилл тимашков','тимашков к а'], 'бывший глава г.о. Красноармейск (2018–2020)', [S['WIKI']], 1, '2020', 'исторически', status='historical'),
 person('Александр Иванович Овчинников', ['александр овчинников','овчинников а и'], 'бывший глава г.о. Красноармейск (2012–2017)', [S['WIKI']], 1, '2017', 'исторически', status='historical'),
]
people_unverified = [
 dict(name='елена дмитриевна романова', role='директор гимназии №6 (по агрегаторам)', sources=[S['GYM6']], reason='юрлицо гимназии №6 присоединено 03.05.2023; данные агрегаторов устарели', weight=0),
 dict(name='евгений алексеевич меринов', role='директор МФЦ Красноармейска (по nalogovaya.ru, без даты)', sources=['https://nalogovaya.ru/mfc/61372'], reason='страница агрегатора без даты; МФЦ переподчинён МФЦ г.о. Пушкинский', weight=0),
 dict(name='(начальник территориального управления Красноармейск)', role='НЕ НАЙДЕН', sources=[], reason='adm-pushkino.ru закрыт антибот-защитой (HTTP 200 → JS-challenge/403), в СМИ имя не названо. ВНИМАНИЕ: «Марат Петрович Синицын» из поисковой выдачи — начальник ТУ Красноармейского МУНИЦИПАЛЬНОГО ОКРУГА Челябинской области, к нашему городу НЕ относится', weight=0),
 dict(name='директора УК «Вектор» и «МКД Восток»', role='НЕ НАЙДЕНЫ', sources=[], reason='ГИС ЖКХ/реформа ЖКХ недоступны из песочницы; в открытых страницах имён нет', weight=0),
]

# ---------- ТРАНСПОРТ ----------
def route(num, title, extra, weight, note, sources, **kw):
    vs = [f'автобус {num}', f'{num} автобус', f'маршрут {num}', f'маршрут {num} красноармейск', f'автобус {num} красноармейск', f'маршрутка {num}', f'{num} маршрут', f'№{num}'] + extra
    d = mk(f'маршрут {num}', vs, sources, weight, note, route=str(num), title=title, operator='ГУП МО «Мострансавто»', **kw)
    d['variants'] = [v for v in d['variants'] if v != norm(f'№{num}')]   # голый номер не используем
    if weight == 1: d['ambiguous'] = True
    return d
transport_routes = [
 route(21, 'Красноармейск — Пушкино (автостанция)', ['автобус номер 21'], 1, 'ПОДТВЕРЖДЕНО (ноябрь 2026: 22 отменённых рейса); номер 21 есть в десятках городов → вес 1', [S['PALATA_BUS'], S['WIKI'], S['REGIONS_BUS2024']], status='confirmed'),
 route(23, 'Красноармейск — Ивантеевка (ст.)', [], 1, 'ПОДТВЕРЖДЕНО (мониторинг палаты 11.2026)', [S['PALATA_BUS'], S['WIKI']], status='confirmed'),
 route(43, 'Красноармейск — Путилово — Фёдоровское — Барково — Михайловское', ['автобус 43 михайловское'], 1, 'ПОДТВЕРЖДЕНО (обращений в 11.2026 не было)', [S['PALATA_BUS'], S['WIKI'], S['REGIONS_BUS2024']], status='confirmed'),
 route(317, 'Красноармейск — Москва (м. ВДНХ)', ['317 й автобус', 'автобус вднх красноармейск', 'автобус 317 вднх'], 2, 'ПОДТВЕРЖДЕНО; в OSM — relation 2107516/2107517; маршрут ходит ежедневно кроме сб, вс (protransport); номер 317 уникальнее → вес 2', [S['PALATA_BUS'], S['WIKI'], S['OSM_REL317'], S['PROTRANSPORT317'], S['REGIONS_BUS2024'], tg(53575)], status='confirmed'),
]
transport_routes_unverified = [
 dict(route='745', sources=[tg(53075)], reason='читатель Крафта пишет «автобус 745» от Медсанчасти (24.11.2026); маршрут и его принадлежность не подтверждены'),
]
# Маршруты 35, 7 и 12: заказчик 06.12.2026 подтвердил, что их в городе нет. В справочник не включаются (см. sources.md).
def stop(name, variants, weight, note, sources, **kw):
    d = mk(name, variants, sources, weight, note, **kw)
    if weight == 1: d['ambiguous'] = True
    return d
transport_stops = [
 stop('ДК им. Строгалина', ['остановка дк строгалина','остановка дк им строгалина','дк строгалина остановка'], 3, 'остановка 317 и др.', [osmn(3677252183), S['PROTRANSPORT317']]),
 stop('НИИ Геодезия', ['остановка нии геодезии','остановка нии геодезия'], 3, 'остановка маршрута 21 (мониторинг 11.2026)', [S['PALATA_BUS']]),
 stop('Микрорайон Северный', ['остановка микрорайон северный','остановка мкр северный'], 3, '', [osmn(3670573055)]),
 stop('Поворот на медсанчасть', ['остановка поворот на медсанчасть','остановка по требованию медсанчасть'], 3, '', [osmn(3670576680), S['PROTRANSPORT317']]),
 stop('пос. УКС', ['остановка пос укс','остановка укс','остановка укса'], 3, 'на маршруте 317 называется «УКСа»', [osmn(3677261336), S['PROTRANSPORT317']]),
 stop('Горсовет', ['остановка горсовет'], 1, 'остановка у администрации (Чкалова, 25); название «Горсовет» встречается во многих городах', [osmn(3677256268), S['PROTRANSPORT317']]),
 stop('Бани', ['остановка бани','остановка баня'], 1, 'в OSM «Бани», на 317 — «Баня»; многозначно', [osmn(3670580630), S['PROTRANSPORT317']]),
 stop('Детская поликлиника', ['остановка детская поликлиника'], 1, 'многозначно', [osmn(3670584343), S['PROTRANSPORT317']]),
 stop('Улица Свердлова (остановка)', ['остановка улица свердлова','остановка ул свердлова'], 1, 'многозначно', [osmn(3670565618), S['PROTRANSPORT317']]),
 stop('Красноармейск (Рынок)', ['остановка красноармейск рынок','остановка рынок красноармейск','конечная красноармейск рынок'], 2, 'конечная/начальная остановка маршрутов в сторону Пушкино и Москвы', [osmn(765837720), S['PROTRANSPORT317']]),
 stop('Автовокзал Красноармейск (остановка)', ['остановка автовокзал красноармейск','остановка автостанция красноармейск'], 3, '', [osmw(100784524), S['RTING_STATION']]),
 stop('Балсуниха (остановка)', ['остановка балсуниха'], 2, 'остановка 317 между ДК Строгалина и д. Лепёшки', [S['PROTRANSPORT317']]),
]

# ---------- СИНОНИМЫ ----------
synonyms = [
 mk('красик', ['красике','красику','красика','в красике','из красика','красиком'], [tg(50608), tg(50053), tg(49453), 'https://ru.wikipedia.org/wiki/Красноармейск_(Московская_область) (домен kracik.ru в карточке города)'], 2,
    'ПОДТВЕРЖДЕНО употреблением: жители в Telegram «Красноармейский Крафт» (24.09.2026 «в Красике»; 09.09.2026 «Привет Красику»; 28.08.2026 «в Красик»); домен местного портала kracik.ru. «Красик» — ещё и фамилия/имя → вес 2, без связки с городом не используем как единственный признак', kind='colloquial', status='confirmed'),
 mk('красноармеевцы', ['красноармеевец','красноармеевцев','красноармеевцам'], [S['WIKI']], 2, 'демоним по Wikipedia («красноарме́евцы, красноарме́евец»); не путать с «красноармейцы» (бойцы Красной Армии)', kind='demonym', status='confirmed'),
 mk('красноармейка (жители красноармейска)', ['красноармейский крафт','красноармейская школа искусств','красноармейская картинная галерея'], [S['TG_KRAFT'], tg(53467)], 2, 'прилагательное «красноармейский» + городская организация: слабая форма, не включена как самостоятельный признак', kind='adjective', status='note_only', ),
 mk('крас', ['в крас','из крас'], [], 0, 'НЕ ПОДТВЕРЖДЕНО: форма «крас» указана заказчиком, в источниках (Telegram «Красноармейский Крафт», Wikipedia, VK-паблики) не встречена; вес 0 = выключено', kind='colloquial', status='unverified'),
]
synonyms = [s for s in synonyms if s['name'] != norm('красноармейка (жители красноармейска)')]

# ---------- НАЗВАНИЕ ГОРОДА ----------
town_names = [
 mk('красноармейск', ['г красноармейск','город красноармейск','красноармейске','красноармейска','красноармейску','красноармейском'], [S['WIKI'], S['OSM_TOWN']], 2,
    'голое название города — многозначно (Саратовская обл., ДНР и др.) → вес 2; с контекстом ниже — 5', kind='town', bare_weight=2),
 mk('красноармейск московская область', ['красноармейск мо','красноармейск подмосковье','красноармейск пушкинский округ','красноармейск пушкинский городской округ','красноармейск пушкино','красноармейск г о пушкинский','красноармейск городской округ пушкинский','подмосковный красноармейск','красноармейск 37 км от мкад','красноармейске московской области','красноармейска московской области','красноармейске подмосковье','красноармейска подмосковье','красноармейске мо','красноармейск мос обл','красноармейск моск обл'], [S['WIKI']], 5, 'город в Пушкинском г.о., на р. Воре, 37 км к СВ от МКАД', kind='town_context'),
]

identifiers = [
 mk('141290', ['индекс 141290','141290 красноармейск'], [S['WIKI'], S['ADM_GOSREGION']], 3, 'почтовый индекс (центр, ул. Чкалова)', kind='postcode'),
 mk('141292', ['индекс 141292','141292 красноармейск'], [S['WIKI'], S['MFC_GOSREGION'], S['MSCH']], 3, 'почтовый индекс (мкр. Северный, пр-т Испытателей)', kind='postcode'),
 mk('49653', ['+7 49653','8 49653','код 49653'], [S['WIKI']], 3, 'междугородный код города (старый формат (496)5xx-xx-xx → городские номера вида 538-xx-xx, 588-xx-xx); для телефонов используйте regex, см. match.py', kind='phone_prefix'),
 mk('496 538', ['496538','8496538','7496538','8 496 538','+7 496 538'], [S['MSCH'], S['GDK_ADDR']], 2, 'АТС Красноармейска: (496) 538-xx-xx (МСЧ-154, ГДК, школы). Используйте как регулярку (496)\\s*538 — см. match.py', kind='phone_prefix'),
]

# ---------- ИСКЛЮЧЕНИЯ ----------
EXC_W = -5
exclusions = [
 mk('красноармейск донецкая область', ['красноармейск днр','красноармейск донбасс','красноармейск донецк','красноармейск украина','красноармейск покровск','бывший красноармейск','бывшего красноармейска','красноармейск бои','красноармейское направление','красноармейском направлении','красноармейского направления','красноармейско димитровская агломерация','покровское направление','красноармейск мирноград'],
    [S['WIKI_DAB'], 'https://ru.wikipedia.org/wiki/Покровск_(Донецкая_область)'], EXC_W,
    'ЛОВУШКА: «Красноармейск» (Донецкая обл.) — до 2016 г. официальное название Покровска; российские источники и сводки продолжают называть его Красноармейском («Красноармейское направление»). Заказчик написал «бывший Покровск» — наоборот: Покровск — бывший Красноармейск', kind='ukraine_pokrovsk'),
 mk('покровск', ['покровска','покровске','покровску','покровском','мирноград','мирнограда','мирнограде','димитров','димитрова','димитрове','красноармейско димитровская агломерация'],
    [S['WIKI_DAB'], 'https://ru.wikipedia.org/wiki/Покровск_(Донецкая_область)'], EXC_W, 'жёсткие маркеры того же контекста: Покровск (быв. Красноармейск), Мирноград (быв. Димитров)', kind='ukraine_pokrovsk'),
 mk('днр', ['донецкая народная республика','донецкая область','донецкой области','донецкой народной республики','донбасс','донбассе','донбасса','всу','сво','спецоперация','линия боевого соприкосновения','лбс','донецк','донецке'],
    [S['WIKI_DAB']], -2, 'мягкие маркеры (могут встречаться и в подмосковных новостях о помощи, поэтому штраф меньше)', kind='ukraine_soft'),
 mk('пушилин', ['денис пушилин','дениса пушилина','пушилина','пушилине','пушилину','пушилиным'],
    [S['WIKI_DAB']], EXC_W, 'Денис Пушилин — глава ДНР; «Красноармейск» рядом с ним — Покровск, не город Пушкинского округа', kind='ukraine_pokrovsk'),
 mk('красноармейск саратовская область', ['красноармейск саратов','красноармейск саратовской','красноармейске саратовской области','красноармейска саратовской области','красноармейский район саратовской области','красноармейск энгельс','красноармейск саратовская'], [S['WIKI_DAB']], EXC_W, 'Красноармейск Саратовской обл. (~20 тыс. жит.)', kind='saratov'),
 mk('красноармейск волгоград', ['красноармейский район волгограда','красноармейск сарепта','красноармейск волгоградская'], [S['WIKI_DAB']], EXC_W, 'Красноармейск — бывш. Сарепта (Волгоград); Красноармейский район Волгограда', kind='volgograd'),
 mk('красноармейск казахстан', ['красноармейск тайынша','красноармейск северо казахстанская'], [S['WIKI_DAB']], EXC_W, 'Красноармейск — до 1997 название Тайынши', kind='kz'),
 mk('красноармейский район', ['красноармейского района','красноармейском районе','красноармейский муниципальный округ','красноармейского муниципального округа','красноармейский округ челябинская область','красноармейский район челябинской области','красноармейский район краснодарского края','красноармейский район чувашии','красноармейский район красноярск','красноармейском районе краснодарского края'],
    [S['WIKI_DAB']], -3, 'ЛОВУШКА: Красноармейские районы/округа есть в Челябинской обл., Краснодарском крае, Чувашии, Саратовской обл., Волгограде и др.; наш Красноармейск — НЕ район (в составе г.о. Пушкинский с 2020/21)', kind='districts_elsewhere'),
 mk('красноармейская улица', ['красноармейской улице','красноармейскую улицу','красноармейская ул','ул красноармейская','красноармейский проспект','красноармейский переулок','красноармейская набережная'], [S['WIKI_DAB']], -1, 'улицы с таким именем есть почти в каждом городе; прилагательное «красноармейский» ≠ название города; в самом городе такой улицы нет', kind='generic_adjective'),
 mk('красноармейск ялта', ['ялта красноармейск'], [S['WIKI_DAB']], EXC_W, 'так назывался г. Ялта в 1921–1922', kind='historic_other'),
]
# соседние населённые пункты округа: НЕ включены в справочник, но служат «сдерживающим» контекстом для слабых (вес 1) совпадений
neighbors = [
 'пушкино','ивантеевка','софрино','правдинский','зеленоградский','ашукино','царево','царевское','лесной','лепёшки','лепешки','барково','путилово','федоровское','михайловское','братовщина','новое костино','тарасовка','мамонтовка','клязьма','лесной городок','щёлково','щелково','сергиев посад','королёв','мытищи','красноармейск 2'
]
neighbors = sorted({norm(n) for n in neighbors if n != 'красноармейск 2'})

# ---------- ДВУСМЫСЛЕННЫЕ (сводка) ----------
allsec = dict(streets=streets, districts=districts, objects=objects, people=people, transport_routes=transport_routes,
              transport_stops=transport_stops, synonyms=synonyms, town_names=town_names, identifiers=identifiers)
ambiguous = []
for cat, items in allsec.items():
    for it in items:
        if it.get('ambiguous') or it.get('weight') == 1:
            ambiguous.append(dict(name=it['name'], category=cat, weight=it['weight'], rule='считать только вместе с ≥1 уникальным признаком или с ≥2 разными слабыми признаками и без названий соседних НП', note=it.get('note','')))

# ---------- метаданные ----------
meta = dict(
 town='Красноармейск', region='Московская область', district='городской округ Пушкинский (с 12.2020; до этого — г.о. Красноармейск)',
 population=dict(value=26746, year=2025, source=S['WIKI']), on_river='Воря (левый приток Клязьмы)', distance_from_mkad_km=37,
 oktmo='46758000011 (по Wikipedia; значение до объединения г.о. относилось к г.о. Красноармейск — проверить по ОКТМО перед использованием в учётных системах)', okato='46458511000',
 postcodes=['141290','141292'], phone_code='+7 49653 (городские: (496) 538-xx-xx, 588-xx-xx)',
 coordinates=dict(center_lat=56.1229, center_lon=38.1461, bbox_lat_lon=[56.0945947, 38.1123677, 56.1343532, 38.1609078], source='OSM way 157532237 (Nominatim)', polygon='raw/poly.txt (44 точки)'),
 wikidata='Q155541', generated='2026-12-06', generator='build.py (+raw/*)',
 weights=dict(note='3 — уникальный признак; 2 — вероятный; 1 — многозначный (учитывать только в связке); 0 — выключено (не подтверждено); отрицательные — исключения', threshold_default=3),
 name_forms='name — нормализованное (lowercase, ё→е, аббревиатуры раскрыты); variants — альтернативные формы (в т.ч. сокращения: ул., пр-т, пр-кт, пер., туп., пр., ш., пл., б-р)',
 caveats=['Адреса/названия из агрегаторов (gosregion, goodschools, spravochnika и др.) не датированы',
          'adm-pushkino.ru, kracik.ru, library.krasno.ru отдавали боту антибот-ответ/ошибку — данные с них взяты из поисковых выдержек и зеркал (см. sources.md)',
          'OSM-имена улиц без второго источника помечены «только OSM»'],
)

geocoder = collections.OrderedDict()
geocoder['metadata'] = meta
geocoder['town_names'] = town_names
for k in ['streets','districts','objects','people','transport_routes','transport_stops','synonyms','identifiers']:
    geocoder[k] = allsec[k]
geocoder['ambiguous'] = ambiguous
geocoder['exclusions'] = dict(markers=exclusions, neighbor_settlements=dict(
    rule='НЕ включены в справочник. Если в тексте встречается соседний НП, слабые (вес 1) совпадения игнорируются; сильные остаются.', names=neighbors,
    note='Лепёшки (дер. к ЮЗ от города), Царёво (ул. Трудопосёлок — не путать с ул. Трудовой поселок в городе), Лесной (Кощейково) — отдельные НП, которые обслуживает тот же уполномоченный главы. Часть улиц западнее полигона OSM (Первомайская, Лесная, Ватутина и др.) включена по списку mapdata.ru как улицы Красноармейска, но помечена как пограничная (вес 1)'))
geocoder['unverified'] = dict(people=people_unverified, transport_routes=transport_routes_unverified,
    objects=[o for o in objects if o['weight'] == 0] , synonyms=[s for s in synonyms if s['weight'] == 0])
json.dump(geocoder, open(os.path.join(HERE, 'geocoder.json'), 'w'), ensure_ascii=False, indent=1)

# ---------- плоский формат ----------
def flat_items(items):
    out = []
    for it in items:
        if it['weight'] <= 0: continue
        out += [it['name']] + it['variants'] + it.get('bare_variants', [])
    return sorted(set(out))
flat = {k: flat_items(v) for k, v in allsec.items()}
flat['ambiguous'] = sorted({a['name'] for a in ambiguous})
flat['exclusions'] = sorted({x for e in exclusions for x in [e['name']] + e['variants']})
flat['neighbor_settlements'] = neighbors
json.dump(flat, open(os.path.join(HERE, 'geocoder_flat.json'), 'w'), ensure_ascii=False, indent=1)

cnt = {k: len(v) for k, v in allsec.items()}
cnt['ambiguous'] = len(ambiguous); cnt['exclusions'] = len(exclusions)
cnt['flat_strings'] = {k: len(v) for k, v in flat.items()}
print(json.dumps(cnt, ensure_ascii=False, indent=1))
