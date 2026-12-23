// =========================================================================
// TÉLÉPHONE, VUE VENDEUR : Accueil, Ventes, « + », Performance, Équipe
// Aucun calcul ici : on réutilise ceux de l'application. Les écrans complets
// (Commissions, KPI) s'ouvrent par les onglets du haut.
// =========================================================================
(function () {
  const $ = (id) => document.getElementById(id);
  const media = window.matchMedia('(max-width: 767px)');
  const actif = () => media.matches && !!currentProfile && currentProfile.role !== 'setter' && !isEffectiveAdminView();
  const mesVentes = () => (state.mesVentes || []).filter((v) => currentProfile.role !== 'admin' || String(v.representant_id) === String(currentProfile.id));
  const monNom = () => resolveKpiRepName(currentProfile.nom || '') || currentProfile.nom;
  const somme = (liste, cle) => liste.reduce((s, v) => s + Number(v[cle] || 0), 0);
  const client = (v) => v.client_nom || state.clients.find((c) => String(c.id) === String(v.client_id))?.nom || 'Client';
  const compagnie = (v) => v.entreprise_nom || state.entreprises.find((e) => String(e.id) === String(v.entreprise_id))?.nom || 'Autre';
  const COURT = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc'];
  let filtre = 'toutes';

  // ---------- Barre du bas ----------
  function barre() {
    const nav = $('mobile-bottom-nav');
    if (!nav || $('mb-nav')) return;
    const bouton = (attr, icone, nom, plus = '') => `<button type="button" ${attr} class="nav-btn relative flex flex-col items-center justify-center py-1.5 text-[11px] font-bold">
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icone}</svg><span>${nom}</span>${plus}</button>`;
    const grille = document.createElement('div');
    grille.id = 'mb-nav';
    grille.className = 'grid grid-cols-5 gap-1 max-w-lg mx-auto';
    grille.innerHTML = bouton('data-tab="tab-overview"', '<path d="M3 11.5 12 4l9 7.5M6 10v10h12V10"/>', 'Accueil')
      + bouton('data-tab="tab-mes-ventes"', '<path d="M12 3v18M16.5 7.5c-.8-1.3-2.4-2-4.5-2-2.6 0-4.3 1.2-4.3 3.1 0 4.400 9 2.200 9 6.600 0 2-1.900 3.300-4.700 3.300-2.300 0-4.100-.9-4.900-2.400"/>', 'Ventes')
      + '<button type="button" id="mb-plus-vente" aria-label="Déclarer une vente" class="kx-plus">+</button>'
      + bouton('data-tab="tab-classement"', '<path d="M5 20v-7M12 20V5M19 20v-10"/>', 'Performance')
      + bouton('data-chat', '<path d="M21 11.500c0 4.100-4 7.500-9 7.500-1.200 0-2.400-.2-3.400-.6L4 20l1.300-3.600C3.900 15 3 13.300 3 11.500 3 7.400 7 4 12 4s9 3.400 9 7.500Z"/>', 'Équipe', '<span class="chat-unread-badge kx-nav-badge hidden">0</span>')
      // Vue Admin : ce bouton prend la place du chat (qui reste en haut)
      + bouton('data-admin', '<path d="M12 3 5 6v5c0 5 3 8 7 10 4-2 7-5 7-10V6Z"/>', 'Admin');
    grille.onclick = (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      closeMobileNavPopup();
      if (b.hasAttribute('data-chat')) { openTeamChatModal(); return; }
      closeTeamChatModal();
      if (b.hasAttribute('data-admin')) { openMobileAdminDrawer(); return; }
      if (b.id === 'mb-plus-vente') { openNewSaleDrawer(); return; }
      switchTab(b.dataset.tab);
    };
    nav.appendChild(grille);
    const badge = document.querySelector('#mobile-bottom-nav-grid .chat-unread-badge');
    const miroir = grille.querySelector('.chat-unread-badge');
    if (badge) { miroir.textContent = badge.textContent; miroir.className = badge.className; }
  }

  // ---------- Menu ☰ : cinq lignes au même format (l'entête de l'application est replié) ----------
  const icone = (trace) => `<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${trace}</svg>`;
  const ICONES = {
    livre: '<path d="M2 9l10-5 10 5-10 5zM6 11v5c3 3 9 3 12 0v-5"/>',
    cloche: '<path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7M10 20a2 2 0 0 0 4 0"/>',
    lune: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.500Z"/>',
    aide: '<circle cx="12" cy="12" r="9"/><path d="M9.500 9.500a2.500 2.500 0 1 1 3.500 2.300c-.700.300-1 .900-1 1.700M12 17h.01"/>',
    compte: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.500-4 4.500-6 8-6s6.500 2 8 6"/>',
    vue: '<path d="M7 7h12l-3-3M17 17H5l3 3"/>',
    sortie: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>',
    trajet: '<path d="M12 21s7-6 7-11a7 7 0 1 0-14 0c0 5 7 11 7 11Z"/><circle cx="12" cy="10" r="2.500"/>',
    loupe: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.500-3.500"/>',
    telephone: '<path d="M5 4h4l2 5-2.500 1.500a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>'
  };
  // Les boutons d'origine font le travail : on les déclenche
  const original = {
    push: () => document.querySelector('#user-menu-dropdown [onclick*="toggleMentionPushNotifications"]'),
    guide: () => document.querySelector('#user-menu-dropdown [onclick*="KorpoGuide"]'),
    glossaire: () => document.querySelector('#user-menu-dropdown [onclick*="openGlossaryModal"]')
  };
  function remplirMenu() {
    const liens = $('mb-menu');
    if (!liens) return;
    const ligne = (action, image, nom) => `<button type="button" data-a="${action}">${image ? icone(ICONES[image]) : ''}<span>${nom}</span></button>`;
    const groupe = (image, nom, contenu) => `<details><summary>${icone(ICONES[image])}<span>${nom}</span></summary>${contenu}</details>`;
    const faceId = ['btn-passkey-add', 'btn-passkey-remove'].filter((id) => $(id) && !$(id).classList.contains('hidden'))
      .map((id) => ligne(id, '', esc($(id).textContent.trim()))).join('');
    const push = /inactif/i.test($('menu-push-badge')?.textContent || '') ? 'Activer les notifications' : 'Notifications du téléphone : actives';
    liens.innerHTML = ligne('btn-admin-notif', 'cloche', 'Notifications')
      + (currentProfile?.role === 'setter' ? '' : ligne('formation', 'livre', 'Formation'))
      + ligne('theme', 'lune', document.documentElement.classList.contains('dark') ? 'Mode clair' : 'Mode sombre')
      + groupe('aide', 'Aide', ligne('guide', '', 'Guide de démarrage') + ligne('glossaire', '', 'Glossaire'))
      + groupe('compte', 'Mon compte', ligne('push', '', push) + faceId + ligne('btn-open-pwd', '', 'Mot de passe') + ligne('kx-photo-input', '', 'Ma photo'))
      + (currentProfile?.role === 'admin' ? ligne('vue', 'vue', 'Passer en vue Admin') : '')
      + ligne('btn-logout', 'sortie', 'Déconnexion');
  }
  function menu() {
    $('korpo-topbar')?.parentElement.classList.add('mb-entete');
    const entete = $('menu-user-name')?.parentElement;
    if (entete && !$('mb-menu')) {
      const liens = document.createElement('div');
      liens.id = 'mb-menu';
      liens.onclick = (e) => {
        const a = e.target.closest('button')?.dataset.a;
        if (!a) return;
        e.stopPropagation();
        $('user-menu-dropdown')?.classList.add('hidden');
        if (a === 'kx-photo-input') return $(a)?.click(); // le choix d'image doit suivre le toucher sans délai
        setTimeout(() => {
          if (a === 'theme') toggleColorTheme();
          else if (a === 'vue') toggleAdminViewMode();
          else if (a === 'formation') switchTab('tab-formation');
          else (original[a] ? original[a]() : $(a))?.click();
        }, 0);
      };
      entete.after(liens);
    }
    const titre = document.querySelector('#tab-overview > .kx-title');
    if (titre && !$('mb-hamburger')) {
      const b = document.createElement('button');
      b.type = 'button';
      b.id = 'mb-hamburger';
      b.className = 'mb-rond';
      b.setAttribute('aria-label', 'Menu');
      b.textContent = '☰';
      b.onclick = ouvrirMenu;
      titre.appendChild(b);
    }
  }

  function ouvrirMenu(e) {
    e.stopPropagation();
    window.scrollTo(0, 0); // le menu s'ouvre en haut de la page
    remplirMenu();
    $('btn-user-menu')?.click();
  }

  // Les autres pages ont aussi leur bouton ☰
  function menuDePage(tab) {
    const section = $(tab === 'tab-mes-commissions' ? 'tab-mes-ventes' : tab); // Commissions vit dans la page Ventes
    if (!section || tab === 'tab-overview' || section.querySelector(':scope > .mb-menu-page')) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mb-rond mb-menu-page';
    // Le trajet s'ouvre depuis un raccourci : il se ferme, au lieu d'avoir le menu
    const fermer = tab === 'tab-route';
    b.setAttribute('aria-label', fermer ? 'Fermer le trajet' : 'Menu');
    b.textContent = fermer ? '✕' : '☰';
    if (fermer) b.classList.add('mb-fermer');
    else b.classList.toggle('mb-alerte', !!$('mb-hamburger')?.classList.contains('mb-alerte'));
    b.onclick = fermer ? () => switchTab('tab-overview') : ouvrirMenu;
    section.appendChild(b);
  }

  // Le choix de période de l'accueil se loge dans la carte foncée (et retourne en haut sur ordinateur)
  function placerPeriode(dansLaCarte) {
    const periode = document.querySelector('.kx-ov-periode');
    const cible = dansLaCarte ? $('mb-slot') : document.querySelector('#tab-overview > .kx-title');
    if (periode && cible && periode.parentElement !== cible) cible.insertBefore(periode, dansLaCarte ? null : $('mb-hamburger'));
  }

  // Conteneur d'un écran simple, avec ses boutons vers l'écran complet
  function ecran(id, section, avant) {
    let box = $(id);
    if (box) return box;
    const parent = $(section);
    if (!parent) return null;
    box = document.createElement('div');
    box.id = id;
    box.className = 'mb';
    if (avant) parent.insertBefore(box, parent.querySelector(avant));
    else parent.appendChild(box);
    return box;
  }
  // Deux onglets en haut, au même format partout : Ventes | Commissions, Classement | KPI
  const PAIRES = [[['tab-mes-ventes', 'Mes ventes'], ['tab-mes-commissions', 'Commissions']], [['tab-classement', 'Classement'], ['tab-kpi', 'KPI']]];
  const dernier = new Map(); // où était la pastille, pour qu'elle glisse depuis là
  function onglets(page) {
    const paire = PAIRES.find((p) => p.some(([id]) => id === page));
    const parent = paire && $(page === 'tab-mes-commissions' ? 'tab-mes-ventes' : page);
    if (!parent) return;
    let barre = parent.querySelector(':scope > .mb-onglets');
    if (!barre) {
      barre = document.createElement('div');
      barre.className = 'mb-onglets';
      barre.onclick = (e) => { const p = e.target.dataset.p; if (p && !e.target.classList.contains('on')) { switchTab(p); window.scrollTo(0, 0); } };
      parent.prepend(barre);
    }
    barre.innerHTML = paire.map(([p, n]) => `<button type="button" data-p="${p}" class="${p === page ? 'on' : ''}">${n}</button>`).join('');
    const rang = paire.findIndex(([p]) => p === page), avant = dernier.get(paire) ?? rang;
    dernier.set(paire, rang);
    barre.style.setProperty('--rang', avant);
    if (avant !== rang) { barre.offsetWidth; barre.style.setProperty('--rang', rang); } // la lecture force le point de départ
  }

  // ---------- Accueil ----------
  // Série : jours ouvrables de suite avec au moins un RDV noté (aujourd'hui vide ne la brise pas encore)
  function serieRdv() {
    const jours = new Set();
    Object.entries(dailyRdvLogsStore || {}).forEach(([cle, e]) => {
      const [jour, nom] = cle.split('__');
      if (e && (Number(e.booke) > 0 || Number(e.rdv) > 0) && resolveKpiRepName(e.rep || nom || '') === resolveKpiRepName(monNom())) jours.add(jour);
    });
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    let n = 0;
    for (let i = 0; i < 90; i++, d.setDate(d.getDate() - 1)) {
      if (jours.has(localYmd(d))) n++;
      else if (i > 0 && d.getDay() !== 0 && d.getDay() !== 6) break;
    }
    return n;
  }

  const rang = () => {
    const liste = computeRanking(overviewRankPeriod()).filter((r) => r.total > 0);
    return { liste, moi: liste.findIndex((r) => resolveKpiRepName(r.nom) === resolveKpiRepName(monNom())) };
  };

  function ligne(v, court = false) {
    const [mot, ton] = v.statut_paiement === 'paye' ? ['payée', 'vert'] : v.statut_depot === 'depot_recu' ? ['confirmée', 'vert'] : ['à confirmer', 'jaune'];
    return `<button type="button" class="mb-ligne" data-vente="${esc(v.id)}">
      <span>${esc(client(v))}<small>${esc(compagnie(v))}${court ? '' : ' · ' + formatDateCourte(v.date_vente)}</small></span>
      <span class="droite"><b>${fmtMoney0(v.valeur)}</b><small>${court ? mot : `comm. ${fmtMoney0(v.commission_rep)} <i class="${ton}">${mot}</i>`}</small></span></button>`;
  }
  const formatDateCourte = (d) => {
    const [, m, j] = String(d || '').slice(0, 10).split('-').map(Number);
    return j ? `${j} ${COURT[m - 1].toLowerCase()}.` : '';
  };

  function accueil() {
    const haut = ecran('mb-objectif', 'tab-overview', '.kx-grid');
    const bas = ecran('mb-recentes', 'tab-overview');
    if (!haut || !bas) return;
    const periode = ovPeriode();
    const ventes = mesVentes().filter((v) => matchesSalePeriod(v, periode, true));
    const vendu = somme(ventes, 'valeur');
    const objectif = ovSousMois() || periode.mode === 'all' ? 0
      : overviewPeriodMonths().reduce((s, ym) => s + (getSalesTargetForRep(monNom(), ym) || 150000), 0);
    const { liste, moi } = rang();
    const ecart = moi > 0 ? `${fmtMoney0(liste[moi - 1].total - liste[moi].total)} du ${moi === 1 ? '1er' : moi + 'e'}` : moi === 0 ? 'en tête' : 'pas encore classé';
    const serie = serieRdv();
    if (!$('mb-slot')) haut.innerHTML = '<div class="mb-hero"><div class="mb-tete"><small id="mb-comm-titre"></small><div id="mb-slot"></div></div><div id="mb-comm"></div><div id="mb-chiffres" class="mb-chiffres"></div></div><div id="mb-outils" class="mb-outils"></div><div id="mb-stats" class="mb-stats"></div>';
    $('mb-outils').innerHTML = [['tab-route', 'trajet', 'Trajet'], ['recherche', 'loupe', 'Rechercher un client'], ['rouge', 'telephone', 'Téléphone rouge']]
      .map(([a, image, nom]) => `<button type="button" data-outil="${a}">${icone(ICONES[image])}<span>${nom}</span></button>`).join('');
    placerPeriode(true);
    const cloche = document.querySelector('#btn-admin-notif span');
    document.querySelectorAll('#mb-hamburger, .mb-menu-page:not(.mb-fermer)').forEach((b) => b.classList.toggle('mb-alerte', !!cloche && !cloche.classList.contains('hidden')));
    // La commission en grand ; son objectif est mensuel, il ne paraît que pour un mois (comme dans Ventes)
    const gagne = somme(ventes, 'commission_rep');
    const cible = ['this_month', 'specific_month'].includes(periode.mode)
      ? Number(getCommissionTargetForRep(monNom(), periode.mode === 'specific_month' ? periode.monthVal : currentMonthStr)) || 0 : 0;
    $('mb-comm-titre').textContent = `Ma commission ${overviewPeriodText().sur}`;
    $('mb-comm').innerHTML = `
      <strong>${fmtMoney0(gagne)}</strong>
      ${cible ? `<div class="mb-jauge"><i style="width:${Math.max(0, Math.min(100, gagne / cible * 100))}%"></i></div>
      <p>${gagne >= cible ? '<b>Objectif de commission atteint, bravo !</b> 🎉' : `<b>${Math.round(gagne / cible * 100)} %</b> de l’objectif · encore ${fmtMoney0(cible - gagne)}`}</p>` : ''}`;
    // La série ne s'affiche que lorsqu'elle existe : « 0 jour » ne motive personne
    $('mb-chiffres').innerHTML = serie ? `<span>🔥 ${serie} jour${serie > 1 ? 's' : ''} de suite</span>` : '';

    // Closing : même règle que la tuile de l'accueil administrateur
    let rdvFaits = 0, conclues = 0;
    if (ovSousMois()) { rdvFaits = ovRdvDesJours(monNom()).fait; conclues = ventes.length; }
    else overviewPeriodMonths().forEach((ym) => {
      const r = kpiStore[ym]?.reps?.[monNom()];
      rdvFaits += Number(r?.['RDV Réalisé']?.cumul || 0);
      conclues += Number(r?.['Ventes OTS']?.cumul || 0) + Number(r?.['Ventes SUIVI']?.cumul || 0);
    });
    const du = somme(ventes.filter((v) => v.statut_paiement !== 'paye'), 'commission_rep');
    const tuile = (va, nom, valeur, detail) => `<button type="button" data-va="${va}"><small>${nom}</small><b>${valeur}</b><span>${detail}</span></button>`;
    $('mb-stats').innerHTML = tuile('tab-mes-ventes', 'Vendu', fmtMoney0(vendu), objectif ? `${Math.round(vendu / objectif * 100)} % de ${fmtMoney0(objectif)}` : `${ventes.length} vente${ventes.length > 1 ? 's' : ''}`)
      + tuile('tab-classement', 'Mon rang', moi < 0 ? '—' : `${moi === 0 ? '1er' : moi + 1 + 'e'} / ${liste.length}`, `${['🥇', '🥈', '🥉'][moi] || '🏅'} ${ecart}`)
      + tuile('tab-kpi', 'Closing', rdvFaits > 0 ? `${Math.round(conclues / rdvFaits * 100)} %` : '—', rdvFaits > 0 ? `${conclues} vente${conclues > 1 ? 's' : ''} / ${rdvFaits} RDV` : 'aucun RDV noté')
      + tuile('tab-mes-commissions', 'Pas encore payé', fmtMoney0(du), du > 0 ? 'voir le détail' : 'tout est réglé');

    const attente = ventes.filter((v) => v.statut_depot !== 'depot_recu');
    const jour = getTodayDailyRdvEntry(monNom());
    const rdvNotes = Number(jour.booke) + Number(jour.rdv) > 0;
    $('kx-todo').innerHTML = (attente.length ? `<div class="mb-faire"><span>${attente.length} dépôt${attente.length > 1 ? 's' : ''} en attente<small>À confirmer par la direction · ${attente.slice(0, 3).map((v) => esc(client(v))).join(', ')}${attente.length > 3 ? '…' : ''}</small></span><button type="button" data-va="depots">Voir</button></div>` : '')
      + `<div class="mb-faire"><span>Noter mes RDV<small>${rdvNotes ? `${jour.booke} bookés · ${jour.rdv} réalisés` : 'rien de saisi aujourd’hui'}</small></span><button type="button" data-va="rdv">Noter</button></div>`;

    const recentes = ventes.slice().sort((a, b) => String(b.date_vente).localeCompare(String(a.date_vente))).slice(0, 3);
    bas.innerHTML = `<div class="mb-carte"><h3>Dernières ventes</h3>${recentes.map((v) => ligne(v, true)).join('') || '<p class="mb-vide">Aucune vente sur cette période.</p>'}</div>`;
    $('ov-greeting-title').textContent = `Bonjour ${String(currentProfile.nom || '').trim().split(/\s+/)[0]}`;
    const date = today.toLocaleDateString('fr-CA', { weekday: 'long', day: 'numeric', month: 'long' });
    $('ov-greeting-title').dataset.date = date.charAt(0).toUpperCase() + date.slice(1);
  }

  // ---------- Ventes ----------
  function ventes() {
    const box = ecran('mb-ventes', 'tab-mes-ventes');
    if (!box) return;
    if (!$('tab-mes-ventes').classList.contains('mb-classique')) onglets('tab-mes-ventes');
    const periode = readPeriodFilterState('filter-rep');
    const toutes = mesVentes();
    const liste = toutes.filter((v) => matchesSalePeriod(v, periode, true))
      .sort((a, b) => String(b.date_vente).localeCompare(String(a.date_vente)));
    // Tout le bloc suit la période choisie ; l'objectif de commission est mensuel, il ne paraît que pour un mois
    const mois = periode.singleMonth || currentMonthStr;
    const nomMois = new Date(Number(mois.slice(0, 4)), Number(mois.slice(5, 7)) - 1, 1).toLocaleDateString('fr-CA', { month: 'long' });
    const deMois = `${/^[aeiouéàâ]/i.test(nomMois) ? 'd’' : 'de '}${nomMois}`;
    const titre = { this_month: deMois, specific_month: deMois, this_week: 'de la semaine', this_quarter: 'du trimestre', this_year: `de ${periode.currentYear}`,
      all: 'depuis le début', future: 'à venir', specific_date: `du ${formatDateCourte(periode.dateVal)}` }[periode.mode] || 'de la période';
    const vendu = somme(liste, 'valeur'), gagne = somme(liste, 'commission_rep');
    const objectif = ['this_month', 'specific_month'].includes(periode.mode) ? Number(getCommissionTargetForRep(monNom(), mois)) || 0 : 0;
    const parClient = {};
    liste.forEach((v) => {
      const c = parClient[client(v)] || (parClient[client(v)] = { vendu: 0, comm: 0 });
      c.vendu += Number(v.valeur || 0); c.comm += Number(v.commission_rep || 0);
    });
    const clients = Object.entries(parClient).sort((a, b) => b[1].vendu - a[1].vendu);
    const par = {};
    liste.forEach((v) => { par[compagnie(v)] = (par[compagnie(v)] || 0) + Number(v.valeur || 0); });
    const entreprises = Object.entries(par).sort((a, b) => b[1] - a[1]);
    const vues = liste.filter((v) => filtre === 'toutes' || (filtre === 'payees' ? v.statut_paiement === 'paye' : v.statut_depot !== 'depot_recu'));
    box.innerHTML = `
      <div class="mb-hero" id="mb-commission">
        <small>Mes ventes ${titre}</small>
        <strong>${fmtMoney0(vendu)}</strong>
        <p>${liste.length} vente${liste.length > 1 ? 's' : ''} · ma commission : <b>${fmtMoney0(gagne)}</b></p>
        ${objectif ? `<div class="mb-jauge"><i style="width:${Math.min(100, gagne / objectif * 100)}%"></i></div>
        <p><b>${Math.round(gagne / objectif * 100)} %</b> de votre objectif de commission de ${fmtMoney0(objectif)}${gagne < objectif ? ` · encore ${fmtMoney0(objectif - gagne)}` : ' 🎉'}</p>` : ''}
        ${clients.length ? `<ul class="mb-clients">${clients.map(([nom, c]) => `<li><span>${esc(nom)}<small>commission ${fmtMoney0(c.comm)}</small></span><b>${fmtMoney0(c.vendu)}</b></li>`).join('')}</ul>` : ''}
      </div>
      <div class="mb-carte"><h3>Mes ventes</h3><div class="kx-months" id="mb-courbe"></div></div>
      ${entreprises.length ? `<div class="mb-carte"><h3>Par entreprise</h3>${entreprises.map(([nom, total]) =>
        `<div class="mb-barre"><span>${esc(nom)}</span><em><i style="width:${entreprises[0][1] ? total / entreprises[0][1] * 100 : 0}%"></i></em><b>${fmtMoney0(total)}</b></div>`).join('')}</div>` : ''}
      <div class="mb-filtres">${[['toutes', 'Toutes'], ['attente', 'À confirmer'], ['payees', 'Payées']].map(([c, n]) =>
        `<button type="button" data-filtre="${c}" class="${filtre === c ? 'on' : ''}">${n}</button>`).join('')}</div>
      <div class="mb-carte">${vues.map((v) => ligne(v)).join('') || '<p class="mb-vide">Aucune vente ici pour cette période.</p>'}</div>
      `;
    const courbe = courbeVentes(periode, liste);
    const carte = $('mb-courbe').parentElement;
    carte.hidden = !courbe; // un seul jour : rien à tracer
    if (!courbe) return;
    carte.querySelector('h3').textContent = `Mes ventes, ${courbe.titre}`;
    drawMonthsCurve($('mb-courbe'), courbe.cases.map(({ label, ventes: dedans }) => {
      const parts = {};
      dedans.forEach((v) => { parts[compagnie(v)] = (parts[compagnie(v)] || 0) + Number(v.valeur || 0); });
      return { label, total: somme(dedans, 'valeur'), parts: Object.entries(parts).sort((a, b) => b[1] - a[1]) };
    }));
  }

  // La courbe suit la période choisie, avec les mêmes ventes que le reste de l'écran
  function courbeVentes(periode, liste) {
    const { mode, singleMonth, weekBounds, currentQuarter, currentYear, startVal, endVal } = periode;
    const jourDe = (v) => String(v.date_vente || '').slice(0, 10);
    const rangeMois = (debut, fin) => { // de « AAAA-MM » à « AAAA-MM », douze au plus
      const [a, m] = debut.split('-').map(Number), suite = [];
      for (let i = 0, ym = debut; ym <= fin; ym = localYmd(new Date(a, m + i, 1)).slice(0, 7), i++) suite.push(ym);
      return suite.slice(-12);
    };
    const parMois = (mois, titre) => ({ titre, cases: mois.map((ym) => ({ label: COURT[Number(ym.slice(5)) - 1], ventes: liste.filter((v) => getSaleStatsMonth(v) === ym) })) });
    if (mode === 'specific_date') return null;
    if (mode === 'this_week') {
      const [a, m, j] = weekBounds.start.split('-').map(Number);
      return { titre: 'cette semaine', cases: ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'].map((label, i) => {
        const jour = localYmd(new Date(a, m - 1, j + i));
        return { label, ventes: liste.filter((v) => jourDe(v) === jour) };
      }) };
    }
    if (singleMonth) { // tranches de sept jours ; une vente reportée d'un mois passé compte dans la première
      const [a, m] = singleMonth.split('-').map(Number), jours = new Date(a, m, 0).getDate();
      const tranche = (v) => jourDe(v).startsWith(singleMonth) ? Math.floor((Number(jourDe(v).slice(8)) - 1) / 7) : 0;
      return { titre: new Date(a, m - 1, 1).toLocaleDateString('fr-CA', { month: 'long', year: 'numeric' }),
        cases: Array.from({ length: Math.ceil(jours / 7) }, (_, i) => ({ label: `${i * 7 + 1}-${Math.min(jours, i * 7 + 7)}`, ventes: liste.filter((v) => tranche(v) === i) })) };
    }
    if (mode === 'this_quarter') {
      const debut = (Number(currentQuarter.slice(-1)) - 1) * 3 + 1;
      return parMois([0, 1, 2].map((i) => `${currentQuarter.slice(0, 4)}-${String(debut + i).padStart(2, '0')}`), 'ce trimestre');
    }
    if (mode === 'this_year') return parMois(rangeMois(`${currentYear}-01`, currentMonthStr), `en ${currentYear}`);
    const presents = liste.map(getSaleStatsMonth).filter(Boolean).sort();
    if (mode === 'custom_range') {
      const [de, a] = [startVal.slice(0, 7), endVal.slice(0, 7)].sort();
      return parMois(rangeMois(de, a), 'période choisie');
    }
    if (mode === 'future') return presents.length ? parMois(rangeMois(presents[0], presents.at(-1)), 'à venir') : null;
    const fin = presents.at(-1) > currentMonthStr ? presents.at(-1) : currentMonthStr;
    const [a, m] = fin.split('-').map(Number), depuis = localYmd(new Date(a, m - 6, 1)).slice(0, 7); // au moins six mois
    const mois = rangeMois(presents[0] && presents[0] < depuis ? presents[0] : depuis, fin);
    return parMois(mois, `${mois.length} derniers mois`);
  }

  // ---------- Performance ----------
  let jourChoisi = '';
  // Assez court pour tenir dans une case du calendrier
  const montantCourt = (n) => n < 1000 ? `${Math.round(n)} $` : `${(n / 1000).toFixed(1).replace('.', ',')} k`;
  function performance() {
    const box = ecran('mb-perf', 'tab-classement');
    if (!box) return;
    onglets('tab-classement');
    const periode = readPeriodFilterState('filter-rank');
    const liste = computeRanking(periode).filter((r) => r.total > 0);
    const moi = liste.findIndex((r) => resolveKpiRepName(r.nom) === resolveKpiRepName(monNom()));
    const marche = (i) => {
      const r = liste[i];
      if (!r) return '<div></div>';
      const initiales = String(r.nom).split(/\s+/).map((m) => m[0]).slice(0, 2).join('').toUpperCase();
      return `<div>${i === 0 ? '<span class="couronne">👑</span>' : ''}<span class="face f${i + 1}" style="${photoRepCss(r.nom)}">${esc(initiales)}</span>
        <b>${esc(String(r.nom).split(/\s+/)[0])}${i === moi ? ' (moi)' : ''}</b><small>${fmtMoney0(r.total)}</small><em class="m${i + 1}">${i + 1}</em></div>`;
    };
    const [an, mm] = currentMonthStr.split('-').map(Number);
    const parJour = {};
    mesVentes().forEach((v) => { const j = String(v.date_vente || '').slice(0, 10); (parJour[j] = parJour[j] || []).push(v); });
    const cases = ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((j) => `<b>${j}</b>`).join('')
      + '<span class="vide"></span>'.repeat((new Date(an, mm - 1, 1).getDay() + 6) % 7)
      + Array.from({ length: new Date(an, mm, 0).getDate() }, (_, i) => {
        const cle = `${currentMonthStr}-${String(i + 1).padStart(2, '0')}`;
        const n = (parJour[cle] || []).length;
        const comm = somme(parJour[cle] || [], 'commission_rep');
        return `<button type="button" data-jour="${cle}" class="${n > 1 ? 'g' : n ? 'v' : ''}${cle > localYmd(today) ? ' x' : ''}">${i + 1}${comm > 0 ? `<small>${montantCourt(comm)}</small>` : ''}</button>`;
      }).join('');
    const choisi = parJour[jourChoisi] || [];
    const rdv = (champ) => Number(kpiStore[currentMonthStr]?.reps?.[monNom()]?.[champ]?.cumul || 0);
    const vendus = mesVentes().filter((v) => getSaleStatsMonth(v) === currentMonthStr).length;
    box.innerHTML = `
      <h1>Ma performance</h1>
      <div class="mb-filtres">${[['this_month', 'Ce mois'], ['this_quarter', 'Trimestre'], ['this_year', 'Année']].map(([c, n]) =>
        `<button type="button" data-rang="${c}" class="${periode.mode === c ? 'on' : ''}">${n}</button>`).join('')}</div>
      <div class="mb-carte"><h3>Podium</h3>${liste.length ? `<div class="mb-podium">${marche(1)}${marche(0)}${marche(2)}</div>${liste.slice(3).map((r, i) => `<div class="mb-faire"><span>${i + 4}. ${esc(r.nom)}</span><b>${fmtMoney0(r.total)}</b></div>`).join('')}
        <p class="mb-vide">${moi > 0 ? `Une vente de ${fmtMoney0(liste[moi - 1].total - liste[moi].total)} et vous rejoignez ${esc(String(liste[moi - 1].nom).split(/\s+/)[0])}.`
          : moi === 0 ? 'Vous êtes en tête 🎉' : 'Aucune vente de votre part sur cette période.'}</p>` : '<p class="mb-vide">Aucune vente : la première place est libre.</p>'}</div>
      <div class="mb-carte"><h3>Mon mois</h3><div class="mb-cal">${cases}</div>
        <p class="mb-vide">${jourChoisi ? `${formatDateCourte(jourChoisi)} : ${choisi.length} vente${choisi.length > 1 ? 's' : ''} · ${fmtMoney0(somme(choisi, 'valeur'))} · commission ${fmtMoney0(somme(choisi, 'commission_rep'))}` : `Commission du mois : ${fmtMoney0(somme(Object.entries(parJour).filter(([j]) => j.startsWith(currentMonthStr)).flatMap(([, l]) => l), 'commission_rep'))} · jaune : une vente · noir : deux et plus`}</p></div>
      <div class="mb-carte"><h3>Mes rendez-vous</h3>
        ${[['Bookés', rdv('Booké')], ['Réalisés', rdv('RDV Réalisé')], ['Vendus', rdv('RDV Réalisé') ? `${vendus} (${Math.round(vendus / rdv('RDV Réalisé') * 100)} %)` : vendus]]
          .map(([n, v]) => `<div class="mb-faire"><span>${n}</span><b>${v}</b></div>`).join('')}</div>
      `;
  }

  // ---------- Nouvelle vente : l'essentiel d'abord ----------
  function formulaire() {
    const form = $('form-new-vente');
    if (!form) return;
    let plus = $('mb-plus');
    if (!plus) {
      if (!actif()) return;
      const bloc = (id) => { let el = $(id); while (el && el.parentElement !== form) el = el.parentElement; return el; };
      const depot = $('vente-statut-depot')?.parentElement;
      const dates = bloc('vente-date');
      const preuve = bloc('drawer-proof-block');
      if (!depot || !dates) return;
      plus = document.createElement('details');
      plus.id = 'mb-plus';
      plus.innerHTML = '<summary>Plus de détails (date, note, preuve)</summary>';
      form.insertBefore(plus, dates);
      form.insertBefore(depot, plus);
      plus.append(dates);
      if (preuve) plus.append(preuve);
    }
    plus.open = !actif() || !!$('vente-edit-id')?.value;
    if (actif()) {
      puces('vente-entreprise');
      puces('vente-statut-depot');
      if (!$('vente-edit-id')?.value) $('drawer-title').textContent = 'Nouvelle vente';
    }
  }

  // Les choix d'entreprise et de dépôt en gros boutons ; la liste d'origine reste la source
  function puces(id) {
    const liste = $(id);
    if (!liste) return;
    let zone = $('mb-puces-' + id);
    if (!zone) {
      zone = document.createElement('div');
      zone.id = 'mb-puces-' + id;
      zone.className = 'mb-puces';
      zone.onclick = (e) => {
        const b = e.target.closest('button');
        if (!b || liste.disabled) return;
        liste.value = b.dataset.v;
        liste.dispatchEvent(new Event('change', { bubbles: true }));
        puces(id);
      };
      liste.after(zone);
      liste.classList.add('mb-liste');
    }
    const html = [...liste.options].filter((o) => o.value && (!o.disabled || o.selected)).map((o) =>
      `<button type="button" data-v="${esc(o.value)}" class="${o.value === liste.value ? 'on' : ''}">${esc(o.textContent.replace(/^[^\p{L}\p{N}]+/u, ''))}</button>`).join('');
    if (zone.dataset.html !== html) { zone.dataset.html = html; zone.innerHTML = html; }
  }
  // La dictée remplit les listes sans événement : on rafraîchit les boutons tant que le formulaire est ouvert
  setInterval(() => {
    if (actif() && !$('sale-drawer-backdrop')?.classList.contains('hidden')) { puces('vente-entreprise'); puces('vente-statut-depot'); }
  }, 400);

  // ---------- Branchement ----------
  let etaitMobile = false;
  function appliquer() {
    const oui = actif();
    document.body.classList.toggle('kx-mob', oui);
    // La direction a la même barre du bas que les représentants
    const avecBarre = media.matches && !!currentProfile && currentProfile.role !== 'setter';
    document.body.classList.toggle('kx-nav5', avecBarre);
    if (avecBarre) barre();
    const vueAdmin = isEffectiveAdminView();
    document.body.classList.toggle('kx-admin-bas', avecBarre && vueAdmin);
    const chat = document.querySelector('#mb-nav [data-chat]'), admin = document.querySelector('#mb-nav [data-admin]');
    if (chat && admin) { chat.style.display = vueAdmin ? 'none' : ''; admin.style.display = vueAdmin ? '' : 'none'; }
    // Le calendrier de la direction se dessine selon l'écran
    if (!oui) korpoSafe('renderOverviewCalendar', () => renderOverviewCalendar());
    if (!oui) {
      placerPeriode(false);
      formulaire();
      if (etaitMobile) { etaitMobile = false; korpoSafe('renderOverviewDashboard', () => renderOverviewDashboard()); }
      return;
    }
    etaitMobile = true;
    menu();
    formulaire();
    korpoSafe('mobile accueil', accueil);
    korpoSafe('mobile ventes', ventes);
    korpoSafe('mobile performance', performance);
  }

  const apres = (nom, fn) => {
    const origine = window[nom];
    if (typeof origine !== 'function') return;
    window[nom] = function (...args) {
      const retourne = origine.apply(this, args);
      korpoSafe('mobile ' + nom, () => fn(...args));
      return retourne;
    };
  };
  apres('buildNavigation', appliquer);
  apres('switchTab', (tab) => {
    // Commissions garde l'écran détaillé ; Mes ventes revient toujours à la vue téléphone
    $('tab-mes-ventes')?.classList.toggle('mb-classique', tab === 'tab-mes-commissions');
    appliquer();
    menuDePage(tab);
    if (actif()) onglets(tab);
    document.querySelectorAll('#mb-nav [data-tab]').forEach((b) => {
      const actifOnglet = b.dataset.tab === tab
        || (b.dataset.tab === 'tab-mes-ventes' && tab === 'tab-mes-commissions')
        || (b.dataset.tab === 'tab-classement' && tab === 'tab-kpi');
      b.classList.toggle('bg-indigo-600', actifOnglet);
    });
    document.querySelector('#mb-nav [data-admin]')?.classList.toggle('bg-indigo-600', tab.startsWith('tab-admin-') || ['tab-pipeline', 'tab-formation', 'tab-route'].includes(tab));
  });
  apres('renderOverviewDashboard', () => { if (actif()) accueil(); });
  apres('renderMesVentes', () => { if (actif()) ventes(); });
  // Le sélecteur de date garde l'ancienne fonction en mémoire : l'écran du téléphone s'y abonne aussi
  ['period', 'month', 'start', 'end', 'date'].forEach((s) => ['change', 'input'].forEach((n) =>
    $(`filter-rep-${s}`)?.addEventListener(n, () => { if (actif()) ventes(); })));
  apres('renderClassement', () => { if (actif()) performance(); });

  apres('openTeamChatModal', () => {
    document.body.classList.add('mb-chat');
    document.querySelectorAll('#mb-nav button').forEach((b) => b.classList.toggle('bg-indigo-600', b.hasAttribute('data-chat')));
  });
  apres('closeTeamChatModal', () => {
    document.body.classList.remove('mb-chat');
    document.querySelector('#mb-nav [data-chat]')?.classList.remove('bg-indigo-600');
  });

  const ouvrirVente = window.openEditVenteDrawer;
  window.openEditVenteDrawer = (...args) => { ouvrirVente(...args); formulaire(); };
  const nouvelleVente = window.openNewSaleDrawer;
  window.openNewSaleDrawer = (...args) => { const r = nouvelleVente(...args); formulaire(); return r; };

  document.addEventListener('click', (e) => {
    const vente = e.target.closest('.mb [data-vente]');
    if (vente) { window.openEditVenteDrawer(state.ventes.find((v) => String(v.id) === vente.dataset.vente)?.id); return; }
    const choix = e.target.closest('.mb [data-filtre]');
    if (choix) { filtre = choix.dataset.filtre; ventes(); return; }
    const rangPeriode = e.target.closest('.mb [data-rang]');
    if (rangPeriode) { $('filter-rank-period').value = rangPeriode.dataset.rang; renderClassement(); return; }
    const jour = e.target.closest('.mb [data-jour]');
    if (jour) { jourChoisi = jour.dataset.jour; performance(); return; }
    const outil = e.target.closest('.mb [data-outil]')?.dataset.outil;
    if (outil) {
      if (outil === 'recherche') openGlobalClientSearch();
      else if (outil === 'rouge') openRedPhoneRepModal();
      else switchTab(outil);
      return;
    }
    const va = e.target.closest('.mb [data-va], #kx-todo [data-va]');
    if (!va) return;
    if (va.dataset.va === 'rdv') { const r = $('kx-rdv'); r.classList.add('mb-ouvert'); r.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    else if (va.dataset.va === 'depots') { filtre = 'attente'; switchTab('tab-mes-ventes'); ventes(); }
    else switchTab(va.dataset.va);
  });
  // Les sélecteurs de période gardent l'ancienne fonction : on redessine après eux
  document.addEventListener('change', (e) => {
    if (!/^filter-(rep|rank)-/.test(e.target.id || '') || !actif()) return;
    setTimeout(() => { korpoSafe('mobile ventes', ventes); korpoSafe('mobile performance', performance); }, 0);
  });
  media.addEventListener('change', appliquer);
})();
