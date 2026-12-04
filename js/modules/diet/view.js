// Vista base della Dieta: stato di oggi, azioni (blocca, sospendi, riattiva, termina), prossimi 7 giorni
// con scelta della tipologia, kcal per tipologia, storico e configurazione. Calcoli in logic.js.
import * as repo from './repo.js';
import * as routine from '../routine/repo.js';
import * as planning from '../planning/repo.js';
import { DIET_TYPES, STATUS_LABELS, SOURCE_LABELS, VACATION, defaultDayTypes, parseKcal, validateProtocol, dietDay, dietSummary,
  pauseFrom, resumeFrom, terminateFrom, removeFrom, markSeen, reminders, historyRows, weekTombstone, deletedWeeks, onDate, fromDate, dietPhase, isLive, PHASE_LABELS, normalizeCode, codeRenames } from './logic.js';
import { currentVersions } from '../routine/logic.js';
import { loadDiet, dietDayForm } from './api.js';
import { WEEKDAYS, WEEKDAYS_FULL, dateKey, addDays, parseKey } from '../../core/dates.js';
import { openSheet, closeSheet, sheetAction, delegate, esc } from '../../core/ui.js';
import { repairVersions } from '../../core/versions.js';
import { supplementsHtml, todaySupplementsHtml, supplementForm } from './supplements-view.js';

const nf = n => n == null ? '–' : n.toLocaleString('it-IT');
const fmt = (k, o) => parseKey(k).toLocaleDateString('it-IT', o);
const longDate = k => fmt(k, { day: 'numeric', month: 'long', year: 'numeric' });
const tone = { active: 'ok', blocked: 'warnp', suspended: '', terminated: '', inactive: '' };

export async function mount(root) {
  const today = () => dateKey(new Date());
  let protocols = [], explicit = new Map(), tasks = [], periods = [], snapshots = new Map(), supps = [];
  const protocol = () => repo.currentProtocol(protocols);
  const state = () => ({ protocol: protocol(), explicit, tasks, periods, snapshots, today: today() });

  // Carica tutto e fotografa le settimane concluse (storico immutabile) prima di disegnare.
  const load = async () => {
    [protocols, tasks, periods, supps] = await Promise.all([repo.listProtocols(), routine.list(), planning.listPeriods(), repo.listSupplements()]);
    // Integratori: ripara eventuali versioni aperte duplicate lasciate da doppi tocchi (come faceva la vecchia scheda).
    const fix = repairVersions(supps);
    if (fix.put.length || fix.del.length) { await repo.applySupplements(fix); supps = await repo.listSupplements(); }
    ({ explicit, snapshots } = await loadDiet({ tasks, periods, today: today() }));
    render();
    window.dispatchEvent(new Event('badges'));
  };

  // ---- Disegno ----
  // 'today' | 'supps' | 'history'. I vecchi collegamenti #/supplements aprono direttamente gli Integratori.
  let mode = /supplements/.test(globalThis.location?.hash || '') ? 'supps' : 'today';
  const seg = () => `<div class="seg">${[['today', 'Oggi'], ['supps', 'Integratori'], ['history', 'Storico']].map(([k, n]) => `<button data-mode="${k}" aria-pressed="${k === mode}">${n}</button>`).join('')}</div>`;
  const short = k => fmt(k, { day: 'numeric', month: 'short' });

  function render() {
    const p = protocol();
    const body = mode === 'history' ? historyHtml(p) : mode === 'supps' ? supplementsHtml(supps) : `${dietTodayHtml(p)}${todaySupplementsHtml(supps, today())}`;
    root.innerHTML = `<h1 class="ttl">Dieta</h1>${seg()}${body}`;
  }
  // Oggi segue la dieta solo se è davvero in uso (corrente o programmata): tolta, terminata o già conclusa → nessuna dieta attiva.
  function dietTodayHtml(p) {
    if (!p && !protocols.length && !snapshots.size) return `<p class="empty">Nessuna dieta impostata. Configura tipo, date e kcal per tipologia di giorno.</p>
        <div class="btns"><button class="btn pri" data-config="new">Imposta la dieta</button></div>`;
    return p && isLive(p, today()) ? todayHtml(p) : noneHtml(p);
  }

  // Nessuna dieta attiva: eventuale avviso di fine (chiudibile) e una riga sull'ultima dieta, poi "Imposta una nuova dieta".
  function noneHtml(p) {
    const ph = p ? dietPhase(p, today()) : null;
    const last = !p || ph === 'archived' ? '' : ph === 'removed' ? `"${esc(p.name)}" è stata tolta ${onDate(p.removedAt, true)}.`
      : ph === 'terminated' ? `"${esc(p.name)}" è stata terminata ${onDate(p.terminatedAt, true)}.`
      : `"${esc(p.name)}" si è conclusa ${onDate(dietSummary({ protocol: p, today: today() }).end, true)}.`;
    return `${p && ph !== 'archived' ? remindersHtml(p) : ''}<p class="empty">Nessuna dieta attiva.${last ? ` ${last}` : ''} Le settimane passate sono nello Storico.</p>
      <div class="btns"><button class="btn pri" data-config="new">Imposta una nuova dieta</button></div>
      ${ph === 'expired' ? '<div class="sheetlinks"><button class="lnk" data-config="edit">Modifica le date di questa dieta</button></div>' : ''}`;
  }

  // Avvisi in-app: chiudibili uno per uno (la chiusura si salva nella dieta e quindi anche nel backup).
  const remindersHtml = p => reminders(p, today()).map(r => `<div class="rem-card t-${r.tone}" role="status">
      <div class="grow"><b>${esc(r.title)}</b><small class="wrap">${esc(r.text)}</small></div>
      <button class="x" data-seen="${esc(r.key)}" aria-label="Chiudi l'avviso">×</button></div>`).join('');

  function todayHtml(p) {
    // Qui arrivano solo diete in uso (corrente o programmata): vedi render().
    const s = state(), t = s.today, sum = dietSummary(s);
    const now = dietDay(s, t) || { kcal: null, type: '–', source: 'default', tasks: [] }; // es. oggi in una settimana eliminata
    const typeLabel = c => c === VACATION ? 'Vacanza' : c;
    const kindText = DIET_TYPES.find(x => x[0] === p.type)[1];
    const deltaText = p.type === 'maintenance' ? 'mantenimento' : `${sum.delta > 0 ? '+' : '−'}${nf(Math.abs(sum.delta))} kcal a settimana`;
    // Azioni disponibili secondo lo stato di oggi (tutte con conferma).
    const actions = sum.pause ? `<button class="bulk" data-act="resume">Riattiva da oggi <span>${sum.pause.kind === 'suspend' ? 'sospesa' : 'bloccata'} dal ${short(sum.pause.start)}</span></button>`
      : sum.status === 'active' ? `<div class="dactions"><button class="btn" data-act="block">Blocca</button><button class="btn" data-act="suspend">Sospendi</button><button class="btn dan" data-act="end">Termina</button></div>` : '';
    const next = Array.from({ length: 7 }, (_, i) => dietDay(s, addDays(t, i))).filter(Boolean);
    const row = d => `<li class="row"${d.frozen ? '' : ` data-day="${d.date}" role="button"`}>
        <div class="grow"><b>${d.date === t ? 'Oggi' : fmt(d.date, { weekday: 'short', day: 'numeric', month: 'short' })}</b>
          <small class="wrap">${typeLabel(d.type)}, ${SOURCE_LABELS[d.source] || ''}${d.tasks?.length ? `: ${esc(d.tasks.join(', '))}` : ''}${d.status !== 'active' ? `, ${STATUS_LABELS[d.status].toLowerCase()}` : ''}</small></div>
        <span class="amt">${d.kcal == null ? '–' : `${nf(d.kcal)} kcal`}</span></li>`;
    return `${remindersHtml(p)}
      <section class="dcard${sum.status === 'blocked' ? ' blocked' : ''}">
        <div class="dhead"><span>${esc(p.name)}</span><span class="pill ${tone[sum.status] ?? ''}">${STATUS_LABELS[sum.status]}</span></div>
        <p class="big">${now.kcal == null ? '–' : nf(now.kcal)}<small> kcal oggi</small></p>
        <p class="sub">${typeLabel(now.type)}, ${SOURCE_LABELS[now.source]}${now.tasks.length ? `: ${esc(now.tasks.join(', '))}` : ''}</p>
        <p class="sub">${sum.week >= 0 ? `Settimana ${sum.weekNumber} di ${sum.totalWeeks}, ` : `Inizia ${onDate(p.start, true)}, `}${kindText.toLowerCase()} ${deltaText}${sum.capped ? ' (tetto raggiunto)' : ''}.
          Fine prevista: ${longDate(sum.end)}${sum.shiftWeeks ? `, spostata di ${sum.shiftWeeks} ${sum.shiftWeeks === 1 ? 'settimana' : 'settimane'}` : ''}.</p>
      </section>
      ${actions}
      <h3>Prossimi 7 giorni</h3><ul class="list">${next.map(row).join('')}</ul>
      <p class="sub">Tocca un giorno per sceglierne la tipologia a mano.</p>
      <h3>Kcal per tipologia${sum.status === 'blocked' ? ' (ferme durante il blocco)' : ''}</h3>
      <ul class="list">${p.dayTypes.map(x => `<li class="row"><div class="grow"><b>${esc(x.code)}</b><small>iniziali ${nf(x.kcal)}</small></div><span class="amt">${nf(sum.kcalByType[x.code])} kcal</span></li>`).join('')}
        ${p.vacationKcal != null ? `<li class="row"><div class="grow"><b>Vacanza</b><small>valore fisso</small></div><span class="amt">${nf(p.vacationKcal)} kcal</span></li>` : ''}</ul>
      <div class="sheetlinks"><button class="lnk" data-config="edit">Modifica la configurazione</button><button class="lnk dan" data-remove="1">Togli la dieta</button></div>`;
  }

  // Storico completo: SOLO dalle fotografie (immutabili), raggruppato per dieta, dalla più recente.
  function historyHtml(cur) {
    const groups = new Map();
    for (const h of snapshots.values()) { if (!groups.has(h.protocolId)) groups.set(h.protocolId, []); groups.get(h.protocolId).push(h); }
    // Ordine: corrente, poi le altre diete dalla più recente, poi eventuali settimane rimaste senza dieta (da backup).
    const others = protocols.filter(p => p.id !== cur?.id).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')).map(p => p.id);
    const ids = [...new Set([...(cur ? [cur.id] : []), ...others, ...groups.keys()])];
    const t = today();
    // Stato reale di ogni dieta (dietPhase): "Corrente" solo se è davvero in corso oggi.
    const phaseOf = p => { const ph = dietPhase(p, t); return ph === 'current' && p.id !== cur?.id ? 'archived' : ph; };
    const head = p => {
      if (!p) return '<p class="sub">Configurazione non più presente: restano solo le settimane fotografate.</p>';
      const sum = dietSummary({ protocol: p, today: t }), ph = phaseOf(p);
      const end = { removed: () => `tolta ${onDate(p.removedAt, true)}`, terminated: () => `terminata ${onDate(p.terminatedAt, true)}`,
        expired: () => `conclusa ${onDate(sum.end, true)}`, archived: () => 'non più in uso', upcoming: () => `non ancora iniziata, fine prevista ${onDate(sum.end, true)}`,
        current: () => `in corso, fine prevista ${onDate(sum.end, true)}` }[ph]();
      const shift = ['removed', 'terminated', 'archived'].includes(ph) ? 0 : sum.shiftWeeks; // il prolungamento conta solo se la fine è quella effettiva
      return `<p class="sub">${fromDate(p.start, true)}, fine prevista in origine ${onDate(p.plannedEnd, true)}; ${end}${shift ? ` (prolungata di ${shift} ${shift === 1 ? 'settimana' : 'settimane'} per blocchi o sospensioni)` : ''}.</p>`;
    };
    const change = r => r.first ? 'prima settimana' : r.change == null ? 'dopo settimane eliminate'
      : r.change ? `${r.change > 0 ? '+' : '−'}${nf(Math.abs(r.change))} kcal` : (r.delta ? 'nessuna variazione' : 'mantenimento');
    const week = r => {
      const pills = [r.paused ? '<span class="pill warnp">In pausa</span>' : '', r.partial ? '<span class="pill">Parziale</span>' : ''].join('');
      const notes = [r.blockedDays ? `${r.blockedDays} giorni bloccati` : '', r.suspendedDays ? `${r.suspendedDays} sospesi` : '', r.terminatedDays ? `${r.terminatedDays} dopo la fine` : '',
        r.vacationDays ? `${r.vacationDays} di vacanza` : '', r.paused ? 'fine spostata di 7 giorni' : ''].filter(Boolean).join(', ');
      return `<details class="vv hw"><summary><span><b>Settimana ${r.weekNumber}</b><small>${short(r.from)} – ${short(r.to)}, ${change(r)}</small></span>${pills}</summary>
        <div class="hk">${Object.entries(r.kcalByType).map(([c, k]) => `<span><em>${esc(c)}</em>${nf(k)}</span>`).join('')}${r.vacationKcal != null ? `<span><em>Vacanza</em>${nf(r.vacationKcal)}</span>` : ''}</div>
        ${notes ? `<p class="sub">${notes}.</p>` : ''}
        <ul class="hdays">${r.days.map(d => `<li><span>${fmt(d.date, { weekday: 'short', day: 'numeric' })}</span><b>${d.type === VACATION ? 'Vacanza' : esc(d.type ?? '–')}</b><span>${d.kcal == null ? (d.status === 'suspended' ? 'sospesa' : '–') : `${nf(d.kcal)} kcal`}</span>${d.tasks?.length ? `<small>${esc(d.tasks.join(', '))}</small>` : ''}</li>`).join('')}</ul>
        <div class="sheetlinks"><button class="lnk dan" data-delweek="${esc(r.key)}">Elimina questa settimana</button></div></details>`;
    };
    const body = ids.map(id => {
      const p = protocols.find(x => x.id === id), g = groups.get(id) || [], rows = historyRows(g).reverse(), gone = deletedWeeks(g);
      const name = p?.name || g[0]?.protocolName || 'Dieta precedente';
      const ph = p ? phaseOf(p) : null, st = ph === 'current' ? dietSummary({ protocol: p, today: t }).status : null;
      const badge = ph ? `<span class="pill ${{ current: 'ok', upcoming: 'nextp' }[ph] || ''}" data-phase="${ph}">${PHASE_LABELS[ph]}</span>` : '';
      const badge2 = st === 'blocked' || st === 'suspended' ? `<span class="pill warnp">${STATUS_LABELS[st]}</span>` : '';
      return `<div class="hhead"><h3>${esc(name)}</h3>${badge}${badge2}</div>${head(p)}
        ${gone ? `<p class="sub">${gone} ${gone === 1 ? 'settimana eliminata' : 'settimane eliminate'} dallo storico.</p>` : ''}
        ${rows.length ? `<div class="vlist">${rows.map(week).join('')}</div>` : '<p class="empty slim">Nessuna settimana conclusa da mostrare.</p>'}
        <div class="sheetlinks"><button class="lnk dan" data-deldiet="${esc(id)}">Elimina ${ph === 'current' ? 'la dieta corrente' : 'questa dieta'}</button></div>`;
    }).join('');
    return `${body || '<p class="empty">Nessuna dieta nello storico.</p>'}<p class="sub">Le settimane fotografate non cambiano più: né modifiche alla configurazione, né blocchi, né la rimozione della dieta le riscrivono. Si possono solo eliminare.</p>`;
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
    window.dispatchEvent(new Event('badges'));
  }

  // ---- Togli la dieta (da oggi in poi), con scheda di conferma ----
  function removeForm() {
    const p = protocol(), t = today();
    const sh = openSheet(`<h2>Togli la dieta</h2>
      <p class="hint">Da oggi (${longDate(t)}) in poi non si calcolano né si registrano più dati di "${esc(p.name)}", né nella scheda Dieta né nel Planning.
        I giorni passati e le settimane già fotografate restano intatti nello storico. Per ricominciare potrai impostare una nuova dieta.</p>
      <p class="err" role="alert"></p><div class="btns"><button class="btn dan" id="remove">Togli la dieta da oggi</button></div>`);
    sh.querySelector('#remove').onclick = sheetAction(sh, async () => {
      await repo.saveProtocol(removeFrom(p, t));
      await repo.clearDayTypesFrom(t); // le scelte a mano da oggi in poi non servono più
      closeSheet(); await load();
    });
  }
  // ---- Eliminazioni dallo Storico (scheda di conferma + sheetAction: niente doppi tocchi) ----
  function deleteWeekForm(key) {
    const snap = snapshots.get(key);
    if (!snap || snap.deleted) throw new Error('settimana non trovata: forse è già stata eliminata');
    const name = protocols.find(x => x.id === snap.protocolId)?.name || snap.protocolName || 'dieta';
    const sh = openSheet(`<h2>Elimina la settimana ${snap.week + 1}</h2>
      <p class="hint">Settimana dal ${short(snap.from)} al ${short(snap.to)} di "${esc(name)}". Sparisce dallo storico e quei giorni restano senza dati,
        anche nel Planning: non vengono ricalcolati. Le altre settimane e le altre diete non cambiano. L'operazione non si annulla
        (se serve, ripristina un backup).</p>
      <p class="err" role="alert"></p><div class="btns"><button class="btn dan" id="del">Elimina la settimana</button></div>`);
    sh.querySelector('#del').onclick = sheetAction(sh, async () => {
      await repo.deleteWeek(weekTombstone(snap, today()));
      closeSheet(); await load();
    });
  }
  function deleteDietForm(id) {
    // `latest` = la dieta che Oggi e Planning seguono (se in uso); `cur` = è davvero in uso oggi → serve la spunta.
    const p = protocols.find(x => x.id === id), latest = protocol()?.id === id, cur = latest && isLive(p, today());
    const weeks = [...snapshots.values()].filter(h => h.protocolId === id && !h.deleted).length;
    const name = p?.name || [...snapshots.values()].find(h => h.protocolId === id)?.protocolName || 'Dieta precedente';
    const what = cur ? `<p class="hint"><b>È la dieta ${dietPhase(p, today()) === 'upcoming' ? 'in programma' : 'in corso'}.</b> Si eliminano configurazione, ${weeks} ${weeks === 1 ? 'settimana fotografata' : 'settimane fotografate'}
        e tutte le tipologie scelte a mano. Da subito la scheda Dieta e il Planning non mostrano più kcal né tipologie: restano solo gli altri dati dell'app.
        Le diete precedenti restano nello storico ma nessuna torna attiva: potrai impostarne una nuova.</p>
        <label class="sw"><input type="checkbox" id="ok"> Ho capito, elimina la dieta corrente</label>`
      : `<p class="hint">Si eliminano la configurazione e ${weeks} ${weeks === 1 ? 'settimana fotografata' : 'settimane fotografate'} di questa dieta.
        ${latest ? 'Non è in corso: Oggi e Planning non cambiano; le diete precedenti restano nello storico ma nessuna torna attiva.' : 'La dieta in corso e le altre non cambiano.'}</p>`;
    const sh = openSheet(`<h2>Elimina "${esc(name)}"</h2>${what}
      <p class="hint">L'operazione non si annulla (se serve, ripristina un backup).</p>
      <p class="err" role="alert"></p><div class="btns"><button class="btn dan" id="del">Elimina la dieta</button></div>`);
    // Dieta corrente: il pulsante si abilita solo dopo la spunta di conferma.
    const btn = sh.querySelector('#del'), ok = sh.querySelector('#ok');
    if (ok) { btn.disabled = true; ok.addEventListener('change', () => { btn.disabled = !ok.checked; }); }
    btn.onclick = sheetAction(sh, async () => {
      if (cur && !ok.checked) throw new Error('spunta la conferma per eliminare la dieta corrente');
      await repo.deleteDiet(id);
      closeSheet(); await load();
    });
  }

  // Chiude un avviso: resta chiuso (salvato nella dieta) e il badge della scheda si aggiorna.
  async function dismiss(key) {
    await repo.saveProtocol(markSeen(protocol(), key));
    await load();
  }

  // ---- Tipologia di un giorno scelta a mano: scheda condivisa con il Planning (diet/api.js) ----
  const dayForm = date => dietDayForm(state, date, load);

  // ---- Configurazione ----
  // `work` è la bozza: aggiungere o togliere una tipologia ridisegna la scheda senza perdere i campi.
  function configForm(isNew, work) {
    const base = protocol();
    const p = work || (isNew || !base ? { name: '', type: 'surplus', start: today(), plannedEnd: addDays(today(), 7 * 12 - 1), weekStartDay: 0, delta: 100,
      maxChangeWeeks: null, dayTypes: defaultDayTypes(), pattern: ['PESI', 'COMBAT', 'PESI', 'COMBAT', 'PESI', 'REST', 'REST'], defaultType: 'REST', vacationKcal: null } : structuredClone(base));
    const acts = currentVersions(tasks).filter(v => v.active).sort((a, b) => a.title.localeCompare(b.title));
    // Schema settimanale e predefinita puntano alla POSIZIONE della tipologia (value "#i"), non al testo del codice:
    // rinominando un codice la scelta resta agganciata e le etichette si aggiornano mentre scrivi (vedi refresh).
    const label = c => c ? esc(c) : '(senza codice)';
    const opts = (codes, selIdx, empty) => `${empty ? `<option value=""${selIdx < 0 ? ' selected' : ''}>${empty}</option>` : ''}${codes.map((c, i) => `<option value="#${i}"${i === selIdx ? ' selected' : ''}>${label(c)}</option>`).join('')}`;
    const startCodes = p.dayTypes.map(x => x.code), at = c => startCodes.indexOf(c);
    const typeOpts = (sel, empty) => opts(startCodes, at(sel), empty);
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
        ${p.dayTypes.length > 1 ? `<button type="button" class="lnk" data-rm="${i}">Togli ${label(x.code)}</button>` : ''}</div>`).join('')}
      <button type="button" class="lnk" id="addtype">Aggiungi tipologia</button>
      <h3>Schema settimanale</h3><div class="pattern">${WEEKDAYS.map((d, i) => `<label><span class="pday">${WEEKDAYS_FULL[i]}</span><select name="pat${i}">${typeOpts(p.pattern?.[i], 'Predefinita')}</select></label>`).join('')}</div>
      <label>Tipologia predefinita<select name="defaultType">${typeOpts(p.defaultType)}</select></label>
      <label>Dieta Vacanza: kcal di ogni giorno di vacanza (facoltativa)<input name="vac" inputmode="numeric" value="${p.vacationKcal ?? ''}"></label>
      <label>Preavviso di fine dieta (giorni prima)<input name="remind" inputmode="numeric" value="${p.reminderDays ?? 7}"></label>
      <p class="hint">Le settimane già concluse restano come sono state fotografate.</p>
      <p class="err" role="alert"></p><div class="btns"><button class="btn pri" id="save">Salva dieta</button></div>`);
    const q = x => sh.querySelector(x), val = n => q(`[name=${n}]`)?.value ?? '';
    const num = (s, parse = parseKcal) => s.trim() === '' ? null : parse(s);
    const codesNow = () => p.dayTypes.map((_, i) => normalizeCode(val(`code${i}`)));
    const codeAt = v => /^#\d+$/.test(v) ? codesNow()[+v.slice(1)] ?? '' : '';
    const collect = () => ({ ...p, name: val('name').trim(), type: q('[name=type]:checked')?.value, start: val('start'), plannedEnd: val('plannedEnd'),
      weekStartDay: +val('weekStartDay'), delta: q('[name=type]:checked')?.value === 'maintenance' ? 0 : num(val('delta')) ?? NaN,
      maxChangeWeeks: num(val('cap'), s => /^\d+$/.test(s.trim()) ? +s : NaN),
      dayTypes: p.dayTypes.map((x, i) => ({ code: normalizeCode(val(`code${i}`)), kcal: num(val(`kcal${i}`)) ?? NaN,
        taskIds: [...sh.querySelectorAll(`[name=task${i}]:checked`)].map(c => c.value) })),
      pattern: WEEKDAYS.map((_, i) => codeAt(val(`pat${i}`))), defaultType: codeAt(val('defaultType')), vacationKcal: num(val('vac')),
      reminderDays: num(val('remind'), s => /^\d+$/.test(s.trim()) ? +s : NaN) });
    const sync = () => { const m = q('[name=type]:checked')?.value === 'maintenance'; q('#deltaw').hidden = m; q('#capw').hidden = m; };
    sh.querySelectorAll('[name=type]').forEach(r => { r.onchange = sync; });
    sync();
    // Codici modificati: aggiorna subito le voci dello schema settimanale, della predefinita e dei "Togli …",
    // mantenendo la scelta fatta (per posizione).
    const refresh = () => {
      const codes = codesNow();
      sh.querySelectorAll('[name^=pat],[name=defaultType]').forEach(sel => {
        const v = sel.value, empty = sel.name === 'defaultType' ? '' : 'Predefinita';
        sel.innerHTML = opts(codes, /^#\d+$/.test(v) ? +v.slice(1) : -1, empty);
      });
      sh.querySelectorAll('[data-rm]').forEach(b => { b.textContent = `Togli ${codes[+b.dataset.rm] || '(senza codice)'}`; });
    };
    sh.querySelectorAll('[name^=code]').forEach(inp => inp.addEventListener('input', refresh));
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
      const live = base && isLive(base, today());
      if (fresh && live && !confirm('C\'è già una dieta in corso: la nuova la sostituisce. Continuare?')) return;
      // Fine già passata: la dieta si registra come conclusa (solo storico), non diventa "in corso".
      if (rec.plannedEnd < today() && !rec.pauses?.length && !confirm('La fine prevista è già passata: la dieta risulterà conclusa e non sarà attiva né qui né nel Planning. Salvare comunque?')) return;
      await repo.saveProtocol(fresh ? { ...rec, id: crypto.randomUUID(), createdAt: new Date().toISOString(), pauses: [], terminatedAt: null, removedAt: null, seenReminders: [] } : rec);
      // Modifica: le scelte a mano dei giorni seguono i codici rinominati (lo Storico fotografato resta com'è).
      if (!fresh) await repo.renameDayTypeCodes(codeRenames(base.dayTypes, rec.dayTypes));
      closeSheet(); await load();
    });
  }

  delegate(root, '[data-mode],[data-seen],[data-remove],[data-act],[data-day],[data-config],[data-delweek],[data-deldiet],[data-supp],[data-addsupp]', el => {
    const d = el.dataset;
    if (d.supp || d.addsupp) return supplementForm(supps, d.supp, today, load);
    if (d.delweek) return deleteWeekForm(d.delweek);
    if (d.deldiet) return deleteDietForm(d.deldiet);
    if (d.mode) { mode = d.mode; render(); return window.scrollTo(0, 0); }
    if (d.seen) return dismiss(d.seen);
    if (d.remove) return removeForm();
    if (d.act) return act(d.act);
    if (d.day) return dayForm(d.day);
    return configForm(d.config === 'new');
  }, load);
  await load();
}
