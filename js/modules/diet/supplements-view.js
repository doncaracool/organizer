// Integratori nella scheda Dieta: elenco, riepilogo di oggi e scheda di creazione/modifica.
// Solo presentazione e salvataggio: regole in supplements.js, archivio via repo.js. Le spunte quotidiane sono nel Planning.
import * as repo from './repo.js';
import { MEALS, UNITS, NAME_MAX, mealLabel, parseQty, fmtQty, doseText, normalize, daysText, isCustomDays, validate, bySlot, supplementsOn } from './supplements.js';
import { currentVersions, editVersion, endVersion } from '../../core/versions.js';
import { WEEKDAYS, WEEKDAYS_FULL } from '../../core/dates.js';
import { openSheet, closeSheet, sheetAction, esc } from '../../core/ui.js';

const sub = v => [doseText(v.qty, v.unit), daysText(v), v.note].filter(Boolean).join(' · ');
const row = (v, withMeal) => `<li class="row" data-supp="${esc(v.id)}" role="button"><div class="grow"><b>${esc(v.name)}</b>
  <small class="wrap">${esc([withMeal ? mealLabel(v.moment) : '', sub(v)].filter(Boolean).join(' · '))}</small></div><span class="chev" aria-hidden="true">›</span></li>`;

// Sezione "Integratori": attivi per pasto, sospesi a parte, pulsante per aggiungere.
export function supplementsHtml(list) {
  const cur = currentVersions(list).map(normalize).sort(bySlot), on = cur.filter(v => v.active), off = cur.filter(v => !v.active);
  const groups = MEALS.map(([k, label]) => ({ label, items: on.filter(v => v.moment === k) })).filter(g => g.items.length);
  return `${groups.length ? groups.map(g => `<h3>${g.label}</h3><ul class="list">${g.items.map(v => row(v)).join('')}</ul>`).join('')
      : '<p class="empty">Nessun integratore. Aggiungi il primo: nome, quantità, giorni e pasto.</p>'}
    ${off.length ? `<details><summary>Sospesi (${off.length})</summary><ul class="list">${off.map(v => row(v, true)).join('')}</ul></details>` : ''}
    <div class="btns"><button class="btn pri" data-addsupp="1">Aggiungi integratore</button></div>
    <p class="sub">Le spunte di ogni giorno si mettono nel Planning. Le modifiche valgono da oggi: i giorni passati restano come erano.</p>`;
}

// Riepilogo compatto per "Oggi" (sola lettura).
export function todaySupplementsHtml(list, date) {
  const groups = supplementsOn(list, date);
  if (!groups.length) return '';
  return `<section class="supday"><h3>Integratori di oggi</h3>${groups.map(g => `<p><b>${g.label}</b> <span>${g.items.map(i => esc(i.dose ? `${i.name} (${i.dose})` : i.name)).join(', ')}</span></p>`).join('')}
    <small>Spunta nel Planning.</small></section>`;
}

// Scheda integratore. `id` = versione corrente da modificare (undefined = nuovo); done = ricarica chi l'ha aperta.
export function supplementForm(list, id, today, done, preset) {
  const raw = id ? currentVersions(list).find(v => v.id === id) : null;
  if (id && !raw) throw new Error('integratore non trovato: ricarica la pagina');
  const v = raw ? normalize(raw) : { name: '', qty: 1, unit: 'capsule', moment: preset || MEALS[0][0], days: Array(7).fill(true), note: '', active: true };
  const custom = raw ? isCustomDays(raw) : false;
  const sh = openSheet(`<h2>${raw ? 'Modifica integratore' : 'Nuovo integratore'}</h2>
    <label>Nome<input name="name" value="${esc(v.name)}" maxlength="${NAME_MAX}" autocomplete="off" placeholder="es. Magnesio"></label>
    <div class="two"><label>Quantità<input name="qty" value="${esc(fmtQty(v.qty))}" inputmode="decimal" autocomplete="off" placeholder="es. 1 o 0,5"></label>
      <label>Unità<select name="unit">${v.unit ? '' : '<option value="">Scegli…</option>'}${UNITS.map(([k, , pl]) => `<option value="${k}"${k === v.unit ? ' selected' : ''}>${pl}</option>`).join('')}</select></label></div>
    <label>Pasto<select name="moment">${MEALS.map(([k, n]) => `<option value="${k}"${k === v.moment ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
    <p class="lbl">Giorni</p>
    <div class="chips">${WEEKDAYS.map((d, i) => `<label class="chip"><input type="checkbox" name="day" value="${i}" aria-label="${WEEKDAYS_FULL[i]}"${v.days[i] != null ? ' checked' : ''}><span>${d}</span></label>`).join('')}</div>
    <label class="sw"><input type="checkbox" name="custom"${custom ? ' checked' : ''}> Quantità diversa per giorno</label>
    <div class="perday"${custom ? '' : ' hidden'}>${WEEKDAYS_FULL.map((d, i) => `<label class="pd"><span>${d}</span>
      <input name="q${i}" inputmode="decimal" autocomplete="off" value="${typeof v.days[i] === 'number' ? esc(fmtQty(v.days[i])) : ''}" placeholder="base"></label>`).join('')}
      <p class="hint">Vuoto = quantità base. I giorni non selezionati sopra si saltano.</p></div>
    <label>Nota (facoltativa)<input name="note" value="${esc(v.note)}" maxlength="80" autocomplete="off" placeholder="es. dopo l'allenamento"></label>
    ${raw ? `<label class="sw"><input name="active" type="checkbox"${v.active ? ' checked' : ''}> Attivo (togli la spunta per sospenderlo)</label>
      <p class="hint">Le modifiche valgono da oggi: i giorni passati non cambiano.</p>` : ''}
    <p class="err" role="alert"></p>
    <div class="btns"><button class="btn pri" id="save">Salva</button>${raw ? '<button class="btn dan" id="del">Elimina</button>' : '<button class="btn" id="more">Salva e aggiungi</button>'}</div>`);
  const q = s => sh.querySelector(s);
  // Righe per giorno: visibili con "Quantità diversa", attive solo per i giorni selezionati.
  const sync = () => {
    q('.perday').hidden = !q('[name=custom]').checked;
    sh.querySelectorAll('[name=day]').forEach(c => { q(`[name=q${c.value}]`).disabled = !c.checked; q(`[name=q${c.value}]`).closest('.pd').classList.toggle('off', !c.checked); });
  };
  sh.querySelectorAll('[name=day],[name=custom]').forEach(c => c.addEventListener('change', sync));
  sync();

  // Raccoglie il record; gli errori di formato diventano messaggi chiari (nessun salvataggio a metà).
  const collect = () => {
    const qty = parseQty(q('[name=qty]').value), custom = q('[name=custom]').checked;
    const days = WEEKDAYS.map((_, i) => {
      if (!q(`[name=day][value="${i}"]`).checked) return null;
      if (!custom) return true;
      const t = q(`[name=q${i}]`).value, n = parseQty(t);
      if (Number.isNaN(n)) throw new Error(`quantità di ${WEEKDAYS_FULL[i].toLowerCase()} non valida (es. 1 oppure 0,5)`);
      return n == null || n === qty ? true : n;
    });
    return { id: crypto.randomUUID(), taskId: raw?.taskId || crypto.randomUUID(), order: raw?.order ?? Date.now(),
      name: q('[name=name]').value.trim(), qty: Number.isNaN(qty) ? null : qty, unit: q('[name=unit]').value || null,
      moment: q('[name=moment]').value, days, note: q('[name=note]').value.trim(),
      active: raw ? q('[name=active]').checked : true, validFrom: today(), validTo: null };
  };
  const save = async again => {
    // Errori di compilazione: messaggio nella scheda, che resta aperta (come nelle altre schede dell'app).
    let rec, er;
    try { rec = collect(); er = validate(rec); } catch (e) { er = [`${e.message[0].toUpperCase()}${e.message.slice(1)}.`]; }
    if (er.length) { q('.err').textContent = er[0]; return; }
    await repo.applySupplements(editVersion(raw, rec, today()));
    closeSheet(); await done();
    if (again) supplementForm(await repo.listSupplements(), undefined, today, done, rec.moment);
  };
  q('#save').onclick = sheetAction(sh, () => save(false));
  q('#more')?.addEventListener('click', sheetAction(sh, () => save(true)));
  q('#del')?.addEventListener('click', sheetAction(sh, async () => {
    if (!confirm(`Eliminare "${v.name}"? Nei giorni passati resta com'era.`)) return;
    await repo.applySupplements(endVersion(raw, today())); closeSheet(); await done();
  }));
}
