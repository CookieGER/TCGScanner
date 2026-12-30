// Fenster lassen sich an ihrer Kopfzeile nach unten wegwischen, wie auf dem iPhone üblich.
export function initSheets() {
  for (const d of document.querySelectorAll('dialog:not(#scan, #match)')) {
    let from = null, moved = 0, began = 0;
    const settle = () => { from = null; d.classList.remove('dragged'); d.style.translate = ''; };
    d.addEventListener('touchstart', e => {
      from = null;
      if (e.touches.length > 1 || !matchMedia('(max-width: 699px)').matches || !e.target.closest('.top') || e.target.closest('button, input, select')) return;
      from = e.touches[0].clientY; moved = 0; began = e.timeStamp;
    }, { passive: true });
    d.addEventListener('touchmove', e => {
      if (from == null) return;
      moved = Math.max(0, e.touches[0].clientY - from);
      if (moved || d.classList.contains('dragged')) { e.preventDefault(); d.classList.add('dragged'); d.style.translate = `0 ${moved}px`; }
    }, { passive: false });
    d.addEventListener('touchend', e => {
      if (from == null) return;
      const quick = moved > 30 && moved / (e.timeStamp - began) > 0.5, enough = moved > 110;
      settle(); if (quick || enough) d.close();
    });
    d.addEventListener('touchcancel', settle);
  }
}
