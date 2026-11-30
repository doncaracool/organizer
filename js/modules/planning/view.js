import * as repo from './repo.js';
import * as routine from '../routine/repo.js';
import * as supplements from '../supplements/repo.js';
import { WEEKDAYS, WEEKDAYS_FULL, dateKey, parseKey, addDays, weekStart, weekdayIndex } from '../../core/dates.js';
import { dayPlan, dayProgress, allItems, checkKey } from './logic.js';
import { esc } from '../../core/ui.js';

const fmt = (k, o) => parseKey(k).toLocaleDateString('it-IT', o);
function weekLabel(ws) {
  const we = addDays(ws, 6), same = parseKey(ws).getMonth() === parseKey(we).getMonth();
  return same ? `${parseKey(ws).getDate()}–${fmt(we, { day: 'numeric', month: 'long', year: 'numeric' })}`
    : `${fmt(ws, { day: 'numeric', month: 'short' })} – ${fmt(we, { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

export async function mount(root) {
  const today = () => dateKey(new Date());
  let sel = today(), tasks = [], supps = [], checks = new Set();
  const load = async () => { [tasks, supps, checks] = await Promise.all([routine.list(), supplements.list(), repo.listKeys()]); render(); };

  function render() {
    const t = today(), ws = weekStart(sel), future = sel > t;
    const days = [0, 1, 2, 3, 4, 5, 6].map(i => {
      const k = addDays(ws, i), p = dayPlan(tasks, supps, k, i);
      return { k, i, p, pr: dayProgress(p, checks, k) };
    });
    const cur = days[weekdayIndex(sel)], total = allItems(cur.p).length;
    const row = it => {
      const on = checks.has(checkKey(sel, it.kind, it.id));
      return `<li class="row${on ? ' done' : ''}" data-k="${it.kind}" data-id="${it.id}">
        <button class="chk${on ? ' on' : ''}"${future ? ' disabled' : ''} aria-label="${on ? 'Segna da fare' : 'Segna completata'}: ${esc(it.title)}">${on ? '✓' : ''}</button>
        <div class="grow"><b>${esc(it.title)}</b>${it.sub ? `<small>${esc(it.sub)}</small>` : ''}</div></li>`;
    };
    const sec = (title, items) => `<h3>${title}</h3><ul class="list">${items.map(row).join('')}</ul>`;
    const body = total
      ? (cur.p.tasks.length ? sec('Attività', cur.p.tasks) : '') + cur.p.supps.map(g => sec(`Integratori: ${g.moment.toLowerCase()}`, g.items)).join('')
      : '<p class="empty">Niente in programma per questo giorno. Aggiungi attività nella sezione Attività e integratori nella sezione Integratori.</p>';
    const summary = future ? 'Giorno non ancora arrivato: potrai spuntare da quel giorno.'
      : total ? `${cur.pr.done} di ${total} completate` : '';
    root.innerHTML = `<h1 class="ttl">Planning</h1>
      <div class="mnav"><button data-nav="-1" aria-label="Settimana precedente">‹</button><button id="today" class="cap" aria-label="Torna a oggi">${weekLabel(ws)}</button><button data-nav="1" aria-label="Settimana successiva">›</button></div>
      <div class="days">${days.map(d => `<button class="day${d.k === t ? ' today' : ''}${d.pr.total && d.pr.done === d.pr.total ? ' full' : ''}" data-day="${d.k}" aria-pressed="${d.k === sel}" aria-label="${WEEKDAYS_FULL[d.i]} ${+d.k.slice(8)}">
        <small>${WEEKDAYS[d.i]}</small><b>${+d.k.slice(8)}</b><small>${d.pr.total ? `${d.pr.done}/${d.pr.total}` : '–'}</small></button>`).join('')}</div>
      <h2 class="dayhead">${WEEKDAYS_FULL[cur.i]} ${parseKey(sel).getDate()} ${fmt(sel, { month: 'long' })}</h2>
      <p class="sub">${summary}</p>${body}`;
  }

  root.onclick = async e => {
    const n = e.target.closest('[data-nav],[data-day],#today');
    if (n) {
      sel = n.dataset.nav ? addDays(sel, 7 * +n.dataset.nav) : n.dataset.day || today();
      render(); return;
    }
    const li = e.target.closest('[data-id]');
    if (!li || sel > today()) return;
    const key = checkKey(sel, li.dataset.k, li.dataset.id), on = !checks.has(key);
    await repo.setDone({ key, date: sel, kind: li.dataset.k, itemId: li.dataset.id }, on);
    on ? checks.add(key) : checks.delete(key);
    render();
  };
  await load();
}
