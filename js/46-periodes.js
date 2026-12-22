// Un seul sélecteur de période dans toute l'application, comme sur l'accueil.
// Les menus déroulants restent la source de la valeur (chaque page les lit) : on les cache derrière des boutons.
const PERIODE_ORDRE = ['this_week', 'this_month', 'last_month', 'this_quarter', 'this_year', 'all', 'future', 'specific_month', 'custom_range'];
const PERIODE_NOMS = { this_week: 'Semaine', this_month: 'Ce mois', last_month: 'Mois dernier', this_quarter: 'Trimestre', this_year: 'Année', all: 'Tout', future: 'Futures', specific_month: 'Mois précis', custom_range: 'Dates précises' };

function habillerPeriode(sel) {
  const boite = document.createElement('div');
  boite.className = 'ov-sub-switcher kx-periode';
  boite.setAttribute('role', 'group');
  boite.setAttribute('aria-label', 'Période');
  sel.after(boite);
  sel.classList.add('kx-periode-source');

  const marquer = () => boite.querySelectorAll('button').forEach(b => {
    const actif = b.dataset.valeur === sel.value;
    b.classList.toggle('is-active', actif);
    b.setAttribute('aria-pressed', String(actif));
  });
  const construire = () => {
    boite.innerHTML = Array.from(sel.options)
      .filter(o => !o.hidden && !o.disabled)
      .sort((a, b) => PERIODE_ORDRE.indexOf(a.value) - PERIODE_ORDRE.indexOf(b.value))
      .map(o => `<button type="button" data-valeur="${esc(o.value)}" class="cursor-pointer">${esc(PERIODE_NOMS[o.value] || o.textContent)}</button>`).join('');
    marquer();
  };
  boite.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-valeur]');
    if (!b) return;
    sel.value = b.dataset.valeur;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });
  // La page change parfois la valeur elle-même (recherche, vente saisie) : les boutons doivent suivre
  const natif = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  Object.defineProperty(sel, 'value', { configurable: true, get: () => natif.get.call(sel), set: (v) => { natif.set.call(sel, v); marquer(); } });
  sel.addEventListener('change', marquer);
  new MutationObserver(construire).observe(sel, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'disabled'] });
  construire();
}

['filter-rep-period', 'admin-filter-period', 'dash-filter-period', 'admin-ent-period-filter', 'admin-rep-period-filter', 'fin-filter-period']
  .forEach(id => { const sel = document.getElementById(id); if (sel) habillerPeriode(sel); });

// KPI et Classement avaient déjà des boutons : même habillage, même ordre, mêmes noms
[['kpi-quick-pills', 'kpiMode'], ['rank-quick-pills', 'rankMode']].forEach(([id, cle]) => {
  const boite = document.getElementById(id);
  if (!boite) return;
  Array.from(boite.querySelectorAll('button'))
    .sort((a, b) => PERIODE_ORDRE.indexOf(a.dataset[cle]) - PERIODE_ORDRE.indexOf(b.dataset[cle]))
    .forEach(b => {
      b.textContent = PERIODE_NOMS[b.dataset[cle]] || b.textContent;
      b.className = `${b.className.match(/(kpi|rank)-pill-btn/)?.[0] || ''} cursor-pointer${b.dataset[cle] === 'this_month' ? ' is-active' : ''}`;
      boite.appendChild(b);
    });
  boite.className = 'ov-sub-switcher kx-periode';
});
