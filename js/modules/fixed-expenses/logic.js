// Logica pura (nessun accesso a DOM o database): facile da testare.
export const CATEGORIES = ['Casa', 'Utenze', 'Abbonamenti', 'Trasporti', 'Assicurazioni', 'Rate/Finanziamenti', 'Altro'];
export const CADENCES = { 1: 'Mensile', 2: 'Bimestrale', 3: 'Trimestrale', 6: 'Semestrale', 12: 'Annuale' };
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
  if (e.dynamic && e.cadence !== 1) er.push('Il budget a scalare è solo per le spese mensili.');
  if (e.setAside && !(e.cadence > 1)) er.push('L\'accantonamento è solo per le spese non mensili.');
  if (e.dynamic && e.setAside) er.push('Scegli budget a scalare oppure accantonamento, non entrambi.');
  if (e.setAside && e.setAsideFrom && !mk.test(e.setAsideFrom)) er.push('Mese di inizio accantonamento non valido.');
  return er;
}

const sum = a => a.reduce((s, i) => s + i.amount, 0);

// ---- Accantonamento (spese non mensili con setAside) ----
// Primo mese di pagamento dal mese k in poi (incluso), entro l'eventuale fine rata; null se non ce ne sono.
export function nextDue(e, k) {
  const st = idx(e.startMonth), c = e.cadence, i = idx(k);
  const n = i <= st ? st : st + Math.ceil((i - st) / c) * c;
  const d = monthKey(new Date(Math.floor(n / 12), n % 12, 1));
  return e.endMonth && d > e.endMonth ? null : d;
}
// Mesi di accantonamento per il pagamento del mese `due`: i (cadenza − 1) mesi prima, dal mese di attivazione
// (setAsideFrom) in poi. Ciclo completo → quota = importo / cadenza e il mese di pagamento paga il resto.
// Attivato a metà ciclo → l'importo intero si divide sui mesi rimasti prima del pagamento (pagamento escluso).
// Centesimi: tutte le quote uguali (arrotondate), l'ultima assorbe la differenza: la somma torna sempre esatta.
export function asidePlan(e, due) {
  const n = e.cadence, from = e.setAsideFrom || '0000-00';
  const months = [];
  for (let j = n - 1; j >= 1; j--) { const m = addMonths(due, -j); if (m >= from) months.push(m); }
  if (!months.length) return { due, months, quotas: [], full: false };
  const full = months.length === n - 1;
  const parts = full ? n : months.length, q = Math.round(e.amount / parts);
  const quotas = months.map((_, i) => full || i < months.length - 1 ? q : e.amount - q * (months.length - 1));
  return { due, months, quotas, full };
}
// Quota da mettere da parte nel mese k (null se k non è un mese di accantonamento per questa spesa).
export function asideFor(e, k) {
  if (!e.setAside || !(e.cadence > 1) || !live(e, k) || isDue(e, k)) return null;
  const due = nextDue(e, k);
  if (!due) return null;
  const p = asidePlan(e, due), i = p.months.indexOf(k);
  return i < 0 ? null : { ...p, quota: p.quotas[i], index: i };
}
const kindOf = p => p.kind || 'paid'; // 'paid' (spesa pagata, anche dati vecchi senza campo) | 'aside' | 'closed'

// Vista del mese. opts.plan = previsto puro (nessuna spunta né spesa reale: usato dal Bilancio per le quote);
// opts.spends = spese reali delle voci a budget (archivio fixedExpenses.spends).
// Per ogni voce: amount = importo impegnato nel mese, paidAmount = uscita reale (spuntata o spesa).
//  - normale: amount = importo, paidAmount = importo se pagata
//  - accantonamento: nei mesi prima del pagamento una voce "da mettere da parte" (quota, salvata alla spunta);
//    nel mese di pagamento amount = importo − quote messe da parte (previsto: quote previste) → nessun doppio conteggio
//  - budget a scalare: paidAmount = speso reale; amount = max(budget, speso) finché il mese è aperto,
//    = speso dopo "Chiudi il budget del mese" (il residuo torna nello spendibile previsto)
export function monthView(expenses, payments, key, today = new Date(), opts = {}) {
  const plan = !!opts.plan, spends = plan ? [] : (opts.spends || []), pays = plan ? [] : (payments || []);
  const rec = new Map(pays.filter(p => p.month === key).map(p => [p.expenseId, p]));
  const cur = monthKey(today), past = idx(key) < idx(cur), now = key === cur;
  const saved = (e, months) => plan ? null : pays.filter(p => p.expenseId === e.id && kindOf(p) === 'aside' && months.includes(p.month)).reduce((s, p) => s + p.amount, 0);
  const due = expenses.filter(e => isDue(e, key)).map(e => {
    const day = dueDay(e, key), r = rec.get(e.id), dueIn = now ? daysUntil(key, day, today) : null;
    const base = { ...e, day, remaining: e.endMonth ? Math.floor((idx(e.endMonth) - idx(key)) / e.cadence) + 1 : null };
    if (e.dynamic) {
      const spent = spends.filter(x => x.expenseId === e.id && x.month === key).reduce((s, x) => s + x.amount, 0);
      const closed = !!r && kindOf(r) === 'closed', budget = e.amount;
      return { ...base, budget, spent, left: budget - spent, over: Math.max(spent - budget, 0), closed, paid: closed,
        amount: plan ? budget : closed ? spent : Math.max(budget, spent), paidAmount: spent, overdue: false, soon: '' };
    }
    let amount = e.amount, setAside = null;
    if (e.setAside && e.cadence > 1) {
      const p = asidePlan(e, key), planned = p.quotas.reduce((s, q) => s + q, 0), done = plan ? planned : saved(e, p.months);
      amount = Math.max(e.amount - done, 0);
      setAside = { full: e.amount, saved: done, planned, months: p.months.length };
    }
    const paid = !!r && kindOf(r) === 'paid';
    return { ...base, amount, setAside, paid, paidAmount: paid ? amount : 0, overdue: !paid && (past || (now && dueIn < 0)),
      // Promemoria: solo nel mese corrente e solo se non ancora pagata (sparisce appena si spunta).
      soon: !paid && now ? dueSoonLabel(dueIn) : '' };
  });
  // Quote di accantonamento del mese: spuntate = messe da parte (importo salvato alla spunta).
  const aside = expenses.map(e => [e, asideFor(e, key)]).filter(([, a]) => a).map(([e, a]) => {
    const r = rec.get(e.id), done = !!r && kindOf(r) === 'aside', amount = done ? r.amount : a.quota;
    const before = plan ? 0 : saved(e, a.months.filter(m => m < key));
    return { ...e, day: dueDay(e, key), aside: { due: a.due, index: a.index, of: a.months.length, saved: before + (done ? amount : 0), full: e.amount },
      amount, paid: done, paidAmount: done ? amount : 0, overdue: false, soon: '', remaining: null };
  });
  const items = [...due, ...aside].sort((a, b) => a.paid - b.paid || a.day - b.day);
  const cats = new Map();
  items.forEach(i => cats.set(i.category, (cats.get(i.category) || 0) + i.amount));
  const total = sum(items), paidTotal = items.reduce((s, i) => s + i.paidAmount, 0);
  return { items, total, paidTotal, toPay: Math.max(total - paidTotal, 0),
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
