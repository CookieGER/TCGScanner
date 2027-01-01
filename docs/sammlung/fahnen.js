// Kleine Fahnen als eigene Grafik, denn Windows zeigt Fahnen-Emojis nicht an. Daneben steht immer das Kürzel der Sprache.
const PICTURES = {
  de: '<path fill="#1d1d1d" d="M0 0h21v5H0z"/><path fill="#d8202c" d="M0 5h21v5H0z"/><path fill="#ffce2e" d="M0 10h21v5H0z"/>',
  en: '<path fill="#1f3a80" d="M0 0h21v15H0z"/><path stroke="#fff" stroke-width="3" d="m0 0 21 15M21 0 0 15"/><path stroke="#cf1f35" stroke-width="1.2" d="m0 0 21 15M21 0 0 15"/><path stroke="#fff" stroke-width="5" d="M10.5 0v15M0 7.5h21"/><path stroke="#cf1f35" stroke-width="2.8" d="M10.5 0v15M0 7.5h21"/>',
  ja: '<path fill="#fff" d="M0 0h21v15H0z"/><circle cx="10.5" cy="7.5" r="4.4" fill="#c8102e"/>',
};
export const flag = lang => PICTURES[lang] ? `<svg class="flag-of" viewBox="0 0 21 15" aria-hidden="true">${PICTURES[lang]}</svg>` : '';
