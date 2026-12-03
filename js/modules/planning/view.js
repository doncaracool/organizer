import * as repo from './repo.js';
import * as routine from '../routine/repo.js';
import { timeKey, WEEKDAYS, WEEKDAYS_FULL, dateKey, parseKey, addDays, weekStart, weekdayIndex, monthRange, shiftMonth } from '../../core/dates.js';
import { dayPlan, dayProgress, allItems, checkKey, isVacation, periodState, validatePeriod, stopToday, rangeProgress, monthWeeks, motivation, nowMarks, pendingTasks, pendingSupps } from './logic.js';
import { esc, openSheet, closeSheet, sheetAction, delegate, isSheetOpen } from '../../core/ui.js';
import { repairVersions } from '../../core/versions.js';
import { tasksHtml, taskForm } from './tasks.js';
import { loadDiet, dayInfo, dietDayForm, loadSupplements } from '../diet/api.js';
import { loadNotes, notesOn, setNoteDone, dueCount } from '../todo/api.js';
import { dietTag, dietLine } from './diet.js';

const fmt = (k, o) => parseKey(k).toLocaleDateString('it-IT', o);
function weekLabel(ws) {
  const we = addDays(ws, 6), same = parseKey(ws).getMonth() === parseKey(we).getMonth();
  return same ? `${parseKey(ws).getDate()}–${fmt(we, { day: 'numeric', month: 'long', year: 'numeric' })}`
    : `${fmt(ws, { day: 'numeric', month: 'short' })} – ${fmt(we, { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

export async function mount(root) {
  const today = () => dateKey(new Date());
  let sel = today(), tasks = [], supps = [], notes = [], checks = new Set(), periods = [], mode = 'week', rep = today().slice(0, 7);
  // Blocchi completati che l'utente ha riaperto (giorno|blocco): restano aperti ai ridisegni successivi.
  const openBlocks = new Set();
  root.addEventListener?.('toggle', e => {
    const d = e.target;
    if (!d.matches?.('details.blk.complete')) return;
    const k = `${sel}|${d.dataset.blk}`;
    if (d.open) openBlocks.add(k); else openBlocks.delete(k);
  }, true); // "toggle" non risale: si ascolta in cattura
  // Carica tutto; ripara eventuali versioni duplicate delle attività lasciate da doppi tocchi nelle versioni precedenti.
  const load = async () => {
    [tasks, supps, checks, periods, notes] = await Promise.all([routine.list(), loadSupplements(), repo.listKeys(), repo.listPeriods(), loadNotes()]);
    const fix = repairVersions(tasks);
    if (fix.put.length || fix.del.length) { await routine.apply(fix); tasks = await routine.list(); }
    // Dieta: letta dal modulo diet (dietDay); un errore lì non deve bloccare il Planning.
    try { diet = await loadDiet(dctx()); } catch { diet = null; }
    render();
  };
  const tstate = () => ({ tasks, today: today() });
  let diet = null; // { protocol, explicit, snapshots } dal modulo Dieta
  const dctx = () => ({ tasks, periods, today: today() });
  const dinfo = date => dayInfo(diet, dctx(), date);

  const seg = () => `<div class="seg">${[['week', 'Settimana'], ['tasks', 'Attività'], ['report', 'Resoconto']].map(([k, n]) => `<button data-mode="${k}" aria-pressed="${k === mode}">${n}</button>`).join('')}</div>`;
  const progressHtml = wk => wk.total
    ? `<div class="wprog"><div class="wl"><span>Avanzamento settimana</span><b>${wk.pct}%</b></div>
      <div class="prog" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${wk.pct}"><i style="width:${wk.pct}%"></i></div>
      <small>${wk.done} di ${wk.total} completate${wk.pct === 100 ? ', settimana perfetta!' : ''}</small></div>`
    : '<p class="sub">Niente in programma questa settimana.</p>';

  function renderReport() {
    const ctx = { tasks, supps, checks, periods }, t = today(), { first, last } = monthRange(rep);
    const m = first <= t ? rangeProgress(ctx, first, last < t ? last : t) : { done: 0, total: 0, days: 0, perfect: 0, pct: 0 };
    const current = rep === t.slice(0, 7), short = k => fmt(k, { day: 'numeric', month: 'short' });
    const lbl = w => w.from === w.to ? short(w.from) : `${parseKey(w.from).getDate()}–${short(w.to)}`;
    root.innerHTML = `<h1 class="ttl">Planning</h1>${seg()}
      <div class="mnav"><button data-rnav="-1" aria-label="Mese precedente">‹</button><button id="rtoday" class="cap" aria-label="Torna al mese corrente">${fmt(first, { month: 'long', year: 'numeric' })}</button><button data-rnav="1" aria-label="Mese successivo">›</button></div>
      ${m.total ? `<section class="rep"><p class="big">${m.pct}%</p>
        <p class="sub">${m.done} di ${m.total} completate${current ? ' fino a oggi' : ''}</p>
        <div class="prog" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${m.pct}"><i style="width:${m.pct}%"></i></div>
        <p class="msg">${motivation(m.pct, m.total, current)}</p>
        <p class="sub">Giorni perfetti: ${m.perfect} su ${m.days}</p>
        <h3>Settimane</h3><ul class="list">${monthWeeks(ctx, rep, t).filter(w => w.total).map(w => `<li class="row"><div class="grow"><b>${lbl(w)}</b><div class="prog"><i style="width:${w.pct}%"></i></div></div><span class="amt">${w.pct}%</span></li>`).join('')}</ul></section>`
        : '<p class="empty">Nessun dato per questo mese: non c\'era nulla in programma oppure il mese non è ancora iniziato.</p>'}`;
  }

  function render() {
    if (mode === 'report') return renderReport();
    if (mode === 'tasks') { root.innerHTML = `<h1 class="ttl">Planning</h1>${seg()}${tasksHtml(tstate())}`; return; }
    const t = today(), ws = weekStart(sel), future = sel > t, vacNow = isVacation(periods, t);
    const wk = rangeProgress({ tasks, supps, checks, periods }, ws, addDays(ws, 6));
    const days = [0, 1, 2, 3, 4, 5, 6].map(i => {
      const k = addDays(ws, i), vac = isVacation(periods, k), p = dayPlan(tasks, supps, k, i, vac ? 'vacation' : 'week');
      return { k, i, p, vac, pr: dayProgress(p, checks, k), due: dueCount(notes, k) }; // due = note che scadono quel giorno
    });
    const cur = days[weekdayIndex(sel)], total = allItems(cur.p).length;
    // Solo oggi: "In corso" e "Prossima" con l'ora locale del dispositivo.
    const marks = sel === t ? nowMarks(cur.p.tasks, i => checks.has(checkKey(sel, i.kind, i.id)), timeKey()) : { current: [], next: null };
    const badge = it => marks.current.includes(it.id) ? '<span class="pill now">In corso</span>' : marks.next === it.id ? '<span class="pill nextp">Prossima</span>' : '';
    // "Segna tutte completate": oggi o giorni passati, con almeno 2 attività ancora aperte.
    const open = future ? [] : pendingTasks(cur.p, checks, sel);
    const bulk = open.length > 1 ? `<button class="bulk" data-doneall="tasks">Segna tutte completate <span>${open.length} attività</span></button>` : '';
    // "Segna tutti assunti" sugli integratori: stesse regole (oggi o passati, almeno 2 ancora da assumere).
    const openS = future ? [] : pendingSupps(cur.p, checks, sel);
    const bulkS = openS.length > 1 ? `<button class="bulk" data-doneall="supps">Segna tutti assunti <span>${openS.length} integratori</span></button>` : '';
    // Righe della giornata: servono solo alla spunta. Le attività mostrano l'orario a sinistra.
    // Sottotitolo: con la pill "Scade oggi" visibile, il testo non la ripete.
    const sub = (it, on) => it.urgent && !on ? it.sub.replace(/^Scade (oggi|questo giorno)( · )?/, '') : it.sub;
    // Voci di Note: spunta = voce completata anche in Note (non usa l'archivio delle spunte del Planning).
    const row = it => {
      const on = it.kind === 'note' ? it.done : checks.has(checkKey(sel, it.kind, it.id));
      // fulltext: titolo e sottotitolo vanno a capo, mai tagliati con i puntini (vedi .fulltext in app.css)
      return `<li class="row fulltext${on ? ' done' : ''}${it.urgent && !on ? ' urgent' : ''}" data-k="${it.kind}" data-id="${it.id}">
        <button class="chk${on ? ' on' : ''}"${future ? ' disabled' : ''} aria-label="${on ? 'Segna da fare' : 'Segna completata'}: ${esc(it.title)}">${on ? '✓' : ''}</button>
        ${it.kind === 'task' ? `<span class="tm${it.time ? '' : ' none'}"><b>${it.time || '–'}</b>${it.time && it.endTime ? `<small>${it.endTime}</small>` : ''}</span>` : ''}
        <div class="grow"><b>${esc(it.title)}</b>${it.kind === 'task' ? (it.time ? '' : `<small>${it.endTime ? `fino alle ${it.endTime}` : 'senza orario'}</small>`) : sub(it, on) ? `<small>${esc(sub(it, on))}</small>` : ''}</div><span class="pills col">${badge(it)}${it.urgent && !on ? `<span class="pill urg">${it.tag}</span>` : ''}${it.temp ? '<span class="pill">Temporanea</span>' : ''}</span></li>`;
    };
    // ---- Giorno: blocchi con titolo e conteggio. Un blocco tutto spuntato si comprime in una riga (riapribile con un
    // tocco, e resta aperto finché si resta su quel giorno); "Note in scadenza" è sempre aperto e sempre in cima.
    const isOn = it => it.kind === 'note' ? it.done : checks.has(checkKey(sel, it.kind, it.id));
    const block = (id, title, items, inner) => {
      const done = items.filter(isOn).length, all = items.length, complete = all > 0 && done === all;
      const head = `<span class="bt">${title}</span><span class="bc${complete ? ' ok' : ''}">${complete ? '✓ ' : ''}${done}/${all}</span>`;
      if (id === 'notes') return `<section class="blk" data-blk="notes"><h3 class="bh">${head}</h3>${inner}</section>`;
      const open = !complete || openBlocks.has(`${sel}|${id}`);
      return `<details class="blk${complete ? ' complete' : ''}" data-blk="${id}"${open ? ' open' : ''}><summary class="bh">${head}<span class="bchev" aria-hidden="true">›</span></summary>${inner}</details>`;
    };
    const list = items => `<ul class="list">${items.map(row).join('')}</ul>`;
    // Note spuntabili con scadenza previste quel giorno (regole nel modulo Note); fuori dal conteggio di avanzamento.
    const dayNotes = notesOn(notes, sel, t);
    const suppItems = cur.p.supps.flatMap(g => g.items);
    const blocks = [
      dayNotes.length ? block('notes', 'Note in scadenza', dayNotes, list(dayNotes)) : '',
      cur.p.tasks.length ? block('tasks', cur.vac ? 'Piano vacanza' : 'Attività', cur.p.tasks, list(cur.p.tasks) + bulk) : '',
      // Integratori: un solo blocco, con un sottotitolo per pasto.
      suppItems.length ? block('supps', 'Integratori', suppItems, cur.p.supps.map(g => `<h4 class="meal">${esc(g.moment)}</h4>${list(g.items)}`).join('') + bulkS) : ''
    ].join('');
    const body = blocks || `<p class="empty">${cur.vac ? 'Il piano vacanza è vuoto. Aggiungi le attività da Attività, tipologia Vacanza.' : 'Niente in programma per questo giorno. Aggiungi attività da Attività e integratori nella scheda Dieta.'}</p>`;
    const dpct = total ? Math.floor(cur.pr.done * 100 / total) : 0;
    const summary = future ? 'Giorno non ancora arrivato: potrai spuntare da quel giorno.'
      : total ? `${cur.pr.done} di ${total} completate` : 'Nessuna attività o integratore';
    // Intestazione compatta del giorno: data, avanzamento e dieta in un unico riquadro.
    const head = `<section class="dayhd"><div class="dhrow"><h2 class="dayhead">${WEEKDAYS_FULL[cur.i]} ${parseKey(sel).getDate()} ${fmt(sel, { month: 'long' })}</h2>
        ${total && !future ? `<b class="dpct${dpct === 100 ? ' ok' : ''}">${dpct}%</b>` : ''}</div>
      ${total && !future ? `<div class="prog" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${dpct}"><i style="width:${dpct}%"></i></div>` : ''}
      <p class="sub">${cur.vac ? 'Modalità vacanza · ' : ''}${summary}</p>${dietLine(dinfo(sel))}</section>`;
    root.innerHTML = `<div class="ttlrow"><h1 class="ttl">Planning</h1><button id="vac" class="vacbtn${vacNow ? ' on' : ''}">${vacNow ? 'Vacanza attiva' : 'Vacanza'}</button></div>
      ${seg()}<div class="mnav"><button data-nav="-1" aria-label="Settimana precedente">‹</button><button id="today" class="cap wk" aria-label="Torna a oggi">${weekLabel(ws)}</button><button data-nav="1" aria-label="Settimana successiva">›</button></div>
      ${progressHtml(wk)}<div class="days">${days.map(d => `<button class="day${d.k === t ? ' today' : ''}${d.vac ? ' vac' : ''}${d.pr.total && d.pr.done === d.pr.total ? ' full' : ''}${d.due ? ' due' : ''}" data-day="${d.k}" aria-pressed="${d.k === sel}" aria-label="${WEEKDAYS_FULL[d.i]} ${+d.k.slice(8)}${d.due ? `, ${d.due === 1 ? '1 nota in scadenza' : `${d.due} note in scadenza`}` : ''}">
        <small>${WEEKDAYS[d.i]}</small><b>${+d.k.slice(8)}</b><small>${d.pr.total ? `${d.pr.done}/${d.pr.total}` : '–'}</small>${dietTag(dinfo(d.k))}</button>`).join('')}</div>
      ${head}${body}`;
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
    // Ogni pulsante passa da sheetAction: bloccato mentre salva, errori mostrati nella scheda.
    const on = (el, fn) => el?.addEventListener('click', sheetAction(sh, fn));
    on(sh.querySelector('#start'), () => done({ put: [{ id: crypto.randomUUID(), start: t, end: null }] }));
    on(sh.querySelector('#stop'), () => done(stopToday(periods, t)));
    on(sh.querySelector('#add'), async () => {
      const p = { id: crypto.randomUUID(), start: sh.querySelector('[name=from]').value, end: sh.querySelector('[name=to]').value };
      const er = validatePeriod(p);
      if (!er.length && !p.end) er.push('Scegli la data di fine.');
      if (er.length) { sh.querySelector('.err').textContent = er[0]; return; }
      await done({ put: [p] });
    });
    sh.querySelectorAll('[data-del]').forEach(b => on(b, async () => { if (confirm('Eliminare questo periodo di vacanza?')) await done({ del: [b.dataset.del] }); }));
  }

  // Tocchi della vista: un gestore protetto (un'azione alla volta, errori visibili, ricarica in caso di errore).
  // Segna completate tutte le attività aperte del giorno selezionato, dopo conferma. Mai nei giorni futuri.
  // what: 'tasks' (attività) | 'supps' (integratori: "Segna tutti assunti").
  async function completeAll(what = 'tasks') {
    if (sel > today()) return;
    const wd = weekdayIndex(sel), p = dayPlan(tasks, supps, sel, wd, isVacation(periods, sel) ? 'vacation' : 'week');
    const open = what === 'supps' ? pendingSupps(p, checks, sel) : pendingTasks(p, checks, sel);
    if (!open.length) return;
    const when = sel === today() ? 'di oggi' : `di ${fmt(sel, { weekday: 'long', day: 'numeric', month: 'long' })}`;
    const msg = what === 'supps'
      ? `Segnare come assunti ${open.length === 1 ? "l'integratore rimanente" : `i ${open.length} integratori rimanenti`} ${when}?`
      : `Segnare come completate ${open.length === 1 ? "l'attività rimanente" : `le ${open.length} attività rimanenti`} ${when}?`;
    if (!confirm(msg)) return;
    await repo.setDoneMany(open.map(i => ({ key: checkKey(sel, i.kind, i.id), date: sel, kind: i.kind, itemId: i.id })));
    checks = await repo.listKeys();
    render();
  }

  // Aggiornamento al minuto di "In corso" / "Prossima" (solo se si guarda oggi e nessuna scheda è aperta).
  const timer = setInterval(() => {
    if (!root.isConnected) return clearInterval(timer);
    if (mode === 'week' && sel === today() && !isSheetOpen() && !document.hidden) render();
  }, 60000);

  delegate(root, '[data-doneall],[data-dtype],#vac,[data-mode],[data-rnav],#rtoday,[data-nav],[data-day],#today,[data-task],#addtask,[data-id]', async el => {
    const d = el.dataset;
    if (d.doneall) return completeAll(d.doneall === 'supps' ? 'supps' : 'tasks');
    if (d.dtype) return dietDayForm(() => ({ ...diet, ...dctx() }), d.dtype, load);
    if (el.id === 'vac') return vacSheet();
    if (el.id === 'addtask') return taskForm(tstate, undefined, load);
    if (d.task) return taskForm(tstate, d.task, load);
    if (d.mode) { mode = d.mode; return render(); }
    if (d.rnav || el.id === 'rtoday') { rep = d.rnav ? shiftMonth(rep, +d.rnav) : today().slice(0, 7); return render(); }
    if (d.nav || d.day || el.id === 'today') { sel = d.nav ? addDays(sel, 7 * +d.nav) : d.day || today(); return render(); }
    if (sel > today()) return; // niente spunte nei giorni futuri
    if (d.k === 'note') { // voce di Note: completa/riapre la voce stessa, con il giorno selezionato come giorno di completamento
      const it = notes.find(i => i.id === d.id);
      await setNoteDone(d.id, !it?.done, sel); notes = await loadNotes(); return render();
    }
    const key = checkKey(sel, d.k, d.id), on = !checks.has(key);
    await repo.setDone({ key, date: sel, kind: d.k, itemId: d.id }, on);
    on ? checks.add(key) : checks.delete(key);
    render();
  }, load);
  await load();
}
