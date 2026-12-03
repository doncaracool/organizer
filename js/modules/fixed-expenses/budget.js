// Bilancio mensile: entrate (stipendio + extra), residuo, ripartizione in "secchi", accumulo e obiettivi.
// Logica pura (niente DOM né database), importi in centesimi.
// Percentuali in centesimi di punto (2000 = 20,00%).
// Stipendio, voci ed entrate ricorrenti hanno validità per mese (versioni): modificarle non altera i mesi passati.
import { isValidOn, currentVersions } from '../../core/versions.js';
import { monthView, addMonths } from './logic.js';

export const MODES = [['amount', 'Importo'], ['percent', 'Percentuale'], ['rest', 'Il resto']];
export const EXTRA_KINDS = [['once', 'Una tantum'], ['yearly', 'Ogni anno'], ['monthly', 'Ogni mese']];
const MONTH_START = /^\d{4}-(0[1-9]|1[0-2])-01$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
export const first = mk => `${mk}-01`;
const sum = (arr, f = x => x.amount) => arr.reduce((s, x) => s + f(x), 0);

export const incomeFor = (vs, mk) => vs.find(v => isValidOn(v, first(mk))) || null;
export const bucketsFor = (vs, mk) => vs.filter(v => v.active && isValidOn(v, first(mk))).sort((a, b) => a.order - b.order);
export const currentOf = (vs, taskId) => currentVersions(vs).find(v => v.taskId === taskId);
// Versione più recente (anche se chiusa): serve per il nome di voci eliminate che hanno accumulato in passato.
export const latestOf = (vs, taskId) => vs.filter(v => v.taskId === taskId).sort((a, b) => b.validFrom.localeCompare(a.validFrom))[0];
// Mese di decorrenza della prima versione di una voce.
export const startOf = (vs, taskId) => vs.filter(v => v.taskId === taskId).reduce((m, v) => (!m || v.validFrom < m ? v.validFrom : m), '').slice(0, 7);

// Entrate extra che cadono nel mese: una tantum nel suo mese, annuali nello stesso mese di ogni anno, mensili sempre.
export function extrasFor(vs, mk) {
  return vs.filter(v => isValidOn(v, first(mk)) && mk >= v.firstMonth && (!v.endMonth || mk <= v.endMonth) && (
    v.kind === 'monthly' || (v.kind === 'yearly' && mk.slice(5) === v.firstMonth.slice(5)) || (v.kind === 'once' && mk === v.firstMonth)
  )).sort((a, b) => a.order - b.order);
}

export function parsePercent(s) {
  const n = Number(String(s).replace(/[%\s]/g, '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 && n <= 100 ? Math.round(n * 100) : NaN;
}
export const formatPercent = bp => `${(bp / 100).toLocaleString('it-IT', { maximumFractionDigits: 2 })} %`;

export function validateIncome(rec, cur) {
  const er = [];
  if (!Number.isInteger(rec.amount) || rec.amount <= 0) er.push('Inserisci un importo maggiore di zero.');
  if (!MONTH_START.test(rec.validFrom || '')) er.push('Scegli il mese di decorrenza.');
  else if (cur && rec.validFrom < cur.validFrom) er.push('Il mese di decorrenza non può precedere quello dell\'importo attuale.');
  return er;
}
export function validateBucket(b, cur, others) {
  const er = [];
  if (!b.name) er.push('Dai un nome alla voce.');
  if (!MODES.some(m => m[0] === b.mode)) er.push('Scegli come si calcola la quota.');
  if (b.mode === 'amount' && !(Number.isInteger(b.value) && b.value > 0)) er.push('Inserisci un importo maggiore di zero.');
  if (b.mode === 'percent' && !(Number.isInteger(b.value) && b.value >= 1 && b.value <= 10000)) er.push('Inserisci una percentuale tra 0,01 e 100.');
  if (b.goal != null && !(Number.isInteger(b.goal) && b.goal > 0)) er.push('L\'obiettivo deve essere un importo maggiore di zero.');
  if (!MONTH_START.test(b.validFrom || '')) er.push('Scegli il mese di decorrenza.');
  else if (cur && b.validFrom < cur.validFrom) er.push('Il mese di decorrenza non può precedere quello di inizio della voce.');
  if (b.mode === 'rest' && b.active && others.some(o => o.mode === 'rest' && o.active)) er.push('Esiste già una voce "Il resto": ne può esistere una sola.');
  return er;
}
export function validateExtra(x, cur) {
  const er = [];
  if (!x.name) er.push('Dai un nome all\'entrata.');
  if (!Number.isInteger(x.amount) || x.amount <= 0) er.push('Inserisci un importo maggiore di zero.');
  if (!EXTRA_KINDS.some(k => k[0] === x.kind)) er.push('Scegli la ricorrenza.');
  if (!MONTH.test(x.firstMonth || '')) er.push('Scegli il mese.');
  if (x.endMonth && (x.kind === 'once' || !MONTH.test(x.endMonth) || x.endMonth < x.firstMonth)) er.push('La fine non può precedere il primo mese.');
  if (!MONTH_START.test(x.validFrom || '')) er.push('Scegli il mese di decorrenza.');
  else if (cur && x.kind !== 'once' && x.validFrom < cur.validFrom) er.push('Il mese di decorrenza non può precedere quello dell\'importo attuale.');
  return er;
}

// Le percentuali valgono sempre sul residuo totale; "il resto" prende ciò che non è già assegnato.
export function allocate(residual, buckets) {
  const cap = Math.max(residual, 0);
  const rows = buckets.map(b => ({ ...b, amount: b.mode === 'amount' ? b.value : b.mode === 'percent' ? Math.round(cap * b.value / 10000) : 0 }));
  const fixed = rows.reduce((s, r) => s + r.amount, 0);
  const rest = rows.find(r => r.mode === 'rest');
  if (rest) rest.amount = Math.max(cap - fixed, 0);
  const assigned = rows.reduce((s, r) => s + r.amount, 0);
  const percentSum = rows.filter(r => r.mode === 'percent').reduce((s, r) => s + r.value, 0);
  return { rows, assigned, unassigned: Math.max(cap - assigned, 0), over: Math.max(assigned - cap, 0), percentSum, percentOver: percentSum > 10000 };
}

// Bilancio del mese. Le entrate extra con destinazione vanno direttamente alla loro voce (se attiva nel mese);
// tutte le altre entrano nel residuo da ripartire. Senza alcuna entrata il bilancio non si calcola.
export function balance(income, monthTotal, buckets, extras = []) {
  if (!income && !extras.length) return { hasIncome: false, expenses: monthTotal };
  const ids = new Set(buckets.map(b => b.taskId));
  const xs = extras.map(x => ({ ...x, directed: !!x.bucketId && ids.has(x.bucketId) }));
  const salary = income ? income.amount : 0, extrasTotal = sum(xs), totalIncome = salary + extrasTotal;
  const directedTotal = sum(xs.filter(x => x.directed));
  const distributable = totalIncome - directedTotal - monthTotal;
  const a = allocate(distributable, buckets);
  for (const r of a.rows) {
    r.quota = r.amount;
    r.direct = sum(xs.filter(x => x.directed && x.bucketId === r.taskId));
    r.amount += r.direct;
  }
  return {
    hasIncome: true, hasSalary: !!income, salary, extras: xs, extrasTotal, totalIncome, expenses: monthTotal,
    residual: totalIncome - monthTotal, distributable, directedTotal, deficit: Math.max(-distributable, 0),
    rows: a.rows, assigned: a.assigned + directedTotal, unassigned: a.unassigned, over: a.over,
    percentSum: a.percentSum, percentOver: a.percentOver
  };
}

// s = { expenses, income, buckets, extras }
export function computeMonth(s, mk) {
  const total = monthView(s.expenses, [], mk, undefined, { plan: true }).total; // previsto puro: budget pieni, quote previste
  return { mk, ...balance(incomeFor(s.income, mk), total, bucketsFor(s.buckets, mk), extrasFor(s.extras || [], mk)) };
}
export function monthSeries(s, from, to) {
  const out = [];
  for (let mk = from; mk <= to; mk = addMonths(mk, 1)) out.push(computeMonth(s, mk));
  return out;
}
// Somma delle quote previste per ogni voce tra due mesi (inclusi); i mesi senza entrate non danno quote.
export function accumulate(series, from, to) {
  const byBucket = {};
  let months = 0, skipped = 0;
  for (const m of series) {
    if (m.mk < from || m.mk > to) continue;
    months++;
    if (!m.hasIncome) { skipped++; continue; }
    for (const r of m.rows) byBucket[r.taskId] = (byBucket[r.taskId] || 0) + r.amount;
  }
  return { byBucket, total: Object.values(byBucket).reduce((s, v) => s + v, 0), months, skipped };
}
// Primo mese in cui l'accumulo dalla decorrenza raggiunge l'obiettivo (entro la serie calcolata).
export function goalEta(series, taskId, goal, start, mk) {
  let acc = 0;
  for (const m of series) {
    if (m.mk < start || !m.hasIncome) continue;
    acc += m.rows.find(r => r.taskId === taskId)?.amount || 0;
    if (acc >= goal) return { state: m.mk <= mk ? 'reached' : 'future', month: m.mk };
  }
  return { state: 'never', month: null };
}

// ---- Versamenti reali, spendibile, obiettivi ----
export const depositKey = (taskId, mk) => `${taskId}|${mk}`;
// Somma dei versamenti reali per voce tra due mesi (inclusi).
export function depositsSum(deposits, from, to) {
  const byBucket = {};
  for (const d of deposits) if (d.month >= from && d.month <= to) byBucket[d.taskId] = (byBucket[d.taskId] || 0) + d.amount;
  return { byBucket, total: Object.values(byBucket).reduce((s, v) => s + v, 0) };
}
// Lo spendibile liberamente è il non assegnato più l'eventuale voce "Il resto", che ne fa le veci.
// Le altre voci sono "risparmi": hanno spunta di versamento, accumulo e obiettivo.
export function spendableOf(m) {
  const rest = m.rows.filter(r => r.mode === 'rest'), saves = m.rows.filter(r => r.mode !== 'rest');
  return { amount: m.unassigned + sum(rest), rest: rest[0] || null, saves, savesTotal: sum(saves) };
}
// Obiettivo calcolato sul versato reale. Se non è ancora raggiunto, la data prevista somma alle quote
// già versate le quote previste dei mesi successivi a `mk`.
export function goalStatus(series, deposits, taskId, goal, start, mk) {
  let done = 0, reached = null;
  for (const d of deposits.filter(d => d.taskId === taskId && d.month >= start && d.month <= mk).sort((a, b) => a.month.localeCompare(b.month))) {
    done += d.amount;
    if (!reached && done >= goal) reached = d.month;
  }
  if (reached) return { state: 'reached', month: reached, done };
  let p = done;
  for (const m of series) {
    if (m.mk <= mk || !m.hasIncome) continue;
    p += m.rows.find(r => r.taskId === taskId)?.amount || 0;
    if (p >= goal) return { state: 'future', month: m.mk, done };
  }
  return { state: 'never', month: null, done };
}

// ---- Consuntivo: contano solo le spunte ("Pagata" sulle spese, "Versato" sulle voci) ----
// Il piano (quote, previsto) resta come riferimento; disponibilità e resoconti usano solo ciò che è spuntato.
// s = { expenses, payments, income, buckets, extras, deposits }
export function actualMonth(s, mk) {
  const plan = computeMonth(s, mk), v = monthView(s.expenses, s.payments || [], mk, undefined, { spends: s.spends });
  const deps = (s.deposits || []).filter(d => d.month === mk), done = new Set(deps.map(d => d.taskId));
  const income = plan.hasIncome ? plan.totalIncome : 0, deposited = sum(deps);
  const sp = plan.hasIncome ? spendableOf(plan) : null;
  return {
    mk, plan, hasIncome: plan.hasIncome, income,
    expenses: v.total, paid: v.paidTotal, toPay: v.toPay,
    deposited, toDeposit: sp ? sum(sp.saves.filter(r => !done.has(r.taskId))) : 0,
    rimane: income - v.paidTotal,                    // entrate − spese pagate
    spendable: income - v.paidTotal - deposited,     // entrate − spese pagate − versamenti spuntati
    plannedRimane: income - v.total,                 // se si paga tutto il previsto
    plannedSpendable: income - v.total - (sp ? sp.savesTotal : 0) // se si paga e si versa tutto
  };
}
// Anno: consuntivo dei mesi fino a `current` (incluso). I mesi futuri non hanno spunte: restano fuori dai totali.
export function yearActual(s, yr, current) {
  const rows = [], byBucket = {};
  const tot = { income: 0, paid: 0, deposited: 0, spendable: 0, months: 0 };
  for (let i = 1; i <= 12; i++) {
    const mk = `${yr}-${String(i).padStart(2, '0')}`;
    if (mk > current) { rows.push({ mk, future: true, income: computeMonth(s, mk).totalIncome || 0 }); continue; }
    const a = actualMonth(s, mk), active = a.hasIncome || a.paid > 0 || a.deposited > 0;
    rows.push({ ...a, future: false, active });
    if (!active) continue;
    tot.income += a.income; tot.paid += a.paid; tot.deposited += a.deposited; tot.spendable += a.spendable; tot.months++;
  }
  for (const d of s.deposits || []) {
    if (d.month.slice(0, 4) !== String(yr) || d.month > current) continue;
    const b = byBucket[d.taskId] || (byBucket[d.taskId] = { total: 0, months: {} });
    b.total += d.amount; b.months[d.month] = (b.months[d.month] || 0) + d.amount;
  }
  return { rows, tot, byBucket };
}

// Quote del mese ancora da versare (voci risparmio non spuntate, con importo previsto > 0).
export function pendingDeposits(s, mk) {
  const m = computeMonth(s, mk);
  if (!m.hasIncome) return [];
  const done = new Set((s.deposits || []).filter(d => d.month === mk).map(d => d.taskId));
  return spendableOf(m).saves.filter(r => !done.has(r.taskId) && r.amount > 0).map(r => ({ taskId: r.taskId, name: r.name, amount: r.amount }));
}
