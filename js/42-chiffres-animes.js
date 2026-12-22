// Chiffres animés (effet NumberFlow, écrit ici : aucune bibliothèque externe).
// Quand un montant change, chaque chiffre modifié roule jusqu'à sa nouvelle valeur. Le texte de l'élément reste identique.
// Le rouleau est un pseudo-élément déplacé par « transform » : le navigateur l'anime même quand l'application calcule.
(() => {
  const CIBLES = [
    '#ov-kpi-comm', '#kx-todo-count', '#ov-rdv-booke-val', '#ov-rdv-realise-val',
    '#kx-admin-kpis strong', '#kx-quest-text b',
    '#kpi-rep-ventes-mois', '#kpi-rep-ventes-annee', '#kpi-rep-comm-mois', '#kpi-rep-comm-annee',
    '#kpi-summary-cards .tabular-nums'
  ];
  const DUREE = 700, DECALAGE = 35;
  const EASING = 'cubic-bezier(.2,.8,.2,1)';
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
      if (!/\d/.test(c) || Number(c) === de) { morceaux.append(c); return; }
      const s = document.createElement('span');
      s.className = 'nf';
      s.textContent = c;
      morceaux.append(s);
      rouleaux.push({ s, de, a: Number(c), delai: Math.min(rang, 8) * DECALAGE });
    });
    if (!rouleaux.length) return;
    el.textContent = '';
    el.append(morceaux);
    const animations = rouleaux.map(({ s, de, a, delai }) => {
      const anim = s.animate(
        [{ transform: `translateY(${de * -10}%)` }, { transform: `translateY(${a * -10}%)` }],
        { duration: DUREE, delay: delai, easing: EASING, fill: 'both', pseudoElement: '::before' });
      anim.currentTime = ecoule;
      return anim;
    });
    // À la fin, on remet du texte simple
    Promise.all(animations.map(a => a.finished))
      .then(() => { if (rouleaux[0].s.parentNode === el) el.textContent = etat.texte; })
      .catch(() => {});
  }

  function animer(el, cle) {
    if (el.querySelector('.nf') || el.children.length) return;
    const texte = el.textContent;
    let etat = vus.get(cle);
    if (etat && etat.texte === texte) {
      // Même montant réécrit pendant le mouvement : on reprend là où il était rendu
      if (etat.t0 && performance.now() - etat.t0 < DUREE + 8 * DECALAGE && el.getClientRects().length) rouler(el, etat);
      return;
    }
    etat = { texte, avant: etat ? etat.texte : '', t0: 0 };
    vus.set(cle, etat);
    if (!el.animate || calme() || document.hidden || !el.getClientRects().length) return;
    etat.t0 = performance.now();
    rouler(el, etat);
  }

  let prevu = false;
  const passer = () => {
    prevu = false;
    if (cache()) return; // rien à montrer sous l'écran de chargement
    CIBLES.forEach(sel => document.querySelectorAll(sel).forEach((el, i) => animer(el, `${sel}:${i}`)));
  };
  const prevoir = () => { if (!prevu) { prevu = true; queueMicrotask(passer); } };
  const racine = document.getElementById('screen-app');
  if (racine) new MutationObserver(prevoir).observe(racine, { childList: true, subtree: true, characterData: true });
  if (splash) new MutationObserver(prevoir).observe(splash, { attributes: true, attributeFilter: ['style', 'class'] });
})();
