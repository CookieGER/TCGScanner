-- Mitteilung bei einer neuen Freundschaftsanfrage. sync.py requests verschickt sie über die Geräte des Preisalarms.
alter table public.friend_links add column handled_at timestamptz;
comment on column public.friend_links.handled_at is 'Anfrage per Mitteilung gemeldet, oder es gab kein Gerät dafür.';
-- Was es schon gibt, wird nicht nachträglich gemeldet.
update public.friend_links set handled_at = now();
