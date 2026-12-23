// Fiches compactes : chacune est fermée et s'ouvre en fenêtre au clic.
// La fiche reste à sa place dans la page : ses boutons et ses champs fonctionnent sans changement.
(function () {
  const GRILLES = ['admin-reps-cards-grid', 'admin-entreprises-cards-grid', 'sd-setters'];
  const voile = document.createElement('div');
  voile.id = 'kx-voile';
  voile.hidden = true;
  const croix = document.createElement('button');
  croix.type = 'button';
  croix.className = 'kx-fermer';
  croix.textContent = '✕';
  croix.setAttribute('aria-label', 'Fermer la fiche');
  let ouverte = null; // id de la fiche ouverte : elle le reste quand la liste est redessinée

  function appliquer() {
    const fiche = ouverte && document.getElementById(ouverte);
    if (ouverte && !fiche) ouverte = null; // retirée de la liste
    document.querySelectorAll('.korpo-entity-card.kx-ouverte').forEach((c) => { if (c !== fiche) c.classList.remove('kx-ouverte'); });
    if (fiche) {
      fiche.classList.add('kx-ouverte');
      if (croix.parentNode !== fiche) fiche.prepend(croix);
    }
    voile.hidden = !fiche;
    document.body.classList.toggle('kx-fiche-ouverte', Boolean(fiche));
  }
  const fermer = () => { ouverte = null; croix.remove(); appliquer(); };

  for (const id of GRILLES) {
    const grille = document.getElementById(id);
    if (!grille) continue;
    grille.classList.add('kx-fiches');
    // Le voile est à côté de la liste, pour rester sous la fiche quel que soit le bloc qui la contient
    grille.addEventListener('click', (e) => {
      if (e.target.closest('button, a, input, select, textarea, label, summary')) return;
      const fiche = e.target.closest('.korpo-entity-card');
      if (!fiche || fiche.classList.contains('kx-ouverte')) return;
      ouverte = fiche.id;
      grille.after(voile);
      appliquer();
      fiche.scrollTop = 0;
    });
    grille.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.korpo-entity-card')) { e.preventDefault(); e.target.click(); }
    });
    const clavier = () => grille.querySelectorAll('.korpo-entity-card').forEach((c) => { c.tabIndex = 0; });
    new MutationObserver(() => { clavier(); if (ouverte) appliquer(); }).observe(grille, { childList: true });
    clavier();
  }
  croix.addEventListener('click', (e) => { e.stopPropagation(); fermer(); });
  voile.addEventListener('click', fermer);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ouverte) fermer(); });
  window.addEventListener('hashchange', fermer);
  window.fermerFiche = fermer;
})();
