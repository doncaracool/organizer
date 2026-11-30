import { parseKey } from '../../core/dates.js';
export function validate(i) {
  const er = [];
  if (!i.title) er.push('Scrivi cosa devi fare o ricordare.');
  if (i.due && !/^\d{4}-\d{2}-\d{2}$/.test(i.due)) er.push('La data non è valida.');
  return er;
}
const byOrder = (a, b) => a.order - b.order;
const byDue = (a, b) => a.due.localeCompare(b.due) || a.order - b.order;
export function sections(items, today) {
  const open = items.filter(i => !i.done);
  return {
    overdue: open.filter(i => i.due && i.due < today).sort(byDue),
    today: open.filter(i => i.due === today).sort(byOrder),
    upcoming: open.filter(i => i.due > today).sort(byDue),
    nodate: open.filter(i => !i.due).sort(byOrder),
    done: items.filter(i => i.done).sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || ''))
  };
}
// Da evidenziare: scadute + per oggi (non completate).
export const dueCount = (items, today) => items.filter(i => !i.done && i.due && i.due <= today).length;
export function dueLabel(due, today) {
  if (!due) return '';
  const diff = Math.round((parseKey(due) - parseKey(today)) / 864e5);
  if (diff === 0) return 'Oggi';
  if (diff === 1) return 'Domani';
  if (diff === -1) return 'Scaduta ieri';
  if (diff < 0) return `Scaduta da ${-diff} giorni`;
  return parseKey(due).toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' });
}
