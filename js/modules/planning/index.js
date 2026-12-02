import { stores, exportData, importData } from './repo.js';
import { mount } from './view.js';
export default { id: 'planning', title: 'Planning', tabLabel: 'Planning', icon: '📅', aliases: ['routine'], stores, exportData, importData, mount };
