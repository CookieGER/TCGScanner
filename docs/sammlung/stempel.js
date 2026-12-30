// Deutsche Namen für Aufdrucke, die der Katalog nur als Kürzel kennt. Gespeichert bleibt immer das Kürzel.
const STAMPS = { '30th-anniversary': '30 Jahre' };
export const stampName = s => STAMPS[s] || s;
// Tabellen aus älteren Versionen der App nennen in der Ausführung noch das Kürzel.
export const readableStamps = text => Object.entries(STAMPS).reduce((t, [key, name]) => t.replaceAll(key, name), text || '');
