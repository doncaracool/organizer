const ph = (id, title, tabLabel, icon, msg) => ({ id, title, tabLabel, icon,
  mount: r => { r.innerHTML = `<h1 class="ttl">${title}</h1><p class="empty">${msg}</p>`; } });
export default [
  ph('planning', 'Planning settimanale', 'Planning', '📅', 'In arrivo: la settimana da lunedì a domenica, con le spunte.'),
  ph('supplements', 'Integratori', 'Integratori', '💊', 'In arrivo nella prossima milestone.'),
  ph('todo', 'Da fare / Da ricordare', 'Da fare', '📝', 'In arrivo più avanti.')
];
