// Date locali come chiavi 'YYYY-MM-DD' (mai toISOString: userebbe UTC e sbaglierebbe giorno).
export const WEEKDAYS = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'];
export const WEEKDAYS_FULL = ['Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato', 'Domenica'];
const p = n => String(n).padStart(2, '0');
export const dateKey = d => `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
export const parseKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (k, n) => { const d = parseKey(k); d.setDate(d.getDate() + n); return dateKey(d); };
export const weekdayIndex = k => (parseKey(k).getDay() + 6) % 7; // 0 = lunedì
export const weekStart = k => addDays(k, -weekdayIndex(k));
export const monthRange = mk => { const [y, m] = mk.split('-').map(Number); return { first: `${mk}-01`, last: dateKey(new Date(y, m, 0)) }; };
export const shiftMonth = (mk, n) => { const [y, m] = mk.split('-').map(Number); return dateKey(new Date(y, m - 1 + n, 1)).slice(0, 7); };
// Ora locale del dispositivo come 'HH:MM' (mai UTC): confrontabile come stringa con gli orari delle attività.
export const timeKey = (d = new Date()) => `${p(d.getHours())}:${p(d.getMinutes())}`;
// Giorni di calendario da `a` a `b` (chiavi locali AAAA-MM-GG). Calcolato in UTC sui soli numeri della data:
// nessun effetto di ora legale o fuso orario. Positivo se b è dopo a.
export const dayDiff = (a, b) => { const n = k => { const [y, m, d] = k.split('-').map(Number); return Date.UTC(y, m - 1, d); }; return Math.round((n(b) - n(a)) / 864e5); };
