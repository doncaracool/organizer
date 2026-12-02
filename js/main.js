import { initDb, getMeta, setMeta } from './core/db.js';
import { exportAll, shareOrDownload, importAll } from './core/backup.js';
import { openSheet, closeSheet, sheetAction, isSheetOpen, toast, errorText } from './core/ui.js';
import { startRouter } from './core/router.js';
import { APP_VERSION } from './core/version.js';
import fixedExpenses from './modules/fixed-expenses/index.js';
import routine from './modules/routine/index.js';
import supplements from './modules/supplements/index.js';
import planning from './modules/planning/index.js';
import todo from './modules/todo/index.js';
import diet from './modules/diet/index.js';

// Ordine = ordine delle schede. Un nuovo modulo = una cartella in modules/ + una riga qui.
// `routine` e `supplements` sono moduli solo dati (nessuna scheda): tengono gli archivi di attività e integratori,
// gestiti dalle schede Planning e Dieta. Schede visibili: Spese, Planning, Dieta, Da fare.
const modules = [fixedExpenses, planning, diet, todo, supplements, routine];
let show;
const $ = s => document.querySelector(s);
const fmt = d => new Date(d).toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' });

// Nessun errore deve passare in silenzio: se qualcosa fallisce l'utente lo vede e l'app resta usabile.
window.addEventListener('unhandledrejection', e => toast(errorText(e.reason)));
window.addEventListener('error', e => toast(errorText(e.error || e)));

async function banner() {
  const last = await getMeta('lastBackup');
  const days = Math.floor((Date.now() - new Date(last || await getMeta('installedAt'))) / 864e5);
  $('#banner').innerHTML = days >= 14
    ? `<span>${last ? `Ultimo backup ${days} giorni fa.` : 'Non hai ancora fatto un backup.'}</span><button id="bk">Esporta ora</button>` : '';
  $('#bk')?.addEventListener('click', backupSheet);
}

async function backupSheet() {
  const last = await getMeta('lastBackup');
  const sh = openSheet(`<h2>Backup dei dati</h2>
    <p class="hint">${last ? `Ultimo export: ${fmt(last)}.` : 'Non hai ancora esportato i dati.'} Salva il file in File o iCloud Drive: iOS può cancellare i dati dell'app se manca spazio.</p>
    <div class="btns"><button class="btn pri" id="exp">Esporta dati</button><label class="btn pri">Importa dati<input type="file" accept="application/json,.json" hidden></label></div>
    <p class="err" role="alert"></p>
    <p class="hint ver">Versione app ${APP_VERSION}. Data per l'app: ${new Date().toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>`);
  sh.querySelector('#exp').onclick = sheetAction(sh, async () => {
    const data = await exportAll(modules);
    if (await shareOrDownload(data)) { await setMeta('lastBackup', data.exportedAt); closeSheet(); toast('Backup esportato'); banner(); }
  });
  sh.querySelector('input').onchange = sheetAction(sh, async () => {
    const file = sh.querySelector('input').files[0];
    if (!file || !confirm('Importando, sostituisci tutti i dati attuali. Continuare?')) return;
    await importAll(await file.text(), modules);
    closeSheet(); toast('Dati importati'); show();
  });
}

// Aggiornamenti: il service worker nuovo prende il controllo e la pagina si ricarica una volta,
// così si usa subito l'insieme completo dei file nuovi. Se una scheda è aperta, si aspetta che si chiuda.
function setupUpdates() {
  if (!('serviceWorker' in navigator)) return;
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  const reload = () => { if (!reloading) { reloading = true; location.reload(); } };
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return; // primo avvio: nulla da ricaricare
    if (isSheetOpen()) window.addEventListener('sheetclosed', reload, { once: true }); else reload();
  });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
    // Controlla se c'è una versione nuova ogni volta che l'app torna in primo piano.
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch(() => {});
}

(async () => {
  try {
    await initDb([{ name: 'meta', keyPath: 'k' }, ...modules.flatMap(m => m.stores || [])], {
      onBlocked: () => toast('Aggiornamento del database in attesa: chiudi le altre finestre dell\'app.')
    });
    if (!await getMeta('installedAt')) await setMeta('installedAt', new Date().toISOString());
    $('#app').innerHTML = '<button id="gear" aria-label="Backup dei dati">⚙︎</button><div id="banner"></div><div id="view"></div>';
    $('#gear').onclick = backupSheet;
    show = startRouter(modules, $('#view'), $('#tabs'));
    banner();
  } catch (e) {
    $('#app').innerHTML = `<p class="empty">L'app non è riuscita ad aprire i dati (${e?.message || e}). Chiudila e riaprila.</p>`;
  }
  setupUpdates();
})();
