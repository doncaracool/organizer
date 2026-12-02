import * as repo from './repo.js';
import { CATEGORIES, CADENCES, monthKey, addMonths, monthView, validate, parseEuro, formatEuro, percentShares, endingSoon, groupByCategory, isFutureMonth, canTogglePaid, dueSoonLabel } from './logic.js';
import { openSheet, closeSheet, sheetAction, toast, errorText, esc } from '../../core/ui.js';
import { repairVersions } from '../../core/versions.js';
import { actualMonth } from './budget.js';
import { balanceHtml, yearHtml, monthShort } from './budget-view.js';
import { incomeForm, bucketForm, extraForm, toggleDeposit, depositAll } from './budget-forms.js';

const hue = c => `hsl(${(CATEGORIES.indexOf(c) + 1) * 47 + 150} 55% 48%)`;
const monthLabel = k => { const [y, m] = k.split('-'); return new Date(y, m - 1, 1).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' }); };
const VIEWS = [['spese', 'Spese fisse'], ['bilancio', 'Bilancio'], ['anno', 'Anno']];

export async function mount(root) {
  let month = monthKey(), expenses = [], payments = [], income = [], buckets = [], extras = [], deposits = [], mode = 'spese', accMode = 'year';
  const isPaid = id => payments.some(p => p.key === `${id}|${month}`);
  const bstate = () => ({ month, expenses, payments, income, buckets, extras, deposits, accMode });
  const seg = () => `<div class="segwrap"><div class="seg">${VIEWS.map(([k, n]) => `<button data-mode="${k}" aria-pressed="${k === mode}">${n}</button>`).join('')}</div></div>`;
  // Legge tutto il modulo e ridisegna. Al primo caricamento ripara eventuali versioni duplicate.
  let repaired = false;
  const load = async () => {
    [expenses, payments, income, buckets, extras, deposits] = await Promise.all([repo.listExpenses(), repo.listPayments(), repo.listIncome(), repo.listBuckets(), repo.listExtras(), repo.listDeposits()]);
    if (!repaired) {
      repaired = true;
      const fixes = [[repairVersions(income), repo.applyIncome], [repairVersions(buckets), repo.applyBuckets], [repairVersions(extras), repo.applyExtras]]
        .filter(([ops]) => ops.put.length || ops.del.length);
      if (fixes.length) { for (const [ops, apply] of fixes) await apply(ops); return load(); }
    }
    render();
  };

  function render() {
    if (mode === 'bilancio') { root.innerHTML = seg() + balanceHtml(bstate()); return; }
    if (mode === 'anno') { root.innerHTML = seg() + yearHtml(bstate()); return; }
    const act = actualMonth(bstate(), month); // consuntivo: solo spese pagate e versamenti spuntati
    const v = monthView(expenses, payments, month);
    const todo = v.items.filter(i => !i.paid), done = v.items.filter(i => i.paid), off = expenses.filter(e => !e.active);
    const pcts = percentShares(v.byCategory.map(c => c.total)), ending = endingSoon(expenses, month);
    const meta = (i, cat = true) => [`giorno ${i.day}`, cat ? i.category : '', i.cadence > 1 ? CADENCES[i.cadence].toLowerCase() : '',
      i.remaining == null ? '' : i.remaining === 1 ? 'ultima rata' : `${i.remaining} rate rimaste`].filter(Boolean).join(', ');
    // Mesi futuri: cerchio disattivato ed etichetta "Prevista", come il versato nel Bilancio.
    const future = isFutureMonth(month), isCur = month === monthKey(), todayDay = new Date().getDate();
    const row = (i, cat = true) => {
      const can = canTogglePaid(month, i.paid);
      // Promemoria: nel mese corrente, spese non pagate in scadenza oggi o nei prossimi 3 giorni.
      const soon = isCur && !i.paid ? dueSoonLabel(i.day, todayDay) : '';
      return `<li class="row${i.overdue ? ' late' : ''}${i.paid ? ' done' : ''}" data-edit="${i.id}">
      <button class="chk${i.paid ? ' on' : ''}"${can ? ` data-pay="${i.id}"` : ' disabled'} aria-label="${!can ? 'Mese futuro, non ancora pagabile' : i.paid ? 'Segna da pagare' : 'Segna pagata'}: ${esc(i.name)}">${i.paid ? '✓' : ''}</button>
      <div class="grow"><b>${esc(i.name)}</b><small>${i.overdue ? 'Scaduta, ' : ''}${esc(meta(i, cat))}</small></div>
      ${future && !i.paid ? `<span class="amt col"><span>${formatEuro(i.amount)}</span><span class="pill">Prevista</span></span>`
        : soon ? `<span class="amt col"><span>${formatEuro(i.amount)}</span><span class="pill soon">${soon}</span></span>`
        : `<span class="amt">${formatEuro(i.amount)}</span>`}</li>`;
    };
    // Da pagare: sottogruppi per categoria con subtotale; Pagate in una sezione a scomparsa.
    const bulkPay = !future && todo.length > 1 ? `<button class="bulk" data-payall="1">Segna tutte pagate <span>${todo.length} spese, ${formatEuro(v.toPay)}</span></button>` : '';
    const todoHtml = todo.length ? `<h3>${future ? 'In programma' : 'Da pagare'}</h3>${groupByCategory(todo).map(g => `<h4 class="cathead"><s style="background:${hue(g.category)}"></s><span>${esc(g.category)}</span><b>${formatEuro(g.total)}</b></h4><ul class="list">${g.items.map(i => row(i, false)).join('')}</ul>`).join('')}`
      : v.items.length ? '<p class="allpaid">Tutto pagato questo mese.</p>' : '';
    const doneHtml = done.length ? `<details class="paid"><summary>Pagate (${done.length}), ${formatEuro(v.paidTotal)}</summary><ul class="list">${done.map(i => row(i)).join('')}</ul></details>` : '';
    // Riepilogo per categoria: peso di ogni categoria sul totale del mese (percentuali che sommano 100).
    const cats = v.byCategory.length ? `<ul class="cats">${v.byCategory.map((c, i) => `<li><s style="background:${hue(c.category)}"></s><span>${esc(c.category)}</span><b>${formatEuro(c.total)}</b><em>${pcts[i]} %</em></li>`).join('')}</ul>` : '';
    // Rate che terminano nei prossimi 12 mesi: quanto si libera al mese dopo l'ultima.
    const endingHtml = ending.items.length ? `<h3>Rate in chiusura nei prossimi 12 mesi</h3>
      <ul class="list">${ending.items.map(e => `<li class="row" data-edit="${e.id}"><div class="grow"><b>${esc(e.name)}</b><small>ultima rata a ${monthShort(e.endMonth)}${e.cadence > 1 ? ', equivalente mensile' : ''}</small></div><span class="amt pos">+${formatEuro(e.monthly)}/mese</span></li>`).join('')}</ul>
      <p class="sub">${ending.items.length > 1 ? `Dopo l'ultima si liberano in tutto ${formatEuro(ending.total)} al mese.` : `Dopo l'ultima rata si liberano ${formatEuro(ending.total)} al mese.`}</p>` : '';
    root.innerHTML = `
      ${seg()}<section class="hero"><div class="mnav"><button data-nav="-1" aria-label="Mese precedente">‹</button><button id="today" class="cap" aria-label="Torna al mese corrente">${monthLabel(month)}</button><button data-nav="1" aria-label="Mese successivo">›</button></div><p class="big">${formatEuro(v.total)}</p>
        <p class="sub">${future ? `Mese futuro: le spese si potranno segnare pagate da ${monthLabel(month)}.` : `${formatEuro(v.toPay)} da pagare, ${formatEuro(v.paidTotal)} pagati.`} Media mensile: ${formatEuro(v.monthlyAvg)}</p>${act.hasIncome ? (future
          ? `<p class="sub"><button class="lnk lk" data-mode="bilancio">Rimane ${formatEuro(act.plannedRimane)}</button> previsto dopo le spese fisse</p>`
          : `<p class="sub"><button class="lnk lk" data-mode="bilancio">Rimane ${formatEuro(act.rimane)}</button> dopo le spese pagate</p>
             <p class="spendline" data-mode="bilancio">Spendibile liberamente ${month === monthKey() ? 'questo mese' : 'nel mese'} <b class="${act.spendable < 0 ? 'neg' : ''}">${formatEuro(act.spendable)}</b></p>`) : ''}
        <div class="bar" aria-hidden="true">${v.byCategory.map(c => `<i style="flex:${c.total};background:${hue(c.category)}"></i>`).join('')}</div>
        ${cats}</section>
      ${v.items.length ? todoHtml + bulkPay + doneHtml : '<p class="empty">Nessuna spesa in questo mese. Tocca + per aggiungerne una.</p>'}
      ${endingHtml}
      ${off.length ? `<details><summary>Sospese (${off.length})</summary><ul class="list">${off.map(e => `<li class="row" data-edit="${e.id}"><div class="grow"><b>${esc(e.name)}</b><small>${esc(e.category)}</small></div><span class="amt">${formatEuro(e.amount)}</span></li>`).join('')}</ul></details>` : ''}
      <button id="add" class="fab" aria-label="Nuova spesa">+</button>`;
  }

  // Un solo gestore per tutti i tocchi della vista (delegazione): il contenuto viene ridisegnato spesso,
  // il gestore no. Le azioni sono in ordine di specificità: un pulsante dentro una riga vince sulla riga.
  const ACTIONS = '[data-payall],[data-depall],[data-dep],[data-pay],[data-mode],[data-goto],[data-acc],[data-nav],#today,[data-income],[data-addx],[data-extra],#addb,[data-bucket],[data-edit],#add';
  // Cambia mese, vista o tipo di accumulo e ridisegna.
  const go = (changes, top = false) => {
    if (changes.month) month = changes.month;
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
    if (d.edit) return form(expenses.find(x => x.id === d.edit));
    if (el.id === 'add') return form();
  }
  // "Segna tutte pagate": tutte le spese rimanenti del mese, dopo conferma. Mai nei mesi futuri.
  async function payAll() {
    if (isFutureMonth(month)) return;
    const todo = monthView(expenses, payments, month).items.filter(i => !i.paid);
    if (!todo.length) return;
    const total = todo.reduce((t, i) => t + i.amount, 0);
    if (!confirm(`Segnare come pagate ${todo.length === 1 ? 'la spesa rimanente' : `le ${todo.length} spese rimanenti`} di ${monthLabel(month)} (${formatEuro(total)})?`)) return;
    await repo.setPaidMany(todo.map(i => i.id), month);
    await load();
  }
  let busy = false; // evita due salvataggi in parallelo per tocchi rapidi
  root.onclick = async e => {
    const el = e.target.closest(ACTIONS);
    if (!el || !root.contains(el) || busy) return;
    busy = true;
    try { await act(el); }
    catch (err) { toast(errorText(err)); await load().catch(() => {}); }
    finally { busy = false; }
  };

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
      <label>Nota<input name="note" value="${esc(e.note)}" autocomplete="off"></label>
      ${ex ? `<label class="sw"><input name="active" type="checkbox"${e.active ? ' checked' : ''}> Attiva (togli la spunta per sospenderla)</label>` : ''}
      <p class="err" role="alert"></p>
      <div class="btns"><button class="btn pri" id="save">Salva spesa</button>${ex ? '<button class="btn dan" id="del">Elimina</button>' : ''}</div>`);
    const f = n => sh.querySelector(`[name=${n}]`);
    sh.querySelector('#save').onclick = sheetAction(sh, async () => {
      const rec = { id: e.id || crypto.randomUUID(), name: f('name').value.trim(), amount: parseEuro(f('amount').value),
        category: f('category').value, dueDay: +f('dueDay').value, cadence: +f('cadence').value, startMonth: f('startMonth').value,
        endMonth: f('endMonth').value || null, note: f('note').value.trim(), active: ex ? f('active').checked : true };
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
