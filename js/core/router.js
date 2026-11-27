// Navigazione a schede su hash (#/id). Ogni schermata monta in un contenitore nuovo,
// così un modulo lento non può scrivere sopra quello successivo.
export function startRouter(modules, view, tabs) {
  const show = () => {
    const m = modules.find(x => '#/' + x.id === location.hash) || modules[0];
    tabs.innerHTML = modules.map(x => `<button data-tab="${x.id}" aria-current="${x === m}"><span aria-hidden="true">${x.icon}</span>${x.tabLabel}</button>`).join('');
    const box = document.createElement('div');
    view.replaceChildren(box);
    window.scrollTo(0, 0);
    m.mount(box);
  };
  tabs.onclick = e => { const b = e.target.closest('[data-tab]'); if (b) location.hash = '#/' + b.dataset.tab; };
  window.addEventListener('hashchange', show);
  show();
  return show;
}
