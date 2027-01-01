"""Baut aus den Dateien von LorcanaJSON (deutsch und englisch) die Zeilen für den Katalog.

Kennt weder Datenbank noch Netz. IDs entstehen aus dem Aufdruck: lor:9-42 ist Karte 42 aus Set 9,
lor:P1-27 Karte 27 der ersten Promo-Reihe. Promos stehen bei LorcanaJSON im Set ihrer Zeit, hier in eigenen Sets.
"""
import hashlib
import re

PREFIX = 'lor:'
PROMOS = {
    'P1': 'Promo-Reihe 1', 'P2': 'Promo-Reihe 2', 'P3': 'Promo-Reihe 3', 'P4': 'Promo-Reihe 4',
    'C1': 'Challenge-Promos 1', 'C2': 'Challenge-Promos 2', 'CC1': 'Curator’s Collection', 'D23': 'D23 Collection',
    'DIS': 'Disney-Parks-Promos',
}
# Nachdrucke älterer Karten würden diese Reihen sonst an den Anfang rücken.
STARTED = {'P2': '2024-08-23', 'P3': '2025-09-05'}
# Die englischen Zeilen bekommen wie bei Pokémon die deutschen Begriffe, sonst zerfallen Filter und Statistik.
RARITIES = {'Common': 'Gewöhnlich', 'Uncommon': 'Ungewöhnlich', 'Rare': 'Selten', 'Super Rare': 'Episch', 'Legendary': 'Legendär',
            'Enchanted': 'Verzaubert', 'Epic': 'Mythisch', 'Iconic': 'Ikonisch', 'Special': 'Speziell'}
INKS = {'Amber': 'Bernstein', 'Amethyst': 'Amethyst', 'Emerald': 'Smaragd', 'Ruby': 'Rubin', 'Sapphire': 'Saphir', 'Steel': 'Stahl'}
KINDS = {'Character': ('character', 'Charakter'), 'Action': ('action', 'Aktion'), 'Item': ('item', 'Gegenstand'), 'Location': ('location', 'Ort')}
FORMATS = {'Core': 'core', 'Infinity': 'infinity'}


def variants_of(card_id, card):
    """Normal und Foil teilen sich bei Cardmarket ein Produkt, der Foil-Preis steht in den Foil-Spalten."""
    product = card['externalLinks'].get('cardmarketId')
    types = card['foilTypes']
    # Regenbogensäulen gibt es zusätzlich zur gewöhnlichen Foil, dafür nennt die Quelle keinen eigenen Preis.
    extra = 'RainbowPillars' in types and len(types) > 1
    foils = [t for t in types if t != 'None' and not (extra and t == 'RainbowPillars')]
    out, single = [], len(('None' in types) * [1] + foils[:1]) == 1
    if 'None' in types:
        out.append((card_id, 'normal', 'normal', None, [], None, None, product, 'main', single))
    if foils:
        out.append((card_id, 'foil', 'foil', None, [], None, None, product, 'foil', single))
    if extra:
        out.append((card_id, 'foil-rainbow', 'foil', None, ['Regenbogen'], None, None, None, 'foil', False))
    return out


def place(card):
    """Set, Nummer und Aufdruck einer Karte."""
    printed = re.match(r'(\d+)([a-zA-Z]?)/(\w+)', card['fullIdentifier'])
    number = str(card['number']) + (card.get('variant') or (printed[2] if printed else '')).lower()
    return card.get('promoGrouping') or card['setCode'], number, printed


def foil_masks(german, english, known):
    """Adressen der Bilder, auf denen die Folie weiß ist: (card_id, lang, url). known: die übernommenen Karten."""
    de, out = {c['id']: c for c in german['cards']}, {}
    for c in sorted(english['cards'], key=lambda c: (c['id'] not in de, c['id'])):
        card_id = '{}{}-{}'.format(PREFIX, *place(c)[:2])
        for lang, own in (('de', de.get(c['id'])), ('en', c)):
            url = own and set(own.get('foilTypes') or []) - {'None'} and own['images'].get('foilMask')
            if url and card_id in known:
                out.setdefault((card_id, lang), url)
    return [(*key, url) for key, url in out.items()]


def rows(german, english):
    """Liefert sets, set_texts, cards, card_texts, card_variants, card_rules und die übersprungenen Karten."""
    de = {c['id']: c for c in german['cards']}
    cards, texts, variants, rules, skipped = {}, [], [], [], []
    sets = {}   # Set -> Karten, Aufdruck der Gesamtzahl, Erscheinungstag
    # Trägt ein Aufdruck zwei Karten (26/P2 in zwei englischen Fassungen), gilt die, die es auch auf Deutsch gibt.
    for c in sorted(english['cards'], key=lambda c: (c['id'] not in de, c['id'])):
        g = de.get(c['id'])
        code, number, printed = place(c)
        card_id = f'{PREFIX}{code}-{number}'
        if card_id in cards:
            skipped.append(f"{card_id} {c['fullName']}")
            continue
        released = english['sets'][c['setCode']]['releaseDate']
        s = sets.setdefault(code, {'n': 0, 'official': None, 'date': released})
        s['n'] += 1
        s['date'] = min(s['date'], released)
        if code == c['setCode'] and printed and printed[3].isdigit():
            s['official'] = int(printed[3])
        cards[card_id] = (card_id, PREFIX + code, number, c['number'], [], None, c.get('artistsText'))
        kind, category = KINDS[c['type']]
        inks = [INKS.get(i, i) for i in c.get('colors') or [c['color']] if i]
        rarity = RARITIES.get(c['rarity'], c['rarity'])
        for lang, own, other in (('de', g, c), ('en', c, g)):
            if own:
                others = [other['fullName']] if other and other['fullName'] != own['fullName'] else []
                texts.append((card_id, lang, own['fullName'], category, rarity, inks, own['images']['thumbnail'], others))
        variants += variants_of(card_id, c)
        traits = [f'ink:{i}' for i in inks]
        if 'maxCopiesInDeck' in c:
            traits.append(f"max:{c['maxCopiesInDeck'] or 250}")
        formats = {short for name, short in FORMATS.items() if (c['allowedInFormats'].get(name) or {}).get('allowed')}
        # Nachdrucke heißen gleich und sind im Spiel dieselbe Karte.
        rules.append((card_id, 'lorcana:' + hashlib.md5(c['fullName'].encode()).hexdigest(), c['fullName'], kind, traits, formats))
    allowed = {}
    for r in rules:
        allowed.setdefault(r[1], set()).update(r[5])
    rules = [(*r[:5], sorted(allowed[r[1]])) for r in rules]

    set_rows, set_texts = [], []
    for code, s in sets.items():
        set_rows.append((PREFIX + code, 'lorcana', code, code, STARTED.get(code, s['date']), s['official'], s['n']))
        for lang, data in (('de', german), ('en', english)):
            if not any(t[1] == lang and t[0].startswith(f'{PREFIX}{code}-') for t in texts):
                continue
            own = data['sets'].get(code)
            series = 'Promos' if not own else 'Die Luminari-Chroniken' if own['type'] == 'quest' else 'Lorcana'
            name = own['name'] if own else PROMOS.get(code, f'Promos {code}')
            name = re.sub(r'^Die Luminari Chroniken: ', '', name)
            other = (english if lang == 'de' else german)['sets'].get(code)
            set_texts.append((PREFIX + code, lang, name, series, None, [other['name']] if other and other['name'] != name else []))
    return set_rows, set_texts, list(cards.values()), texts, variants, rules, skipped
