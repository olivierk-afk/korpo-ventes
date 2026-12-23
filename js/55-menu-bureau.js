// =========================================================================
// ORDINATEUR (1024 px et plus) : menu à gauche en verre dépoli, icônes seules,
// les noms au survol. Une pastille glisse jusqu'à la page ouverte.
// Les boutons sont créés par la navigation (js/10) ; ici : la pastille,
// les onglets doubles (Ventes / Commissions, Classement / KPI) et la photo.
// =========================================================================
(function () {
  const $ = (id) => document.getElementById(id);
  const PAIRES = [
    [['tab-mes-ventes', 'Ventes'], ['tab-mes-commissions', 'Commissions']],
    [['tab-classement', 'Classement'], ['tab-kpi', 'KPI']]
  ];
  const large = window.matchMedia('(min-width: 1024px)');
  let page = '';

  function pastille() {
    const liste = document.querySelector('#desktop-sidebar-nav .kx-liste');
    if (!liste) return;
    const actif = liste.querySelector(':scope > .kx-rb.on');
    const glisse = liste.querySelector('.kx-glisse');
    glisse.style.opacity = actif ? '1' : '0';
    if (actif) glisse.style.transform = `translateY(${actif.offsetTop}px)`;
  }

  function onglets() {
    const main = document.querySelector('#screen-app main');
    if (!main) return;
    let boite = $('kx-sous');
    if (!boite) {
      boite = document.createElement('div');
      boite.id = 'kx-sous';
      main.prepend(boite);
    }
    const paire = PAIRES.find((p) => p.some(([id]) => id === page));
    boite.classList.toggle('actif', !!paire);
    if (!paire) return;
    const cle = paire[0][0];
    if (boite.dataset.paire !== cle) {
      boite.dataset.paire = cle;
      boite.innerHTML = '<b></b>' + paire.map(([id, nom]) => `<button type="button" data-page="${id}">${nom}</button>`).join('');
      boite.querySelectorAll('button').forEach((x) => { x.onclick = () => window.switchTab(x.dataset.page); });
    }
    boite.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x.dataset.page === page));
    boite.querySelector('b').style.transform = `translateX(${paire[1][0] === page ? 100 : 0}%)`;
  }

  window.kxMenu = function (tabId) {
    page = tabId;
    document.querySelectorAll('#desktop-sidebar-nav .kx-rb[data-pages]').forEach((b) => b.classList.toggle('on', b.dataset.pages.split(' ').includes(tabId)));
    const admin = document.querySelector('#desktop-sidebar-nav .kx-admin');
    if (admin) admin.classList.toggle('on', tabId.startsWith('tab-admin-'));
    onglets();
    pastille();
  };

  // La photo (et son menu) descend au bas du menu sur grand écran
  const compte = $('btn-user-menu')?.parentElement;
  const origine = compte?.parentElement;
  function placerCompte() {
    if (!compte) return;
    const cible = large.matches ? $('kx-rail-bas') : origine;
    if (cible && compte.parentElement !== cible) cible.appendChild(compte);
  }
  large.addEventListener('change', () => { placerCompte(); pastille(); });
  placerCompte();
})();
