// Scheda "Attività" del Planning: elenco per tipologia e scheda di creazione/modifica.
// I dati stanno nell'archivio delle attività (modulo dati `routine`): qui solo interfaccia.
import * as routine from '../routine/repo.js';
import { TYPES, startRequired, duplicatePreset, fixedPreset, findOverlaps, validate, currentVersions, editPlan, endPlan, endTemp, byTime, daysLabel, timeLabel, tempState } from '../routine/logic.js';
import { parseKey, WEEKDAYS as WEEKDAYS_LABELS } from '../../core/dates.js';
import { openSheet, closeSheet, sheetAction, esc } from '../../core/ui.js';

const short = k => parseKey(k).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
const range = v => v.start === v.end ? short(v.start) : `${short(v.start)} – ${short(v.end)}`;
const typeName = p => TYPES.find(t => t[0] === p)?.[1] ?? p;

// Sottotitolo di una riga: orario + quando.
function sub(v, today) {
  const when = v.plan === 'week' ? daysLabel(v.days)
    : v.plan === 'temp' ? `${range(v)}${v.days?.length ? `, ${daysLabel(v.days)}` : ''}, ${tempState(v, today)}`
    : 'ogni giorno di vacanza';
  return `${timeLabel(v)}, ${when}`;
}

// s = { tasks, today }
export function tasksHtml(s) {
  const cur = currentVersions(s.tasks).sort(byTime);
  const on = cur.filter(v => v.active), off = cur.filter(v => !v.active);
  const row = v => `<li class="row" data-task="${v.id}" role="button"><div class="grow"><b>${esc(v.title)}</b><small class="wrap">${esc(sub(v, s.today))}</small></div><span class="chev" aria-hidden="true">›</span></li>`;
  const group = (title, list, empty) => `<h3>${title}</h3>${list.length ? `<ul class="list">${list.map(row).join('')}</ul>` : `<p class="empty slim">${empty}</p>`}`;
  const temps = on.filter(v => v.plan === 'temp'), ended = temps.filter(v => v.end < s.today);
  return `${group('Fisse', on.filter(v => v.plan === 'week'), 'Nessuna attività fissa.')}
    ${group('Temporanee', temps.filter(v => v.end >= s.today).sort((a, b) => a.start.localeCompare(b.start) || byTime(a, b)), 'Nessuna attività temporanea in corso o programmata.')}
    ${group('Vacanza', on.filter(v => v.plan === 'vacation'), 'Il piano vacanza è vuoto.')}
    ${ended.length ? `<details><summary>Temporanee concluse (${ended.length})</summary><ul class="list">${ended.map(row).join('')}</ul></details>` : ''}
    ${off.length ? `<details><summary>Sospese (${off.length})</summary><ul class="list">${off.map(row).join('')}</ul></details>` : ''}
    <p class="sub">Tocca un'attività per modificarla, sospenderla o eliminarla. Nella settimana le righe servono solo alla spunta.</p>
    <button id="addtask" class="fab" aria-label="Nuova attività">+</button>`;
}

// getState() = { tasks, today }; id = versione da modificare (assente = nuova); done = ricarica la vista.
// opts.preset = valori precompilati per una nuova attività (Duplica, Trasforma in fissa);
// opts.convertFrom = attività Temporanea o Vacanza da trasformare: salvata la fissa, l'originale termina da oggi.
export function taskForm(getState, id, done, type0 = 'week', opts = {}) {
  const s = getState(), cur = id ? currentVersions(s.tasks).find(v => v.id === id) : undefined;
  if (id && !cur) throw new Error('attività non trovata: ricarica la pagina');
  const from = opts.convertFrom;
  const v = cur || { title: '', time: '', endTime: '', days: [], active: true, plan: type0, start: s.today, end: s.today, ...(opts.preset || {}) };
  const chips = (name, sel) => `<div class="chips">${WEEKDAYS_LABELS.map((d, i) => `<label class="chip"><input type="checkbox" name="${name}" value="${i}"${sel.includes(i) ? ' checked' : ''}><span>${d}</span></label>`).join('')}</div>`;
  const title = cur ? 'Modifica attività' : from ? 'Trasforma in fissa' : opts.preset ? 'Copia di attività' : 'Nuova attività';
  const sh = openSheet(`<h2>${title}</h2>
    ${cur ? `<p class="hint">Tipologia: ${typeName(v.plan)}</p>`
      : from ? `<p class="hint">Nuova attività fissa da "${esc(from.title)}". Salvando, l'originale (${typeName(from.plan).toLowerCase()}) termina da oggi e resta nello storico.</p>`
      : `<p class="hint">Tipologia</p><div class="chips">${TYPES.map(([k, n]) => `<label class="chip"><input type="radio" name="plan" value="${k}"${k === v.plan ? ' checked' : ''}><span>${n}</span></label>`).join('')}</div>`}
    <label>Titolo<input name="title" value="${esc(v.title)}" autocomplete="off"></label>
    <div class="two"><label><span id="tstart">Ora di inizio</span><input name="time" type="time" value="${v.time || ''}"></label>
      <label>Ora di fine (facoltativa)<input name="endTime" type="time" value="${v.endTime || ''}"></label></div>
    <p class="warn" id="overlap" aria-live="polite" hidden></p>
    <div data-for="week"><p class="hint">Giorni della settimana <button type="button" class="lnk" id="all">Tutti i giorni</button></p>${chips('day', v.plan === 'week' ? v.days : [])}</div>
    <div data-for="temp"><div class="two"><label>Dal<input name="start" type="date" value="${v.start || s.today}"></label><label>Al<input name="end" type="date" value="${v.end || s.today}"></label></div>
      <p class="hint">Solo in alcuni giorni? Sceglili, altrimenti vale tutti i giorni dell'intervallo.</p>${chips('tday', v.plan === 'temp' ? (v.days || []) : [])}</div>
    <p class="hint" data-for="vacation">Compare ogni giorno in cui è attiva la modalità vacanza.</p>
    ${cur ? `<label class="sw"><input name="active" type="checkbox"${v.active ? ' checked' : ''}> Attiva (togli la spunta per sospenderla)</label>
      <p class="hint">${v.plan === 'temp' ? 'Le modifiche valgono per tutto l\'intervallo.' : 'Le modifiche valgono da oggi: i giorni passati non cambiano.'}</p>` : ''}
    <p class="err" role="alert"></p>
    <div class="btns"><button class="btn pri" id="save">${from ? 'Crea attività fissa' : 'Salva attività'}</button>${cur ? '<button class="btn dan" id="del">Elimina</button>' : from ? '' : '<button class="btn" id="more">Salva e aggiungi</button>'}</div>
    ${cur ? `<div class="sheetlinks"><button type="button" class="lnk" id="dup">Duplica</button>${cur.plan !== 'week' ? '<button type="button" class="lnk" id="tofixed">Trasforma in fissa</button>' : ''}</div>` : ''}`);
  const q = x => sh.querySelector(x), val = n => q(`[name=${n}]`)?.value ?? '';
  const plan = () => cur ? cur.plan : from ? 'week' : q('[name=plan]:checked')?.value;
  const checked = n => [...sh.querySelectorAll(`[name=${n}]:checked`)].map(c => +c.value);
  // L'attività come risulta ora dai campi (per salvare e per l'avviso di sovrapposizione).
  const draft = () => {
    const p = plan();
    const rec = { id: crypto.randomUUID(), taskId: cur?.taskId || crypto.randomUUID(), order: cur?.order ?? Date.now(), plan: p,
      title: val('title').trim(), time: val('time'), endTime: val('endTime'),
      days: p === 'week' ? checked('day') : p === 'temp' ? checked('tday') : [],
      active: cur ? q('[name=active]').checked : true, validFrom: s.today, validTo: null };
    if (p === 'temp') Object.assign(rec, { start: val('start'), end: val('end'), validFrom: val('start') });
    return rec;
  };
  // Avviso informativo: non blocca il salvataggio.
  const checkOverlap = () => {
    const d = draft(), el = q('#overlap');
    const hits = d.plan === 'temp' && (!d.start || !d.end || d.end < d.start) ? [] : findOverlaps(d, s.tasks.filter(o => o.taskId !== from?.taskId), s.today);
    el.hidden = !hits.length;
    el.textContent = hits.length ? `Sovrapposizione oraria con ${hits.slice(0, 3).map(o => `"${o.title}" (${timeLabel(o)})`).join(', ')}${hits.length > 3 ? ` e altre ${hits.length - 3}` : ''}. Puoi salvare comunque.` : '';
  };
  // Mostra solo i campi della tipologia scelta.
  const sync = () => {
    sh.querySelectorAll('[data-for]').forEach(el => { el.hidden = el.dataset.for !== plan(); });
    q('#tstart').textContent = startRequired(plan()) ? 'Ora di inizio' : 'Ora di inizio (facoltativa)';
    checkOverlap();
  };
  sh.querySelectorAll('[name=plan]').forEach(r => { r.onchange = sync; });
  sh.addEventListener('input', checkOverlap);
  sh.addEventListener('change', checkOverlap);
  sync();
  q('#all').addEventListener('click', () => { sh.querySelectorAll('[name=day]').forEach(c => { c.checked = true; }); checkOverlap(); });

  const save = async again => {
    const rec = draft(), p = rec.plan;
    const er = validate(rec);
    if (er.length) { q('.err').textContent = er[0]; return; }
    // Temporanea: si modifica sul posto. Fissa e vacanza: nuova versione da oggi (storico intatto).
    await routine.apply(p === 'temp' ? { put: [{ ...rec, id: cur?.id ?? rec.id }] } : editPlan(cur, rec, s.today));
    // Trasforma in fissa: l'originale termina da oggi (i giorni passati restano nello storico).
    if (from) await routine.apply(from.plan === 'temp' ? endTemp(from, s.today) : endPlan(from, s.today));
    closeSheet(); await done();
    if (again) taskForm(getState, undefined, done, p);
  };
  q('#save').onclick = sheetAction(sh, () => save(false));
  q('#more')?.addEventListener('click', sheetAction(sh, () => save(true)));
  q('#del')?.addEventListener('click', sheetAction(sh, async () => {
    const msg = cur.plan === 'temp' && cur.end < s.today ? `Eliminare "${v.title}" anche dallo storico?` : `Eliminare "${v.title}"? Resta nello storico dei giorni passati.`;
    if (!confirm(msg)) return;
    await routine.apply(cur.plan === 'temp' ? endTemp(cur, s.today) : endPlan(cur, s.today));
    closeSheet(); await done();
  }));
  // Duplica e Trasforma in fissa aprono una nuova scheda precompilata: nulla si salva finché non tocchi Salva.
  q('#dup')?.addEventListener('click', sheetAction(sh, () => taskForm(getState, undefined, done, cur.plan, { preset: duplicatePreset(cur) })));
  q('#tofixed')?.addEventListener('click', sheetAction(sh, () => taskForm(getState, undefined, done, 'week', { preset: fixedPreset(cur), convertFrom: cur })));
}
