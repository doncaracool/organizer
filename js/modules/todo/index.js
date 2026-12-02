// Modulo "Note" (prima "Da fare"): l'id resta 'todo' così archivio `todo.items` e chiave `todo` del backup non cambiano.
// aliases: anche #/notes apre questa scheda (e #/todo continua a funzionare).
import { stores, exportData, importData, list } from './repo.js';
import { dueCount } from './logic.js';
import { dateKey } from '../../core/dates.js';
import { mount } from './view.js';
const badge = async () => dueCount(await list(), dateKey(new Date()));
export default { id: 'todo', title: 'Note', tabLabel: 'Note', icon: '📝', aliases: ['notes'], stores, exportData, importData, mount, badge };
