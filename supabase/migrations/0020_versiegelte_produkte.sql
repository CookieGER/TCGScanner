-- Versiegelte Produkte (Displays, Booster, Boxen, Tins, Decks) mit Preis und eigenem Bestand.
-- Sie stehen getrennt von den Karten: Ordner, Decks, Tausch und Set-Fortschritt rechnen weiter nur mit Karten.

-- Katalog und aktueller Preis, täglich erneuert (tools/data/sync.py sealed). Preise in Cent.
create table public.sealed_products (
  id      int primary key,
  game_id text not null references public.games,
  set_id  text references public.sets,
  kind    text not null check (kind in ('display', 'booster', 'trainer', 'box', 'tin', 'deck', 'blister', 'case')),
  name    text not null,
  title   text not null,
  lang    text check (lang in ('ja', 'zh', 'xx')),
  added   date not null,
  price   int, trend int, low int, average int,
  price_day date
);
comment on column public.sealed_products.id is 'Produktnummer bei Cardmarket';
comment on column public.sealed_products.title is 'Deutsche Bezeichnung, soweit bekannt. name ist die von Cardmarket.';
comment on column public.sealed_products.kind is 'trainer: Top-Trainer-Box und vergleichbare Boxen anderer Spiele. case: ganzer Karton.';
comment on column public.sealed_products.lang is 'Nur bei Produkten, die es in einer einzigen Sprache gibt. zh: Chinesisch, xx: andere.';
comment on column public.sealed_products.price is 'Wert, mit dem die App rechnet (price_of in tools/data/sealed.py). Leer, wenn die Angaben sich widersprechen.';
create index on public.sealed_products (game_id, kind);

create table public.sealed_items (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users on delete cascade,
  product_id     int  not null references public.sealed_products,
  lang           text not null default 'de' check (lang in ('de', 'en', 'ja', 'zh', 'xx')),
  quantity       int  not null default 1 check (quantity between 1 and 99999),
  purchase_price int  check (purchase_price >= 0),
  purchase_date  date,
  note           text,
  created_at     timestamptz not null default now()
);
create index on public.sealed_items (user_id);
create index on public.sealed_items (product_id);
comment on column public.sealed_items.purchase_price is 'Cent je Stück';

-- Nur für Produkte, die jemand besitzt, sonst reicht der kostenlose Platz auf Dauer nicht. Nur geänderte Preise.
create table public.sealed_price_history (
  product_id int  not null references public.sealed_products on delete cascade,
  day        date not null,
  price      int  not null,
  primary key (product_id, day)
);

do $$
declare t text;
begin
  foreach t in array array['sealed_products', 'sealed_price_history'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy lesen on public.%I for select to authenticated using (true)', t);
  end loop;
end $$;
alter table public.sealed_items enable row level security;
revoke all on public.sealed_items from anon, authenticated;
grant select, insert, update, delete on public.sealed_items to authenticated;
create policy eigene on public.sealed_items for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Der Verlauf beginnt mit dem Preis beim Eintragen, nicht erst am nächsten Tag.
create function public.sealed_first_price() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.sealed_price_history (product_id, day, price)
  select id, price_day, price from public.sealed_products
  where id = new.product_id and price is not null and price_day is not null
    and not exists (select 1 from public.sealed_price_history h where h.product_id = new.product_id)
  on conflict do nothing;
  return new;
end $$;
revoke all on function public.sealed_first_price() from public, anon, authenticated;
create trigger first_price after insert on public.sealed_items for each row execute function public.sealed_first_price();

create view public.sealed_view with (security_invoker = true) as
select i.id, i.product_id, i.lang, i.quantity, i.purchase_price, i.purchase_date, i.note, i.created_at,
       p.game_id, p.set_id, p.kind, p.name, p.title, p.lang as only_lang, p.price, p.trend, p.low, p.average, p.price_day
from public.sealed_items i join public.sealed_products p on p.id = i.product_id;
revoke all on public.sealed_view from anon, authenticated;
grant select on public.sealed_view to authenticated;

-- Jedes Suchwort muss in Bezeichnung, Setname oder Setkürzel vorkommen. Neueste Produkte zuerst.
create function public.search_sealed(
  p_query text default '', p_game text default 'pokemon', p_kinds text[] default null, p_limit int default 40, p_offset int default 0)
returns table (product_id int, game_id text, set_id text, kind text, name text, title text, only_lang text,
               price int, trend int, low int, average int, price_day date)
language sql stable security invoker set search_path = '' as $$
  with words as (
    select w from regexp_split_to_table(trim(public.search_text(coalesce(p_query, ''))), '\s+') w where w <> ''
  ), names as (
    select t.set_id, string_agg(concat_ws(' ', t.name, array_to_string(t.other_names, ' ')), ' ') as names
    from public.set_texts t join public.sets g on g.id = t.set_id where g.game_id = p_game group by 1
  ), text as (
    select p.id, public.search_text(concat_ws(' ', p.title, p.name, s.abbreviation,
             case p.kind when 'trainer' then 'etb ttb' when 'case' then 'karton' when 'display' then 'display booster box' end,
             n.names)) as t
    from public.sealed_products p
    left join public.sets s on s.id = p.set_id
    left join names n on n.set_id = p.set_id
    where p.game_id = p_game and (p_kinds is null or p.kind = any (p_kinds))
  )
  select p.id, p.game_id, p.set_id, p.kind, p.name, p.title, p.lang, p.price, p.trend, p.low, p.average, p.price_day
  from text join public.sealed_products p on p.id = text.id
  where not exists (select 1 from words where strpos(text.t, w) = 0)
  -- Was noch niemand anbietet, steht am Ende, chinesische und andere Sonderausgaben nach den übrigen.
  order by coalesce(p.price, p.low) is null, coalesce(p.lang, '') in ('zh', 'xx'), p.added desc, p.title, p.id
  limit least(p_limit, 200) offset p_offset
$$;
revoke all on function public.search_sealed(text, text, text[], int, int) from public, anon;
grant execute on function public.search_sealed(text, text, text[], int, int) to authenticated;

create function public.sealed_product_history(p_product_id int)
returns table (days date[], prices int[])
language sql stable security invoker set search_path = '' as $$
  select coalesce(array_agg(day order by day), '{}'), coalesce(array_agg(price order by day), '{}')
  from public.sealed_price_history where product_id = p_product_id
$$;
revoke all on function public.sealed_product_history(int) from public, anon;
grant execute on function public.sealed_product_history(int) to authenticated;

-- Wie in Migration 0003, jetzt mit versiegelten Produkten. Deren Einträge haben product_id statt Karte und Ausführung.
create or replace function public.collection_price_history(p_from date)
returns table (days date[], totals bigint[], item_ids uuid[], prices_before int[])
language sql stable security invoker set search_path = '' set jit = off as $$
  with span as (
    select greatest(p_from, min(day)) as start from public.price_imports
  ), item as materialized (
    select i.id, i.card_id, i.variant_key, null::int as product_id, i.quantity, span.start,
           coalesce(
             (select d.price from public.variant_price_days d
              where d.card_id = i.card_id and d.variant_key = i.variant_key and d.price is not null and d.day <= span.start
              order by d.day desc limit 1),
             (select d.price from public.variant_price_days d
              where d.card_id = i.card_id and d.variant_key = i.variant_key and d.price is not null and d.day > span.start
              order by d.day limit 1)) as before
    from public.collection_items i
    cross join span
    join public.variant_prices p on p.card_id = i.card_id and p.variant_key = i.variant_key and p.price is not null
    union all
    select i.id, null, null, i.product_id, i.quantity, span.start,
           coalesce(
             (select h.price from public.sealed_price_history h where h.product_id = i.product_id and h.day <= span.start
              order by h.day desc limit 1),
             (select h.price from public.sealed_price_history h where h.product_id = i.product_id and h.day > span.start
              order by h.day limit 1))
    from public.sealed_items i
    cross join span
    join public.sealed_products p on p.id = i.product_id and p.price is not null
  ), variant as (
    select card_id, variant_key, product_id, start, before, sum(quantity) as quantity
    from item where before is not null group by 1, 2, 3, 4, 5
  ), change as (
    select d.day, v.quantity * (d.price - lag(d.price, 1, v.before)
             over (partition by v.card_id, v.variant_key, v.product_id order by d.day)) as amount
    from variant v
    -- "offset 0" sorgt dafür, dass je Karte nur die Tage ab dem Start gelesen werden.
    cross join lateral (select x.day, x.price from public.variant_price_days x
                        where x.card_id = v.card_id and x.variant_key = v.variant_key
                          and x.price is not null and x.day > v.start
                        union all
                        select h.day, h.price from public.sealed_price_history h
                        where h.product_id = v.product_id and h.day > v.start offset 0) d
  ), total as (
    select d.day, (select coalesce(sum(quantity * before), 0) from variant)
                  + coalesce(sum(c.amount) over (order by d.day), 0) as value
    from (select day from public.price_imports, span where day >= span.start) d
    left join (select day, sum(amount) as amount from change group by day) c on c.day = d.day
  )
  select (select coalesce(array_agg(day order by day), '{}') from total),
         (select coalesce(array_agg(value::bigint order by day), '{}') from total),
         (select coalesce(array_agg(id order by id), '{}') from item where before is not null),
         (select coalesce(array_agg(before order by id), '{}') from item where before is not null)
$$;

-- Versiegelte Produkte in der Sicherung
create function public.sealed_json(p_user uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('product_id', i.product_id, 'lang', i.lang, 'quantity', i.quantity,
           'purchase_price', i.purchase_price, 'purchase_date', i.purchase_date, 'note', i.note, 'created_at', i.created_at, 'name', p.name)
           order by i.created_at, i.product_id, i.lang, i.quantity, i.id), '[]')
  from public.sealed_items i join public.sealed_products p on p.id = i.product_id where i.user_id = p_user
$$;

-- Sicherungen von früher enthalten keine versiegelten Produkte, dann bleiben die vorhandenen. Beim Ergänzen kommen nur
-- Produkte dazu, die noch fehlen. Liefert unbekannte Produkte.
create function public.sealed_load(p_items jsonb, p_replace boolean) returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare
  me uuid := auth.uid();
  skipped jsonb;
begin
  if p_items is null then return '[]'; end if;
  if p_replace then delete from public.sealed_items where user_id = me; end if;
  drop table if exists pg_temp.load_sealed;
  create temp table load_sealed on commit drop as
  select r.*, exists (select 1 from public.sealed_products p where p.id = r.product_id) as known
  from jsonb_to_recordset(p_items) as r(product_id int, lang text, quantity int, purchase_price int, purchase_date date,
                                        note text, created_at timestamptz, name text);
  insert into public.sealed_items (user_id, product_id, lang, quantity, purchase_price, purchase_date, note, created_at)
  select me, l.product_id, coalesce(l.lang, 'de'), l.quantity, l.purchase_price, l.purchase_date, nullif(btrim(l.note), ''),
         least(coalesce(l.created_at, now()), now())
  from load_sealed l
  where l.known and not exists (select 1 from public.sealed_items i
                                where i.user_id = me and i.product_id = l.product_id and i.lang = coalesce(l.lang, 'de'));
  select coalesce(jsonb_agg(jsonb_build_object('name', name, 'card_id', product_id::text, 'quantity', quantity)), '[]')
  into skipped from load_sealed where not known;
  return skipped;
end $$;

revoke all on function public.sealed_json(uuid) from public, anon;
grant execute on function public.sealed_json(uuid) to authenticated;
revoke all on function public.sealed_load(jsonb, boolean) from public, anon;
grant execute on function public.sealed_load(jsonb, boolean) to authenticated;

-- Wie in 0012 werden die Funktionen der Sicherung nur an einzelnen Stellen ergänzt.
do $$
declare
  step record;
  body text;
begin
  for step in select * from (values
    (1, 'public.collection_json(uuid)', '''binders'', public.binders_json(p_user),',
        '''binders'', public.binders_json(p_user), ''sealed'', public.sealed_json(p_user),'),
    (2, 'public.collection_load(jsonb, boolean)', 'or exists (select 1 from public.binders where user_id = me)',
        'or exists (select 1 from public.binders where user_id = me) or exists (select 1 from public.sealed_items where user_id = me)'),
    (3, 'public.collection_load(jsonb, boolean)', 'perform public.binders_load(p_data -> ''binders'', p_replace);',
        'perform public.binders_load(p_data -> ''binders'', p_replace);' || chr(10)
        || '  skipped := skipped || public.sealed_load(p_data -> ''sealed'', p_replace);'),
    (4, 'public.make_backups()', 'union select user_id from public.binders',
        'union select user_id from public.binders union select user_id from public.sealed_items')
  ) s(n, fn, old, new) order by n loop
    body := pg_catalog.pg_get_functiondef(step.fn::regprocedure);
    if (length(body) - length(replace(body, step.old, ''))) <> length(step.old) then
      raise exception 'Stelle % in % nicht eindeutig gefunden', step.n, step.fn;
    end if;
    execute replace(body, step.old, step.new);
  end loop;
end $$;
