// Dieta nel Planning: solo presentazione (HTML) dei dati che arrivano da diet/api.js → dietDay.
// Nessun calcolo di kcal, settimane o priorità qui.
import { esc } from '../../core/ui.js';

const nf = n => n.toLocaleString('it-IT');
const short = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' }); };

// Etichetta minima per la striscia dei 7 giorni (tipologia abbreviata).
export const dietTag = info => info && info.status !== 'inactive' ? `<small class="dt t-${info.type === 'VACANZA' ? 'vac' : 'x'}">${esc(info.type === 'VACANZA' ? 'VAC' : info.type.slice(0, 5))}</small>` : '';

// Riga del giorno selezionato: tipologia, kcal (o stato senza obiettivo), settimana dietetica e stato.
// Tocco per cambiare la tipologia solo se il giorno si può ancora modificare (non fotografato).
export function dietLine(info) {
  if (!info) return '';
  if (info.status === 'inactive') return `<div class="dietline mute"><span class="grow"><small>Dieta: inizia il ${short(info.start)}</small></span></div>`;
  const kcal = info.kcal == null ? '<b class="nok">Nessun obiettivo</b>' : `<b>${nf(info.kcal)} kcal</b>`;
  const meta = [`settimana ${info.weekNumber}`, info.status === 'active' ? '' : info.statusLabel.toLowerCase(), info.frozen ? 'storico' : ''].filter(Boolean).join(', ');
  const attrs = info.editable ? ` data-dtype="${info.date}" role="button" aria-label="Cambia la tipologia del giorno"` : '';
  return `<div class="dietline st-${info.status}${info.frozen ? ' frozen' : ''}"${attrs}>
    <span class="dtag">${esc(info.typeLabel)}</span>
    <span class="grow">${kcal}<small>${esc(meta)}${info.source === 'activity' && info.tasks?.length ? `, da ${esc(info.tasks.join(', '))}` : info.source === 'explicit' ? ', scelta a mano' : ''}</small></span>
    ${info.editable ? '<span class="chev" aria-hidden="true">›</span>' : ''}</div>`;
}
