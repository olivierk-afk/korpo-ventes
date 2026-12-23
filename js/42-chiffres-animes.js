// Chiffres animés (effet NumberFlow, écrit ici : aucune bibliothèque externe).
// Quand un montant change, chaque chiffre modifié roule jusqu'à sa nouvelle valeur. Le texte de l'élément reste identique.
// Le rouleau est un pseudo-élément déplacé par « transform » : le navigateur l'anime même quand l'application calcule.
(() => {
  // Les grands chiffres de toutes les pages ; seuls les textes qui sont un montant ou un compte roulent
  const CIBLES = 'main strong, main b, main span, main .tabular-nums,main .text-xl, main .text-2xl, main .text-3xl, '
    + '#ov-kpi-comm, #kx-todo-count, #ov-rdv-booke-val, #ov-rdv-realise-val, #kx-admin-kpis strong, #kx-quest-text b';
  const MONTANT = /^[\s+\-−~≈]*\d[\d\s,.\/]*[\s$%kKM]*$/;
  // Assez lent pour être vu, et après l'apparition de la page
  const DUREE = 1200, ATTENTE = 180, DECALAGE = 70;
  const TOTAL = DUREE + ATTENTE + 8 * DECALAGE;
  const EASING = 'cubic-bezier(.35,.05,.2,1)';
  // Par emplacement et non par élément : un bloc redessiné au complet ne repart pas de zéro
  const vus = new Map();
  const calme = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const splash = document.getElementById('korpo-startup-splash');
  const cache = () => splash && splash.style.display !== 'none' && !splash.classList.contains('hidden') && splash.style.opacity !== '0';

  function rouler(el, etat) {
    const ecoule = performance.now() - etat.t0;
    // Comparer à partir de la droite : les unités restent alignées quand le montant s'allonge
    const ancien = [...etat.avant].reverse();
    const chars = [...etat.texte];
    const morceaux = document.createDocumentFragment();
    const rouleaux = [];
    chars.forEach((c, i) => {
      const rang = chars.length - 1 - i;
      const de = /\d/.test(ancien[rang] || '') ? Number(ancien[rang]) : 0;
      // À l'arrivée sur une page, tous les chiffres roulent ; ensuite, seulement ceux qui changent
      if (!/\d/.test(c) || (etat.avant && Number(c) === de)) { morceaux.append(c); return; }
      const s = document.createElement('span');
      s.className = 'nf';
      s.textContent = c;
      morceaux.append(s);
      rouleaux.push({ s, de, a: Number(c), delai: ATTENTE + Math.min(rang, 8) * DECALAGE });
    });
    if (!rouleaux.length) { etat.t0 = 0; return; }
    el.textContent = '';
    el.append(morceaux);
    const animations = rouleaux.map(({ s, de, a, delai }) => {
      const anim = s.animate(
        // La colonne compte deux fois 0 à 9 : chaque chiffre fait au moins une partie d'un tour complet
        [{ transform: `translateY(${de * -5}%)` }, { transform: `translateY(${(10 + a) * -5}%)` }],
        { duration: DUREE, delay: delai, easing: EASING, fill: 'both', pseudoElement: '::before' });
      anim.currentTime = ecoule;
      return anim;
    });
    // À la fin, on remet du texte simple
    Promise.all(animations.map(a => a.finished))
      .then(() => {
        etat.t0 = 0; // terminé : la remise en texte simple ne doit pas relancer le mouvement
        if (rouleaux[0].s.parentNode === el) el.textContent = etat.texte;
      })
      .catch(() => {});
  }

  function animer(el, cle) {
    if (el.querySelector('.nf') || el.children.length) return;
    const texte = el.textContent;
    if (!MONTANT.test(texte)) return;
    // Pas à l'écran (autre page) : on ne retient rien, il roulera quand on y arrivera
    if (!el.getClientRects().length) { vus.delete(cle); return; }
    let etat = vus.get(cle);
    if (etat && etat.texte === texte) {
      el.style.fontVariantNumeric = 'tabular-nums';
      // Même montant réécrit pendant le mouvement : on reprend là où il était rendu
      if (etat.t0 && performance.now() - etat.t0 < TOTAL) rouler(el, etat);
      return;
    }
    // Chiffres de même largeur avant, pendant et après : sinon le montant saute à la fin du roulement
    el.style.fontVariantNumeric = 'tabular-nums';
    etat = { texte, avant: etat ? etat.texte : '', t0: 0 };
    vus.set(cle, etat);
    if (!el.animate || calme() || document.hidden) return;
    etat.t0 = performance.now();
    rouler(el, etat);
  }

  let prevu = false;
  const passer = () => {
    prevu = false;
    if (cache()) return; // rien à montrer sous l'écran de chargement
    // Ni les rouleaux eux-mêmes, ni les pastilles, ni les numéros de jour du calendrier ; repères comptés par page
    const rangs = new Map();
    document.querySelectorAll(CIBLES).forEach((el) => {
      if (el.classList.contains('nf') || el.closest('[class*="badge"]')) return;
      if (el.closest('[data-jour]') && !/[$k]/.test(el.textContent)) return;
      const page = el.closest('section')?.id, i = rangs.get(page) || 0;
      rangs.set(page, i + 1);
      animer(el, el.id || `${page}:${i}`);
    });
  };
  const prevoir = () => { if (!prevu) { prevu = true; queueMicrotask(passer); } };
  window.rejouerChiffres = () => { vus.clear(); prevoir(); }; // à l'ouverture d'une page
  const racine = document.getElementById('screen-app');
  if (racine) new MutationObserver(prevoir).observe(racine, { childList: true, subtree: true, characterData: true });
  if (splash) new MutationObserver(prevoir).observe(splash, { attributes: true, attributeFilter: ['style', 'class'] });
})();
