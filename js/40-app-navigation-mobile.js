// =========================================================================
// COMMANDE 5 : POP-UP MENU MOBILE AVEC FOND FLOU
// =========================================================================
let _activeMobilePopupGroup = null;

window.closeMobileNavPopup = () => {
  const backdrop = document.getElementById('mobile-nav-popup-backdrop');
  if (backdrop) backdrop.classList.add('hidden');
  _activeMobilePopupGroup = null;
};

window.openMobileNavPopup = (group) => {
  const backdrop = document.getElementById('mobile-nav-popup-backdrop');
  const titleEl = document.getElementById('mobile-nav-popup-title');
  const itemsEl = document.getElementById('mobile-nav-popup-items');
  if (!backdrop || !titleEl || !itemsEl) return;

  // Toggle if tapping the same group twice
  if (_activeMobilePopupGroup === group && !backdrop.classList.contains('hidden')) {
    closeMobileNavPopup();
    return;
  }
  _activeMobilePopupGroup = group;

  const menus = {
    ventes: {
      title: 'Ventes & Commissions',
      items: [
        { icon: '💵', label: 'Mes ventes', desc: 'Dossiers fermés et dépôts', action: "switchTab('tab-mes-ventes')" },
        { icon: '💰', label: 'Mes commissions', desc: 'Gains confirmés et paiements', action: "switchTab('tab-mes-commissions')" },
        { icon: '＋', label: 'Nouvelle vente', desc: 'Déclarer un dossier rapidement', action: 'openNewSaleDrawer()' }
      ]
    },
    perf: {
      title: 'Performance',
      items: [
        { icon: '📊', label: 'Tableau KPI', desc: 'RDV, closing et objectifs', action: "switchTab('tab-kpi')" },
        { icon: '🏆', label: 'Classement équipe', desc: 'Podium et volumes', action: "switchTab('tab-classement')" }
      ]
    },
    outils: {
      title: 'Outils & Ressources',
      items: [
        { icon: '🧭', label: 'Optimiseur de trajet', desc: 'Itinéraires et kilométrage', action: "switchTab('tab-route')" },
        { icon: '🏆', label: 'Korpo Top Earner', desc: "Canal d'équipe en direct", action: 'openTeamChatModal()' },
        { icon: '📖', label: 'Glossaire Korpo', desc: 'OTS, Suivi, HIT et statuts', action: 'openGlossaryModal()' },
        { icon: '🧭', label: 'Guide de démarrage', desc: 'Visite rapide du portail', action: 'KorpoGuide.start()' }
      ]
    }
  };

  if (currentProfile?.role === 'admin') menus.outils.items.unshift({ icon: '🛡️', label: 'Administration', action: 'openMobileAdminDrawer()' });
  const cfg = menus[group];
  if (!cfg) return;
  titleEl.textContent = cfg.title;
  itemsEl.innerHTML = cfg.items.map(it => `
    <button type="button" onclick="closeMobileNavPopup(); ${it.action}" class="mobile-nav-popup-item cursor-pointer">
      <span aria-hidden="true">${it.icon}</span><span>${it.label}</span>
    </button>
  `).join('');

  backdrop.classList.remove('hidden');

  // Petite bulle placée juste au-dessus de l'option touchée
  const card = document.getElementById('mobile-nav-popup-card');
  const btn = document.querySelector(`#mobile-bottom-nav-grid [onclick="openMobileNavPopup('${group}')"]`);
  if (card && btn) {
    const r = btn.getBoundingClientRect();
    const w = card.offsetWidth;
    const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8);
    card.style.left = `${left}px`;
    card.style.bottom = `${window.innerHeight - r.top + 10}px`;
    card.style.setProperty('--pointe', `${r.left + r.width / 2 - left}px`);
  }
};
