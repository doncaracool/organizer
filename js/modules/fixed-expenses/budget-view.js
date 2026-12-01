import * as repo from './repo.js';
import { monthView, formatEuro, parseEuro, monthKey } from './logic.js';
import { MODES, incomeFor, bucketsFor, currentOf, balance, validateIncome, validateBucket, parsePercent, formatPercent } from './budget.js';
import { editVersion, endVersion, currentVersions } from '../../core/versions.js';
import { openSheet, closeSheet, esc } from '../../core/ui.js';

const hue = i => `hsl(${i * 53 + 160} 55% 48%)`;
const modeLabel = b => b.mode === 'amount' ? formatEuro(b.value) : b.mode === 'percent' ? formatPercent(b.value) : 'il resto';
const monthName = mk => new Date(+mk.slice(0, 4), +mk.slice(5, 7) - 1, 1).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });
const startMonth = v => v.validFrom.slice(0, 7);

// s = { month, expenses, payments, income, buckets }
export function balanceHtml(s) {
  const v = monthView(s.expenses, s.payments, s.month), inc = incomeFor(s.income, s.month);
  const bs = bucketsFor(s.buckets, s.month), bal = balance(inc, v.total, bs);
  const open = new Set(currentVersions(s.buckets).map(b => b.taskId));
  const head = `<div class="mnav"><button data-nav="-1" aria-label="Mese precedente">‹</button><button id="today" class="cap" aria-label="Torna al mese corrente">${monthName(s.month)}</button><button data-nav="1" aria-label="Mese successivo">›</button></div>`;
  if (!bal.hasIncome) return `${head}<p class="empty">Per questo mese non c'è uno stipendio impostato.</p><div class="btns"><button class="btn pri" data-income="1">Imposta lo stipendio</button></div>`;

  const segs = bal.rows.map((r, i) => r.amount > 0 ? `<i style="flex:${r.amount};background:${hue(i)}"></i>` : '').join('')
    + (bal.unassigned > 0 ? `<i style="flex:${bal.unassigned};background:var(--ln)"></i>` : '');
  const rows = bal.rows.map((r, i) => `<li class="row"${open.has(r.taskId) ? ` data-bucket="${r.taskId}"` : ''}><div class="grow"><b><s class="dot" style="background:${hue(i)}"></s>${esc(r.name)}</b><small>${modeLabel(r)}</small></div><span class="amt">${formatEuro(r.amount)}</span></li>`).join('');
  const off = currentVersions(s.buckets).filter(b => !b.active);
  const msg = bal.deficit ? `<p class="sub neg">Le spese fisse superano lo stipendio di ${formatEuro(bal.deficit)}.</p>`
    : !bs.length ? '<p class="sub">Nessuna voce di destinazione: tocca + per ripartire il residuo.</p>'
    : bal.over ? `<p class="sub neg">Assegnato ${formatEuro(bal.assigned)} di ${formatEuro(bal.residual)}: in eccesso di ${formatEuro(bal.over)}.</p>`
    : `<p class="sub">Assegnato ${formatEuro(bal.assigned)} di ${formatEuro(bal.residual)}, non assegnato ${formatEuro(bal.unassigned)}.</p>`;
  return `${head}
    <section class="rem"><p class="sub">Rimane dopo le spese fisse</p><p class="big${bal.residual < 0 ? ' neg' : ''}">${formatEuro(bal.residual)}</p></section>
    <ul class="list"><li class="row" data-income="1"><div class="grow"><b>Stipendio</b><small>tocca per modificare</small></div><span class="amt">${formatEuro(bal.income)}</span></li>
      <li class="row"><div class="grow"><b>Spese fisse del mese</b><small>media mensile ${formatEuro(v.monthlyAvg)}</small></div><span class="amt">−${formatEuro(bal.expenses)}</span></li></ul>
    <h3>Ripartizione del residuo</h3>
    ${segs ? `<div class="bar" aria-hidden="true">${segs}</div>` : ''}${msg}
    ${bal.percentOver ? `<p class="sub neg">Le percentuali superano il 100% (${formatPercent(bal.percentSum)}).</p>` : ''}
    ${rows ? `<ul class="list">${rows}</ul>` : ''}
    ${off.length ? `<details><summary>Sospese (${off.length})</summary><ul class="list">${off.map(b => `<li class="row" data-bucket="${b.taskId}"><div class="grow"><b>${esc(b.name)}</b><small>${modeLabel(b)}</small></div></li>`).join('')}</ul></details>` : ''}
    <button id="addb" class="fab" aria-label="Nuova voce di destinazione">+</button>`;
}

export function incomeForm(getState, done) {
  const s = getState(), cur = currentOf(s.income, 'salary'), t = monthKey();
  const eff0 = cur ? (t > startMonth(cur) ? t : startMonth(cur)) : s.month;
  const sh = openSheet(`<h2>Stipendio</h2>
    <label>Importo mensile (€)<input name="amount" inputmode="decimal" value="${cur ? (cur.amount / 100).toFixed(2).replace('.', ',') : ''}"></label>
    <label>Valido dal mese<input name="eff" type="month" value="${eff0}"${cur ? ` min="${startMonth(cur)}"` : ''}></label>
    <p class="hint">I mesi precedenti a quello scelto restano con l'importo di prima.</p>
    <p class="err" role="alert"></p>
    <div class="btns"><button class="btn pri" id="save">Salva</button>${cur ? '<button class="btn dan" id="stop">Rimuovi dal mese</button>' : ''}</div>`);
  const q = x => sh.querySelector(x);
  q('#save').onclick = async () => {
    const rec = { id: crypto.randomUUID(), taskId: 'salary', label: 'Stipendio', amount: parseEuro(q('[name=amount]').value), active: true, validFrom: `${q('[name=eff]').value}-01`, validTo: null };
    const er = validateIncome(rec, cur);
    if (er.length) { q('.err').textContent = er[0]; return; }
    await repo.applyIncome(editVersion(cur, rec, rec.validFrom)); closeSheet(); await done();
  };
  q('#stop')?.addEventListener('click', async () => {
    const eff = `${q('[name=eff]').value}-01`;
    if (!/^\d{4}-\d{2}-01$/.test(eff) || eff < cur.validFrom) { q('.err').textContent = 'Scegli un mese valido.'; return; }
    if (!confirm(`Rimuovere lo stipendio da ${monthName(eff.slice(0, 7))}? I mesi precedenti restano invariati.`)) return;
    await repo.applyIncome(endVersion(cur, eff)); closeSheet(); await done();
  });
}

export function bucketForm(getState, taskId, done, mode0) {
  const s = getState(), cur = taskId ? currentOf(s.buckets, taskId) : undefined, t = monthKey();
  if (taskId && !cur) return;
  const v = cur || { name: '', mode: mode0 || 'amount', value: 0, active: true };
  const eff0 = cur ? (t > startMonth(cur) ? t : startMonth(cur)) : s.month;
  const val = v.mode === 'amount' && v.value ? (v.value / 100).toFixed(2).replace('.', ',') : v.mode === 'percent' ? String(v.value / 100).replace('.', ',') : '';
  const sh = openSheet(`<h2>${cur ? 'Modifica voce' : 'Nuova voce di destinazione'}</h2>
    <label>Nome<input name="name" value="${esc(v.name)}" placeholder="es. Fondo emergenza" autocomplete="off"></label>
    <p class="hint">Come si calcola la quota</p>
    <div class="chips">${MODES.map(([k, n]) => `<label class="chip"><input type="radio" name="mode" value="${k}"${k === v.mode ? ' checked' : ''}><span>${n}</span></label>`).join('')}</div>
    <label id="vlabel"><span id="vtxt">Importo (€)</span><input name="value" inputmode="decimal" value="${val}"></label>
    <label>Valida dal mese<input name="eff" type="month" value="${eff0}"${cur ? ` min="${startMonth(cur)}"` : ''}></label>
    ${cur ? `<label class="sw"><input name="active" type="checkbox"${v.active ? ' checked' : ''}> Attiva (togli la spunta per sospenderla)</label>` : ''}
    <p class="hint">I mesi precedenti a quello scelto non cambiano.</p>
    <p class="err" role="alert"></p>
    <div class="btns"><button class="btn pri" id="save">Salva</button>${cur ? '<button class="btn dan" id="del">Elimina dal mese</button>' : '<button class="btn" id="more">Salva e aggiungi</button>'}</div>`);
  const q = x => sh.querySelector(x), mode = () => q('[name=mode]:checked')?.value;
  const sync = () => { const m = mode(); q('#vlabel').style.display = m === 'rest' ? 'none' : ''; q('#vtxt').textContent = m === 'percent' ? 'Percentuale del residuo (%)' : 'Importo (€)'; };
  sh.querySelectorAll('[name=mode]').forEach(r => { r.onchange = sync; });
  sync();
  const save = async again => {
    const m = mode(), raw = q('[name=value]').value;
    const rec = { id: crypto.randomUUID(), taskId: cur?.taskId || crypto.randomUUID(), order: cur?.order ?? Date.now(),
      name: q('[name=name]').value.trim(), mode: m, value: m === 'amount' ? parseEuro(raw) : m === 'percent' ? parsePercent(raw) : 0,
      active: cur ? q('[name=active]').checked : true, validFrom: `${q('[name=eff]').value}-01`, validTo: null };
    const er = validateBucket(rec, cur, currentVersions(getState().buckets).filter(b => b.taskId !== rec.taskId));
    if (er.length) { q('.err').textContent = er[0]; return; }
    await repo.applyBuckets(editVersion(cur, rec, rec.validFrom)); closeSheet(); await done();
    if (again) bucketForm(getState, undefined, done, m);
  };
  q('#save').onclick = () => save(false);
  q('#more')?.addEventListener('click', () => save(true));
  q('#del')?.addEventListener('click', async () => {
    const eff = `${q('[name=eff]').value}-01`;
    if (!/^\d{4}-\d{2}-01$/.test(eff) || eff < cur.validFrom) { q('.err').textContent = 'Scegli un mese valido.'; return; }
    if (!confirm(`Eliminare "${v.name}" da ${monthName(eff.slice(0, 7))} in poi? I mesi precedenti restano invariati.`)) return;
    await repo.applyBuckets(endVersion(cur, eff)); closeSheet(); await done();
  });
}
