import { stores, exportData, importData, list } from './repo.js';
import { dueCount } from './logic.js';
import { dateKey } from '../../core/dates.js';
import { mount } from './view.js';
const badge = async () => dueCount(await list(), dateKey(new Date()));
export default { id: 'todo', title: 'Da fare / Da ricordare', tabLabel: 'Da fare', icon: '📝', stores, exportData, importData, mount, badge };
