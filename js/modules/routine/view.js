import * as repo from './repo.js';
import { WEEKDAYS, WEEKDAYS_FULL, dateKey, addDays, weekStart } from '../../core/dates.js';
import { currentVersions, planFor, editPlan, endPlan, validate, daysLabel, byTime } from './logic.js';
import { openSheet, closeSheet, sheetAction, delegate, esc } from '../../core/ui.js';
import { repairVersions } from '../../core/versions.js';

export async function mount(root) {
  let tab = 'week', versions = [];
  const today = () => dateKey(new Date());
  // Carica e, se serve, ripara versioni aperte duplicate lasciate da doppi tocchi nelle versioni precedenti.
  const load = async () => {
    versions = await repo.list();
    const fix = repairVersions(versions);
    if (fix.put.length || fix.del.length) { await repo.apply(fix); versions = await repo.list(); }
    render();
  };
  const sub = v => v.plan === 'week' ? daysLabel(v.days) + (v.time ? `, ${v.time}` : '') : (v.time || 'senza orario');
  const row = v => `<li class="row" data-edit="${v.id}"><div class="grow"><b>${esc(v.title)}</b><small>${sub(v)}</small></div></li>`;

  function render() {
    let body;
    if (tab === 'preview') {
      const ws = weekStart(today());
      body = [0, 1, 2, 3, 4, 5, 6].map(i => {
        const k = addDays(ws, i), items = planFor(versions, 'week', k, i);
        return `<h3>${WEEKDAYS_FULL[i]} ${+k.slice(8)}${k === today() ? ' (oggi)' : ''}</h3>` + (items.length
          ? `<ul class="list">${items.map(v => `<li class="row"><div class="grow"><b>${esc(v.title)}</b></div><span class="amt">${v.time || ''}</span></li>`).join('')}</ul>`
          : '<p class="empty slim">Nessuna attività</p>');
      }).join('');
    } else {
      const cur = currentVersions(versions).filter(v => v.plan === tab).sort(byTime);
      const on = cur.filter(v => v.active), off = cur.filter(v => !v.active);
      body = (on.length ? `<ul class="list">${on.map(row).join('')}</ul>`
        : `<p class="empty">${tab === 'week' ? 'Nessuna attività fissa. Tocca + per aggiungere la prima.' : 'Il piano vacanza è vuoto. Tocca + per aggiungere la prima attività.'}</p>`)
        + (off.length ? `<details><summary>Sospese (${off.length})</summary><ul class="list">${off.map(row).join('')}</ul></details>` : '');
    }
    root.innerHTML = `<h1 class="ttl">Attività fisse</h1>
      <div class="seg">${[['week', 'Settimana'], ['vacation', 'Vacanza'], ['preview', 'Anteprima']].map(([k, n]) => `<button data-seg="${k}" aria-pressed="${k === tab}">${n}</button>`).join('')}</div>
      ${body}${tab === 'preview' ? '' : '<button id="add" class="fab" aria-label="Nuova attività">+</button>'}`;
  }

  delegate(root, '[data-seg],[data-edit],#add', t => {
    if (t.dataset.seg) { tab = t.dataset.seg; return render(); }
    if (t.id === 'add') return form();
    const cur = currentVersions(versions).find(v => v.id === t.dataset.edit);
    if (!cur) throw new Error('attività non trovata: ricarica la pagina');
    form(cur);
  }, load);

  function form(cur) {
    const plan = cur ? cur.plan : tab, v = cur || { title: '', time: '', days: [], active: true };
    const sh = openSheet(`<h2>${cur ? 'Modifica attività' : 'Nuova attività'}${plan === 'vacation' ? ' per la vacanza' : ''}</h2>
      <label>Titolo<input name="title" value="${esc(v.title)}" autocomplete="off"></label>
      <label>Orario (facoltativo)<input name="time" type="time" value="${v.time}"></label>
      ${plan === 'week' ? `<p class="hint">Giorni della settimana <button type="button" class="lnk" id="all">Tutti i giorni</button></p>
        <div class="chips">${WEEKDAYS.map((d, i) => `<label class="chip"><input type="checkbox" name="day" value="${i}"${v.days.includes(i) ? ' checked' : ''}><span>${d}</span></label>`).join('')}</div>` : ''}
      ${cur ? `<label class="sw"><input name="active" type="checkbox"${v.active ? ' checked' : ''}> Attiva (togli la spunta per sospenderla)</label>
        <p class="hint">Le modifiche valgono da oggi: i giorni passati non cambiano.</p>` : ''}
      <p class="err" role="alert"></p>
      <div class="btns"><button class="btn pri" id="save">Salva attività</button>${cur ? '<button class="btn dan" id="del">Elimina</button>' : ''}</div>`);
    const q = s => sh.querySelector(s);
    q('#save').onclick = sheetAction(sh, async () => {
      const rec = { id: crypto.randomUUID(), taskId: cur?.taskId || crypto.randomUUID(), order: cur?.order ?? Date.now(), plan,
        title: q('[name=title]').value.trim(), time: q('[name=time]').value,
        days: plan === 'week' ? [...sh.querySelectorAll('[name=day]:checked')].map(c => +c.value) : [],
        active: cur ? q('[name=active]').checked : true, validFrom: today(), validTo: null };
      const er = validate(rec);
      if (er.length) { q('.err').textContent = er[0]; return; }
      await repo.apply(editPlan(cur, rec, today())); closeSheet(); await load();
    });
    q('#all')?.addEventListener('click', () => sh.querySelectorAll('[name=day]').forEach(c => { c.checked = true; }));
    q('#del')?.addEventListener('click', sheetAction(sh, async () => {
      if (!confirm(`Eliminare "${v.title}"? Resta nello storico dei giorni passati.`)) return;
      await repo.apply(endPlan(cur, today())); closeSheet(); await load();
    }));
  }
  await load();
}
