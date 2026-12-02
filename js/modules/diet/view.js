// Vista base della Dieta: stato di oggi, azioni (blocca, sospendi, riattiva, termina), prossimi 7 giorni
// con scelta della tipologia, kcal per tipologia, storico e configurazione. Calcoli in logic.js.
import * as repo from './repo.js';
import * as routine from '../routine/repo.js';
import * as planning from '../planning/repo.js';
import { DIET_TYPES, STATUS_LABELS, SOURCE_LABELS, VACATION, defaultDayTypes, parseKcal, validateProtocol, dietDay, dietSummary,
  weeksToFreeze, pauseFrom, resumeFrom, terminateFrom } from './logic.js';
import { currentVersions } from '../routine/logic.js';
import { WEEKDAYS, dateKey, addDays, parseKey } from '../../core/dates.js';
import { openSheet, closeSheet, sheetAction, delegate, esc } from '../../core/ui.js';

const nf = n => n == null ? '–' : n.toLocaleString('it-IT');
const fmt = (k, o) => parseKey(k).toLocaleDateString('it-IT', o);
const longDate = k => fmt(k, { day: 'numeric', month: 'long', year: 'numeric' });
const tone = { active: 'ok', blocked: 'warnp', suspended: '', terminated: '', inactive: '' };

export async function mount(root) {
  const today = () => dateKey(new Date());
  let protocols = [], explicit = new Map(), tasks = [], periods = [], snapshots = new Map();
  const protocol = () => repo.currentProtocol(protocols);
  const state = () => ({ protocol: protocol(), explicit, tasks, periods, snapshots, today: today() });

  // Carica tutto e fotografa le settimane concluse (storico immutabile) prima di disegnare.
  const load = async () => {
    const [ps, dt, ts, pz, ws] = await Promise.all([repo.listProtocols(), repo.listDayTypes(), routine.list(), planning.listPeriods(), repo.listSnapshots()]);
    protocols = ps; explicit = new Map(dt.map(x => [x.date, x.code])); tasks = ts; periods = pz;
    snapshots = new Map(ws.map(x => [x.key, x]));
    const fresh = weeksToFreeze(state());
    if (fresh.length) { await repo.addSnapshots(fresh); fresh.forEach(x => snapshots.set(x.key, x)); }
    render();
  };

  function render() {
    const p = protocol();
    if (!p) {
      root.innerHTML = `<h1 class="ttl">Dieta</h1><p class="empty">Nessuna dieta impostata. Configura tipo, date e kcal per tipologia di giorno.</p>
        <div class="btns"><button class="btn pri" data-config="new">Imposta la dieta</button></div>`;
      return;
    }
    const s = state(), t = s.today, sum = dietSummary(s), now = dietDay(s, t);
    const typeLabel = c => c === VACATION ? 'Vacanza' : c;
    const kindText = DIET_TYPES.find(x => x[0] === p.type)[1];
    const deltaText = p.type === 'maintenance' ? 'mantenimento' : `${sum.delta > 0 ? '+' : '−'}${nf(Math.abs(sum.delta))} kcal a settimana`;
    // Azioni disponibili secondo lo stato di oggi (tutte con conferma).
    const actions = sum.status === 'terminated' ? '<button class="bulk" data-config="new">Imposta una nuova dieta</button>'
      : sum.pause ? `<button class="bulk" data-act="resume">Riattiva da oggi <span>${sum.pause.kind === 'suspend' ? 'sospesa' : 'bloccata'} dal ${fmt(sum.pause.start, { day: 'numeric', month: 'short' })}</span></button>`
      : sum.status === 'active' ? `<div class="dactions"><button class="btn" data-act="block">Blocca</button><button class="btn" data-act="suspend">Sospendi</button><button class="btn dan" data-act="end">Termina</button></div>` : '';
    const next = Array.from({ length: 7 }, (_, i) => dietDay(s, addDays(t, i)));
    const row = d => `<li class="row" data-day="${d.date}" role="button">
        <div class="grow"><b>${d.date === t ? 'Oggi' : fmt(d.date, { weekday: 'short', day: 'numeric', month: 'short' })}</b>
          <small class="wrap">${typeLabel(d.type)}, ${SOURCE_LABELS[d.source] || ''}${d.tasks?.length ? `: ${esc(d.tasks.join(', '))}` : ''}${d.status !== 'active' ? `, ${STATUS_LABELS[d.status].toLowerCase()}` : ''}</small></div>
        <span class="amt">${d.kcal == null ? '–' : `${nf(d.kcal)} kcal`}</span></li>`;
    const hist = [...snapshots.values()].filter(x => x.protocolId === p.id).sort((a, b) => b.week - a.week);
    root.innerHTML = `<h1 class="ttl">Dieta</h1>
      <section class="dcard${sum.status === 'blocked' ? ' blocked' : ''}">
        <div class="dhead"><span>${esc(p.name)}</span><span class="pill ${tone[sum.status]}">${STATUS_LABELS[sum.status]}</span></div>
        <p class="big">${now.kcal == null ? '–' : nf(now.kcal)}<small> kcal oggi</small></p>
        <p class="sub">${typeLabel(now.type)}, ${SOURCE_LABELS[now.source]}${now.tasks.length ? `: ${esc(now.tasks.join(', '))}` : ''}</p>
        <p class="sub">${sum.week >= 0 ? `Settimana ${sum.weekNumber} di ${sum.totalWeeks}, ` : `Inizia il ${longDate(p.start)}, `}${kindText.toLowerCase()} ${deltaText}${sum.capped ? ' (tetto raggiunto)' : ''}.
          Fine prevista: ${longDate(sum.end)}${sum.shiftWeeks ? `, spostata di ${sum.shiftWeeks} ${sum.shiftWeeks === 1 ? 'settimana' : 'settimane'}` : ''}.</p>
      </section>
      ${actions}
      <h3>Prossimi 7 giorni</h3><ul class="list">${next.map(row).join('')}</ul>
      <p class="sub">Tocca un giorno per sceglierne la tipologia a mano.</p>
      <h3>Kcal per tipologia${sum.status === 'blocked' ? ' (ferme durante il blocco)' : ''}</h3>
      <ul class="list">${p.dayTypes.map(x => `<li class="row"><div class="grow"><b>${esc(x.code)}</b><small>iniziali ${nf(x.kcal)}</small></div><span class="amt">${nf(sum.kcalByType[x.code])} kcal</span></li>`).join('')}
        ${p.vacationKcal != null ? `<li class="row"><div class="grow"><b>Vacanza</b><small>valore fisso</small></div><span class="amt">${nf(p.vacationKcal)} kcal</span></li>` : ''}</ul>
      <h3>Storico</h3>${hist.length ? `<ul class="list">${hist.slice(0, 8).map(h => `<li class="row"><div class="grow"><b>Settimana ${h.week + 1}</b><small>${fmt(h.from, { day: 'numeric', month: 'short' })} – ${fmt(h.to, { day: 'numeric', month: 'short' })}${h.paused ? ', in pausa' : ''}</small>
          <small class="wrap">${Object.entries(h.kcalByType).map(([c, k]) => `${esc(c)} ${nf(k)}`).join(', ')} kcal</small></div></li>`).join('')}</ul>
        <p class="sub">${hist.length} ${hist.length === 1 ? 'settimana fotografata' : 'settimane fotografate'}: non cambiano più anche se modifichi la configurazione.</p>`
        : '<p class="empty slim">Le settimane concluse compariranno qui.</p>'}
      <button class="lnk" data-config="edit">Modifica la configurazione</button>`;
  }

  // ---- Azioni di stato (con conferma) ----
  async function act(kind) {
    const p = protocol(), t = today();
    const msg = { block: 'Bloccare la dieta da oggi? Restano le kcal raggiunte, la progressione si ferma e la fine si sposta.',
      suspend: 'Sospendere la dieta da oggi? Nessun obiettivo di kcal finché non la riattivi; la fine si sposta.',
      resume: 'Riattivare la dieta da oggi?', end: 'Terminare la dieta da oggi? Le kcal restano all\'ultimo livello e non ci saranno altre variazioni.' }[kind];
    if (!confirm(msg)) return;
    const next = kind === 'resume' ? resumeFrom(p, t) : kind === 'end' ? terminateFrom(p, t) : pauseFrom(p, kind, t);
    await repo.saveProtocol(next);
    await load();
  }

  // ---- Tipologia di un giorno scelta a mano ----
  function dayForm(date) {
    const s = state(), d = dietDay(s, date), p = s.protocol;
    if (d.frozen) throw new Error('questo giorno è in una settimana già conclusa e fotografata');
    const cur = explicit.get(date) || '';
    const sh = openSheet(`<h2>${fmt(date, { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
      <p class="hint">Ora: ${d.type === VACATION ? 'Vacanza' : d.type} (${SOURCE_LABELS[d.source]}). La scelta a mano vince su attività e schema; la vacanza resta prioritaria.</p>
      <div class="chips wrapchips">${[['', 'Automatica'], ...p.dayTypes.map(x => [x.code, x.code])].map(([c, n]) => `<label class="chip"><input type="radio" name="code" value="${esc(c)}"${c === cur ? ' checked' : ''}><span>${esc(n)}</span></label>`).join('')}</div>
      <p class="err" role="alert"></p><div class="btns"><button class="btn pri" id="save">Salva</button></div>`);
    sh.querySelector('#save').onclick = sheetAction(sh, async () => {
      await repo.setDayType(date, sh.querySelector('[name=code]:checked')?.value || null);
      closeSheet(); await load();
    });
  }

  // ---- Configurazione ----
  // `work` è la bozza: aggiungere o togliere una tipologia ridisegna la scheda senza perdere i campi.
  function configForm(isNew, work) {
    const base = protocol();
    const p = work || (isNew || !base ? { name: '', type: 'surplus', start: today(), plannedEnd: addDays(today(), 7 * 12 - 1), weekStartDay: 0, delta: 100,
      maxChangeWeeks: null, dayTypes: defaultDayTypes(), pattern: ['PESI', 'COMBAT', 'PESI', 'COMBAT', 'PESI', 'REST', 'REST'], defaultType: 'REST', vacationKcal: null } : structuredClone(base));
    const acts = currentVersions(tasks).filter(v => v.active).sort((a, b) => a.title.localeCompare(b.title));
    const typeOpts = (sel, empty) => `${empty ? `<option value="">${empty}</option>` : ''}${p.dayTypes.map(x => `<option${x.code === sel ? ' selected' : ''}>${esc(x.code)}</option>`).join('')}`;
    const sh = openSheet(`<h2>${isNew ? 'Nuova dieta' : 'Configurazione della dieta'}</h2>
      <label>Nome<input name="name" value="${esc(p.name)}" autocomplete="off"></label>
      <p class="hint">Tipo</p><div class="chips">${DIET_TYPES.map(([k, n]) => `<label class="chip"><input type="radio" name="type" value="${k}"${k === p.type ? ' checked' : ''}><span>${n}</span></label>`).join('')}</div>
      <div class="two"><label>Inizio<input name="start" type="date" value="${p.start}"></label><label>Fine prevista<input name="plannedEnd" type="date" value="${p.plannedEnd}"></label></div>
      <div class="two"><label>Giorno di avvio<select name="weekStartDay">${WEEKDAYS.map((d, i) => `<option value="${i}"${i === p.weekStartDay ? ' selected' : ''}>${d}</option>`).join('')}</select></label>
        <label id="deltaw">Variazione a settimana (kcal)<input name="delta" inputmode="numeric" value="${Number.isFinite(p.delta) && p.delta ? p.delta : ''}"></label></div>
      <label id="capw">Tetto: massimo di settimane con variazione (facoltativo)<input name="cap" inputmode="numeric" value="${p.maxChangeWeeks ?? ''}"></label>
      <h3>Tipologie di giorno</h3><p class="hint">L'ordine conta: se nello stesso giorno ci sono attività collegate a più tipologie, vince quella più in alto.</p>
      ${p.dayTypes.map((x, i) => `<div class="dtype" data-i="${i}"><div class="two"><label>Codice<input name="code${i}" value="${esc(x.code)}" autocomplete="off" autocapitalize="characters"></label>
        <label>Kcal iniziali<input name="kcal${i}" inputmode="numeric" value="${Number.isFinite(x.kcal) ? x.kcal : ''}"></label></div>
        <details><summary>Attività del Planning collegate (${(x.taskIds || []).length})</summary>${acts.length ? acts.map(a => `<label class="sw"><input type="checkbox" name="task${i}" value="${a.taskId}"${(x.taskIds || []).includes(a.taskId) ? ' checked' : ''}> ${esc(a.title)}</label>`).join('') : '<p class="hint">Nessuna attività nel Planning.</p>'}</details>
        ${p.dayTypes.length > 1 ? `<button type="button" class="lnk" data-rm="${i}">Togli ${esc(x.code)}</button>` : ''}</div>`).join('')}
      <button type="button" class="lnk" id="addtype">Aggiungi tipologia</button>
      <h3>Schema settimanale</h3><div class="pattern">${WEEKDAYS.map((d, i) => `<label>${d}<select name="pat${i}">${typeOpts(p.pattern?.[i], 'Predefinita')}</select></label>`).join('')}</div>
      <label>Tipologia predefinita<select name="defaultType">${typeOpts(p.defaultType)}</select></label>
      <label>Dieta Vacanza: kcal di ogni giorno di vacanza (facoltativa)<input name="vac" inputmode="numeric" value="${p.vacationKcal ?? ''}"></label>
      <p class="hint">Le settimane già concluse restano come sono state fotografate.</p>
      <p class="err" role="alert"></p><div class="btns"><button class="btn pri" id="save">Salva dieta</button></div>`);
    const q = x => sh.querySelector(x), val = n => q(`[name=${n}]`)?.value ?? '';
    const num = (s, parse = parseKcal) => s.trim() === '' ? null : parse(s);
    const collect = () => ({ ...p, name: val('name').trim(), type: q('[name=type]:checked')?.value, start: val('start'), plannedEnd: val('plannedEnd'),
      weekStartDay: +val('weekStartDay'), delta: q('[name=type]:checked')?.value === 'maintenance' ? 0 : num(val('delta')) ?? NaN,
      maxChangeWeeks: num(val('cap'), s => /^\d+$/.test(s.trim()) ? +s : NaN),
      dayTypes: p.dayTypes.map((x, i) => ({ code: val(`code${i}`).trim().toUpperCase(), kcal: num(val(`kcal${i}`)) ?? NaN,
        taskIds: [...sh.querySelectorAll(`[name=task${i}]:checked`)].map(c => c.value) })),
      pattern: WEEKDAYS.map((_, i) => val(`pat${i}`)), defaultType: val('defaultType'), vacationKcal: num(val('vac')) });
    const sync = () => { const m = q('[name=type]:checked')?.value === 'maintenance'; q('#deltaw').hidden = m; q('#capw').hidden = m; };
    sh.querySelectorAll('[name=type]').forEach(r => { r.onchange = sync; });
    sync();
    // Aggiungi / togli tipologia: ridisegnano la scheda dalla bozza (nessun salvataggio, quindi niente sheetAction).
    q('#addtype').addEventListener('click', () => { const w = collect(); w.dayTypes.push({ code: '', kcal: NaN, taskIds: [] }); configForm(isNew, w); });
    sh.querySelectorAll('[data-rm]').forEach(b => b.addEventListener('click', () => {
      const w = collect(), i = +b.dataset.rm, gone = w.dayTypes[i].code;
      w.dayTypes.splice(i, 1); w.pattern = w.pattern.map(c => c === gone ? '' : c);
      if (w.defaultType === gone) w.defaultType = w.dayTypes[0].code;
      configForm(isNew, w);
    }));
    q('#save').onclick = sheetAction(sh, async () => {
      const rec = collect();
      const er = validateProtocol(rec);
      if (er.length) { q('.err').textContent = er[0]; return; }
      // Nuova dieta: nuovo id (la precedente resta con il suo storico). Modifica: stesso id, stato e pause invariati.
      const fresh = isNew || !base;
      if (fresh && base && !base.terminatedAt && !confirm('C\'è già una dieta in corso: la nuova la sostituisce. Continuare?')) return;
      await repo.saveProtocol(fresh ? { ...rec, id: crypto.randomUUID(), createdAt: new Date().toISOString(), pauses: [], terminatedAt: null } : rec);
      closeSheet(); await load();
    });
  }

  delegate(root, '[data-act],[data-day],[data-config]', el => {
    const d = el.dataset;
    if (d.act) return act(d.act);
    if (d.day) return dayForm(d.day);
    return configForm(d.config === 'new');
  }, load);
  await load();
}
