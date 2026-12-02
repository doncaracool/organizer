import * as repo from './repo.js';
import { dateKey } from '../../core/dates.js';
import { currentVersions, editVersion, endVersion } from '../../core/versions.js';
import { MOMENTS, validate, groupByMoment, bySlot } from './logic.js';
import { openSheet, closeSheet, sheetAction, delegate, esc } from '../../core/ui.js';
import { repairVersions } from '../../core/versions.js';

export async function mount(root) {
  let versions = [];
  const today = () => dateKey(new Date());
  const label = m => MOMENTS.find(x => x[0] === m)?.[1] ?? m;
  // Carica e, se serve, ripara versioni aperte duplicate lasciate da doppi tocchi nelle versioni precedenti.
  const load = async () => {
    versions = await repo.list();
    const fix = repairVersions(versions);
    if (fix.put.length || fix.del.length) { await repo.apply(fix); versions = await repo.list(); }
    render();
  };
  const row = (v, withMoment) => {
    const sub = [withMoment ? label(v.moment) : '', v.dose].filter(Boolean).join(', ');
    return `<li class="row" data-edit="${v.id}"><div class="grow"><b>${esc(v.name)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div></li>`;
  };

  function render() {
    const cur = currentVersions(versions).sort(bySlot), on = cur.filter(v => v.active), off = cur.filter(v => !v.active);
    const groups = groupByMoment(on);
    root.innerHTML = `<h1 class="ttl">Integratori</h1>
      ${groups.length ? groups.map(g => `<h3>${g.label}</h3><ul class="list">${g.items.map(v => row(v)).join('')}</ul>`).join('')
        : '<p class="empty">Nessun integratore. Tocca + per aggiungere il primo.</p>'}
      ${off.length ? `<details><summary>Sospesi (${off.length})</summary><ul class="list">${off.map(v => row(v, true)).join('')}</ul></details>` : ''}
      <button id="add" class="fab" aria-label="Nuovo integratore">+</button>`;
  }

  delegate(root, '[data-edit],#add', t => {
    if (t.id === 'add') return form();
    const cur = currentVersions(versions).find(v => v.id === t.dataset.edit);
    if (!cur) throw new Error('integratore non trovato: ricarica la pagina');
    form(cur);
  }, load);

  function form(cur, preset) {
    const v = cur || { name: '', dose: '', moment: preset || MOMENTS[0][0], active: true };
    const sh = openSheet(`<h2>${cur ? 'Modifica integratore' : 'Nuovo integratore'}</h2>
      <label>Nome<input name="name" value="${esc(v.name)}" autocomplete="off"></label>
      <label>Dose o nota (facoltativa)<input name="dose" value="${esc(v.dose)}" placeholder="es. 1 capsula" autocomplete="off"></label>
      <label>Momento della giornata<select name="moment">${MOMENTS.map(([k, n]) => `<option value="${k}"${k === v.moment ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      ${cur ? `<label class="sw"><input name="active" type="checkbox"${v.active ? ' checked' : ''}> Attivo (togli la spunta per sospenderlo)</label>
        <p class="hint">Le modifiche valgono da oggi: i giorni passati non cambiano.</p>` : ''}
      <p class="err" role="alert"></p>
      <div class="btns"><button class="btn pri" id="save">Salva</button>${cur ? '<button class="btn dan" id="del">Elimina</button>' : '<button class="btn" id="more">Salva e aggiungi</button>'}</div>`);
    const q = s => sh.querySelector(s);
    const save = async again => {
      const rec = { id: crypto.randomUUID(), taskId: cur?.taskId || crypto.randomUUID(), order: cur?.order ?? Date.now(),
        name: q('[name=name]').value.trim(), dose: q('[name=dose]').value.trim(), moment: q('[name=moment]').value,
        active: cur ? q('[name=active]').checked : true, validFrom: today(), validTo: null };
      const er = validate(rec);
      if (er.length) { q('.err').textContent = er[0]; return; }
      await repo.apply(editVersion(cur, rec, today())); closeSheet(); await load();
      if (again) form(undefined, rec.moment);
    };
    q('#save').onclick = sheetAction(sh, () => save(false));
    q('#more')?.addEventListener('click', sheetAction(sh, () => save(true)));
    q('#del')?.addEventListener('click', sheetAction(sh, async () => {
      if (!confirm(`Eliminare "${v.name}"? Resta nello storico dei giorni passati.`)) return;
      await repo.apply(endVersion(cur, today())); closeSheet(); await load();
    }));
  }
  await load();
}
