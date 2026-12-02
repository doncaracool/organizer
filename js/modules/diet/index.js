import { stores, exportData, importData, listProtocols, currentProtocol } from './repo.js';
import { reminders } from './logic.js';
import { dateKey } from '../../core/dates.js';
import { mount } from './view.js';
// Badge sulla scheda: avvisi della dieta non ancora chiusi (promemoria in-app, nessuna notifica push).
const badge = async () => reminders(currentProtocol(await listProtocols()), dateKey(new Date())).length;
export default { id: 'diet', title: 'Dieta', tabLabel: 'Dieta', icon: '🥗', stores, exportData, importData, mount, badge };
