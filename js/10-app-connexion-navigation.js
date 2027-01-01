    let _startupSplashDismissed = false;
    let _startupSafetyTimer = null;

    function showStartupSplash(title = 'Bonjour', subtitle = '') {
      _startupSplashDismissed = false;
      clearTimeout(_startupSafetyTimer);
      clearTimeout(window._korpoSplashWatchdog);
      const el = document.getElementById('korpo-startup-splash');
      if (el) {
        el.style.display = 'flex';
        el.classList.remove('hidden');
        el.style.opacity = '1';
        el.style.pointerEvents = 'auto';
      }
      updateStartupSplash(28, title, subtitle, 'Vérification de la session...');
      _startupSafetyTimer = setTimeout(() => hideStartupSplash(0), 4000);
    }

    let _splashSuivi = 0;
    // La barre glisse d'un seul mouvement : le navigateur l'anime même pendant le chargement des données.
    // Le pourcentage affiché suit sa position réelle.
    function setStartupSplashPct(targetPct) {
      const pctEl = document.getElementById('startup-splash-pct');
      const bar = document.getElementById('startup-splash-bar');
      if (!bar) return;
      const fin = targetPct >= 100;
      if (!fin && bar.dataset.etat === 'en-route') return;
      if (bar.dataset.etat !== 'en-route') {
        bar.style.transition = 'none';
        bar.style.transform = 'translateX(-95%)';
        void bar.offsetWidth; // départ pris en compte avant de lancer le mouvement
      }
      bar.dataset.etat = fin ? 'fini' : 'en-route';
      bar.style.transition = fin ? 'transform .25s ease-out' : 'transform 4s cubic-bezier(.15,.7,.25,1)';
      bar.style.transform = `translateX(${fin ? 0 : -8}%)`;
      cancelAnimationFrame(_splashSuivi);
      const suivre = () => {
        const largeur = bar.offsetWidth;
        if (!largeur) return;
        const x = new DOMMatrix(getComputedStyle(bar).transform).m41;
        const pct = Math.round(100 + (x / largeur) * 100);
        if (pctEl) pctEl.textContent = `${pct} %`;
        if (pct < (fin ? 100 : 92)) _splashSuivi = requestAnimationFrame(suivre);
      };
      _splashSuivi = requestAnimationFrame(suivre);
    }

    function updateStartupSplash(pct, title, subtitle, stepText) {
      if (_startupSplashDismissed) return;
      if (typeof pct === 'number') setStartupSplashPct(pct);
      const tEl = document.getElementById('startup-splash-title');
      const sEl = document.getElementById('startup-splash-subtitle');
      const stEl = document.getElementById('startup-splash-step');
      if (tEl && title) tEl.textContent = title;
      if (sEl && subtitle) sEl.textContent = subtitle;
      if (stEl && stepText) stEl.textContent = stepText;
    }

    function hideStartupSplash(delayMs = 150) {
      _startupSplashDismissed = true;
      clearTimeout(_startupSafetyTimer);
      clearTimeout(window._korpoSplashWatchdog);
      setStartupSplashPct(100);
      const stEl = document.getElementById('startup-splash-step');
      if (stEl) stEl.textContent = 'Portail prêt ✓';
      setTimeout(() => {
        if (typeof window._korpoForceHideSplash === 'function') {
          window._korpoForceHideSplash();
        } else {
          const el = document.getElementById('korpo-startup-splash');
          if (!el) return;
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
          setTimeout(() => { el.style.display = 'none'; el.classList.add('hidden'); }, 300);
        }
      }, Math.max(delayMs, 280)); // le temps que la barre se rende au bout
    }

    _startupSafetyTimer = setTimeout(() => hideStartupSplash(0), 4000);

    async function initApp() {
      ['comm-bar-fill', 'goal-bar-fill'].forEach(fid => {
        const el = document.getElementById(fid);
        if (el) syncRocketOnProgressBar(el, parseFloat(el.style.width) || 0);
      });
      syncThemeToggleButtons();
      korpoSafe('initKpiControls', () => initKpiControls());
      const { url, key } = getCredentials();
      if (!url || !key) {
        hideStartupSplash(0);
        showScreen('screen-config');
        return;
      }

      restoreRememberedCredentials();
      sb = window.supabase.createClient(url, key, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
          experimental: { passkey: true }
        }
      });

      const { data: { session } } = await sb.auth.getSession();
      if (session?.user) {
        updateStartupSplash(38, null, 'Profil détecté, préparation de votre espace...', 'Chargement du profil...');
        await handleAuthenticatedUser(session.user);
      } else {
        hideStartupSplash(0);
        showScreen('screen-login');
      }

      // Pas d'appels Supabase « await » directement dans ce callback (risque de blocage connu de supabase-js v2)
      sb.auth.onAuthStateChange((event, session) => {
        if (event === 'SIGNED_IN' && session?.user) {
          if (currentProfile && currentUser && currentUser.id === session.user.id) return; // déjà chargé (retour sur l'onglet)
          setTimeout(() => handleAuthenticatedUser(session.user), 0);
        } else if (event === 'PASSWORD_RECOVERY') {
          // Lien de réinitialisation reçu par courriel : ouvrir la fenêtre « nouveau mot de passe »
          setTimeout(() => { document.getElementById('pwd-modal')?.classList.remove('hidden'); }, 1800);
        } else if (event === 'SIGNED_OUT') {
          stopAdminBackgroundSync();
          currentUser = null;
          currentProfile = null;
          showScreen('screen-login');
        }
      });
    }

    let authLoadingUserId = null;
    async function handleAuthenticatedUser(user) {
      if (authLoadingUserId === user.id) return; // évite le double chargement (getSession + SIGNED_IN)
      authLoadingUserId = user.id;
      try { await handleAuthenticatedUserInner(user); }
      finally { authLoadingUserId = null; }
    }

    async function handleAuthenticatedUserInner(user) {
      currentUser = user;
      const cachedProfilesMap = lsGetJson('korpo_cached_profiles_v1', '{}');
      const emailKey = String(user.email || '').trim().toLowerCase();
      let profile = cachedProfilesMap[emailKey] || null;
      let error = null;

      if (!profile) {
        const res = await sb
          .from('representants')
          .select('*')
          .ilike('courriel', String(user.email || '').replace(/[\%_]/g, '\\$&'))
          .single();
        profile = res.data;
        error = res.error;
      } else {
        // Rafraîchir le profil en arrière-plan pour détecter tout changement de rôle
        sb.from('representants')
          .select('*')
          .ilike('courriel', String(user.email || '').replace(/[\%_]/g, '\\$&'))
          .single()
          .then(({ data: freshProf }) => {
            if (freshProf) {
              const m = lsGetJson('korpo_cached_profiles_v1', '{}');
              m[emailKey] = freshProf;
              try { localStorage.setItem('korpo_cached_profiles_v1', JSON.stringify(m)); } catch (e) {}
            }
          })
          .catch(() => {});
      }

      // Pas dans l'équipe de vente : peut-être un setter. Jamais mis en mémoire, pour qu'une désactivation agisse tout de suite.
      if (!profile) {
        const res = await sb.from('setters').select('*').ilike('courriel', String(user.email || '').replace(/[\%_]/g, '\\$&')).single();
        if (res.data?.actif) { profile = { ...res.data, role: 'setter' }; error = null; }
      }

      if (profile && profile.role !== 'setter') {
        cachedProfilesMap[emailKey] = profile;
        try { localStorage.setItem('korpo_cached_profiles_v1', JSON.stringify(cachedProfilesMap)); } catch (e) {}
      }

      if (error || !profile) {
        const errBox = document.getElementById('login-error');
        errBox.textContent = `Profil introuvable dans la table representants pour ${user.email}.`;
        errBox.classList.remove('hidden');
        await sb.auth.signOut();
        hideStartupSplash(0);
        showScreen('screen-login');
        return;
      }

      currentProfile = profile;
      document.getElementById('header-user-name').textContent = profile.nom;
      document.getElementById('header-user-email').textContent = profile.courriel;
      const menuNameEl = document.getElementById('menu-user-name');
      const menuEmailEl = document.getElementById('menu-user-email');
      if (menuNameEl) menuNameEl.textContent = profile.nom;
      if (menuEmailEl) menuEmailEl.textContent = profile.courriel;
      document.getElementById('header-avatar').textContent = profile.nom.slice(0, 2).toUpperCase();
      document.getElementById('header-avatar').style.removeProperty('background-image'); // pas la photo du compte précédent
      syncAdminViewModeUI();

      document.body.classList.toggle('kx-setter', profile.role === 'setter');
      // Représentant : les blocs de direction sont masqués (theme.css, « kx-rep »)
      document.body.classList.toggle('kx-rep', profile.role !== 'admin' && profile.role !== 'setter');
      if (profile.role === 'setter') {
        buildNavigation();
        showScreen('screen-app');
        korpoSafe('photoSetter', () => chargerPhotoSetter());
        hideStartupSplash(0);
        return;
      }

      const isAdminRole = profile.role === 'admin';
      ['btn-kpi-targets-toggle', 'btn-kpi-edit-toggle', 'btn-kpi-import-open', 'btn-kpi-export-csv', 'btn-kpi-rep-targets-inline', 'btn-kpi-client-targets-inline'].forEach(btnId => {
        const el = document.getElementById(btnId);
        if (el) el.classList.toggle('hidden', !isAdminRole);
      });

      if (!isAdminRole) {
        document.getElementById('admin-pending-banner')?.classList.add('hidden');
        document.getElementById('kpi-editor-panel')?.classList.add('hidden');
        document.getElementById('kpi-targets-panel')?.classList.add('hidden');
        document.getElementById('kpi-import-modal')?.classList.add('hidden');
        const repSel = document.getElementById('kpi-select-rep');
        if (repSel) {
          repSel.value = 'ALL';
        }
      }

      buildNavigation();
      kvApplyToVariables();
      syncAllKpiRepsFromState();
      korpoSafe('renderMesVentes', () => renderMesVentes());
      korpoSafe('renderClassement', () => renderClassement());
      korpoSafe('renderKpiDashboard', () => renderKpiDashboard());
      korpoSafe('renderOverviewDashboard', () => renderOverviewDashboard());
      showScreen('screen-app');

      const firstName = String(profile.nom || '').trim().split(/\s+/)[0] || profile.nom;
      updateStartupSplash(
        60,
        `Bonjour ${firstName}`,
        'Synchronisation de vos ventes, commissions et objectifs...',
        'Connexion à la base de données...'
      );

      // Synchroniser le cloud et charger les dernières données avant de lever le rideau
      const refreshBtn = document.getElementById('btn-refresh');
      setRefreshButtonSpinning(refreshBtn, true);
      (async () => {
        try {
          await hydrateKv();
          updateStartupSplash(82, null, null, 'Mise à jour des ventes et du tableau KPI...');
          await loadAllData();
          window._initialDataSynced = true;
          korpoSafe('renderMesVentes', () => renderMesVentes());
          korpoSafe('renderKpiDashboard', () => renderKpiDashboard());
          hideStartupSplash(220);
          maybeTriggerFridayWeeklyDigest();
        } catch (bgErr) {
          console.warn('Synchronisation initiale en arrière-plan :', bgErr?.message || bgErr);
          hideStartupSplash(0);
        } finally {
          setRefreshButtonSpinning(refreshBtn, false);
        }
      })();
    }

    let activeMobilePersonalView = 'ventes'; // 'ventes' | 'commissions'

    window.openMobileAdminDrawer = () => {
      document.getElementById('mobile-admin-drawer-backdrop')?.classList.remove('hidden');
    };
    window.closeMobileAdminDrawer = () => {
      document.getElementById('mobile-admin-drawer-backdrop')?.classList.add('hidden');
    };

    function buildNavigation() {
      const isAdmin = isEffectiveAdminView();

      const primaryItems = [
        { id: 'tab-mes-ventes', icon: '💵', shortLabel: 'Ventes', label: 'Mes ventes' },
        { id: 'tab-mes-commissions', icon: '💰', shortLabel: 'Comm.', label: 'Mes commissions' },
        { id: 'tab-kpi', icon: '📊', shortLabel: 'KPI', label: 'Tableau KPI' },
        { id: 'tab-classement', icon: '🏆', shortLabel: 'Équipe', label: 'Classement équipe' },
        { id: 'tab-route', icon: '🧭', shortLabel: 'Trajet', label: 'Optimiseur de trajet' }
      ];

      const adminItems = isAdmin ? [
        { id: 'tab-admin-ventes', icon: '📋', shortLabel: 'Registre', label: 'Toutes les ventes', desc: 'Valider & gérer les dossiers' },
        { id: 'tab-admin-dashboard', icon: '📈', shortLabel: 'Direction', label: 'Tableau de bord', desc: 'Analytique, paie & courriels' },
        { id: 'tab-admin-finances', icon: '🏦', shortLabel: 'Finances', label: 'Finances Korpo', desc: 'Encaissements, dépenses & profit réel' },
        { id: 'tab-admin-documents', icon: '📁', shortLabel: 'Documents', label: 'Mes documents', desc: 'Ententes signées et factures envoyées' },
        { id: 'tab-admin-entreprises', icon: '🏢', shortLabel: 'Partenaires', label: 'Entreprises partenaires', desc: 'Contrats, facturation & marges' },
        { id: 'tab-admin-equipe', icon: '👥', shortLabel: 'Équipe', label: 'Reps & Équipe', desc: 'Profils, objectifs & paie' },
        { id: 'tab-admin-setters', icon: '📞', shortLabel: 'Setters', label: 'Setters', desc: 'Rendez-vous, offres & commissions' }
      ] : [];

      // 1. Barre basse mobile ergonomique (5 boutons max : Accueil, Ventes, Perf., Outils, Admin/Plus)
      const mobileGrid = document.getElementById('mobile-bottom-nav-grid');
      if (mobileGrid) {
        mobileGrid.className = 'grid grid-cols-5 gap-1 max-w-lg mx-auto';

        const primaryHtml = `
          <button type="button" data-tab="tab-overview" onclick="closeMobileNavPopup()" style="touch-action: manipulation; -webkit-tap-highlight-color: transparent;" class="nav-btn relative flex flex-col items-center justify-center py-1.5 px-1 rounded-2xl text-[11px] font-bold transition text-slate-300 hover:text-white active:scale-95">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11.5 12 4l9 7.5M6 10v10h12V10"/></svg>
            <span class="truncate max-w-full">Accueil</span>
          </button>
          <button type="button" onclick="openMobileNavPopup('ventes')" style="touch-action: manipulation; -webkit-tap-highlight-color: transparent;" class="relative flex flex-col items-center justify-center py-1.5 px-1 rounded-2xl text-[11px] font-bold transition text-slate-300 hover:text-white active:scale-95">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v18M16.5 7.5c-.8-1.3-2.4-2-4.5-2-2.6 0-4.3 1.2-4.3 3.1 0 4.4 9 2.2 9 6.6 0 2-1.9 3.3-4.7 3.3-2.3 0-4.1-.9-4.9-2.4"/></svg>
            <span class="truncate max-w-full">Ventes</span>
          </button>
          <button type="button" id="btn-nav-sale" onclick="closeMobileNavPopup(); openNewSaleDrawer()" aria-label="Déclarer une vente" class="kx-plus">+</button>
          <button type="button" onclick="openMobileNavPopup('perf')" style="touch-action: manipulation; -webkit-tap-highlight-color: transparent;" class="relative flex flex-col items-center justify-center py-1.5 px-1 rounded-2xl text-[11px] font-bold transition text-slate-300 hover:text-white active:scale-95">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 20v-7M12 20V5M19 20v-10"/></svg>
            <span class="truncate max-w-full">Perf.</span>
          </button>
          <button type="button" id="btn-nav-outils" onclick="openMobileNavPopup('outils')" style="touch-action: manipulation; -webkit-tap-highlight-color: transparent;" class="relative flex flex-col items-center justify-center py-1.5 px-1 rounded-2xl text-[11px] font-bold transition text-slate-300 hover:text-white active:scale-95">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/></svg>
            <span class="chat-unread-badge kx-nav-badge hidden">0</span>
            <span class="truncate max-w-full">Outils</span>
          </button>
        `;

        mobileGrid.innerHTML = primaryHtml;
      }

      // 2. Tiroir mobile Admin (grosses tuiles tactiles)
      const mobileAdminBox = document.getElementById('mobile-admin-drawer-items');
      if (mobileAdminBox) {
        const tiroir = isAdmin ? [
          { id: 'tab-pipeline', icon: '🗂️', label: 'Pipeline', desc: 'Leads et suivis' },
          ...adminItems,
          { id: 'tab-formation', icon: '🎓', label: 'Formation', desc: 'Trousses, calculateur et textes' },
          { id: 'tab-route', icon: '🧭', label: 'Trajet', desc: 'Optimiseur de trajet' }
        ] : [];
        mobileAdminBox.innerHTML = tiroir.map(t => `
          <button type="button" data-tab="${t.id}" onclick="closeMobileAdminDrawer()" class="nav-btn text-left p-3.5 rounded-2xl border border-slate-200 bg-slate-50 hover:bg-indigo-50 transition flex flex-col gap-1">
            <div class="flex items-center gap-2">
              <span class="text-lg">${t.icon}</span>
              <span class="text-xs font-extrabold text-slate-900">${t.label}</span>
            </div>
            <span class="text-[11px] text-slate-500 leading-tight">${t.desc}</span>
          </button>
        `).join('');
      }

      // 3. Menu à gauche sur ordinateur (>= 1024px) : voir js/55-menu-bureau.js
      const desktopNav = document.getElementById('desktop-sidebar-nav');
      if (desktopNav) {
        const svg = (d) => `<svg class="kx-rail-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
        const item = (id, label, d, pages = id) => `<button type="button" data-tab="${id}" data-pages="${pages}" title="${label}" class="nav-btn kx-rb">${svg(d)}<span>${label}</span></button>`;
        const chat = `<button type="button" onclick="openTeamChatModal()" title="Chat d’équipe" class="kx-rb">${svg('<path d="M21 11.5c0 4.1-4 7.5-9 7.5-1.2 0-2.4-.2-3.4-.6L4 20l1.3-3.6C3.9 15 3 13.3 3 11.5 3 7.4 7 4 12 4s9 3.4 9 7.5Z"/>')}<span>Chat d’équipe</span><em class="chat-unread-badge hidden">0</em></button>`;
        const adminShort = { 'tab-admin-ventes': 'Toutes les ventes', 'tab-admin-dashboard': 'Tableau de bord' };
        const pages = currentProfile?.role === 'setter'
          ? item('tab-setter', 'Mes rendez-vous', '<path d="M4 6h16v15H4zM4 10h16M8 3v5M16 3v5"/>')
          : item('tab-overview', 'Accueil', '<path d="M3 11.5 12 4l9 7.5M6 10v10h12V10"/>')
            + item('tab-mes-ventes', 'Ventes et commissions', '<path d="M12 3v18M16.5 7.5c-.8-1.3-2.4-2-4.5-2-2.6 0-4.3 1.2-4.3 3.1 0 4.4 9 2.2 9 6.6 0 2-1.9 3.3-4.7 3.3-2.3 0-4.1-.9-4.9-2.4"/>', 'tab-mes-ventes tab-mes-commissions')
            + item('tab-classement', 'Performance', '<path d="M5 20v-7M12 20V5M19 20v-10"/>', 'tab-classement tab-kpi')
            + item('tab-formation', 'Formation', '<path d="M2 9l10-5 10 5-10 5zM6 11v5c3 3 9 3 12 0v-5"/>')
            + chat
            + (currentProfile?.role !== 'admin' ? '' : item('tab-pipeline', 'Pipeline', '<path d="M4 4h4v16H4zM10 4h4v11h-4zM16 4h4v7h-4z"/>'))
            + item('tab-route', 'Trajet', '<path d="M12 21s7-6 7-11a7 7 0 1 0-14 0c0 5 7 11 7 11Z"/><circle cx="12" cy="10" r="2.5"/>')
            + (currentProfile?.role !== 'admin' ? '' : item('tab-outils', 'Outils', '<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/>'));
        desktopNav.innerHTML = `<div class="kx-liste"><b class="kx-glisse"></b>${pages}</div>${adminItems.length ? `<details class="kx-admin"><summary class="kx-rb" title="Administration">${svg('<path d="M12 3 5 6v5c0 5 3 8 7 10 4-2 7-5 7-10V6Z"/><path d="m9 12 2 2 4-4"/>')}<span>Admin</span></summary><div>${
          adminItems.map(t => `<button type="button" data-tab="${t.id}" class="nav-btn kx-sous-page">${adminShort[t.id] || t.shortLabel}</button>`).join('')
        }</div></details>` : ''}`;
        desktopNav.querySelector('.kx-admin')?.addEventListener('click', (e) => {
          if (e.target.closest('.nav-btn')) e.currentTarget.open = false;
        });
      }

      document.querySelectorAll('.nav-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          if (window._globalClientFilterQuery) {
            window._globalClientFilterQuery = '';
            showActiveClientSearchBanner('');
          }
          switchTab(btn.dataset.tab);
        });
      });
      document.getElementById('menu-formation')?.classList.toggle('!hidden', currentProfile?.role === 'setter');
      if (currentProfile?.role === 'setter') { switchTab('tab-setter'); return; }
      switchTab('tab-overview');
      setTimeout(() => window.KorpoGuide?.maybeStart(), 900);
    }

    function applyMobilePersonalSplitLayout() {
      const sec = document.getElementById('tab-mes-ventes');
      if (!sec) return;
      const isCommView = activeMobilePersonalView === 'commissions';
      const isAdmin = currentProfile?.role === 'admin';

      const titleTextEl = document.getElementById('mes-ventes-main-title');
      const titleIconEl = document.getElementById('mes-ventes-main-icon');
      if (titleTextEl && titleIconEl) {
        if (isCommView) {
          titleIconEl.textContent = '💰';
          titleTextEl.textContent = 'Mes commissions';
        } else {
          titleIconEl.textContent = '💵';
          titleTextEl.textContent = 'Mes ventes';
        }
      }

      // Séparer proprement les sections Ventes vs Commissions sur mobile ET ordinateur
      const isDesktop = window.innerWidth >= 768;
      sec.querySelectorAll('[data-mobile-group="ventes"]').forEach(el => {
        if (el.id === 'btn-rep-open-drawer') {
          el.classList.add('hidden');
        } else if (el.classList.contains('md:hidden')) {
          el.classList.toggle('hidden', isDesktop || isCommView);
        } else if (el.classList.contains('md:block')) {
          el.classList.toggle('hidden', !isDesktop || isCommView);
        } else {
          el.classList.toggle('hidden', isCommView);
        }
      });
      sec.querySelectorAll('[data-mobile-group="commissions"]').forEach(el => {
        if (el.id === 'filter-admin-scope') {
          el.classList.toggle('hidden', !isAdmin || !isCommView);
        } else if (el.id === 'btn-rep-future-comm') {
          el.classList.toggle('hidden', !isCommView);
        } else if (el.classList.contains('md:hidden')) {
          el.classList.toggle('hidden', isDesktop || !isCommView);
        } else if (el.classList.contains('md:block')) {
          el.classList.toggle('hidden', !isDesktop || !isCommView);
        } else {
          el.classList.toggle('hidden', !isCommView);
        }
      });

      const futureOpt = document.querySelector('#filter-rep-period option[value="future"]');
      if (futureOpt) {
        futureOpt.hidden = !isCommView;
        futureOpt.disabled = !isCommView;
      }
      if (!isCommView && document.getElementById('filter-rep-period')?.value === 'future') {
        document.getElementById('filter-rep-period').value = 'this_month';
      }

      const subEl = document.getElementById('mes-ventes-subtitle');
      if (subEl) {
        subEl.textContent = isCommView
          ? 'Vos gains confirmés, paiements reçus et soldes à venir'
          : 'Suivi confidentiel de vos dossiers fermés et de vos dépôts';
      }
    }

    window.addEventListener('resize', applyMobilePersonalSplitLayout);

    function switchTab(tabId) {
      // Un setter n'a qu'une page : aucun raccourci ne doit le mener ailleurs
      if (currentProfile?.role === 'setter' && tabId.startsWith('tab-')) tabId = 'tab-setter';
      const isMobileCommTab = tabId === 'tab-mes-commissions';
      const targetSectionId = isMobileCommTab ? 'tab-mes-ventes' : tabId;
      if (tabId === 'tab-mes-ventes') activeMobilePersonalView = 'ventes';
      if (isMobileCommTab) activeMobilePersonalView = 'commissions';

      document.querySelectorAll('main > section').forEach(sec => {
        sec.classList.toggle('hidden', sec.id !== targetSectionId);
      });
      const isAdminTabActive = tabId.startsWith('tab-admin-');
      const mobileAdminTrigger = document.getElementById('btn-mobile-admin-trigger');
      if (mobileAdminTrigger) {
        mobileAdminTrigger.classList.toggle('bg-amber-500', isAdminTabActive);
        mobileAdminTrigger.classList.toggle('text-slate-950', isAdminTabActive);
        mobileAdminTrigger.classList.toggle('text-amber-300', !isAdminTabActive);
      }
      document.querySelectorAll('.nav-btn').forEach(btn => {
        const active = btn.dataset.tab === tabId;
        const isMobileSheetCard = Boolean(btn.closest('#mobile-admin-drawer-items'));
        if (isMobileSheetCard) {
          btn.classList.toggle('border-indigo-500', active);
          btn.classList.toggle('bg-indigo-50', active);
          btn.classList.toggle('ring-1', active);
          btn.classList.toggle('ring-indigo-400', active);
        } else {
          btn.classList.toggle('bg-indigo-600', active);
          btn.classList.toggle('text-white', active);
          btn.classList.toggle('shadow-xs', active);
          btn.classList.toggle('text-slate-300', !active);
          btn.classList.toggle('hover:text-white', !active);
          btn.classList.toggle('hover:bg-slate-800', !active);
        }
      });
      const subV = document.getElementById('sub-btn-ventes');
      const subC = document.getElementById('sub-btn-comm');
      if (subV && subC) {
        subV.classList.toggle('is-active', tabId === 'tab-mes-ventes');
        subC.classList.toggle('is-active', tabId === 'tab-mes-commissions');
      }
      if (tabId === 'tab-overview') { korpoSafe('renderOverviewDashboard', () => renderOverviewDashboard()); korpoSafe('renderOverviewCalendar', () => renderOverviewCalendar()); }
      if (targetSectionId === 'tab-mes-ventes') applyMobilePersonalSplitLayout();
      if (tabId === 'tab-kpi') korpoSafe('renderKpiDashboard', () => renderKpiDashboard());
      if (tabId === 'tab-route') window.KorpoRoute?.render();
      window.fermerFiche?.(); // une fiche ouverte ne suit pas d’une page à l’autre
      window.kxMenu?.(tabId);
      if (tabId === 'tab-setter') korpoSafe('renderSetter', () => renderSetter());
      if (tabId === 'tab-formation') korpoSafe('renderFormation', () => renderFormation());
      if (tabId === 'tab-pipeline') korpoSafe('renderPipeline', () => renderPipeline());
      if (tabId === 'tab-admin-setters') korpoSafe('renderAdminSetters', () => renderAdminSetters());
      if (tabId === 'tab-admin-equipe') korpoSafe('renderEquipeSetters', () => renderEquipeSetters());
      if (tabId === 'tab-admin-finances') window.KorpoRevenus?.relire();
      if (tabId === 'tab-admin-finances') korpoSafe('renderAdminFinances', () => renderAdminFinances());
      if (tabId === 'tab-admin-entreprises') korpoSafe('renderAdminEntreprises', () => renderAdminEntreprises());
      if (tabId === 'tab-admin-documents') korpoSafe('renderDocuments', () => window.renderDocuments());
      if (tabId === 'tab-admin-equipe') {
        korpoSafe('renderAdminEntreprises', () => renderAdminEntreprises());
        korpoSafe('renderAdminEquipe', () => renderAdminEquipe());
      }
    }

    // Clavier du téléphone ouvert : le chat prend la place qui reste, la zone d'écriture reste visible
    function ajusterChatAuClavier() {
      const vv = window.visualViewport, fond = document.getElementById('chat-modal-backdrop');
      if (!vv || !fond) return;
      const clavier = fond.contains(document.activeElement) && document.activeElement.tagName === 'TEXTAREA' && window.innerHeight - vv.height > 150;
      document.body.classList.toggle('kx-clavier', clavier);
      Object.assign(fond.style, clavier ? { top: `${vv.offsetTop}px`, height: `${vv.height}px`, bottom: 'auto' } : { top: '', height: '', bottom: '' });
    }
    window.visualViewport?.addEventListener('resize', ajusterChatAuClavier);
    window.visualViewport?.addEventListener('scroll', ajusterChatAuClavier);
    document.addEventListener('focusout', () => setTimeout(ajusterChatAuClavier, 50));

    let pageAvantChat = null; // où était la page derrière le chat
    function setChatBackgroundScrollLocked(locked) {
      if (locked && pageAvantChat === null) pageAvantChat = window.scrollY;
      if (!locked && pageAvantChat !== null) {
        // L'iPhone laisse parfois la page décalée dans le vide quand le clavier se referme : on la replace
        const retour = pageAvantChat;
        pageAvantChat = null;
        const replacer = () => {
          if (pageAvantChat !== null) return;
          const y = Math.min(retour, Math.max(0, document.documentElement.scrollHeight - window.innerHeight));
          // Un pixel aller-retour : l'iPhone ne redessine pas si on redemande la position où il se croit déjà
          window.scrollTo(0, y > 0 ? y - 1 : 1);
          window.scrollTo(0, y);
          ajusterChatAuClavier();
        };
        requestAnimationFrame(replacer);
        setTimeout(replacer, 400);
        setTimeout(replacer, 900); // le clavier peut finir de se refermer tard
      }
      document.documentElement.style.overflow = locked ? 'hidden' : '';
      document.body.style.overflow = locked ? 'hidden' : '';
      document.body.style.overscrollBehavior = locked ? 'none' : '';
    }

    window.openTeamChatModal = () => {
      const backdrop = document.getElementById('chat-modal-backdrop');
      if (!backdrop) return;
      window._chatOpenedPrevSeenTs = lastSeenChatTimestamp || '';
      backdrop.classList.remove('hidden');
      setChatBackgroundScrollLocked(true);
      activeChatTabOpen = true;
      markTeamChatAsRead();
      renderTeamChatFeed(true);
      refreshTeamChatMessages(true);
      if (currentProfile?.role !== 'setter') korpoSafe('loadTeamPhotos', () => loadTeamPhotos(true));
      setTimeout(() => {
        // Au doigt, le clavier ne s'ouvre qu'en touchant la zone d'écriture : lire le chat ne décale pas la page
        if (window.matchMedia('(pointer: fine)').matches) document.getElementById('chat-message-input')?.focus({ preventScroll: true });
      }, 120);
    };

    window.closeTeamChatModal = () => {
      if (activeChatTabOpen) {
        markTeamChatAsRead();
      }
      const backdrop = document.getElementById('chat-modal-backdrop');
      if (backdrop?.contains(document.activeElement)) document.activeElement.blur(); // referme le clavier du téléphone
      if (backdrop) backdrop.classList.add('hidden');
      setChatBackgroundScrollLocked(false);
      activeChatTabOpen = false;
    };
    window.addEventListener('pagehide', () => {
      if (activeChatTabOpen) markTeamChatAsRead();
    });

    document.getElementById('chat-modal-backdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'chat-modal-backdrop') closeTeamChatModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && activeChatTabOpen) closeTeamChatModal();
    });

