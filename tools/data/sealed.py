"""Versiegelte Produkte: Displays, Booster, Boxen, Tins und Decks aus den freien Dateien von Cardmarket."""
import re

# Cardmarket-Kategorie -> Art. Fehlt eine Kategorie, kommt sie nicht in die App: Münzen, Sammelposten,
# Eintrittskarten, Zubehör und Sets aus einzelnen Karten sind nichts Versiegeltes.
CATEGORIES = {
    'Pokémon Booster': 'booster', 'Pokémon Display': 'display', 'Pokémon Theme Decks': 'deck', 'Pokémon Trainer Kits': 'deck',
    'Pokémon Tins': 'tin', 'Pokémon Elite Trainer Boxes': 'trainer', 'Pokémon Box Set': 'box', 'Pokémon Blisters': 'blister',
    'Lorcana Booster': 'booster', 'Lorcana Booster Boxes': 'display', 'Lorcana Gift Set': 'box', 'Lorcana Box Set': 'box',
    'Lorcana Starter Decks': 'deck',
    'Magic Booster': 'booster', 'Magic the Gathering Boosters': 'booster', 'Magic Display': 'display', 'Magic Fatpack': 'trainer',
    'Magic Theme Deck Display': 'box', 'Magic Intropack': 'deck', 'Magic Starter Deck': 'deck', 'Magic TournamentPack': 'box',
    'MtG Set': 'box',
    'Yugioh Booster': 'booster', 'Yugioh Display': 'display', 'Yugioh Starter Deck': 'deck', 'Yugioh Structure Deck': 'deck',
    'Yugioh Special Edition': 'box', 'Yugioh Collector Tins': 'tin', 'Yugioh Promo Products': 'box',
}
LOOSE = re.compile(r'\bempty\b(?! sky)|non-sealed|\brandom\b|pencil case|: (Full|Main|Reverse Holo Main) Set$', re.I)
DISPLAY = re.compile(r'\b(Booster|Deck|Pack|Blister|Tin)s? (Box|Display)\b|\bDisplay\b', re.I)
CASE = re.compile(r'\bCase\b(?! File)')
# Diese Produkte gibt es nur in einer Sprache. Alle anderen fasst Cardmarket über die Sprachen zusammen.
CHINESE = re.compile(r'\bChinese\b|^C[A-Z]*\d*[\d.]*[a-z]?C: ')
JAPANESE = re.compile(r'\bJapanese\b|\(OCG\)|\bOCG\b|\bJP\b|^Rush Duel')
OTHER = re.compile(r'\b(Korean|Indonesian|Thai|ID/TH)\b')

GERMAN = [(re.compile(a), b) for a, b in [
    (r'"+([^"]+)"+', r'„\1“'),
    (r'\b(\d+) Elite Trainer Box Case\b', r'Top-Trainer-Box, Karton mit \1'), (r'\bElite Trainer Box\b', 'Top-Trainer-Box'),
    (r'\b(\d+) Booster Box Case\b', r'Display, Karton mit \1'), (r'\bBooster Box Case \((\d+) Boxes\)', r'Display, Karton mit \1'),
    (r'\bCase \((\d+) Booster Boxes\)', r'Display, Karton mit \1'), (r' Case \((\d+)x? [A-Za-z]+\)', r', Karton mit \1'),
    (r'\bBooster Box\b', 'Display'), (r'\bBooster Bundle\b', 'Booster-Bundle'), (r'\((\d+) Boosters\)', r'(\1 Booster)'),
    (r'\((\d+) Cards?\)', r'(\1 Karten)'), (r'\bTheme Deck\b', 'Themendeck'), (r'\b(\d)-Pack Blister\b', r'\1er-Blister'),
    (r'\(Japanese\)', '(Japanisch)'), (r'^Secret Lair Drop Series: (?=Secret Lair )', ''), (r'^Secret Lair Drop Series: ', 'Secret Lair: '),
]]


def kind_of(product):
    kind, name = CATEGORIES.get(product['categoryName']), product['name']
    if not kind or LOOSE.search(name):
        return None
    if product['categoryName'] == 'MtG Set' and not name.startswith('Secret Lair') or name.endswith('Full Set'):
        return None   # sonst Sets aus einzelnen Karten
    if CASE.search(name):
        return 'case'
    if kind == 'display' and not DISPLAY.search(name) or 'Booster Bundle' in name:
        return 'box'
    return 'display' if kind in ('box', 'deck', 'tin') and not name.startswith('Secret Lair') and DISPLAY.search(name) else kind


def language_of(name, set_id):
    if CHINESE.search(name):
        return 'zh'
    if OTHER.search(name):
        return 'xx'
    return 'ja' if JAPANESE.search(name) or (set_id or '').startswith('ja:') else None


def title_of(name, set_names):
    """Deutsche Bezeichnung: deutscher Setname, sofern bekannt, und die hier üblichen Produktnamen."""
    english, german = set_names.get('en'), set_names.get('de')
    if english and german and english != german:
        name = re.sub(rf'(?<!\w){re.escape(english)}(?!\w)', lambda _: german, name, count=1).replace('EX EX ', 'EX ')
    for pattern, text in GERMAN:
        name = pattern.sub(text, name)
    return name


def near(a, b):
    return bool(a and b and a <= b * 10 and b <= a * 10)


def price_of(trend, low, average):
    """Wert in Cent oder None. Von alten Produkten verkauft Cardmarket oft jahrelang keines, dann stehen dort
    Fantasiewerte wie 0,02 €. Ein Preis zählt nur, wenn ihm keine der beiden anderen Angaben um mehr als das Zehnfache widerspricht
    oder wenigstens eine ihn stützt."""
    trend = trend if trend and trend > 2 else None   # 0,02 € steht für „keine Verkäufe“
    for value, others in ((trend, (average, low)), (average, (low,))):
        known = [o for o in others if o]
        if value and (not known or any(near(value, o) for o in known)):
            return value
    return None


def set_of_expansion(links):
    """links: (Erweiterung bei Cardmarket, Set) je Karte. Ein Set gilt, wenn es den größten Teil der Erweiterung ausmacht."""
    counts = {}
    for expansion, set_id in links:
        of = counts.setdefault(expansion, {})
        of[set_id] = of.get(set_id, 0) + 1
    best = {e: max(of, key=of.get) for e, of in counts.items()}
    return {e: s for e, s in best.items() if counts[e][s] >= 3 and counts[e][s] * 2 > sum(counts[e].values())}


def rows(game, products, guide, set_of, names):
    """Zeilen für sealed_products ohne den Tag des Preises. names: Set -> Sprache -> Name."""
    prices, out = {p['idProduct']: p for p in guide}, []
    for p in products:
        kind = kind_of(p)
        if not kind:
            continue
        set_id, of = set_of.get(p['idExpansion']), prices.get(p['idProduct'], {})
        trend, low, average = (round(of[k] * 100) if of.get(k) else None for k in ('trend', 'low', 'avg'))
        out.append((p['idProduct'], game, set_id, kind, p['name'].replace('""', '"'), title_of(p['name'], names.get(set_id, {})),
                    language_of(p['name'], set_id), p['dateAdded'][:10], price_of(trend, low, average), trend, low, average))
    return out
