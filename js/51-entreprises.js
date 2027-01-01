// Page Entreprises partenaires allégée. Rien n'est retiré : les mêmes boutons et champs sont rangés
// (menu « ⋯ » pour l'entretien, onglets dans la fiche), donc leurs actions ne changent pas.
(function () {
  const section = document.getElementById('tab-admin-entreprises');
  const grille = document.getElementById('admin-entreprises-cards-grid');
  const bilan = document.getElementById('admin-ent-summary-cards');
  if (!section || !grille || !bilan) return;

  const creer = (balise, classe, texte) => {
    const e = document.createElement(balise);
    if (classe) e.className = classe;
    if (texte) e.textContent = texte;
    return e;
  };

  // ---------- En-tête : deux actions visibles, l'entretien sous « ⋯ » ----------
  const entente = document.getElementById('btn-nouvelle-entente');
  const nouvelle = section.querySelector(':scope > details');
  const barreWave = document.getElementById('btn-wave-direct-sync')?.closest('.korpo-subpanel');
  if (entente && nouvelle && barreWave) {
    const ajouter = creer('button', 'ent-ajouter', '+ Entreprise');
    ajouter.type = 'button';
    ajouter.id = 'btn-ent-ajouter';
    ajouter.onclick = () => {
      nouvelle.open = !nouvelle.open;
      if (nouvelle.open) document.getElementById('new-entreprise-nom')?.focus();
    };
    const plus = creer('details', 'ent-plus');
    const titre = creer('summary', '', '⋯');
    titre.setAttribute('aria-label', 'Autres actions');
    const liste = creer('div');
    liste.append(...barreWave.querySelectorAll('button, label'), document.getElementById('btn-recalc-all-rates'));
    plus.append(titre, liste);
    entente.before(ajouter);
    entente.parentElement.append(plus);
    barreWave.remove();
    // Le menu se referme après un choix ou un clic ailleurs
    document.addEventListener('click', (e) => { if (plus.open && (!plus.contains(e.target) || e.target.closest('.ent-plus > div button'))) plus.open = false; });
  }

  // ---------- Fiches : résumé quand elles sont fermées, onglets quand elles sont ouvertes ----------
  const ONGLETS = [['apercu', 'Aperçu'], ['facturation', 'Facturation'], ['taux', 'Taux'], ['documents', 'Documents'], ['fiche', 'Fiche']];
  const choisi = new Map(); // onglet ouvert par fiche : il survit au redessin de la liste

  function montrer(carte, nom) {
    choisi.set(carte.id, nom);
    carte.querySelectorAll('[data-onglet]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.onglet === nom)));
    carte.querySelectorAll('[data-volet]').forEach((v) => { v.hidden = v.dataset.volet !== nom; });
    // Lus seulement quand on ouvre l’onglet
    const docs = carte.querySelector('[data-volet="documents"]');
    if (nom === 'documents' && docs && !docs.childElementCount) window.documentsEntreprise?.(docs, state.entreprises.find((e) => carte.id === `partner-card-${e.id}`));
  }

  function ranger(carte) {
    if (carte.querySelector('.ent-onglets')) return;
    const [corps, pied] = carte.querySelectorAll(':scope > div'); // une fiche ouverte a aussi son bouton ✕ en premier
    if (!corps || !pied) return;
    const [entete, chiffres, objectif, equipe, wave, taux, coordonnees] = corps.children;
    if (!coordonnees) return;
    const [gauche, droite] = entete.children;
    const depot = gauche.querySelector('[onclick^="toggleEntrepriseDepot"]');
    const supprimer = droite.querySelector('[onclick^="deleteEntreprise"]');
    const solde = pied.querySelector('span');
    const enregistrer = pied.querySelector('button');

    // Résumé de la fiche fermée : volume de la période et ce qui reste à encaisser
    const resume = creer('span', 'ent-resume');
    const du = solde && /encaisser/.test(solde.textContent) ? solde.textContent.replace('⏳', '').trim() : '';
    resume.append(creer('b', '', chiffres.querySelector('strong')?.textContent || ''), creer('small', du ? 'du' : '', du || 'signé sur la période'));
    gauche.append(resume);

    const barre = creer('div', 'ent-onglets');
    barre.setAttribute('role', 'tablist');
    const volets = {};
    for (const [nom, libelle] of ONGLETS) {
      const bouton = creer('button', '', libelle);
      bouton.type = 'button';
      bouton.dataset.onglet = nom;
      bouton.setAttribute('role', 'tab');
      bouton.onclick = () => montrer(carte, nom);
      barre.append(bouton);
      volets[nom] = creer('div', 'ent-volet');
      volets[nom].dataset.volet = nom;
    }
    coordonnees.open = true;
    const actions = creer('div', 'ent-actions');
    if (depot) actions.append(depot);
    if (enregistrer) actions.append(enregistrer);
    volets.apercu.append(chiffres, objectif, equipe);
    volets.facturation.append(...[wave, solde].filter(Boolean));
    volets.taux.append(taux);
    volets.fiche.append(coordonnees, actions);
    if (supprimer) {
      supprimer.textContent = 'Supprimer l’entreprise';
      supprimer.className = 'ent-supprimer';
      volets.fiche.append(supprimer);
    }
    corps.append(barre, ...Object.values(volets));
    pied.remove();
    montrer(carte, choisi.get(carte.id) || 'apercu');
  }

  const passer = () => {
    grille.querySelectorAll(':scope > .korpo-entity-card').forEach(ranger);
    const h = section.querySelector('h2');
    const nombre = grille.querySelectorAll(':scope > .korpo-entity-card').length;
    if (h) h.dataset.nombre = nombre || '';
  };
  new MutationObserver(passer).observe(grille, { childList: true });
  passer();
})();
