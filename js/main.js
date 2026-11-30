import { initDb, getMeta, setMeta } from './core/db.js';
import { exportAll, shareOrDownload, importAll } from './core/backup.js';
import { openSheet, closeSheet, toast } from './core/ui.js';
import { startRouter } from './core/router.js';
import fixedExpenses from './modules/fixed-expenses/index.js';
import routine from './modules/routine/index.js';
import supplements from './modules/supplements/index.js';
import planning from './modules/planning/index.js';
import placeholders from './modules/placeholders.js';

// Ordine = ordine delle schede. Un nuovo modulo = una cartella in modules/ + una riga qui.
const modules = [fixedExpenses, planning, routine, supplements, placeholders[0]];
let show;
const $ = s => document.querySelector(s);
const fmt = d => new Date(d).toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' });
const mountActive = () => show();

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
    <div class="btns"><button class="btn pri" id="exp">Esporta dati</button><label class="btn pri">Importa dati<input type="file" accept="application/json,.json" hidden></label></div>`);
  sh.querySelector('#exp').onclick = async () => {
    const data = await exportAll(modules);
    if (await shareOrDownload(data)) { await setMeta('lastBackup', data.exportedAt); closeSheet(); toast('Backup esportato'); banner(); }
  };
  sh.querySelector('input').onchange = async e => {
    const file = e.target.files[0];
    if (!file || !confirm('Importando, sostituisci tutti i dati attuali. Continuare?')) return;
    try { await importAll(await file.text(), modules); closeSheet(); toast('Dati importati'); mountActive(); }
    catch (err) { toast(err.message); }
  };
}

(async () => {
  await initDb([{ name: 'meta', keyPath: 'k' }, ...modules.flatMap(m => m.stores || [])]);
  if (!await getMeta('installedAt')) await setMeta('installedAt', new Date().toISOString());
  $('#app').innerHTML = '<button id="gear" aria-label="Backup dei dati">⚙︎</button><div id="banner"></div><div id="view"></div>';
  $('#gear').onclick = backupSheet;
  show = startRouter(modules, $('#view'), $('#tabs'));
  banner();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
})();
