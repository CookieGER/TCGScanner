// Ansicht für den Computer: Seitenleiste, Karte neben der Übersicht, Tastatur.
// Alles hängt an der Bedingung, unter der index.html computer.css lädt. Auf iPhone und iPad passiert hier nichts.
const $ = id => document.getElementById(id);
const POCKETS = '#binder .pocket, #results .pocket';

export function initComputer({ toast, tab }) {
  const wide = matchMedia($('computer').media), card = $('card'), form = $('card-form'), root = document.documentElement;
  const showModal = card.showModal.bind(card), docked = () => card.open && !card.matches(':modal'), blocked = () => !!document.querySelector('dialog:modal');
  const visible = () => [...document.querySelectorAll(POCKETS)].filter(b => b.offsetParent);

  // --- Karte neben der Übersicht ---
  let current = null, place = 0, asked = null, before = null, warned = false;   // before: Angaben beim Öffnen, für ungespeicherte Änderungen
  const mark = b => { current?.classList.remove('current'); current = b; if (b) { b.classList.add('current'); place = visible().indexOf(b); } };
  const state = () => JSON.stringify([...form.elements].filter(e => e.matches('input, select, textarea')).map(e => [e.id || e.value, /checkbox|radio/.test(e.type) ? e.checked : e.value]));
  const settle = () => { warned = false; card.classList.remove('unsaved'); };
  card.showModal = () => {
    const from = asked; asked = null; before = null; settle();
    if (!wide.matches || blocked()) { if (docked()) card.close(); mark(null); showModal(); return; }
    root.classList.add('has-card'); if (!card.open) card.show();
    mark(from); from?.focus({ preventScroll: true });   // Der Fokus bleibt in der Übersicht, damit die Pfeiltasten weiterführen.
  };
  card.addEventListener('close', () => { if (!docked()) { root.classList.remove('has-card'); mark(null); settle(); } });
  // Speichern ist erst möglich, wenn alle Angaben da sind. Dieser Stand gilt als unverändert.
  new MutationObserver(() => { if (docked() && !$('save').disabled) before ??= state(); }).observe($('save'), { attributes: true, attributeFilter: ['disabled'] });
  // Nach einem neuen Stand sind die Kacheln neu gezeichnet. Dieselbe Karte bleibt markiert.
  const redrawn = new MutationObserver(() => {
    if (!current || current.isConnected) return;
    const all = visible(), same = all.filter(b => b.dataset.card === current.dataset.card && b.dataset.cardLang === current.dataset.cardLang);
    mark(same.sort((a, b) => Math.abs(all.indexOf(a) - place) - Math.abs(all.indexOf(b) - place))[0] || null);
  });
  for (const id of ['binder', 'results']) redrawn.observe($(id), { childList: true });
  // Wer etwas geändert hat, verliert es nicht durch einen Klick auf die nächste Karte. Der zweite Klick gilt.
  function keep() {
    if (!docked() || before == null || warned || state() === before) return false;
    warned = true; card.classList.add('unsaved'); toast('Noch nicht gespeichert. Ein zweiter Klick verwirft die Änderung.'); return true;
  }
  form.addEventListener('input', settle);
  document.addEventListener('click', e => {
    if (!wide.matches || blocked()) return;
    const b = e.target.closest(POCKETS), leaving = b || e.target.closest('#tabs button');
    if (!leaving) return;
    if (b && b === current && docked()) { e.stopPropagation(); $('quantity').focus(); return; }
    if (keep()) { e.stopPropagation(); return; }
    if (b) { asked = b; setTimeout(() => { asked = null; }); } else if (docked()) card.close();
  }, true);

  // --- Tastatur ---
  addEventListener('keydown', e => {
    if (!wide.matches || e.defaultPrevented || $('app').hidden || blocked() || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape' && docked()) { e.preventDefault(); const b = current; if (!keep()) { card.close(); b?.focus({ preventScroll: true }); } return; }
    if (e.target.closest('input, select, textarea')) return;
    if (e.key === '/') { const field = [$('filter'), $('query')].find(f => f.offsetParent); if (field) { e.preventDefault(); field.focus(); field.select(); } return; }
    if (!docked() || !current || card.contains(e.target)) return;
    const all = visible(), top = all[0]?.offsetTop, row = Math.max(1, all.findIndex(b => b.offsetTop !== top));
    const next = all[all.indexOf(current) + ({ ArrowRight: 1, ArrowLeft: -1, ArrowDown: row, ArrowUp: -row }[e.key] || 0)];
    if (/^Arrow/.test(e.key)) e.preventDefault();
    if (next && next !== current) { next.click(); if (current === next) next.scrollIntoView({ block: 'nearest' }); }
  });

  // --- Seitenleiste ---
  const brand = document.createElement('div'), picture = new Image();
  brand.id = 'side-brand'; picture.src = 'icon.png'; picture.alt = ''; brand.append(picture, 'Kartensammlung');
  // Die Reiter von Sammlung und Tauschen stehen hier untereinander und sind immer zu sehen.
  const scopes = [], boxes = [['collection', 'scopes'], ['swap', 'swap-scopes']].map(([area, id]) => {
    const box = document.createElement('div'); box.className = 'side-scopes'; box.setAttribute('role', 'group'); box.setAttribute('aria-label', $(id).getAttribute('aria-label'));
    for (const s of $(id).children) { const b = document.createElement('button'); b.type = 'button'; b.textContent = s.textContent; b.onclick = () => { tab(area); s.click(); }; box.append(b); scopes.push([s, b]); }
    return [area, box];
  });
  const follow = () => { for (const [s, b] of scopes) b.setAttribute('aria-pressed', String(!$('view-collection').hidden && s.getAttribute('aria-pressed') === 'true')); };
  const watch = new MutationObserver(follow);
  function arrange() {
    watch.disconnect(); brand.remove(); for (const [, box] of boxes) box.remove();
    if (wide.matches) {
      $('tabs').prepend(brand); for (const [area, box] of boxes) $('tabs').querySelector(`[data-tab=${area}]`).after(box); follow();
      for (const id of ['scopes', 'swap-scopes']) watch.observe($(id), { attributes: true, subtree: true }); watch.observe($('view-collection'), { attributes: true, attributeFilter: ['hidden'] });
    } else if (docked()) { card.close(); root.classList.remove('has-card'); mark(null); showModal(); }   // Fenster schmaler gezogen: Die offene Karte wird wieder ein Fenster.
  }
  wide.addEventListener('change', arrange); arrange();
}
