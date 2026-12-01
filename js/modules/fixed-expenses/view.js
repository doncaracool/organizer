import * as repo from './repo.js';
import { CATEGORIES, CADENCES, monthKey, addMonths, monthView, validate, parseEuro, formatEuro } from './logic.js';
import { openSheet, closeSheet, esc } from '../../core/ui.js';
import { incomeFor } from './budget.js';
import { balanceHtml, incomeForm, bucketForm } from './budget-view.js';

const hue = c => `hsl(${(CATEGORIES.indexOf(c) + 1) * 47 + 150} 55% 48%)`;
const monthLabel = k => { const [y, m] = k.split('-'); return new Date(y, m - 1, 1).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' }); };

export async function mount(root) {
  let month = monthKey(), expenses = [], payments = [], income = [], buckets = [], mode = 'spese';
  const isPaid = id => payments.some(p => p.key === `${id}|${month}`);
  const bstate = () => ({ month, expenses, payments, income, buckets });
  const seg = () => `<div class="segwrap"><div class="seg">${[['spese', 'Spese fisse'], ['bilancio', 'Bilancio']].map(([k, n]) => `<button data-mode="${k}" aria-pressed="${k === mode}">${n}</button>`).join('')}</div></div>`;
  const load = async () => { [expenses, payments, income, buckets] = await Promise.all([repo.listExpenses(), repo.listPayments(), repo.listIncome(), repo.listBuckets()]); render(); };

  function render() {
    if (mode === 'bilancio') { root.innerHTML = seg() + balanceHtml(bstate()); return; }
    const inc = incomeFor(income, month);
    const v = monthView(expenses, payments, month);
    const todo = v.items.filter(i => !i.paid), done = v.items.filter(i => i.paid), off = expenses.filter(e => !e.active);
    const meta = i => [`giorno ${i.day}`, i.category, i.cadence > 1 ? CADENCES[i.cadence].toLowerCase() : '',
      i.remaining == null ? '' : i.remaining === 1 ? 'ultima rata' : `${i.remaining} rate rimaste`].filter(Boolean).join(', ');
    const row = i => `<li class="row${i.overdue ? ' late' : ''}${i.paid ? ' done' : ''}" data-edit="${i.id}">
      <button class="chk${i.paid ? ' on' : ''}" data-pay="${i.id}" aria-label="${i.paid ? 'Segna da pagare' : 'Segna pagata'}: ${esc(i.name)}">${i.paid ? '✓' : ''}</button>
      <div class="grow"><b>${esc(i.name)}</b><small>${i.overdue ? 'Scaduta, ' : ''}${esc(meta(i))}</small></div><span class="amt">${formatEuro(i.amount)}</span></li>`;
    const section = (t, a) => a.length ? `<h3>${t}</h3><ul class="list">${a.map(row).join('')}</ul>` : '';
    root.innerHTML = `
      ${seg()}<section class="hero"><div class="mnav"><button data-nav="-1" aria-label="Mese precedente">‹</button><button id="today" class="cap" aria-label="Torna al mese corrente">${monthLabel(month)}</button><button data-nav="1" aria-label="Mese successivo">›</button></div><p class="big">${formatEuro(v.total)}</p>
        <p class="sub">${formatEuro(v.toPay)} da pagare, ${formatEuro(v.paidTotal)} pagati. Media mensile: ${formatEuro(v.monthlyAvg)}</p>${inc ? `<p class="sub"><button class="lnk lk" data-mode="bilancio">Rimane ${formatEuro(inc.amount - v.total)}</button> dopo le spese fisse</p>` : ''}
        <div class="bar" aria-hidden="true">${v.byCategory.map(c => `<i style="flex:${c.total};background:${hue(c.category)}"></i>`).join('')}</div>
        <ul class="legend">${v.byCategory.map(c => `<li><s style="background:${hue(c.category)}"></s>${esc(c.category)} ${formatEuro(c.total)}</li>`).join('')}</ul></section>
      ${v.items.length ? section('Da pagare', todo) + section('Pagate', done) : '<p class="empty">Nessuna spesa in questo mese. Tocca + per aggiungerne una.</p>'}
      ${off.length ? `<details><summary>Sospese (${off.length})</summary><ul class="list">${off.map(e => `<li class="row" data-edit="${e.id}"><div class="grow"><b>${esc(e.name)}</b><small>${esc(e.category)}</small></div><span class="amt">${formatEuro(e.amount)}</span></li>`).join('')}</ul></details>` : ''}
      <button id="add" class="fab" aria-label="Nuova spesa">+</button>`;
  }

  root.onclick = async e => {
    const b = e.target.closest('[data-mode],[data-income],[data-bucket],#addb');
    if (b) {
      if (b.dataset.mode) { mode = b.dataset.mode; render(); }
      else if (b.dataset.income) incomeForm(bstate, load);
      else if (b.id === 'addb') bucketForm(bstate, undefined, load);
      else bucketForm(bstate, b.dataset.bucket, load);
      return;
    }
    const t = e.target.closest('[data-pay],[data-edit],[data-nav],#add,#today');
    if (!t) return;
    if (t.dataset.pay) { await repo.setPaid(t.dataset.pay, month, !isPaid(t.dataset.pay)); await load(); }
    else if (t.dataset.edit) form(expenses.find(x => x.id === t.dataset.edit));
    else if (t.dataset.nav) { month = addMonths(month, +t.dataset.nav); render(); }
    else if (t.id === 'today') { month = monthKey(); render(); }
    else form();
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
    sh.querySelector('#save').onclick = async () => {
      const rec = { id: e.id || crypto.randomUUID(), name: f('name').value.trim(), amount: parseEuro(f('amount').value),
        category: f('category').value, dueDay: +f('dueDay').value, cadence: +f('cadence').value, startMonth: f('startMonth').value,
        endMonth: f('endMonth').value || null, note: f('note').value.trim(), active: ex ? f('active').checked : true };
      const errs = validate(rec);
      if (errs.length) { sh.querySelector('.err').textContent = errs[0]; return; }
      await repo.saveExpense(rec); closeSheet(); await load();
    };
    sh.querySelector('#del')?.addEventListener('click', async () => {
      if (!confirm(`Eliminare "${e.name}"? Anche lo storico dei suoi pagamenti andrà perso.`)) return;
      await repo.removeExpense(e.id); closeSheet(); await load();
    });
  }
  await load();
}
