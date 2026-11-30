// Logica pura del planning. `plan` = 'week' (routine ordinaria) o 'vacation' (piano vacanza, M5):
// gli integratori sono gli stessi in entrambi i casi.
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
