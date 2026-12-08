import * as repo from './repo.js';
import { CATEGORIES, CADENCES, monthKey, addMonths, monthView, validate, parseEuro, formatEuro, percentShares, endingSoon, groupByCategory, isFutureMonth, canTogglePaid } from './logic.js';
import { openSheet, closeSheet, sheetAction, delegate, esc } from '../../core/ui.js';
import { repairVersions } from '../../core/versions.js';
import { actualMonth } from './budget.js';
import { balanceHtml, yearHtml, monthShort } from './budget-view.js';
import { incomeForm, bucketForm, extraForm, toggleDeposit, depositAll } from './budget-forms.js';
import { dynamicSheet } from './dynamic-view.js';

const hue = c => `hsl(${(CATEGORIES.indexOf(c) + 1) * 47 + 150} 55% 48%)`;
const monthLabel = k => { const [y, m] = k.split('-'); return new Date(y, m - 1, 1).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' }); };
const VIEWS = [['spese', 'Spese fisse'], ['bilancio', 'Bilancio'], ['anno', 'Anno']];

export async function mount(root) {
  let month = monthKey(), expenses = [], payments = [], income = [], buckets = [], extras = [], deposits = [], spends = [], mode = 'spese', accMode = 'year';
  // Modalità "Modifica" (pulsante in fondo alle Spese fisse): solo così un tocco sulla riga apre la scheda di modifica.
  // Fuori modalità la riga non apre nulla per sbaglio: restano spunte, "messa da parte" e scheda delle spese a budget.
  let editMode = false;
  const isPaid = id => payments.some(p => p.key === `${id}|${month}`);
  const bstate = () => ({ month, expenses, payments, income, buckets, extras, deposits, spends, accMode });
  const view = () => monthView(expenses, payments, month, undefined, { spends });
  const seg = () => `<div class="segwrap"><div class="seg">${VIEWS.map(([k, n]) => `<button data-mode="${k}" aria-pressed="${k === mode}">${n}</button>`).join('')}</div></div>`;
  // Legge tutto il modulo e ridisegna. Al primo caricamento ripara eventuali versioni duplicate.
  let repaired = false;
  const load = async () => {
    [expenses, payments, income, buckets, extras, deposits, spends] = await Promise.all([repo.listExpenses(), repo.listPayments(), repo.listIncome(), repo.listBuckets(), repo.listExtras(), repo.listDeposits(), repo.listSpends()]);
    if (!repaired) {
      repaired = true;
      const fixes = [[repairVersions(income), repo.applyIncome], [repairVersions(buckets), repo.applyBuckets], [repairVersions(extras), repo.applyExtras]]
        .filter(([ops]) => ops.put.length || ops.del.length);
      if (fixes.length) { for (const [ops, apply] of fixes) await apply(ops); return load(); }
    }
    render();
  };

  function render() {
    root.classList?.toggle('editing', mode === 'spese' && editMode);
    if (mode === 'bilancio') { root.innerHTML = seg() + balanceHtml(bstate()); return; }
    if (mode === 'anno') { root.innerHTML = seg() + yearHtml(bstate()); return; }
    const act = actualMonth(bstate(), month); // consuntivo: solo spese pagate e versamenti spuntati
    const v = view();
    const todo = v.items.filter(i => !i.paid), done = v.items.filter(i => i.paid), off = expenses.filter(e => !e.active);
    const pcts = percentShares(v.byCategory.map(c => c.total)), ending = endingSoon(expenses, month);
    const meta = (i, cat = true) => [`giorno ${i.day}`, cat ? i.category : '', i.cadence > 1 ? CADENCES[i.cadence].toLowerCase() : '',
      i.remaining == null ? '' : i.remaining === 1 ? 'ultima rata' : `${i.remaining} rate rimaste`].filter(Boolean).join(', ');
    // Mesi futuri: cerchio disattivato ed etichetta "Prevista", come il versato nel Bilancio.
    const future = isFutureMonth(month);
    // In modalità Modifica la riga riceve data-edit (tocco = scheda di modifica) e la classe "editable".
    const ed = id => editMode ? ` data-edit="${id}"` : '';
    const pct = (a, b) => b > 0 ? Math.min(100, Math.round(a * 100 / b)) : 0;
    const bar = (p, cls = '') => `<div class="prog${cls}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${p}"><i style="width:${p}%"></i></div>`;
    // Voce a budget: icona neutra col colore della categoria (nessuna icona legata al nome); niente spunta "pagata"; speso, residuo, barra, sforamento; tocco = scheda delle spese.
    const dynRow = i => {
      const txt = i.over ? `Speso ${formatEuro(i.spent)} su ${formatEuro(i.budget)}` : `Speso ${formatEuro(i.spent)} · restano ${formatEuro(i.left)} su ${formatEuro(i.budget)}`;
      return `<li class="row fulltext dyn${i.over ? ' overb' : ''}${i.closed ? ' done' : ''}" ${editMode ? `data-edit="${i.id}"` : `data-dyn="${i.id}"`} role="button">
        <span class="dynic" style="--c:${hue(i.category)}" aria-hidden="true">€</span>
        <div class="grow"><b>${esc(i.name)}</b><small>${txt}${i.closed ? ` · budget chiuso${i.left > 0 ? `, ${formatEuro(i.left)} nello spendibile` : ''}` : ''}</small>${bar(pct(i.spent, i.budget), i.over ? ' over' : '')}</div>
        <span class="amt col"><span>${formatEuro(i.closed ? i.spent : Math.max(i.budget, i.spent))}</span>${i.over ? `<span class="pill urg">Sforato di ${formatEuro(i.over)}</span>` : i.closed ? '<span class="pill ok">Chiuso</span>' : '<span class="pill">A scalare</span>'}</span></li>`;
    };
    // Quota di accantonamento: spunta = messa da parte; barra = quanto è già da parte per il pagamento.
    const asideRow = i => {
      const can = canTogglePaid(month, i.paid), a = i.aside;
      return `<li class="row fulltext${i.paid ? ' done' : ''}"${ed(i.id)}>
      <button class="chk${i.paid ? ' on' : ''}"${can ? ` data-aside="${i.id}"` : ' disabled'} aria-label="${!can ? 'Mese futuro' : i.paid ? 'Annulla messa da parte' : 'Segna messa da parte'}: ${esc(i.name)}">${i.paid ? '✓' : ''}</button>
      <div class="grow"><b>${esc(i.name)}</b><small>Da mettere da parte per ${monthShort(a.due)} · quota ${a.index + 1} di ${a.of} · da parte ${formatEuro(a.saved)} di ${formatEuro(a.full)}</small>${bar(pct(a.saved, a.full))}</div>
      <span class="amt col"><span>${formatEuro(i.amount)}</span><span class="pill">${i.paid ? 'Messa da parte' : future ? 'Prevista' : 'Accantona'}</span></span></li>`;
    };
    const row = (i, cat = true) => {
      if (i.dynamic) return dynRow(i);
      if (i.aside) return asideRow(i);
      const can = canTogglePaid(month, i.paid);
      const soon = i.soon; // calcolato in monthView: mese corrente, non pagata, entro 3 giorni
      const sa = i.setAside ? ` · da parte ${formatEuro(i.setAside.saved)} di ${formatEuro(i.setAside.full)}` : '';
      return `<li class="row fulltext${i.overdue ? ' late' : ''}${i.paid ? ' done' : ''}"${ed(i.id)}>
      <button class="chk${i.paid ? ' on' : ''}"${can ? ` data-pay="${i.id}"` : ' disabled'} aria-label="${!can ? 'Mese futuro, non ancora pagabile' : i.paid ? 'Segna da pagare' : 'Segna pagata'}: ${esc(i.name)}">${i.paid ? '✓' : ''}</button>
      <div class="grow"><b>${esc(i.name)}</b><small>${i.overdue ? 'Scaduta, ' : ''}${esc(meta(i, cat))}${soon ? `, <span class="soontxt">${soon.toLowerCase()}</span>` : ''}${sa}</small>${i.setAside ? bar(pct(i.setAside.saved, i.setAside.full)) : ''}</div>
      ${future && !i.paid ? `<span class="amt col"><span>${formatEuro(i.amount)}</span><span class="pill">Prevista</span></span>`
        : soon ? `<span class="amt col"><span>${formatEuro(i.amount)}</span><span class="pill soon">${soon}</span></span>`
        : i.setAside ? `<span class="amt col"><span>${formatEuro(i.amount)}</span><small>su ${formatEuro(i.setAside.full)}</small></span>`
        : `<span class="amt">${formatEuro(i.amount)}</span>`}</li>`;
    };
    // Da pagare: sottogruppi per categoria con subtotale; Pagate in una sezione a scomparsa.
    // "Segna tutte pagate" solo sulle spese normali (non voci a budget né quote da mettere da parte).
    const plain = todo.filter(i => !i.dynamic && !i.aside), plainTot = plain.reduce((t, i) => t + i.amount, 0);
    const bulkPay = !future && plain.length > 1 ? `<button class="bulk" data-payall="1">Segna tutte pagate <span>${plain.length} spese, ${formatEuro(plainTot)}</span></button>` : '';
    const todoHtml = todo.length ? `<h3>${future ? 'In programma' : 'Da pagare'}</h3>${groupByCategory(todo).map(g => `<h4 class="cathead"><s style="background:${hue(g.category)}"></s><span>${esc(g.category)}</span><b>${formatEuro(g.total)}</b></h4><ul class="list">${g.items.map(i => row(i, false)).join('')}</ul>`).join('')}`
      : v.items.length ? '<p class="allpaid">Tutto pagato questo mese.</p>' : '';
    const doneHtml = done.length ? `<details class="paid"><summary>Pagate (${done.length}), ${formatEuro(v.paidTotal)}</summary><ul class="list">${done.map(i => row(i)).join('')}</ul></details>` : '';
    // Riepilogo per categoria: peso di ogni categoria sul totale del mese (percentuali che sommano 100).
    const cats = v.byCategory.length ? `<ul class="cats">${v.byCategory.map((c, i) => `<li><s style="background:${hue(c.category)}"></s><span>${esc(c.category)}</span><b>${formatEuro(c.total)}</b><em>${pcts[i]} %</em></li>`).join('')}</ul>` : '';
    // Rate che terminano nei prossimi 12 mesi: quanto si libera al mese dopo l'ultima.
    const endingHtml = ending.items.length ? `<h3>Rate in chiusura nei prossimi 12 mesi</h3>
      <ul class="list">${ending.items.map(e => `<li class="row"${ed(e.id)}><div class="grow"><b>${esc(e.name)}</b><small>ultima rata a ${monthShort(e.endMonth)}${e.cadence > 1 ? ', equivalente mensile' : ''}</small></div><span class="amt pos">+${formatEuro(e.monthly)}/mese</span></li>`).join('')}</ul>
      <p class="sub">${ending.items.length > 1 ? `Dopo l'ultima si liberano in tutto ${formatEuro(ending.total)} al mese.` : `Dopo l'ultima rata si liberano ${formatEuro(ending.total)} al mese.`}</p>` : '';
    root.innerHTML = `
      ${seg()}${editMode ? '<p class="editbanner" role="status">Modalità modifica: tocca una spesa per modificarla. Tocca <b>Fine</b> in fondo per uscire.</p>' : ''}<section class="hero"><div class="mnav"><button data-nav="-1" aria-label="Mese precedente">‹</button><button id="today" class="cap" aria-label="Torna al mese corrente">${monthLabel(month)}</button><button data-nav="1" aria-label="Mese successivo">›</button></div><p class="big">${formatEuro(v.total)}</p>
        <p class="sub">${future ? `Mese futuro: le spese si potranno segnare pagate da ${monthLabel(month)}.` : `${formatEuro(v.toPay)} da pagare, ${formatEuro(v.paidTotal)} pagati.`} Media mensile: ${formatEuro(v.monthlyAvg)}</p>${act.hasIncome ? (future
          ? `<p class="sub"><button class="lnk lk" data-mode="bilancio">Rimane ${formatEuro(act.plannedRimane)}</button> previsto dopo le spese fisse</p>`
          : `<p class="sub"><button class="lnk lk" data-mode="bilancio">Rimane ${formatEuro(act.rimane)}</button> dopo le spese pagate</p>
             <p class="spendline" data-mode="bilancio">Spendibile liberamente ${month === monthKey() ? 'questo mese' : 'nel mese'} <b class="${act.spendable < 0 ? 'neg' : ''}">${formatEuro(act.spendable)}</b></p>`) : ''}
        <div class="bar" aria-hidden="true">${v.byCategory.map(c => `<i style="flex:${c.total};background:${hue(c.category)}"></i>`).join('')}</div>
        ${cats}</section>
      ${v.items.length ? todoHtml + bulkPay + doneHtml : '<p class="empty">Nessuna spesa in questo mese. Tocca + per aggiungerne una.</p>'}
      ${endingHtml}
      ${off.length ? `<details><summary>Sospese (${off.length})</summary><ul class="list">${off.map(e => `<li class="row"${ed(e.id)}><div class="grow"><b>${esc(e.name)}</b><small>${esc(e.category)}</small></div><span class="amt">${formatEuro(e.amount)}</span></li>`).join('')}</ul></details>` : ''}
      ${expenses.length ? `<button class="editbtn${editMode ? ' on' : ''}" data-editmode="1" aria-pressed="${editMode}">${editMode ? 'Fine' : 'Modifica'}</button>` : ''}
      <button id="add" class="fab" aria-label="Nuova spesa">+</button>`;
  }

  // Un solo gestore per tutti i tocchi della vista (delegazione): il contenuto viene ridisegnato spesso,
  // il gestore no. Le azioni sono in ordine di specificità: un pulsante dentro una riga vince sulla riga.
  const ACTIONS = '[data-editmode],[data-payall],[data-depall],[data-dep],[data-pay],[data-aside],[data-dyn],[data-mode],[data-goto],[data-acc],[data-nav],#today,[data-income],[data-addx],[data-extra],#addb,[data-bucket],[data-edit],#add';
  // Cambia mese, vista o tipo di accumulo e ridisegna.
  const go = (changes, top = false) => {
    if (changes.month) month = changes.month;
    if (changes.mode && changes.mode !== mode) editMode = false; // cambiando sezione si esce dalla modalità Modifica
    if (changes.mode) mode = changes.mode;
    if (changes.accMode) accMode = changes.accMode;
    render();
    if (top) window.scrollTo(0, 0);
  };
  async function act(el) {
    const d = el.dataset;
    if (d.payall) return payAll();
    if (d.depall) return depositAll(bstate, load);
    if (d.dep) return toggleDeposit(bstate, d.dep, load);
    if (d.pay) {
      if (!canTogglePaid(month, isPaid(d.pay))) return; // difesa: niente spunte nei mesi futuri
      await repo.setPaid(d.pay, month, !isPaid(d.pay));
      return load();
    }
    if (d.editmode) { editMode = !editMode; render(); return; }
    if (d.aside) { // quota messa da parte: importo fissato alla spunta (non segue i ricalcoli successivi)
      const it = view().items.find(i => i.id === d.aside && i.aside);
      if (!it || !canTogglePaid(month, it.paid)) return;
      if (it.paid) await repo.removePayment(d.aside, month); else await repo.saveAside(d.aside, month, it.amount);
      return load();
    }
    if (d.dyn) return dynamicSheet(() => ({ month, expenses, spends, item: view().items.find(i => i.id === d.dyn && i.dynamic) }), d.dyn, load);
    if (d.mode) return go({ mode: d.mode }, true);
    if (d.goto) return go({ month: d.goto, mode: 'bilancio' }, true);
    if (d.acc) return go({ accMode: d.acc });
    if (d.nav) return go({ month: addMonths(month, +d.nav) });
    if (el.id === 'today') return go({ month: monthKey() });
    if (d.income) return incomeForm(bstate, load);
    if (d.addx) return extraForm(bstate, undefined, load);
    if (d.extra) return extraForm(bstate, d.extra, load);
    if (el.id === 'addb') return bucketForm(bstate, undefined, load);
    if (d.bucket) return bucketForm(bstate, d.bucket, load);
    if (d.edit) { if (!editMode) return; return form(expenses.find(x => x.id === d.edit)); } // apertura solo in modalità Modifica
    if (el.id === 'add') return form();
  }
  // "Segna tutte pagate": tutte le spese rimanenti del mese, dopo conferma. Mai nei mesi futuri.
  async function payAll() {
    if (isFutureMonth(month)) return;
    const todo = view().items.filter(i => !i.paid && !i.dynamic && !i.aside);
    if (!todo.length) return;
    const total = todo.reduce((t, i) => t + i.amount, 0);
    if (!confirm(`Segnare come pagate ${todo.length === 1 ? 'la spesa rimanente' : `le ${todo.length} spese rimanenti`} di ${monthLabel(month)} (${formatEuro(total)})?`)) return;
    await repo.setPaidMany(todo.map(i => i.id), month);
    await load();
  }
  delegate(root, ACTIONS, act, load);

  function form(ex) {
    const e = ex || { name: '', amount: 0, category: CATEGORIES[0], dueDay: new Date().getDate(), cadence: 1, startMonth: month, endMonth: '', note: '', active: true };
    const sh = openSheet(`<h2>${ex ? 'Modifica spesa' : 'Nuova spesa'}</h2>
      <label>Nome<input name="name" value="${esc(e.name)}" autocomplete="off"></label>
      <label>Importo (€)<input name="amount" inputmode="decimal" value="${ex ? (e.amount / 100).toFixed(2).replace('.', ',') : ''}"></label>
      <div class="two"><label>Categoria<select name="category">${CATEGORIES.map(c => `<option${c === e.category ? ' selected' : ''}>${c}</option>`).join('')}</select></label>
        <label>Giorno di addebito<input name="dueDay" type="number" inputmode="numeric" min="1" max="31" value="${e.dueDay}"></label></div>
      <div class="two"><label>Cadenza<select name="cadence">${Object.entries(CADENCES).map(([k, n]) => `<option value="${k}"${+k === e.cadence ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
        <label>Primo mese<input name="startMonth" type="month" value="${e.startMonth}"></label></div>
      <label>Fine rata (facoltativa)<input name="endMonth" type="month" value="${e.endMonth || ''}"></label>
      <label class="sw only-monthly"><input name="dynamic" type="checkbox"${e.dynamic ? ' checked' : ''}> Budget a scalare: l'importo è il tetto del mese e inserisci quanto spendi</label>
      <label class="sw only-multi"><input name="setAside" type="checkbox"${e.setAside ? ' checked' : ''}> Metti da parte ogni mese fino al pagamento</label>
      <p class="hint only-multi">Le quote si spuntano nei mesi prima del pagamento; nel mese di pagamento resta solo la differenza.</p>
      <label>Nota<input name="note" value="${esc(e.note)}" autocomplete="off"></label>
      ${ex ? `<label class="sw"><input name="active" type="checkbox"${e.active ? ' checked' : ''}> Attiva (togli la spunta per sospenderla)</label>` : ''}
      <p class="err" role="alert"></p>
      <div class="btns"><button class="btn pri" id="save">Salva spesa</button>${ex ? '<button class="btn dan" id="del">Elimina</button>' : ''}</div>`);
    const f = n => sh.querySelector(`[name=${n}]`);
    // Opzioni secondo la cadenza: budget a scalare solo mensile, accantonamento solo non mensile.
    const sync = () => {
      const c = +f('cadence').value;
      sh.querySelectorAll('.only-monthly').forEach(x => { x.hidden = c !== 1; });
      sh.querySelectorAll('.only-multi').forEach(x => { x.hidden = c === 1; });
    };
    f('cadence').addEventListener('change', sync); sync();
    sh.querySelector('#save').onclick = sheetAction(sh, async () => {
      const rec = { id: e.id || crypto.randomUUID(), name: f('name').value.trim(), amount: parseEuro(f('amount').value),
        category: f('category').value, dueDay: +f('dueDay').value, cadence: +f('cadence').value, startMonth: f('startMonth').value,
        endMonth: f('endMonth').value || null, note: f('note').value.trim(), active: ex ? f('active').checked : true };
      const c = rec.cadence;
      rec.dynamic = c === 1 && f('dynamic').checked;
      rec.setAside = c > 1 && f('setAside').checked;
      // Mese di attivazione dell'accantonamento: si conserva se era già attivo (le quote già spuntate restano coerenti).
      rec.setAsideFrom = rec.setAside ? (e.setAside && e.setAsideFrom ? e.setAsideFrom : monthKey()) : null;
      const errs = validate(rec);
      if (errs.length) { sh.querySelector('.err').textContent = errs[0]; return; }
      await repo.saveExpense(rec); closeSheet(); await load();
    });
    sh.querySelector('#del')?.addEventListener('click', sheetAction(sh, async () => {
      if (!confirm(`Eliminare "${e.name}"? Anche lo storico dei suoi pagamenti andrà perso.`)) return;
      await repo.removeExpense(e.id); closeSheet(); await load();
    }));
  }
  await load();
}
