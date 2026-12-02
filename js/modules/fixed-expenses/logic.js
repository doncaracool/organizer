// Logica pura (nessun accesso a DOM o database): facile da testare.
export const CATEGORIES = ['Casa', 'Utenze', 'Abbonamenti', 'Trasporti', 'Assicurazioni', 'Rate/Finanziamenti', 'Altro'];
export const CADENCES = { 1: 'Mensile', 2: 'Bimestrale', 3: 'Trimestrale', 12: 'Annuale' };
const pad = n => String(n).padStart(2, '0');
export const monthKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const idx = k => { const [y, m] = k.split('-').map(Number); return y * 12 + m - 1; };
export const addMonths = (k, n) => { const [y, m] = k.split('-').map(Number); return monthKey(new Date(y, m - 1 + n, 1)); };
const daysIn = k => { const [y, m] = k.split('-').map(Number); return new Date(y, m, 0).getDate(); };
export const dueDay = (e, k) => Math.min(e.dueDay, daysIn(k));
const live = (e, k) => e.active && !(e.endMonth && idx(k) > idx(e.endMonth));
export const isDue = (e, k) => live(e, k) && idx(k) >= idx(e.startMonth) && (idx(k) - idx(e.startMonth)) % e.cadence === 0;
export const monthlyEquivalent = e => Math.round(e.amount / e.cadence);

export function parseEuro(s) {
  let t = String(s).replace(/[€\s]/g, '');
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  const n = Number(t);
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
}
export const formatEuro = c => new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(c / 100);

export function validate(e) {
  const er = [], mk = /^\d{4}-(0[1-9]|1[0-2])$/;
  if (!e.name) er.push('Inserisci un nome.');
  if (!Number.isInteger(e.amount) || e.amount <= 0) er.push('Inserisci un importo maggiore di zero.');
  if (!Number.isInteger(e.dueDay) || e.dueDay < 1 || e.dueDay > 31) er.push('Il giorno di addebito va da 1 a 31.');
  if (!CADENCES[e.cadence]) er.push('Scegli una cadenza valida.');
  if (!mk.test(e.startMonth || '')) er.push('Scegli il primo mese.');
  if (e.endMonth && (!mk.test(e.endMonth) || e.endMonth < e.startMonth)) er.push('La fine rata non può precedere il primo mese.');
  return er;
}

const sum = a => a.reduce((s, i) => s + i.amount, 0);
export function monthView(expenses, payments, key, today = new Date()) {
  const paid = new Set(payments.filter(p => p.month === key).map(p => p.expenseId));
  const cur = monthKey(today), past = idx(key) < idx(cur), now = key === cur;
  const items = expenses.filter(e => isDue(e, key)).map(e => {
    const day = dueDay(e, key), p = paid.has(e.id), dueIn = now ? daysUntil(key, day, today) : null;
    return { ...e, day, paid: p, overdue: !p && (past || (now && dueIn < 0)),
      // Promemoria: solo nel mese corrente e solo se non ancora pagata (sparisce appena si spunta).
      soon: !p && now ? dueSoonLabel(dueIn) : '',
      remaining: e.endMonth ? Math.floor((idx(e.endMonth) - idx(key)) / e.cadence) + 1 : null };
  }).sort((a, b) => a.paid - b.paid || a.day - b.day);
  const cats = new Map();
  items.forEach(i => cats.set(i.category, (cats.get(i.category) || 0) + i.amount));
  const total = sum(items), paidTotal = sum(items.filter(i => i.paid));
  return { items, total, paidTotal, toPay: total - paidTotal,
    byCategory: [...cats].map(([category, t]) => ({ category, total: t })).sort((a, b) => b.total - a.total),
    monthlyAvg: expenses.filter(e => live(e, key)).reduce((s, e) => s + monthlyEquivalent(e), 0) };
}

// Percentuali intere che sommano sempre 100 (metodo dei resti maggiori).
export function percentShares(values) {
  const total = values.reduce((s, v) => s + v, 0);
  if (!total) return values.map(() => 0);
  const raw = values.map(v => v * 100 / total), out = raw.map(Math.floor);
  const missing = 100 - out.reduce((s, v) => s + v, 0);
  raw.map((r, i) => [r - out[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, missing).forEach(([, i]) => { out[i]++; });
  return out;
}
// Rate con ultima scadenza nei prossimi `months` mesi (mese corrente incluso) e quanto liberano al mese.
export function endingSoon(expenses, mk, months = 12) {
  const last = addMonths(mk, months - 1);
  const items = expenses
    .filter(e => e.active && e.endMonth && e.endMonth >= mk && e.endMonth <= last && e.startMonth <= e.endMonth)
    .map(e => ({ ...e, monthly: monthlyEquivalent(e) }))
    .sort((a, b) => a.endMonth.localeCompare(b.endMonth) || a.name.localeCompare(b.name));
  return { items, total: items.reduce((s, e) => s + e.monthly, 0) };
}

// Spese raggruppate per categoria nell'ordine fisso delle categorie (quelle sconosciute in fondo).
export function groupByCategory(items) {
  const order = c => { const i = CATEGORIES.indexOf(c); return i < 0 ? CATEGORIES.length : i; };
  const map = new Map();
  for (const i of items) { if (!map.has(i.category)) map.set(i.category, []); map.get(i.category).push(i); }
  return [...map].sort((a, b) => order(a[0]) - order(b[0]) || a[0].localeCompare(b[0]))
    .map(([category, list]) => ({ category, items: list, total: list.reduce((s, i) => s + i.amount, 0) }));
}

// Spunta "pagata": come il versato del Bilancio, si segna solo nel mese corrente e nei passati.
// In un mese futuro si può solo annullare una spunta già presente (dati di versioni precedenti).
export const isFutureMonth = (mk, current = monthKey()) => mk > current;
export const canTogglePaid = (mk, paid, current = monthKey()) => !isFutureMonth(mk, current) || paid;

// Promemoria scadenze. Distanza in giorni tra oggi e il giorno di addebito nel mese `mk`, calcolata con
// date LOCALI a mezzanotte (niente UTC / toISOString). Il giorno è già portato all'ultimo del mese se serve
// (31 in un mese di 30 giorni = 30). Math.round assorbe le ore di differenza dei cambi d'ora legale.
export function daysUntil(mk, day, now = new Date()) {
  const [y, m] = mk.split('-').map(Number);
  const due = new Date(y, m - 1, Math.min(day, new Date(y, m, 0).getDate()));
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((due - today) / 864e5);
}
// Etichetta per una spesa non pagata: oggi, domani, tra 2 o 3 giorni. Le scadute hanno già "Scaduta".
export function dueSoonLabel(diff, days = 3) {
  if (!Number.isInteger(diff) || diff < 0 || diff > days) return '';
  return diff === 0 ? 'Scade oggi' : diff === 1 ? 'Scade domani' : `Tra ${diff} giorni`;
}
