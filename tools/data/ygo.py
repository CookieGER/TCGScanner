"""Baut aus den Daten von YGOPRODeck die Zeilen für den Katalog von Yu-Gi-Oh!.

Kennt weder Datenbank noch Netz. Eine Karte ist ein Druck mit seiner Setnummer: ygo:lob-001 ist LOB-DE001 und LOB-EN001.
Die Seltenheiten desselben Drucks sind seine Ausführungen, denn Cardmarket führt jede als eigenes Produkt. Die Kürzel
(ultra-rare) übersetzt die App in spiele.js.
"""
import collections
import hashlib
import json
import math
import re
from pathlib import Path

PREFIX = 'ygo:'
# Die Reihenfolge entscheidet, welches Produkt zu welcher Seltenheit gehört (siehe products_of).
RARITIES = ['Common', 'Short Print', 'Super Short Print', 'Normal Parallel Rare', 'Duel Terminal Normal Parallel Rare', 'Rare',
            'Duel Terminal Rare Parallel Rare', 'Starfoil Rare', 'Mosaic Rare', 'Shatterfoil Rare', 'Super Rare', 'Super Parallel Rare',
            'Duel Terminal Super Parallel Rare', 'Ultra Rare', 'Overframe Ultra Rare', 'Ultra Parallel Rare', 'Duel Terminal Ultra Parallel Rare', 'Gold Rare',
            'Premium Gold Rare', 'Platinum Rare', "Ultra Rare (Pharaoh's Rare)", 'Secret Rare', 'Gold Secret Rare', 'Extra Secret Rare', 'Ultra Secret Rare',
            'Ultimate Rare', "Collector's Rare", 'Prismatic Secret Rare', 'Platinum Secret Rare', 'Quarter Century Secret Rare',
            'Ghost/Gold Rare', 'Ghost Rare', 'Starlight Rare', 'Grand Master Rare', '10000 Secret Rare']
RANK = {r.lower(): (i, r) for i, r in enumerate(RARITIES)}
RANK |= {'starfoil': RANK['starfoil rare'], 'extra secret': RANK['extra secret rare']}
CODE = re.compile(r'^([A-Z0-9]+)-(EN|E|)((?!PT)[A-Z]*\d+[A-Z]*)$')   # ohne portugiesische Drucke
KINDS = [('Skill', 'skill', 'Fähigkeit'), ('Token', 'token', 'Spielmarke'), ('Spell', 'spell', 'Zauber'), ('Trap', 'trap', 'Falle')]
EXTRA = ('fusion', 'synchro', 'xyz', 'link')
ATTRIBUTES = {'DARK': 'Finsternis', 'LIGHT': 'Licht', 'EARTH': 'Erde', 'WATER': 'Wasser', 'FIRE': 'Feuer', 'WIND': 'Wind', 'DIVINE': 'Göttlich'}
# Overframes: Das Motiv reicht über den Rahmen hinaus. Drucke unter „extra“ gibt es als Ultra Rare mit und ohne Rahmen, YGOPRODeck
# trennt das nicht. Unter „ultra“ sind Ultra und Starlight Rare Overframes, unter „only“ alle Ausführungen. Dazu das Bild bei Yugipedia.
OVERFRAMES = json.loads((Path(__file__).parent / 'overframe.json').read_text())
OVERFRAME_PICTURES = {f'of-{code}': name for group in OVERFRAMES.values() for code, name in group.items()}
LIMITS = {'Forbidden': 0, 'Banned': 0, 'Limited': 1, 'Semi-Limited': 2}


def key(name):
    """Name ohne Zusätze und Satzzeichen, zum Vergleich mit Cardmarket."""
    return re.sub(r'[^a-z0-9]', '', re.sub(r'\s*\((V\.\d+|[^)]*Rare[^)]*)\)', '', name).lower())


def rarity_of(name):
    """Rang und Schreibweise. In dem Feld stehen gelegentlich Notizen wie „New artwork“, die keine Seltenheit sind."""
    return RANK.get((name or '').strip().lower())


def overframe_url(picture):
    name = OVERFRAME_PICTURES[picture]
    h = hashlib.md5(name.encode()).hexdigest()
    return f'https://img.yugipedia.com/{h[0]}/{h[:2]}/{name}'


def with_overframes(cards):
    out = []
    for c in cards:
        sets, known = c.get('card_sets') or [], set()
        for s in list(sets):
            m = CODE.match(s['set_code'])
            code = m and f'{m[1]}-{m[3]}'.lower()
            if code in OVERFRAMES['extra'] and code not in known:
                known.add(code)
                sets = [*sets, {**s, 'set_rarity': 'Overframe Ultra Rare'}]
        out.append({**c, 'card_sets': sets} if known else c)
    return out


def products_of(cards, products, guide):
    """Ordnet jedem Druck (Setname, Karte, Seltenheit) ein Cardmarket-Produkt zu: {(set, key, rarity): idProduct}.

    Cardmarket nennt in der freien Liste weder Setnamen noch Seltenheit. Das Set verrät sein Inhalt. Hat eine Karte darin
    mehrere Seltenheiten, sind die Produkte nach Seltenheit geordnet, meist aufsteigend, in manchen Sets absteigend. Welche
    Richtung gilt, zeigen die Preise. Passt beides nicht, bleibt die Karte ohne Preis: lieber keiner als ein falscher.
    """
    shelf, where = collections.defaultdict(lambda: collections.defaultdict(list)), collections.defaultdict(set)
    for p in products:
        shelf[p['idExpansion']][key(p['name'])].append(p['idProduct'])
        where[key(p['name'])].add(p['idExpansion'])
    sets = collections.defaultdict(lambda: collections.defaultdict(set))
    for c in cards:
        for s in c.get('card_sets') or []:
            if rarity := rarity_of(s['set_rarity']):
                sets[s['set_name']][key(c['name'])].add(rarity)
    trend = {g['idProduct']: g['trend'] for g in guide if g.get('trend')}
    pairs, several, single = {}, [], collections.defaultdict(list)
    for name, content in sets.items():
        score = collections.Counter(e for k in content for e in where[k])
        best = max(((n / (len(content) + len(shelf[e]) - n), e) for e, n in score.items()), default=(0, 0))
        # Duel Terminal 6a und 6b liegen bei Cardmarket in einem Set, deshalb darf ein größeres Set auch nur ein Teil sein.
        if best[0] <= .5 and not (len(content) >= 20 and score[best[1]] >= .95 * len(content) and best[0] >= .3):
            continue
        for k, rarities in content.items():
            ids, rarities = sorted(shelf[best[1]].get(k, [])), sorted(rarities)
            if len(ids) != len(rarities):
                continue
            if len(ids) == 1:
                pairs[name, k, rarities[0][1]] = ids[0]
                if ids[0] in trend:
                    single[rarities[0]].append(math.log(trend[ids[0]]))
            else:
                several.append((name, k, rarities, ids))
    usual = {r: sorted(v)[len(v) // 2] for r, v in single.items() if len(v) >= 5}
    # Spricht der Zusammenhang zwischen üblichem und tatsächlichem Preis für diese oder für die umgekehrte Reihenfolge?
    votes = collections.defaultdict(list)
    for name, k, rarities, ids in several:
        if all(r in usual for r in rarities) and all(i in trend for i in ids):
            middle = sum(usual[r] for r in rarities) / len(rarities)
            votes[name].append(sum((usual[r] - middle) * (math.log(trend[up]) - math.log(trend[down]))
                                   for r, up, down in zip(rarities, ids, ids[::-1])))
    for name, k, rarities, ids in several:
        found = votes[name]
        total, spread = sum(found), sum(v * v for v in found) ** .5
        if total >= -spread:   # ohne klaren Gegenbeweis gilt die gewöhnliche Reihenfolge
            order = ids
        elif len(found) >= 3 and total < -2 * spread:
            order = ids[::-1]
        else:
            continue
        for rarity, product in zip(rarities, order):
            pairs[name, k, rarity[1]] = product
    return pairs


def kind_of(card):
    kind = next(((k, label) for word, k, label in KINDS if word in card['type']), None)
    return kind or (('extra' if card['frameType'].startswith(EXTRA) else 'monster'), 'Monster')


def german_names(cards, german, others):
    """Deutsche Namen je Karte: zuerst die von YGOPRODeck, dem sie seit Herbst 2022 meist fehlen, sonst die von yaml-yugi."""
    names, by_id, by_password, by_name = {c['id']: c['name'] for c in german}, {}, {}, {}
    for o in others:
        if name := (o.get('name') or {}).get('de'):
            by_id[o.get('konami_id')] = by_password[o.get('password')] = by_name[o['name'].get('en')] = name
    by_id.pop(None, None)
    for c in cards:
        konami = (c.get('misc_info') or [{}])[0].get('konami_id')
        if c['id'] not in names and (name := by_id.get(konami) or by_password.get(c['id']) or by_name.get(c['name'])):
            names[c['id']] = name
    return names


def rows(cards, names_de, set_list, products, guide):
    """Liefert sets, set_texts, cards, card_texts, card_variants und card_rules."""
    cards = with_overframes(cards)
    pairs = products_of(cards, products, guide)
    dates = {s['set_name']: s.get('tcg_date') for s in set_list}
    prints, titles, by_id = {}, collections.defaultdict(collections.Counter), {}
    for c in cards:
        for s in c.get('card_sets') or []:
            if m := CODE.match(s['set_code']):
                by_id[c['id']] = c
                titles[m[1]][s['set_name']] += 1
                prints.setdefault((m[1], m[3]), {}).setdefault(c['id'], []).append((m[2], s))
    card_rows, texts, variants, rules, count = [], [], [], [], collections.Counter()
    for (code, number), found in prints.items():
        # Europäische Drucke (LOB-E003) tragen manchmal dieselbe Zahl wie ein anderer Druck und behalten dann ihr E.
        order = sorted(found, key=lambda i: (min(('EN', '', 'E').index(r) for r, _ in found[i]), i))
        for place, cid in enumerate(order):
            c = by_id[cid]
            shown = number if place == 0 else ''.join([found[cid][0][0], number, chr(96 + place) if found[cid][0][0] != 'E' else ''])
            card_id = f'{PREFIX}{code.lower()}-{shown.lower()}'
            count[code] += 1
            digits = re.search(r'\d+', number)
            letters = re.match(r'[A-Z]*', number)[0]
            place_in_set = int(digits[0][:6]) + (100000 * (1 + ord(letters[0]) - 65) if letters else 0)
            card_rows.append((card_id, PREFIX + code.lower(), shown, place_in_set, [], None, None))
            editions = {}
            for _, s in found[cid]:
                rank = rarity_of(s['set_rarity'])
                label = rank[1] if rank else None
                # Hier nennt Cardmarket die gewöhnliche Secret Rare vor dem Overframe in Ultra Rare.
                if f'{code}-{number}'.lower() in OVERFRAMES['ultra']:
                    label = {'Secret Rare': 'Ultra Rare', 'Ultra Rare': 'Secret Rare'}.get(label, label)
                product = pairs.get((s['set_name'], key(c['name']), label)) if rank else None
                old = editions.get(rank)
                # Steht ein Druck in mehreren Listen (etwa Special Edition), zählt der Preis des Hauptsets.
                if old is None or product and (not old[1] or titles[code][s['set_name']] > titles[code][old[0]]):
                    editions[rank] = (s['set_name'], product)
            if len(editions) > 1:
                editions.pop(None, None)
            for rank in sorted(editions, key=lambda r: r or (-1, '')):
                label = rank[1] if rank else None
                slug = re.sub(r'[^a-z0-9]+', '-', label.lower()).strip('-') if label else 'normal'
                variants.append((card_id, slug, slug, None, [], None, None, editions[rank][1], 'main', True))
            kind, category = kind_of(c)
            rarity = ' / '.join(r[1] for r in sorted(r for r in editions if r)) or None
            types = [ATTRIBUTES[c['attribute']]] if c.get('attribute') in ATTRIBUTES else []
            image = f"ygo:{c['card_images'][0]['id']}"
            # Ohne bekannten deutschen Namen steht hier der englische, sonst fehlte die Karte in der deutschen Übersicht.
            de = names_de.get(cid) or c['name']
            texts.append((card_id, 'en', c['name'], category, rarity, types, image, [de] if de != c['name'] else []))
            texts.append((card_id, 'de', de, category, rarity, types, image, [c['name']] if de != c['name'] else []))
            info, ban = (c.get('misc_info') or [{}])[0], (c.get('banlist_info') or {}).get('ban_tcg')
            if kind not in ('token', 'skill'):
                traits = ['extra'] if kind == 'extra' else []
                if ban in LIMITS:
                    traits.append(f'max:{LIMITS[ban]}')
                # Decklisten nennen auch die Nummern anderer Motive derselben Karte.
                traits += [f"alt:{p['id']}" for p in c['card_images'] if p['id'] != cid]
                treated = info.get('treated_as') or c['name']
                rules.append((card_id, f'yugioh:{cid}', treated, kind, traits, ['advanced'] if 'TCG' in (info.get('formats') or []) else []))
    set_rows, set_texts = [], []
    for code, names in titles.items():
        name = names.most_common(1)[0][0]
        set_rows.append((PREFIX + code.lower(), 'yugioh', None, code, dates.get(name), None, count[code]))
        for lang in ('de', 'en'):
            set_texts.append((PREFIX + code.lower(), lang, name.replace('&apos;', "'"), series_of(name, count[code]), None, []))
    return set_rows, set_texts, card_rows, texts, variants, rules


def series_of(name, size):
    low = name.lower()
    for words, label in ((('speed duel',), 'Speed Duel'), (('structure deck', 'starter deck', 'starter set', 'super starter'), 'Decks'),
                         (('tin', 'mega pack', 'mega-pack'), 'Tins'), (('promo', 'participation', 'prize', 'league', 'tournament pack', 'championship', 'premiere', 'sneak peek', 'shonen', 'magazine'), 'Promos')):
        if any(re.search(rf'\b{re.escape(w)}', low) for w in words):
            return label
    return 'Erweiterungen' if size >= 40 else 'Sonderprodukte'
