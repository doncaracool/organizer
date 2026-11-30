// Logica pura del planning. `plan` = 'week' (routine ordinaria) o 'vacation' (piano vacanza, M5):
// gli integratori sono gli stessi in entrambi i casi.
import { addDays } from '../../core/dates.js';
import { planFor } from '../routine/logic.js';
import { suppsFor, groupByMoment } from '../supplements/logic.js';

// Le spunte usano l'identità stabile dell'attività (taskId), non la versione: restano valide se la modifichi.
export const checkKey = (date, kind, id) => `${date}|${kind}|${id}`;

export function dayPlan(tasks, supps, key, weekday, plan = 'week') {
  return {
    tasks: planFor(tasks, plan, key, weekday).map(v => ({ kind: 'task', id: v.taskId, title: v.title, sub: v.time || '' })),
    supps: groupByMoment(suppsFor(supps, key)).map(g => ({
      moment: g.label,
      items: g.items.map(v => ({ kind: 'supp', id: v.taskId, title: v.name, sub: v.dose || '' }))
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
