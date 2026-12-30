-- Katalog und Preise nutzen alle angemeldeten Personen gemeinsam (nur lesend).
-- Sammlungen sind über Row Level Security strikt nach Person getrennt.

create table public.games (
  id   text primary key,
  name text not null
);
insert into public.games values ('pokemon', 'Pokémon');

-- Internationale Pokémon-Sets und -Karten behalten ihre TCGdex-ID (me02, me02-024),
-- weil auch der Scanner damit arbeitet. Japanische Sets und andere Spiele brauchen
-- ein Präfix (z. B. "ja:neo1"), da sich ihre IDs sonst überschneiden.
create table public.sets (
  id             text primary key,
  game_id        text not null references public.games,
  series_id      text,
  abbreviation   text,
  release_date   date,
  official_count int,
  total_count    int
);

create table public.set_texts (
  set_id      text not null references public.sets,
  lang        text not null,
  name        text not null,
  series_name text,
  logo_url    text,
  primary key (set_id, lang)
);

create table public.cards (
  id          text primary key,
  set_id      text not null references public.sets,
  number      text not null,
  sort_number int,
  dex_ids     int[] not null default '{}',
  hp          int,
  illustrator text,
  checked_at  timestamptz not null default now()
);
create index on public.cards (set_id, sort_number);

-- Eine Zeile je Sprache, in der die Karte erschienen ist.
create table public.card_texts (
  card_id   text not null references public.cards,
  lang      text not null,
  name      text not null,
  category  text,
  rarity    text,
  types     text[] not null default '{}',
  image_url text,
  primary key (card_id, lang)
);
comment on column public.card_texts.image_url is
  'Basisadresse bei TCGdex, ergänzt um /low.webp oder /high.webp. Fehlt das Bild der Sprache, steht hier das englische.';

create table public.card_variants (
  card_id               text not null references public.cards,
  variant_key           text not null,
  finish                text not null,
  subtype               text,
  stamps                text[] not null default '{}',
  foil                  text,
  size                  text,
  cardmarket_product_id int,
  price_column          text not null check (price_column in ('main', 'foil')),
  single_finish         boolean not null,
  primary key (card_id, variant_key)
);
create index on public.card_variants (cardmarket_product_id);
comment on column public.card_variants.price_column is
  'Reverse-Karten stehen bei Cardmarket in den Holo-Spalten desselben Produkts, alle anderen in den Hauptspalten.';
comment on column public.card_variants.single_finish is
  'Das Cardmarket-Produkt gehört nur zu einer Ausführung. Dann darf die andere Spalte einspringen, wenn eine leer ist.';

-- Preise in Cent. Cardmarket fasst darin alle Sprachen und Zustände zusammen.
create table public.prices_current (
  product_id int primary key,
  day        date not null,
  trend int, low int, avg1 int, avg7 int, avg30 int,
  trend_foil int, low_foil int, avg1_foil int, avg7_foil int, avg30_foil int
);

create table public.price_history (
  product_id int  not null,
  day        date not null,
  trend int, low int, trend_foil int, low_foil int,
  primary key (product_id, day)
);
comment on table public.price_history is
  'Nur geänderte Preise. Fehlt ein Tag, gilt der letzte Wert davor.';

create table public.price_imports (
  day         date primary key,
  source_time timestamptz not null,
  products    int not null,
  changed     int not null,
  imported_at timestamptz not null default now()
);

create table public.collection_items (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users on delete cascade,
  card_id        text not null,
  variant_key    text not null,
  lang           text not null default 'de',
  quantity       int  not null default 1 check (quantity > 0),
  condition      text not null default 'NM' check (condition in ('MT','NM','EX','GD','LP','PL','PO')),
  purchase_price int check (purchase_price >= 0),
  purchase_date  date,
  note           text,
  created_at     timestamptz not null default now(),
  foreign key (card_id, variant_key) references public.card_variants,
  foreign key (card_id, lang) references public.card_texts
);
create index on public.collection_items (user_id);
create index on public.collection_items (card_id, variant_key);
comment on column public.collection_items.purchase_price is 'Cent je Karte';

-- Aktueller Preis je Variante in Cent. 0 bedeutet bei Cardmarket: kein Wert.
create view public.variant_prices with (security_invoker = true) as
select v.card_id, v.variant_key, p.day,
       case when f.foil then coalesce(nullif(p.trend_foil, 0), case when v.single_finish then nullif(p.trend, 0) end)
            else coalesce(nullif(p.trend, 0), case when v.single_finish then nullif(p.trend_foil, 0) end) end as trend,
       case when f.foil then coalesce(p.low_foil, case when v.single_finish then p.low end)
            else coalesce(p.low, case when v.single_finish then p.low_foil end) end as low,
       case when f.foil then p.avg1_foil  else p.avg1  end as avg1,
       case when f.foil then p.avg7_foil  else p.avg7  end as avg7,
       case when f.foil then p.avg30_foil else p.avg30 end as avg30
from public.card_variants v
cross join lateral (select v.price_column = 'foil' as foil) f
join public.prices_current p on p.product_id = v.cardmarket_product_id;

create function public.variant_price_history(p_card_id text, p_variant_key text)
returns table (day date, trend int, low int)
language sql stable security invoker set search_path = '' as $$
  select h.day,
         case when v.price_column = 'foil'
              then coalesce(nullif(h.trend_foil, 0), case when v.single_finish then nullif(h.trend, 0) end)
              else coalesce(nullif(h.trend, 0), case when v.single_finish then nullif(h.trend_foil, 0) end) end,
         case when v.price_column = 'foil'
              then coalesce(h.low_foil, case when v.single_finish then h.low end)
              else coalesce(h.low, case when v.single_finish then h.low_foil end) end
  from public.card_variants v
  join public.price_history h on h.product_id = v.cardmarket_product_id
  where v.card_id = p_card_id and v.variant_key = p_variant_key
  order by h.day
$$;

-- Zugriff: ohne Anmeldung nichts, angemeldet Katalog und Preise lesen,
-- Sammlung nur die eigene.
do $$
declare t text;
begin
  foreach t in array array['games','sets','set_texts','cards','card_texts','card_variants',
                           'prices_current','price_history','price_imports'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy lesen on public.%I for select to authenticated using (true)', t);
  end loop;
end $$;

revoke all on public.variant_prices from anon, authenticated;
grant select on public.variant_prices to authenticated;
revoke all on function public.variant_price_history(text, text) from public, anon;
grant execute on function public.variant_price_history(text, text) to authenticated;

alter table public.collection_items enable row level security;
revoke all on public.collection_items from anon, authenticated;
grant select, insert, update, delete on public.collection_items to authenticated;
create policy eigene_sammlung on public.collection_items for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
