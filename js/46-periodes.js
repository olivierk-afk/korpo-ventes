// Un seul sélecteur de période dans toute l'application : un bouton, et la liste s'ouvre quand on le touche.
// Les menus déroulants restent la source de la valeur (chaque page les lit) : on les cache derrière ce bouton.
const PERIODE_ORDRE = ['this_week', 'this_month', 'last_month', 'this_quarter', 'this_year', 'all', 'future', 'specific_month', 'custom_range'];
const PERIODE_NOMS = { this_week: 'Semaine', this_month: 'Ce mois', last_month: 'Mois dernier', this_quarter: 'Trimestre', this_year: 'Année', all: 'Tout', future: 'Futures', specific_month: 'Mois précis', custom_range: 'Dates précises' };

// Met la liste de choix dans un panneau ouvert par un bouton (fermé par un choix, Échap ou un toucher à côté)
function menuPeriode(liste, apres) {
  const ancre = document.createElement('div');
  ancre.className = 'kx-periode';
  const bouton = document.createElement('button');
  bouton.type = 'button';
  bouton.className = 'kx-periode-btn';
  bouton.setAttribute('aria-haspopup', 'true');
  apres.after(ancre);
  ancre.append(bouton, liste);
  liste.className = 'kx-periode-menu';
  liste.setAttribute('popover', 'auto');
  bouton.popoverTargetElement = liste;

  const libeller = () => {
    const actif = liste.querySelector('button.is-active');
    const texte = actif ? actif.textContent.trim() : 'Période';
    if (bouton.textContent !== texte) bouton.textContent = texte;
  };
  liste.addEventListener('beforetoggle', (e) => {
    if (e.newState !== 'open') return;
    const r = bouton.getBoundingClientRect();
    liste.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - 216))}px`;
    liste.style.top = `${r.bottom + 6}px`;
    liste.style.maxHeight = `${Math.max(160, window.innerHeight - r.bottom - 16)}px`;
  });
  liste.addEventListener('click', (e) => { if (e.target.closest('button')) liste.hidePopover?.(); });
  window.addEventListener('scroll', () => { if (liste.matches(':popover-open')) liste.hidePopover(); }, { passive: true });
  new MutationObserver(libeller).observe(liste, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  libeller();
}

function habillerPeriode(sel) {
  const liste = document.createElement('div');
  sel.classList.add('kx-periode-source');

  const marquer = () => liste.querySelectorAll('button').forEach(b => {
    const actif = b.dataset.valeur === sel.value;
    b.classList.toggle('is-active', actif);
    b.setAttribute('aria-pressed', String(actif));
  });
  const construire = () => {
    liste.innerHTML = Array.from(sel.options)
      .filter(o => !o.hidden && !o.disabled)
      .sort((a, b) => PERIODE_ORDRE.indexOf(a.value) - PERIODE_ORDRE.indexOf(b.value))
      .map(o => `<button type="button" data-valeur="${esc(o.value)}">${esc(PERIODE_NOMS[o.value] || o.textContent)}</button>`).join('');
    marquer();
  };
  liste.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-valeur]');
    if (!b) return;
    sel.value = b.dataset.valeur;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });
  // La page change parfois la valeur elle-même (recherche, vente saisie) : le bouton doit suivre
  const natif = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  Object.defineProperty(sel, 'value', { configurable: true, get: () => natif.get.call(sel), set: (v) => { natif.set.call(sel, v); marquer(); } });
  sel.addEventListener('change', marquer);
  new MutationObserver(construire).observe(sel, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'disabled'] });
  construire();
  menuPeriode(liste, sel);
}

['ov-filter-period', 'filter-rep-period', 'admin-filter-period', 'dash-filter-period', 'admin-ent-period-filter', 'admin-rep-period-filter', 'fin-filter-period']
  .forEach(id => { const sel = document.getElementById(id); if (sel) habillerPeriode(sel); });
bindPeriodSelectorGroup('ov-filter', () => korpoSafe('renderOverviewDashboard', () => renderOverviewDashboard()));

// KPI et Classement avaient déjà des boutons : même panneau, même ordre, mêmes noms
[['kpi-quick-pills', 'kpiMode'], ['rank-quick-pills', 'rankMode']].forEach(([id, cle]) => {
  const liste = document.getElementById(id);
  if (!liste) return;
  Array.from(liste.querySelectorAll('button'))
    .sort((a, b) => PERIODE_ORDRE.indexOf(a.dataset[cle]) - PERIODE_ORDRE.indexOf(b.dataset[cle]))
    .forEach(b => {
      b.textContent = PERIODE_NOMS[b.dataset[cle]] || b.textContent;
      b.className = `${b.className.match(/(kpi|rank)-pill-btn/)?.[0] || ''}${b.dataset[cle] === 'this_month' ? ' is-active' : ''}`;
      liste.appendChild(b);
    });
  const repere = document.createComment('periode');
  liste.before(repere);
  menuPeriode(liste, repere);
});
