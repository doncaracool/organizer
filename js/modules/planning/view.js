import * as repo from './repo.js';
import * as routine from '../routine/repo.js';
import * as supplements from '../supplements/repo.js';
import { WEEKDAYS, WEEKDAYS_FULL, dateKey, parseKey, addDays, weekStart, weekdayIndex } from '../../core/dates.js';
import { dayPlan, dayProgress, allItems, checkKey, isVacation, periodState, validatePeriod, stopToday } from './logic.js';
import { esc, openSheet, closeSheet } from '../../core/ui.js';

const fmt = (k, o) => parseKey(k).toLocaleDateString('it-IT', o);
function weekLabel(ws) {
  const we = addDays(ws, 6), same = parseKey(ws).getMonth() === parseKey(we).getMonth();
  return same ? `${parseKey(ws).getDate()}–${fmt(we, { day: 'numeric', month: 'long', year: 'numeric' })}`
    : `${fmt(ws, { day: 'numeric', month: 'short' })} – ${fmt(we, { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

export async function mount(root) {
  const today = () => dateKey(new Date());
  let sel = today(), tasks = [], supps = [], checks = new Set(), periods = [];
  const load = async () => { [tasks, supps, checks, periods] = await Promise.all([routine.list(), supplements.list(), repo.listKeys(), repo.listPeriods()]); render(); };

  function render() {
    const t = today(), ws = weekStart(sel), future = sel > t, vacNow = isVacation(periods, t);
    const days = [0, 1, 2, 3, 4, 5, 6].map(i => {
      const k = addDays(ws, i), vac = isVacation(periods, k), p = dayPlan(tasks, supps, k, i, vac ? 'vacation' : 'week');
      return { k, i, p, vac, pr: dayProgress(p, checks, k) };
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
      ? (cur.p.tasks.length ? sec(cur.vac ? 'Piano vacanza' : 'Attività', cur.p.tasks) : '') + cur.p.supps.map(g => sec(`Integratori: ${g.moment.toLowerCase()}`, g.items)).join('')
      : `<p class="empty">${cur.vac ? 'Il piano vacanza è vuoto. Aggiungi le attività nella sezione Attività, scheda Vacanza.' : 'Niente in programma per questo giorno. Aggiungi attività nella sezione Attività e integratori nella sezione Integratori.'}</p>`;
    const summary = future ? 'Giorno non ancora arrivato: potrai spuntare da quel giorno.'
      : total ? `${cur.pr.done} di ${total} completate` : '';
    root.innerHTML = `<div class="ttlrow"><h1 class="ttl">Planning</h1><button id="vac" class="vacbtn${vacNow ? ' on' : ''}">${vacNow ? 'Vacanza attiva' : 'Vacanza'}</button></div>
      <div class="mnav"><button data-nav="-1" aria-label="Settimana precedente">‹</button><button id="today" class="cap" aria-label="Torna a oggi">${weekLabel(ws)}</button><button data-nav="1" aria-label="Settimana successiva">›</button></div>
      <div class="days">${days.map(d => `<button class="day${d.k === t ? ' today' : ''}${d.vac ? ' vac' : ''}${d.pr.total && d.pr.done === d.pr.total ? ' full' : ''}" data-day="${d.k}" aria-pressed="${d.k === sel}" aria-label="${WEEKDAYS_FULL[d.i]} ${+d.k.slice(8)}">
        <small>${WEEKDAYS[d.i]}</small><b>${+d.k.slice(8)}</b><small>${d.pr.total ? `${d.pr.done}/${d.pr.total}` : '–'}</small></button>`).join('')}</div>
      <h2 class="dayhead">${WEEKDAYS_FULL[cur.i]} ${parseKey(sel).getDate()} ${fmt(sel, { month: 'long' })}</h2>
      <p class="sub">${cur.vac ? 'Modalità vacanza. ' : ''}${summary}</p>${body}`;
  }

  function vacSheet() {
    const t = today(), now = isVacation(periods, t);
    const list = [...periods].sort((a, b) => b.start.localeCompare(a.start));
    const d = k => fmt(k, { day: 'numeric', month: 'short', year: 'numeric' });
    const sh = openSheet(`<h2>Modalità vacanza</h2>
      <p class="hint">Nei giorni di vacanza il Planning mostra il piano vacanza al posto della routine settimanale. Gli integratori restano sempre.</p>
      <div class="btns">${now ? '<button class="btn dan" id="stop">Termina da oggi</button>' : '<button class="btn pri" id="start">Attiva da oggi</button>'}</div>
      <h3>Pianifica un intervallo</h3>
      <div class="two"><label>Dal<input name="from" type="date" value="${t}"></label><label>Al<input name="to" type="date" value="${t}"></label></div>
      <p class="err" role="alert"></p>
      <div class="btns"><button class="btn" id="add">Aggiungi periodo</button></div>
      ${list.length ? `<h3>Periodi</h3><ul class="list">${list.map(p => `<li class="row"><div class="grow"><b>${p.end ? `${d(p.start)} – ${d(p.end)}` : `Dal ${d(p.start)}`}</b><small>${p.end ? '' : 'senza data di fine, '}${periodState(p, t)}</small></div><button class="lnk" data-del="${p.id}">Elimina</button></li>`).join('')}</ul>` : ''}`);
    const done = async ops => { await repo.applyPeriods(ops); closeSheet(); periods = await repo.listPeriods(); render(); };
    sh.querySelector('#start')?.addEventListener('click', () => done({ put: [{ id: crypto.randomUUID(), start: t, end: null }] }));
    sh.querySelector('#stop')?.addEventListener('click', () => done(stopToday(periods, t)));
    sh.querySelector('#add').onclick = () => {
      const p = { id: crypto.randomUUID(), start: sh.querySelector('[name=from]').value, end: sh.querySelector('[name=to]').value };
      const er = validatePeriod(p);
      if (!er.length && !p.end) er.push('Scegli la data di fine.');
      if (er.length) { sh.querySelector('.err').textContent = er[0]; return; }
      done({ put: [p] });
    };
    sh.querySelectorAll('[data-del]').forEach(b => { b.onclick = () => { if (confirm('Eliminare questo periodo di vacanza?')) done({ del: [b.dataset.del] }); }; });
  }

  root.onclick = async e => {
    if (e.target.closest('#vac')) { vacSheet(); return; }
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
