// Chiffres animés (effet NumberFlow, écrit ici : aucune bibliothèque externe).
// Quand un montant change, chaque chiffre modifié glisse à sa place. Le texte de l'élément reste identique.
(() => {
  const CIBLES = [
    'ov-total-volume', 'ov-kpi-comm', 'ov-kpi-comm-sub', 'ov-kpi-confirmed', 'ov-kpi-pending', 'ov-kpi-pending-sub', 'ov-kpi-closing',
    'kx-n-sales', 'kx-n-rdv', 'kx-g-sales', 'kx-g-comm', 'kx-ring-pct', 'kx-comm-pct', 'kx-todo-count',
    'kpi-rep-ventes-mois', 'kpi-rep-ventes-annee', 'kpi-rep-comm-mois', 'kpi-rep-comm-annee'
  ].map(id => `#${id}`).concat('#kpi-summary-cards .tabular-nums');
  const calme = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const nombre = (t) => Number(String(t).replace(/[^\d,-]/g, '').replace(',', '.')) || 0;
  const vus = new WeakMap();

  function animer(el) {
    const texte = el.textContent;
    const avant = vus.get(el);
    if (avant === texte || el.children.length && !el.querySelector('.nf')) return;
    vus.set(el, texte);
    if (calme() || document.hidden || !el.animate) return;
    const sens = avant === undefined || nombre(texte) >= nombre(avant) ? 1 : -1;
    // Comparer à partir de la droite : les unités restent alignées quand le montant s'allonge
    const ancien = [...(avant || '')].reverse();
    const chars = [...texte];
    el.textContent = '';
    chars.forEach((c, i) => {
      if (!/\d/.test(c)) { el.append(c); return; }
      const s = document.createElement('span');
      s.className = 'nf';
      s.textContent = c;
      el.append(s);
      if (ancien[chars.length - 1 - i] !== c) {
        s.animate([{ transform: `translateY(${sens * 100}%)`, opacity: 0 }, { transform: 'none', opacity: 1 }],
          { duration: 620, delay: i * 28, easing: 'cubic-bezier(.22,1.2,.36,1)', fill: 'backwards' });
      }
    });
  }

  let prevu = false;
  const passer = () => { prevu = false; document.querySelectorAll(CIBLES.join(',')).forEach(animer); };
  const observer = new MutationObserver(() => { if (!prevu) { prevu = true; queueMicrotask(passer); } });
  const racine = document.getElementById('screen-app');
  if (racine) observer.observe(racine, { childList: true, subtree: true, characterData: true });
})();
