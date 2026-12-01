// Schede di inserimento/modifica del Bilancio: stipendio, voci di destinazione, entrate extra.
// Tutte usano versioni con decorrenza mensile: i mesi precedenti alla decorrenza non cambiano.
import * as repo from './repo.js';
import { parseEuro, monthKey } from './logic.js';
import { MODES, EXTRA_KINDS, currentOf, first, validateIncome, validateBucket, validateExtra, parsePercent, computeMonth, goalStatus, startOf } from './budget.js';
import { formatEuro } from './logic.js';
import { monthName, monthShort, kindLabel } from './budget-view.js';
import { editVersion, endVersion, currentVersions } from '../../core/versions.js';
import { openSheet, closeSheet, esc } from '../../core/ui.js';

const euroIn = c => c ? (c / 100).toFixed(2).replace('.', ',') : '';
const startMonth = v => v.validFrom.slice(0, 7);
// Decorrenza proposta: il mese corrente, ma mai prima della versione attuale.
const effDefault = cur => { const t = monthKey(), s = startMonth(cur); return t > s ? t : s; };
const validEff = (eff, cur) => /^\d{4}-\d{2}-01$/.test(eff) && eff >= cur.validFrom;

export function incomeForm(getState, done) {
  const s = getState(), cur = currentOf(s.income, 'salary');
  const sh = openSheet(`<h2>Stipendio</h2>
    <label>Importo mensile (€)<input name="amount" inputmode="decimal" value="${cur ? euroIn(cur.amount) : ''}"></label>
    <label>Valido dal mese<input name="eff" type="month" value="${cur ? effDefault(cur) : s.month}"${cur ? ` min="${startMonth(cur)}"` : ''}></label>
    <p class="hint">I mesi precedenti a quello scelto restano con l'importo di prima. Tredicesima e bonus si aggiungono come entrate extra.</p>
    <p class="err" role="alert"></p>
    <div class="btns"><button class="btn pri" id="save">Salva</button>${cur ? '<button class="btn dan" id="stop">Rimuovi dal mese</button>' : ''}</div>`);
  const q = x => sh.querySelector(x);
  q('#save').onclick = async () => {
    const rec = { id: crypto.randomUUID(), taskId: 'salary', label: 'Stipendio', amount: parseEuro(q('[name=amount]').value), active: true, validFrom: first(q('[name=eff]').value), validTo: null };
    const er = validateIncome(rec, cur);
    if (er.length) { q('.err').textContent = er[0]; return; }
    await repo.applyIncome(editVersion(cur, rec, rec.validFrom)); closeSheet(); await done();
  };
  q('#stop')?.addEventListener('click', async () => {
    const eff = first(q('[name=eff]').value);
    if (!validEff(eff, cur)) { q('.err').textContent = 'Scegli un mese valido.'; return; }
    if (!confirm(`Rimuovere lo stipendio da ${monthName(eff.slice(0, 7))}? I mesi precedenti restano invariati.`)) return;
    await repo.applyIncome(endVersion(cur, eff)); closeSheet(); await done();
  });
}

export function bucketForm(getState, taskId, done, mode0) {
  const s = getState(), cur = taskId ? currentOf(s.buckets, taskId) : undefined;
  if (taskId && !cur) return;
  const v = cur || { name: '', mode: mode0 || 'amount', value: 0, goal: null, active: true };
  const val = v.mode === 'amount' ? euroIn(v.value) : v.mode === 'percent' ? String(v.value / 100).replace('.', ',') : '';
  // Obiettivo già raggiunto (sul versato fino a oggi): la voce continua ad accumulare, si può fissare un nuovo traguardo.
  const g = cur?.goal ? goalStatus([], s.deposits || [], cur.taskId, cur.goal, startOf(s.buckets, cur.taskId), monthKey()) : null;
  const sh = openSheet(`<h2>${cur ? 'Modifica voce' : 'Nuova voce di destinazione'}</h2>
    <label>Nome<input name="name" value="${esc(v.name)}" placeholder="es. Fondo emergenza" autocomplete="off"></label>
    <p class="hint">Come si calcola la quota</p>
    <div class="chips">${MODES.map(([k, n]) => `<label class="chip"><input type="radio" name="mode" value="${k}"${k === v.mode ? ' checked' : ''}><span>${n}</span></label>`).join('')}</div>
    <label id="vlabel"><span id="vtxt">Importo (€)</span><input name="value" inputmode="decimal" value="${val}"></label>
    ${g?.state === 'reached' ? `<div class="reached"><p><b>Obiettivo di ${formatEuro(cur.goal)} raggiunto a ${monthShort(g.month)}.</b> L'accumulo continua con la quota attuale: versato finora ${formatEuro(g.done)}.</p>
      <div class="btns"><button type="button" class="btn" id="newgoal">Nuovo obiettivo</button><button type="button" class="btn" id="nogoal">Togli obiettivo</button></div></div>` : ''}
    <label>Obiettivo da raggiungere (facoltativo, €)<input name="goal" inputmode="decimal" value="${euroIn(v.goal)}" placeholder="es. 3.000"></label>
    <label>Valida dal mese<input name="eff" type="month" value="${cur ? effDefault(cur) : s.month}"${cur ? ` min="${startMonth(cur)}"` : ''}></label>
    ${cur ? `<label class="sw"><input name="active" type="checkbox"${v.active ? ' checked' : ''}> Attiva (togli la spunta per sospenderla)</label>` : ''}
    <p class="hint">I mesi precedenti a quello scelto non cambiano.</p>
    <p class="err" role="alert"></p>
    <div class="btns"><button class="btn pri" id="save">Salva</button>${cur ? '<button class="btn dan" id="del">Elimina dal mese</button>' : '<button class="btn" id="more">Salva e aggiungi</button>'}</div>`);
  const q = x => sh.querySelector(x), mode = () => q('[name=mode]:checked')?.value;
  const sync = () => { const m = mode(); q('#vlabel').style.display = m === 'rest' ? 'none' : ''; q('#vtxt').textContent = m === 'percent' ? 'Percentuale del residuo (%)' : 'Importo (€)'; };
  sh.querySelectorAll('[name=mode]').forEach(r => { r.onchange = sync; });
  sync();
  const goalEl = q('[name=goal]');
  q('#newgoal')?.addEventListener('click', () => { goalEl.value = ''; goalEl.placeholder = 'Nuovo traguardo, es. 5.000'; goalEl.focus(); });
  q('#nogoal')?.addEventListener('click', () => { goalEl.value = ''; q('.err').textContent = 'Obiettivo tolto: tocca Salva per confermare.'; });
  const save = async again => {
    const m = mode(), raw = q('[name=value]').value, goalRaw = q('[name=goal]').value.trim();
    const rec = { id: crypto.randomUUID(), taskId: cur?.taskId || crypto.randomUUID(), order: cur?.order ?? Date.now(),
      name: q('[name=name]').value.trim(), mode: m, value: m === 'amount' ? parseEuro(raw) : m === 'percent' ? parsePercent(raw) : 0,
      goal: goalRaw ? parseEuro(goalRaw) : null,
      active: cur ? q('[name=active]').checked : true, validFrom: first(q('[name=eff]').value), validTo: null };
    const er = validateBucket(rec, cur, currentVersions(getState().buckets).filter(b => b.taskId !== rec.taskId));
    if (er.length) { q('.err').textContent = er[0]; return; }
    await repo.applyBuckets(editVersion(cur, rec, rec.validFrom)); closeSheet(); await done();
    if (again) bucketForm(getState, undefined, done, m);
  };
  q('#save').onclick = () => save(false);
  q('#more')?.addEventListener('click', () => save(true));
  q('#del')?.addEventListener('click', async () => {
    const eff = first(q('[name=eff]').value);
    if (!validEff(eff, cur)) { q('.err').textContent = 'Scegli un mese valido.'; return; }
    if (!confirm(`Eliminare "${v.name}" da ${monthName(eff.slice(0, 7))} in poi? I mesi precedenti restano invariati.`)) return;
    await repo.applyBuckets(endVersion(cur, eff)); closeSheet(); await done();
  });
}

// Entrata extra. Una tantum: si modifica sul posto. Ogni anno / ogni mese: importo e destinazione hanno decorrenza.
export function extraForm(getState, taskId, done, kind0) {
  const s = getState(), cur = taskId ? currentOf(s.extras, taskId) : undefined;
  if (taskId && !cur) return;
  const v = cur || { name: '', amount: 0, kind: kind0 || 'once', firstMonth: s.month, endMonth: null, bucketId: null };
  const recurring = cur && cur.kind !== 'once';
  const buckets = currentVersions(s.buckets).filter(b => b.active).sort((a, b) => a.order - b.order);
  const orphan = v.bucketId && !buckets.some(b => b.taskId === v.bucketId);
  const sh = openSheet(`<h2>${cur ? 'Modifica entrata extra' : 'Nuova entrata extra'}</h2>
    <label>Nome<input name="name" value="${esc(v.name)}" placeholder="es. Tredicesima, bonus, rimborso" autocomplete="off"></label>
    <label>Importo (€)<input name="amount" inputmode="decimal" value="${euroIn(v.amount)}"></label>
    ${cur ? `<p class="hint">Ricorrenza: ${esc(kindLabel(v))}${recurring ? `, dal ${monthShort(v.firstMonth)}` : ''}</p>`
      : `<p class="hint">Ricorrenza</p><div class="chips">${EXTRA_KINDS.map(([k, n]) => `<label class="chip"><input type="radio" name="kind" value="${k}"${k === v.kind ? ' checked' : ''}><span>${n}</span></label>`).join('')}</div>`}
    ${recurring ? '' : `<label><span id="fmtxt">Mese</span><input name="first" type="month" value="${v.firstMonth}"></label>`}
    <label id="endw">Fine (facoltativa)<input name="end" type="month" value="${v.endMonth || ''}"></label>
    <label>Destinazione<select name="bucket"><option value="">Nel residuo da ripartire</option>
      ${buckets.map(b => `<option value="${b.taskId}"${b.taskId === v.bucketId ? ' selected' : ''}>Tutta a: ${esc(b.name)}</option>`).join('')}
      ${orphan ? `<option value="${v.bucketId}" selected>Voce non più attiva (va nel residuo)</option>` : ''}</select></label>
    ${recurring ? `<label>Valido dal mese<input name="eff" type="month" value="${effDefault(cur)}" min="${startMonth(cur)}"></label>
      <p class="hint">I mesi precedenti a quello scelto restano con i valori di prima.</p>` : ''}
    <p class="err" role="alert"></p>
    <div class="btns"><button class="btn pri" id="save">Salva</button>${cur ? `<button class="btn dan" id="del">${recurring ? 'Elimina dal mese' : 'Elimina'}</button>` : '<button class="btn" id="more">Salva e aggiungi</button>'}</div>`);
  const q = x => sh.querySelector(x), kind = () => cur ? cur.kind : q('[name=kind]:checked')?.value;
  const sync = () => {
    const k = kind();
    q('#endw').style.display = k === 'once' ? 'none' : '';
    if (q('#fmtxt')) q('#fmtxt').textContent = k === 'once' ? 'Mese' : 'Primo mese';
  };
  sh.querySelectorAll('[name=kind]').forEach(r => { r.onchange = sync; });
  sync();
  const save = async again => {
    const k = kind(), firstMonth = recurring ? cur.firstMonth : q('[name=first]').value;
    const rec = { id: crypto.randomUUID(), taskId: cur?.taskId || crypto.randomUUID(), order: cur?.order ?? Date.now(),
      name: q('[name=name]').value.trim(), amount: parseEuro(q('[name=amount]').value), kind: k, firstMonth,
      endMonth: k === 'once' ? null : (q('[name=end]').value || null), bucketId: q('[name=bucket]').value || null,
      validFrom: recurring ? first(q('[name=eff]').value) : first(firstMonth), validTo: null };
    const er = validateExtra(rec, cur);
    if (er.length) { q('.err').textContent = er[0]; return; }
    // Una tantum: una sola versione, sostituita sul posto. Ricorrenti: nuova versione dalla decorrenza.
    await repo.applyExtras(cur && !recurring ? { put: [{ ...rec, id: cur.id }] } : editVersion(cur, rec, rec.validFrom));
    closeSheet(); await done();
    if (again) extraForm(getState, undefined, done, k);
  };
  q('#save').onclick = () => save(false);
  q('#more')?.addEventListener('click', () => save(true));
  q('#del')?.addEventListener('click', async () => {
    if (!recurring) {
      if (!confirm(`Eliminare "${v.name}"?`)) return;
      await repo.applyExtras({ del: [cur.id] }); closeSheet(); await done(); return;
    }
    const eff = first(q('[name=eff]').value);
    if (!validEff(eff, cur)) { q('.err').textContent = 'Scegli un mese valido.'; return; }
    if (!confirm(`Eliminare "${v.name}" da ${monthName(eff.slice(0, 7))} in poi? I mesi precedenti restano invariati.`)) return;
    await repo.applyExtras(endVersion(cur, eff)); closeSheet(); await done();
  });
}

// ---- Versamenti reali ----
// Spunta rapida: segna versata la quota prevista del mese (o la annulla).
export async function toggleDeposit(getState, taskId, done) {
  const s = getState(), d = (s.deposits || []).find(x => x.taskId === taskId && x.month === s.month);
  if (d) await repo.removeDeposit(taskId, s.month);
  else {
    const r = computeMonth(s, s.month).rows.find(x => x.taskId === taskId);
    if (!r || r.amount <= 0) return;
    await repo.saveDeposit(taskId, s.month, r.amount);
  }
  await done();
}
// Importo diverso dal previsto (versamento parziale o maggiore).
export function depositForm(getState, taskId, done) {
  const s = getState(), r = computeMonth(s, s.month).rows.find(x => x.taskId === taskId);
  if (!r) return;
  const d = (s.deposits || []).find(x => x.taskId === taskId && x.month === s.month);
  const sh = openSheet(`<h2>Versamento: ${esc(r.name)}</h2>
    <p class="hint">${monthName(s.month)}. Quota prevista ${formatEuro(r.amount)}.</p>
    <label>Importo versato davvero (€)<input name="amount" inputmode="decimal" value="${euroIn(d ? d.amount : r.amount)}"></label>
    <p class="err" role="alert"></p>
    <div class="btns"><button class="btn pri" id="save">Salva versamento</button>${d ? '<button class="btn dan" id="undo">Annulla versamento</button>' : ''}</div>`);
  const q = x => sh.querySelector(x);
  q('#save').onclick = async () => {
    const amount = parseEuro(q('[name=amount]').value);
    if (!Number.isInteger(amount) || amount <= 0) { q('.err').textContent = 'Inserisci un importo maggiore di zero.'; return; }
    await repo.saveDeposit(taskId, s.month, amount); closeSheet(); await done();
  };
  q('#undo')?.addEventListener('click', async () => { await repo.removeDeposit(taskId, s.month); closeSheet(); await done(); });
}
