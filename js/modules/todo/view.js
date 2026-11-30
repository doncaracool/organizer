import * as repo from './repo.js';
import { dateKey, addDays } from '../../core/dates.js';
import { sections, validate, dueLabel } from './logic.js';
import { openSheet, closeSheet, esc } from '../../core/ui.js';

const changed = () => window.dispatchEvent(new Event('badges'));

export async function mount(root) {
  let items = [];
  const today = () => dateKey(new Date());
  const load = async () => { items = await repo.list(); render(); };

  function render() {
    const t = today(), s = sections(items, t);
    const row = i => {
      const late = !i.done && i.due && i.due < t, sub = [i.done ? '' : dueLabel(i.due, t), i.note].filter(Boolean).join(', ');
      return `<li class="row${i.done ? ' done' : ''}${late ? ' late' : ''}" data-id="${i.id}">
        <button class="chk${i.done ? ' on' : ''}" data-chk="${i.id}" aria-label="${i.done ? 'Segna da fare' : 'Segna fatto'}: ${esc(i.title)}">${i.done ? '✓' : ''}</button>
        <div class="grow"><b>${esc(i.title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div></li>`;
    };
    const sec = (title, list) => list.length ? `<h3>${title}</h3><ul class="list">${list.map(row).join('')}</ul>` : '';
    const summary = [s.overdue.length ? `${s.overdue.length} scadute` : '', s.today.length ? `${s.today.length} per oggi` : ''].filter(Boolean).join(', ') || 'Niente di urgente.';
    root.innerHTML = `<h1 class="ttl">Da fare / Da ricordare</h1>
      ${items.length ? `<p class="sub">${summary}</p>${sec('Scadute', s.overdue)}
        <h3>Oggi</h3>${s.today.length ? `<ul class="list">${s.today.map(row).join('')}</ul>` : '<p class="empty slim">Niente in programma per oggi.</p>'}
        ${sec('Prossime', s.upcoming)}${sec('Senza data', s.nodate)}
        ${s.done.length ? `<details><summary>Completate (${s.done.length})</summary><ul class="list">${s.done.slice(0, 30).map(row).join('')}</ul><button class="lnk" id="clear">Svuota completate</button></details>` : ''}`
      : '<p class="empty">Nessuna voce. Tocca + per annotare la prima cosa da fare o da ricordare.</p>'}
      <button id="add" class="fab" aria-label="Nuova voce">+</button>`;
  }

  root.onclick = async e => {
    const c = e.target.closest('[data-chk]');
    if (c) {
      const it = items.find(i => i.id === c.dataset.chk);
      await repo.save({ ...it, done: !it.done, doneAt: it.done ? null : new Date().toISOString() });
      await load(); changed(); return;
    }
    if (e.target.closest('#clear')) {
      const ids = items.filter(i => i.done).map(i => i.id);
      if (confirm(`Eliminare le ${ids.length} voci completate?`)) { await repo.removeMany(ids); await load(); changed(); }
      return;
    }
    const r = e.target.closest('[data-id]');
    if (r) form(items.find(i => i.id === r.dataset.id));
    else if (e.target.closest('#add')) form();
  };

  function form(cur, due0) {
    const t = today(), tm = addDays(t, 1), v = cur || { title: '', note: '', due: due0 || '' };
    const which = !v.due ? 'none' : v.due === t ? 'today' : v.due === tm ? 'tomorrow' : '';
    const sh = openSheet(`<h2>${cur ? 'Modifica voce' : 'Nuova voce'}</h2>
      <label>Cosa devi fare o ricordare<input name="title" value="${esc(v.title)}" autocomplete="off"></label>
      <p class="hint">Scadenza</p>
      <div class="chips">${[['none', 'Nessuna'], ['today', 'Oggi'], ['tomorrow', 'Domani']].map(([k, n]) => `<label class="chip"><input type="radio" name="when" value="${k}"${k === which ? ' checked' : ''}><span>${n}</span></label>`).join('')}</div>
      <label>Data precisa<input name="due" type="date" value="${v.due}"></label>
      <label>Nota (facoltativa)<input name="note" value="${esc(v.note)}" autocomplete="off"></label>
      <p class="err" role="alert"></p>
      <div class="btns"><button class="btn pri" id="save">Salva</button>${cur ? '<button class="btn dan" id="del">Elimina</button>' : '<button class="btn" id="more">Salva e aggiungi</button>'}</div>`);
    const q = s => sh.querySelector(s), dueEl = q('[name=due]');
    sh.querySelectorAll('[name=when]').forEach(r => { r.onchange = () => { dueEl.value = { none: '', today: t, tomorrow: tm }[r.value]; }; });
    dueEl.onchange = () => sh.querySelectorAll('[name=when]').forEach(r => { r.checked = false; });
    const save = async again => {
      const rec = { id: cur?.id || crypto.randomUUID(), title: q('[name=title]').value.trim(), note: q('[name=note]').value.trim(),
        due: dueEl.value, done: cur?.done || false, doneAt: cur?.doneAt || null, order: cur?.order ?? Date.now() };
      const er = validate(rec);
      if (er.length) { q('.err').textContent = er[0]; return; }
      await repo.save(rec); closeSheet(); await load(); changed();
      if (again) form(undefined, rec.due);
    };
    q('#save').onclick = () => save(false);
    q('#more')?.addEventListener('click', () => save(true));
    q('#del')?.addEventListener('click', async () => {
      if (!confirm(`Eliminare "${v.title}"?`)) return;
      await repo.remove(cur.id); closeSheet(); await load(); changed();
    });
  }
  await load();
}
