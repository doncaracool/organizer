const ph = (id, title, tabLabel, icon, msg) => ({ id, title, tabLabel, icon,
  mount: r => { r.innerHTML = `<h1 class="ttl">${title}</h1><p class="empty">${msg}</p>`; } });
export default [
  ph('todo', 'Da fare / Da ricordare', 'Da fare', '📝', 'In arrivo più avanti.')
];
