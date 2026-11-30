// Navigazione a schede su hash (#/id). Ogni schermata monta in un contenitore nuovo,
// così un modulo lento non può scrivere sopra quello successivo.
// Un modulo può esporre badge(): numero mostrato sulla scheda; si aggiorna con l'evento 'badges'.
import { dateKey } from './dates.js';
export function startRouter(modules, view, tabs) {
  let day = dateKey(new Date());
  const refreshBadges = async () => {
    for (const m of modules) {
      if (!m.badge) continue;
      try {
        const n = await m.badge(), el = tabs.querySelector(`[data-tab="${m.id}"] .bdg`);
        if (el) { el.textContent = n > 99 ? '99+' : n; el.hidden = !n; }
      } catch { /* il badge è accessorio */ }
    }
  };
  const show = () => {
    const m = modules.find(x => '#/' + x.id === location.hash) || modules[0];
    tabs.innerHTML = modules.map(x => `<button data-tab="${x.id}" aria-current="${x === m}"><span aria-hidden="true">${x.icon}</span>${x.tabLabel}<i class="bdg" hidden></i></button>`).join('');
    const box = document.createElement('div');
    view.replaceChildren(box);
    window.scrollTo(0, 0);
    m.mount(box);
    refreshBadges();
  };
  tabs.onclick = e => { const b = e.target.closest('[data-tab]'); if (b) location.hash = '#/' + b.dataset.tab; };
  window.addEventListener('hashchange', show);
  window.addEventListener('badges', refreshBadges);
  // Se l'app resta aperta oltre la mezzanotte, al ritorno ricarica la schermata con il giorno giusto.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    const d = dateKey(new Date());
    if (d !== day) { day = d; show(); } else refreshBadges();
  });
  show();
  return show;
}
