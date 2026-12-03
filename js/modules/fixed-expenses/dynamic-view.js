// Scheda di una spesa fissa a budget: spese reali del mese, residuo, sforamento, chiusura del budget.
// Calcoli in monthView (logic.js); qui solo presentazione e salvataggi, ogni pulsante con sheetAction.
import * as repo from './repo.js';
import { parseEuro, formatEuro, isFutureMonth, monthKey } from './logic.js';
import { dateKey, parseKey } from '../../core/dates.js';
import { openSheet, closeSheet, sheetAction, esc } from '../../core/ui.js';

const monthName = mk => { const [y, m] = mk.split('-'); return new Date(y, m - 1, 1).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' }); };
const dayLabel = k => parseKey(k).toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' });
// Giorno proposto per una nuova spesa: oggi se il mese è quello corrente, altrimenti il primo del mese.
export const defaultSpendDate = (mk, today = dateKey(new Date())) => today.slice(0, 7) === mk ? today : `${mk}-01`;
// Spesa reale valida: importo in centesimi > 0 e data dentro il mese della voce.
export function validateSpend(x) {
  const er = [];
  if (!Number.isInteger(x.amount) || x.amount <= 0) er.push('Inserisci quanto hai speso (es. 45,50).');
  else if (x.amount > 10000000) er.push('Importo troppo alto.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(x.date || '') || x.date.slice(0, 7) !== x.month) er.push(`Scegli un giorno di ${monthName(x.month)}.`);
  return er;
}

// Un budget chiuso si può riaprire solo finché il suo mese non è passato (mese corrente o futuro, ora locale).
export const canReopenBudget = (mk, cur = monthKey()) => mk >= cur;
// Inserire o eliminare spese: solo con il budget aperto e mai nei mesi futuri.
export const canEditSpends = (mk, closed, cur = monthKey()) => !closed && mk <= cur;

// getState() → { month, expenses, spends, item } sempre aggiornato dopo load(); done = ricarica la vista Spese.
export function dynamicSheet(getState, id, done, editExpense) {
  const sh = openSheet('<div class="dynbody"></div>');
  const body = sh.querySelector('.dynbody');
  const paint = () => {
    const { month, spends, item: i } = getState();
    if (!i) { closeSheet(); return; }
    const list = spends.filter(x => x.expenseId === id && x.month === month).sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || '').localeCompare(a.createdAt || ''));
    const future = isFutureMonth(month), p = i.budget > 0 ? Math.min(100, Math.round(i.spent * 100 / i.budget)) : 0;
    const edit = canEditSpends(month, i.closed), reopen = i.closed && canReopenBudget(month), [y, m] = month.split('-');
    const dayTxt = new Date(+y, +m - 1, i.day).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
    body.innerHTML = `<h2>${esc(i.name)}</h2>
      <p class="hint">${monthName(month)}${i.closed ? ' · budget chiuso' : ''}</p>
      <div class="dynfacts"><div><small>Budget da scalare</small><b>${formatEuro(i.budget)}</b></div><div><small>Giorno di riferimento</small><b>${dayTxt}</b></div></div>
      <div class="dynsum${i.over ? ' overb' : ''}"><div><small>Speso</small><b>${formatEuro(i.spent)}</b></div>
        <div><small>${i.over ? 'Sforato di' : 'Restano'}</small><b class="${i.over ? 'neg' : ''}">${formatEuro(i.over || i.left)}</b></div></div>
      <div class="prog${i.over ? ' over' : ''}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${p}"><i style="width:${p}%"></i></div>
      ${i.over ? `<p class="warn">Budget superato: hai speso ${formatEuro(i.over)} in più del previsto. Nel Bilancio lo spendibile conta le uscite reali.</p>` : ''}
      ${future ? `<p class="hint">Mese futuro: le spese si inseriscono da ${monthName(month)}.</p>` : !edit ? '' : `
      <div class="two"><label>Importo (€)<input name="amount" inputmode="decimal" autocomplete="off" placeholder="es. 45,50"></label>
        <label>Giorno<input name="date" type="date" min="${month}-01" max="${month}-31" value="${defaultSpendDate(month)}"></label></div>
      <label>Nota (facoltativa)<input name="note" maxlength="80" autocomplete="off" placeholder="es. negozio, motivo"></label>
      <p class="err" role="alert"></p>
      <div class="btns"><button class="btn pri" id="addsp">Aggiungi spesa</button></div>`}
      <h3>Spese di ${monthName(month)} (${list.length})</h3>
      ${list.length ? `<ul class="list">${list.map(x => `<li class="row fulltext"><div class="grow"><b>${formatEuro(x.amount)}</b><small>${dayLabel(x.date)}${x.note ? ` · ${esc(x.note)}` : ''}</small></div>
        ${edit ? `<button class="lnk dan" data-delsp="${esc(x.id)}" aria-label="Elimina spesa di ${formatEuro(x.amount)}">Elimina</button>` : ''}</li>`).join('')}</ul>` : '<p class="empty slim">Nessuna spesa inserita.</p>'}
      ${future ? '' : `<div class="btns">${!i.closed ? '<button class="btn" id="closebud">Chiudi il budget del mese</button>'
        : reopen ? '<button class="btn" id="reopen">Riapri il budget del mese</button>' : ''}</div>
      ${i.closed && !reopen ? '<p class="hint">Il mese è passato: il budget resta chiuso e non si può più riaprire.</p>' : ''}
      <p class="hint">${i.closed ? `Budget chiuso: ${i.left > 0 ? `i ${formatEuro(i.left)} non spesi sono nello spendibile previsto del mese.` : 'conta solo lo speso reale.'}`
        : `Finché è aperto il budget resta impegnato. Chiudendolo ${i.left > 0 ? `i ${formatEuro(i.left)} non spesi entrano subito nello spendibile previsto del mese` : 'conta solo lo speso reale'}.`}</p>`}
      <div class="sheetlinks"><button class="lnk" id="editexp">Modifica la spesa fissa</button></div>`;
    const q = s => body.querySelector(s);
    q('#addsp')?.addEventListener('click', sheetAction(sh, async () => {
      const x = { id: crypto.randomUUID(), expenseId: id, month, date: q('[name=date]').value, amount: parseEuro(q('[name=amount]').value),
        note: q('[name=note]').value.trim(), createdAt: new Date().toISOString() };
      if (!canEditSpends(month, getState().item?.closed)) throw new Error('budget chiuso: riaprilo per inserire spese');
      const er = validateSpend(x);
      if (er.length) { q('.err').textContent = er[0]; return; }
      await repo.saveSpend(x); await done(); paint();
    }));
    body.querySelectorAll('[data-delsp]').forEach(b => b.addEventListener('click', sheetAction(sh, async () => {
      if (!canEditSpends(month, getState().item?.closed)) throw new Error('budget chiuso: riaprilo per modificare le spese');
      if (!confirm('Eliminare questa spesa?')) return;
      await repo.removeSpend(b.dataset.delsp); await done(); paint();
    })));
    q('#closebud')?.addEventListener('click', sheetAction(sh, async () => {
      // Mese già passato: chiudendo non si potrà più riaprire, quindi si chiede conferma.
      if (!canReopenBudget(month) && !confirm(`${monthName(month)} è passato: una volta chiuso, il budget non si potrà più riaprire. Chiudere?`)) return;
      await repo.closeBudget(id, month, true); await done(); paint();
    }));
    q('#reopen')?.addEventListener('click', sheetAction(sh, async () => {
      if (!canReopenBudget(month)) throw new Error('il mese è passato: il budget non si può più riaprire');
      await repo.closeBudget(id, month, false); await done(); paint();
    }));
    q('#editexp').addEventListener('click', () => { closeSheet(); editExpense(id); });
  };
  paint();
}
