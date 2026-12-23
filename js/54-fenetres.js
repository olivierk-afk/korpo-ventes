// =========================================================================
// FENÊTRES OUVERTES : le doigt fait défiler la fenêtre, jamais la page
// derrière. Une seule règle pour toutes les fenêtres de l'application.
// =========================================================================
(function () {
  const FENETRES = '[id$="-modal"], [id$="-backdrop"], #sale-celebration-overlay, .korpo-entity-card.kx-ouverte';
  let position = null; // défilement de la page au moment de l'ouverture

  const ouverte = () => [...document.querySelectorAll(FENETRES)].some((el) => {
    if (el.id === 'red-phone-incoming-modal') return false; // petit avis en coin : la page reste utilisable
    // Chat : plein écran, avec son propre blocage. L'épingler avec le clavier ouvert fige l'iPhone à la fermeture.
    if (el.id === 'chat-modal-backdrop') return false;
    const s = getComputedStyle(el);
    return s.position === 'fixed' && s.display !== 'none' && s.visibility !== 'hidden';
  });

  function ajuster() {
    const bloquer = ouverte();
    if (bloquer === (position !== null)) return;
    const b = document.body.style;
    if (bloquer) {
      position = window.scrollY;
      // « overflow: hidden » ne suffit pas sur iPhone : la page est épinglée à sa place
      Object.assign(b, { position: 'fixed', top: `-${position}px`, left: '0', right: '0' });
    } else {
      const retour = position;
      document.activeElement?.blur?.(); // le clavier se referme avant de replacer la page
      position = null;
      Object.assign(b, { position: '', top: '', left: '', right: '' });
      window.scrollTo(0, retour);
    }
  }

  let prevu = false;
  new MutationObserver(() => {
    if (prevu) return;
    prevu = true;
    queueMicrotask(() => { prevu = false; ajuster(); });
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'hidden'] });
})();
