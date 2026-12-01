// Bilancio mensile: stipendio, residuo e ripartizione in "secchi". Logica pura, importi in centesimi.
// Le percentuali sono in centesimi di punto (2000 = 20,00%). Stipendio e voci hanno validità per mese.
import { isValidOn, currentVersions } from '../../core/versions.js';

export const MODES = [['amount', 'Importo'], ['percent', 'Percentuale'], ['rest', 'Il resto']];
const MONTH_START = /^\d{4}-(0[1-9]|1[0-2])-01$/;
const first = mk => `${mk}-01`;

export const incomeFor = (vs, mk) => vs.find(v => isValidOn(v, first(mk))) || null;
export const bucketsFor = (vs, mk) => vs.filter(v => v.active && isValidOn(v, first(mk))).sort((a, b) => a.order - b.order);
export const currentOf = (vs, taskId) => currentVersions(vs).find(v => v.taskId === taskId);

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
  if (!MONTH_START.test(b.validFrom || '')) er.push('Scegli il mese di decorrenza.');
  else if (cur && b.validFrom < cur.validFrom) er.push('Il mese di decorrenza non può precedere quello di inizio della voce.');
  if (b.mode === 'rest' && b.active && others.some(o => o.mode === 'rest' && o.active)) er.push('Esiste già una voce "Il resto": ne può esistere una sola.');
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
export function balance(income, monthTotal, buckets) {
  if (!income) return { hasIncome: false };
  const residual = income.amount - monthTotal;
  return { hasIncome: true, income: income.amount, expenses: monthTotal, residual, deficit: Math.max(-residual, 0), ...allocate(residual, buckets) };
}
