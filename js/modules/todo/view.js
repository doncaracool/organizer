import * as repo from './repo.js';
import { dateKey, addDays } from '../../core/dates.js';
import { sections, validate, dueLabel, FILTERS, KINDS, REPEATS, EVERY_MAX, kindOf, isNote, repeatLabel, filterItems, counts, setDone, dueOn } from './logic.js';
import { openSheet, closeSheet, sheetAction, delegate, esc } from '../../core/ui.js';

const changed = () => window.dispatchEvent(new Event('badges'));

export async function mount(root) {
  let items = [], filter = 'all'; // filtro rapido: 'all' | 'todo' | 'note'
  const today = () => dateKey(new Date());
  const load = async () => { items = await repo.list(); render(); };

  function render() {
    const t = today(), shown = filterItems(items, filter), s = sections(shown, t), c = counts(items);
    const row = i => {
      const late = !i.done && i.due && i.due < t;
      const sub = [i.done ? '' : dueLabel(i.due, t), i.done ? '' : repeatLabel(i), i.note].filter(Boolean).join(' · ');
      // Scade oggi: risalto e pill "Scade oggi" (la data "Oggi" nel sottotitolo diventerebbe un doppione).
      const urgent = !i.done && dueOn(i, t), sub2 = urgent ? [repeatLabel(i), i.note].filter(Boolean).join(' · ') : sub;
      return `<li class="row fulltext${i.done ? ' done' : ''}${late ? ' late' : ''}${urgent ? ' urgent' : ''}" data-id="${i.id}">
        <button class="chk${i.done ? ' on' : ''}" data-chk="${i.id}" aria-label="${i.done ? 'Segna da fare' : 'Segna fatto'}: ${esc(i.title)}">${i.done ? '✓' : ''}</button>
        <div class="grow"><b>${esc(i.title)}</b>${sub2 ? `<small class="wrap">${esc(sub2)}</small>` : ''}</div>${urgent ? '<span class="pill urg">Scade oggi</span>' : ''}</li>`;
    };
    // Note in sola lettura: niente spunta e testo SEMPRE intero (titolo e testo vanno a capo, a capo dell'utente
    // conservati: vedi .ronote in app.css); un tocco apre la modifica.
    const card = i => `<li class="row ronote" data-id="${i.id}" role="button"><div class="grow"><b>${esc(i.title)}</b>${i.note ? `<p>${esc(i.note)}</p>` : ''}</div><span class="chev" aria-hidden="true">›</span></li>`;
    const sec = (title, list) => list.length ? `<h3>${title}</h3><ul class="list">${list.map(row).join('')}</ul>` : '';
    const seg = `<div class="seg">${FILTERS.map(([k, n]) => `<button data-filter="${k}" aria-pressed="${k === filter}">${n} <span class="cnt">${c[k]}</span></button>`).join('')}</div>`;
    const summary = [s.overdue.length ? `${s.overdue.length} scadute` : '', s.today.length ? `${s.today.length} per oggi` : ''].filter(Boolean).join(', ') || 'Niente di urgente.';
    const notesHtml = s.readOnly.length ? `${filter === 'all' ? '<h3>Da leggere</h3>' : ''}<ul class="list">${s.readOnly.map(card).join('')}</ul>` : '';
    const todosHtml = filter === 'note' ? '' : `<p class="sub">${summary}</p>${sec('Scadute', s.overdue)}
        <h3>Oggi</h3>${s.today.length ? `<ul class="list">${s.today.map(row).join('')}</ul>` : '<p class="empty slim">Niente in programma per oggi.</p>'}
        ${sec('Prossime', s.upcoming)}${sec('Senza data', s.nodate)}
        ${s.done.length ? `<details><summary>Completate (${s.done.length})</summary><ul class="list">${s.done.slice(0, 30).map(row).join('')}</ul><button class="lnk" id="clear">Svuota completate</button></details>` : ''}`;
    const empty = { all: 'Nessuna voce. Tocca + per annotare una cosa da fare o una nota da tenere sott\'occhio.',
      todo: 'Nessuna voce spuntabile. Tocca + per aggiungerne una.', note: 'Nessuna nota in sola lettura. Tocca + e scegli "Solo lettura".' }[filter];
    root.innerHTML = `<h1 class="ttl">Note</h1>${items.length ? seg : ''}
      ${shown.length ? (filter === 'note' ? notesHtml : notesHtml + todosHtml) : `<p class="empty">${empty}</p>`}
      <button id="add" class="fab" aria-label="Nuova voce">+</button>`;
  }

  // Un pulsante dentro una riga vince sulla riga (closest trova prima il pulsante).
  delegate(root, '[data-filter],[data-chk],#clear,[data-id],#add', async el => {
    if (el.dataset.filter) { filter = el.dataset.filter; return render(); }
    if (el.dataset.chk) {
      const it = items.find(i => i.id === el.dataset.chk);
      if (!it || isNote(it)) throw new Error('voce non trovata: ricarica la pagina');
      await repo.save(setDone(it, !it.done, today())); // stessa spunta del Planning
      await load(); return changed();
    }
    if (el.id === 'clear') {
      const ids = items.filter(i => !isNote(i) && i.done).map(i => i.id);
      if (confirm(`Eliminare le ${ids.length} voci completate?`)) { await repo.removeMany(ids); await load(); changed(); }
      return;
    }
    if (el.id === 'add') return form(undefined, '', filter === 'note' ? 'note' : 'todo');
    const cur = items.find(i => i.id === el.dataset.id);
    if (!cur) throw new Error('voce non trovata: ricarica la pagina');
    form(cur);
  }, load);

  function form(cur, due0 = '', kind0 = 'todo') {
    const t = today(), tm = addDays(t, 1);
    const v = cur ? { ...cur, kind: kindOf(cur), repeat: cur.repeat || 'due' } : { title: '', note: '', due: due0, kind: kind0, repeat: 'due', every: null };
    const which = !v.due ? 'none' : v.due === t ? 'today' : v.due === tm ? 'tomorrow' : '';
    const sh = openSheet(`<h2>${cur ? 'Modifica' : 'Nuova voce'}</h2>
      <div class="chips">${KINDS.map(([k, n]) => `<label class="chip"><input type="radio" name="kind" value="${k}"${k === v.kind ? ' checked' : ''}><span>${n}</span></label>`).join('')}</div>
      <label><span class="lt">Cosa devi fare o ricordare</span><input name="title" value="${esc(v.title)}" autocomplete="off" maxlength="120"></label>
      <div class="only-todo">
        <p class="hint">Scadenza</p>
        <div class="chips">${[['none', 'Nessuna'], ['today', 'Oggi'], ['tomorrow', 'Domani']].map(([k, n]) => `<label class="chip"><input type="radio" name="when" value="${k}"${k === which ? ' checked' : ''}><span>${n}</span></label>`).join('')}</div>
        <label>Data precisa<input name="due" type="date" value="${esc(v.due || '')}"></label>
        <div class="only-due">
          <label>Nel Planning<select name="repeat">${REPEATS.map(([k, n]) => `<option value="${k}"${k === v.repeat ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
          <label class="only-custom">Ogni quanti giorni<input name="every" type="number" inputmode="numeric" min="1" max="${EVERY_MAX}" step="1" value="${v.every ?? ''}" placeholder="es. 3"></label>
          <p class="hint">Compare nel Planning fino alla scadenza inclusa, contando all'indietro dalla scadenza. Spuntarla lì la completa anche qui.</p>
        </div>
      </div>
      <label><span class="lt">Nota (facoltativa)</span><textarea name="note" rows="3" maxlength="2000">${esc(v.note || '')}</textarea></label>
      <p class="err" role="alert"></p>
      <div class="btns"><button class="btn pri" id="save">Salva</button>${cur ? '<button class="btn dan" id="del">Elimina</button>' : '<button class="btn" id="more">Salva e aggiungi</button>'}</div>`);
    const q = s => sh.querySelector(s), dueEl = q('[name=due]');
    // Campi visibili secondo tipo, scadenza e frequenza; etichette adatte al tipo.
    const sync = () => {
      const note = q('[name=kind]:checked').value === 'note';
      q('.only-todo').hidden = note; q('.only-due').hidden = !dueEl.value; q('.only-custom').hidden = q('[name=repeat]').value !== 'custom';
      q('.lt').textContent = note ? 'Titolo' : 'Cosa devi fare o ricordare';
      sh.querySelectorAll('.lt')[1].textContent = note ? 'Testo della nota' : 'Nota (facoltativa)';
    };
    sh.querySelectorAll('[name=when]').forEach(r => r.addEventListener('change', () => { dueEl.value = { none: '', today: t, tomorrow: tm }[r.value]; sync(); }));
    dueEl.addEventListener('change', () => { sh.querySelectorAll('[name=when]').forEach(r => { r.checked = false; }); sync(); });
    sh.querySelectorAll('[name=kind],[name=repeat]').forEach(r => r.addEventListener('change', sync));
    sync();
    const save = async again => {
      const kind = q('[name=kind]:checked').value, note = kind === 'note';
      const due = note ? '' : dueEl.value, repeat = due ? q('[name=repeat]').value : 'due';
      const ev = q('[name=every]').value.trim(), every = repeat === 'custom' ? (/^\d+$/.test(ev) ? Number(ev) : NaN) : null;
      const rec = { ...(cur || {}), id: cur?.id || crypto.randomUUID(), kind, title: q('[name=title]').value.trim(), note: q('[name=note]').value.trim(),
        due, repeat, every, createdOn: cur?.createdOn || t, order: cur?.order ?? Date.now(),
        // una nota in sola lettura non è mai "fatta"
        ...(note ? { done: false, doneAt: null, doneOn: null } : { done: cur?.done || false, doneAt: cur?.doneAt || null, doneOn: cur?.doneOn || null }) };
      const er = validate(rec);
      if (er.length) { q('.err').textContent = er[0]; return; }
      await repo.save(rec); closeSheet(); await load(); changed();
      if (again) form(undefined, rec.due, rec.kind);
    };
    q('#save').onclick = sheetAction(sh, () => save(false));
    q('#more')?.addEventListener('click', sheetAction(sh, () => save(true)));
    q('#del')?.addEventListener('click', sheetAction(sh, async () => {
      if (!confirm(`Eliminare "${v.title}"?`)) return;
      await repo.remove(cur.id); closeSheet(); await load(); changed();
    }));
  }
  await load();
}
