"""Baut aus den Massendaten von Scryfall die Zeilen für den Katalog von Magic: The Gathering.

Kennt weder Datenbank noch Netz. Jeder gedruckte Druck ist eine Karte: mtg:mom-123 ist Nummer 123 aus dem Set MOM.
Deutsche und englische Fassung sind dieselbe Karte, wie bei Pokémon. Andere Sprachen bleiben außen vor.
"""
import json
import re

PREFIX = 'mtg:'
SKIP_LAYOUTS = {'art_series', 'front_card'}
SKIP_SETS = {'memorabilia', 'minigame', 'vanguard'}
# Setnamen gibt es bei Scryfall nur auf Englisch, die Gruppen in der Set-Liste nennt die App selbst.
SERIES = {'expansion': 'Erweiterungen', 'core': 'Grundsets', 'masters': 'Masters', 'eternal': 'Masters', 'draft_innovation': 'Masters',
          'commander': 'Commander', 'token': 'Spielsteine', 'promo': 'Promos', 'funny': 'Spaß-Sets', 'starter': 'Einsteigersets',
          'duel_deck': 'Themendecks', 'premium_deck': 'Themendecks', 'planechase': 'Themendecks', 'archenemy': 'Themendecks'}
RARITIES = {'common': 'Häufig', 'uncommon': 'Nicht ganz so häufig', 'rare': 'Selten', 'mythic': 'Sagenhaft selten',
            'special': 'Speziell', 'bonus': 'Bonus'}
COLORS = {'W': 'Weiß', 'U': 'Blau', 'B': 'Schwarz', 'R': 'Rot', 'G': 'Grün'}
# Reihenfolge entscheidet: Eine Artefaktkreatur steht in Decklisten bei den Kreaturen, ein Kreaturenland bei den Ländern.
KINDS = [('Land', 'land', 'Land'), ('Creature', 'creature', 'Kreatur'), ('Planeswalker', 'planeswalker', 'Planeswalker'),
         ('Battle', 'battle', 'Schlacht'), ('Instant', 'instant', 'Spontanzauber'), ('Sorcery', 'sorcery', 'Hexerei'),
         ('Artifact', 'artifact', 'Artefakt'), ('Enchantment', 'enchantment', 'Verzauberung')]
FORMATS = ('standard', 'pioneer', 'modern', 'legacy', 'vintage', 'commander', 'pauper')
COUNTS = {'seven': 7, 'nine': 9}


def cards_in(lines):
    """Liest die Massendatei zeilenweise und liefert nur deutsche und englische Karten auf Papier."""
    for line in lines:
        # Die ganze Datei auszuwerten dauert lange, deshalb entscheidet zuerst ein Blick auf den Text.
        if '"lang":"de"' not in line and '"lang":"en"' not in line:
            continue
        c = json.loads(line)
        if c['lang'] in ('de', 'en') and not c['digital'] and 'paper' in c['games'] \
                and c['layout'] not in SKIP_LAYOUTS and c['set_type'] not in SKIP_SETS:
            yield c


def name_of(card):
    faces = card.get('card_faces') or []
    if card['lang'] == 'en' or not (card.get('printed_name') or any(f.get('printed_name') for f in faces)):
        return card['name']
    if any(f.get('printed_name') for f in faces):
        return ' // '.join(f.get('printed_name') or f['name'] for f in faces)
    return card['printed_name']


def kind_of(card):
    line = (card.get('type_line') or (card.get('card_faces') or [{}])[0].get('type_line') or '').split(' // ')[0]
    if 'Token' in line or card['layout'] in ('token', 'double_faced_token', 'emblem'):
        return 'token', 'Spielstein', line
    return *next(((kind, label) for word, kind, label in KINDS if word in line), ('other', 'Sonstige')), line


def traits_of(card, kind, line):
    text = card.get('oracle_text') or '\n'.join(f.get('oracle_text') or '' for f in card.get('card_faces') or [])
    traits = [f'ci:{c}' for c in card.get('color_identity') or []]
    if 'Basic' in line and kind == 'land' or 'A deck can have any number of cards named' in text:
        traits.append('max:250')
    if 'Basic' in line and kind == 'land':
        traits.append('basic_land')
    if own := re.search(r'A deck can have up to (\w+) cards named', text):
        traits.append(f'max:{COUNTS.get(own[1], 4)}')
    if 'Legendary' in line and kind == 'creature' or 'can be your commander' in text:
        traits.append('commander')
    if (card.get('legalities') or {}).get('vintage') == 'restricted':
        traits.append('restricted')
    return traits


def variants_of(card_id, card):
    """Alle Ausführungen eines Drucks teilen sich bei Cardmarket ein Produkt, Foil steht in den Foil-Spalten."""
    product, finishes = card.get('cardmarket_id'), card['finishes']
    size = 'Jumbo' if card['oversized'] else None
    out = []
    if 'nonfoil' in finishes:
        out.append((card_id, 'normal', 'normal', None, [], None, size, product, 'main', len(finishes) == 1))
    if 'foil' in finishes:
        out.append((card_id, 'foil', 'foil', None, [], None, size, product, 'foil', len(finishes) == 1))
    if 'etched' in finishes:
        # Gibt es daneben eine gewöhnliche Foil, gehört deren Preis nicht zur geätzten.
        out.append((card_id, 'etched', 'foil', None, [], 'Etched', size, None if 'foil' in finishes else product, 'foil', len(finishes) == 1))
    return out


def sort_number(number):
    digits = re.search(r'\d+', number)
    return int(digits[0][:9]) if digits else None


def rows(cards, set_list):
    """Liefert sets, set_texts, cards, card_texts, card_variants und card_rules."""
    prints = {}
    for c in cards:
        prints.setdefault((c['set'], c['collector_number']), {})[c['lang']] = c
    known = {s['code']: s for s in set_list}
    # Einen Druck, den es nur auf Englisch gibt, findet man trotzdem über den deutschen Namen.
    german = {c['oracle_id']: name_of(c) for both in prints.values() for c in both.values() if c['lang'] == 'de' and c.get('oracle_id')}
    card_rows, texts, variants, rules, count, langs = [], [], [], [], {}, {}
    for (code, number), both in prints.items():
        card_id = f'{PREFIX}{code}-{number}'
        main = both.get('en') or both['de']
        count[code] = count.get(code, 0) + 1
        card_rows.append((card_id, PREFIX + code, number, sort_number(number), [], None, main.get('artist')))
        kind, category, line = kind_of(main)
        colors = main.get('colors')
        if colors is None:
            colors = [c for f in main.get('card_faces') or [] for c in f.get('colors') or []]
        colors = [label for c, label in COLORS.items() if c in colors] or ([] if kind == 'land' else ['Farblos'])
        names = {lang: name_of(c) for lang, c in both.items()}
        for lang, c in both.items():
            langs.setdefault(code, set()).add(lang)
            other = names.get('en' if lang == 'de' else 'de') or (main['name'] if lang == 'de' else german.get(main.get('oracle_id')))
            # Fehlt das deutsche Bild, zeigt die App das englische.
            picture = c if c['image_status'] in ('lowres', 'highres_scan') or lang == 'en' else main
            image = f"scryfall:{picture['id']}" if picture['image_status'] in ('lowres', 'highres_scan') else None
            texts.append((card_id, lang, names[lang], category, RARITIES.get(c['rarity'], c['rarity']), colors, image,
                          [other] if other and other != names[lang] else []))
        variants += variants_of(card_id, {**main, 'cardmarket_id': main.get('cardmarket_id') or next(
            (c['cardmarket_id'] for c in both.values() if c.get('cardmarket_id')), None)})
        oracle = main.get('oracle_id') or main['card_faces'][0].get('oracle_id')
        legal = main.get('legalities') or {}
        if kind != 'token':
            rules.append((card_id, f'magic:{oracle}', main['name'], kind, traits_of(main, kind, line),
                          [f for f in FORMATS if legal.get(f) in ('legal', 'restricted')]))
    set_rows, set_texts = [], []
    for code, n in count.items():
        s = known[code]
        set_rows.append((PREFIX + code, 'magic', s['set_type'], code.upper(), s.get('released_at'), s.get('printed_size'), n))
        for lang in langs[code]:
            set_texts.append((PREFIX + code, lang, s['name'], SERIES.get(s['set_type'], 'Sonderprodukte'), None, []))
    return set_rows, set_texts, card_rows, texts, variants, rules
