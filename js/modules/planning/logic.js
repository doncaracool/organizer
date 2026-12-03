// Logica pura del planning. `plan` = 'week' (routine ordinaria) o 'vacation' (piano vacanza, M5):
// gli integratori sono gli stessi in entrambi i casi.
import { addDays, weekStart, weekdayIndex, monthRange } from '../../core/dates.js';
import { tasksFor, timeLabel } from '../routine/logic.js';
import { supplementsOn } from '../diet/api.js'; // integratori: giorni, quantità e pasti decisi dal modulo Dieta

// Le spunte usano l'identità stabile dell'attività (taskId), non la versione: restano valide se la modifichi.
export const checkKey = (date, kind, id) => `${date}|${kind}|${id}`;

// `plan` = 'vacation' nei giorni di vacanza: le fisse lasciano il posto al piano vacanza,
// le temporanee restano (sono impegni con date precise).
export function dayPlan(tasks, supps, key, weekday, plan = 'week') {
  return {
    tasks: tasksFor(tasks, key, weekday, plan === 'vacation').map(v => ({
      kind: 'task', id: v.taskId, title: v.title, time: v.time || '', endTime: v.endTime || '', temp: v.plan === 'temp',
      sub: `${timeLabel(v)}${v.plan === 'temp' ? ', temporanea' : ''}` })),
    supps: supplementsOn(supps, key).map(g => ({
      moment: g.label,
      items: g.items.map(v => ({ kind: 'supp', id: v.id, title: v.name, sub: [v.dose, v.note].filter(Boolean).join(' · ') }))
    }))
  };
}
export const allItems = p => [...p.tasks, ...p.supps.flatMap(g => g.items)];
export function dayProgress(p, checks, key) {
  const items = allItems(p);
  return { done: items.filter(i => checks.has(checkKey(key, i.kind, i.id))).length, total: items.length };
}

// Modalità vacanza: periodi {id, start, end|null}; end null = senza data di fine (attivata "da oggi").
export const isVacation = (periods, key) => periods.some(p => p.start <= key && (!p.end || key <= p.end));
export const periodState = (p, today) => p.start > today ? 'programmato' : (!p.end || p.end >= today ? 'in corso' : 'concluso');
export function validatePeriod(p) {
  const er = [];
  if (!p.start) er.push('Scegli la data di inizio.');
  else if (p.end && p.end < p.start) er.push('La fine non può precedere l\'inizio.');
  return er;
}
// "Termina da oggi": chiude a ieri i periodi in corso (o li elimina se partivano oggi).
export function stopToday(periods, today) {
  const out = { put: [], del: [] };
  for (const p of periods.filter(p => p.start <= today && (!p.end || p.end >= today)))
    if (p.start >= today) out.del.push(p.id); else out.put.push({ ...p, end: addDays(today, -1) });
  return out;
}

// Avanzamento: percentuale = spunte / elementi previsti (attività + integratori), arrotondata per difetto
// così il 100% compare solo quando è stato completato tutto.
export function rangeProgress(ctx, from, to) {
  let done = 0, total = 0, days = 0, perfect = 0;
  for (let k = from; k <= to; k = addDays(k, 1)) {
    const p = dayPlan(ctx.tasks, ctx.supps, k, weekdayIndex(k), isVacation(ctx.periods, k) ? 'vacation' : 'week');
    const pr = dayProgress(p, ctx.checks, k);
    done += pr.done; total += pr.total;
    if (pr.total) { days++; if (pr.done === pr.total) perfect++; }
  }
  return { done, total, days, perfect, pct: total ? Math.floor(done * 100 / total) : 0 };
}
// Settimane di un mese, ritagliate sul mese e su oggi (il mese conta fino a oggi).
export function monthWeeks(ctx, mk, today) {
  const { first, last } = monthRange(mk), end = last < today ? last : today, out = [];
  if (first > end) return out;
  for (let ws = weekStart(first); ws <= end; ws = addDays(ws, 7)) {
    const from = ws < first ? first : ws, we = addDays(ws, 6), to = we > end ? end : we;
    out.push({ from, to, ...rangeProgress(ctx, from, to) });
  }
  return out;
}
export function motivation(pct, total, inProgress = false) {
  if (!total) return 'Ancora nessun dato per questo mese.';
  if (pct === 100) return inProgress ? 'Tutto completato finora: stai tenendo un ritmo perfetto!' : 'Mese perfetto: hai completato tutto, senza saltare nulla. Complimenti!';
  if (pct >= 90) return 'Risultato eccellente: sei a un passo dalla perfezione.';
  if (pct >= 75) return 'Bel lavoro, la costanza si vede. Continua così!';
  if (pct >= 50) return 'Buon passo: con un piccolo sforzo in più puoi salire ancora.';
  return 'Si riparte da qui: ogni spunta è un passo avanti.';
}

// ---- Giornata di oggi ----
// "In corso": attività non completate la cui fascia (inizio–fine) comprende l'ora attuale.
// "Prossima": la prima attività non completata che inizia dopo l'ora attuale. Orari 'HH:MM' locali.
export function nowMarks(items, isDone, now) {
  const open = items.filter(i => i.kind === 'task' && !isDone(i));
  return {
    current: open.filter(i => i.time && i.endTime && i.time <= now && now < i.endTime).map(i => i.id),
    next: open.filter(i => i.time && i.time > now).sort((a, b) => a.time.localeCompare(b.time))[0]?.id || null
  };
}
// Attività del giorno ancora da spuntare (per "Segna tutte completate").
export const pendingTasks = (p, checks, key) => p.tasks.filter(i => !checks.has(checkKey(key, i.kind, i.id)));
// Integratori del giorno non ancora assunti (tutti i pasti), per "Segna tutti assunti".
export const pendingSupps = (p, checks, key) => p.supps.flatMap(g => g.items).filter(i => !checks.has(checkKey(key, i.kind, i.id)));
