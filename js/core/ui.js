export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---- Schede (bottom sheet) ----
// Una sola scheda alla volta. Si chiude toccando lo sfondo, con Esc o da codice.
// Alla chiusura emette l'evento 'sheetclosed' (usato per applicare un aggiornamento in sospeso).
let scrim = null;
const onKey = e => { if (e.key === 'Escape') closeSheet(); };
export function openSheet(html) {
  closeSheet();
  scrim = document.createElement('div');
  scrim.className = 'scrim';
  scrim.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${html}</div>`;
  scrim.addEventListener('click', e => { if (e.target === scrim && !scrim.dataset.busy) closeSheet(); });
  document.addEventListener('keydown', onKey);
  document.body.append(scrim);
  return scrim.firstElementChild;
}
export function closeSheet() {
  if (!scrim) return;
  scrim.remove();
  scrim = null;
  document.removeEventListener('keydown', onKey);
  window.dispatchEvent(new Event('sheetclosed'));
}
export const isSheetOpen = () => !!scrim;

// Azione di una scheda (Salva, Elimina, ...): blocca i doppi tocchi mentre lavora e,
// se qualcosa va storto, mostra l'errore nella scheda invece di lasciarla bloccata.
export function sheetAction(sheet, fn) {
  return async () => {
    const box = sheet.parentElement;
    if (box?.dataset.busy) return;
    if (box) box.dataset.busy = '1';
    const buttons = [...sheet.querySelectorAll('button')];
    buttons.forEach(b => { b.disabled = true; });
    try { await fn(); }
    catch (e) { const err = sheet.querySelector('.err'); if (err) err.textContent = errorText(e); else toast(errorText(e)); }
    finally { if (box) delete box.dataset.busy; buttons.forEach(b => { b.disabled = false; }); }
  };
}

// Delegazione dei tocchi di una vista: UN gestore sul contenitore (il contenuto si ridisegna, il gestore no).
// Un'azione alla volta: i tocchi ripetuti mentre la precedente lavora vengono ignorati; un errore diventa
// un avviso visibile e la vista viene ricaricata con `recover`, così l'app resta usabile.
export function delegate(root, selector, act, recover = async () => {}) {
  let busy = false;
  root.onclick = async e => {
    const el = e.target.closest(selector);
    if (!el || !root.contains(el) || busy) return;
    busy = true;
    try { await act(el, e); }
    catch (err) { toast(errorText(err)); try { await recover(err); } catch { /* resta l'avviso */ } }
    finally { busy = false; }
  };
}

export const errorText = e => `Operazione non riuscita${e?.message ? `: ${String(e.message).replace(/[.\s]+$/, '')}` : ''}. Riprova.`;

export function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg;
  document.body.append(t);
  setTimeout(() => t.remove(), 3200);
}
