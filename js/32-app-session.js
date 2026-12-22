    document.getElementById('btn-reset-cfg')?.addEventListener('click', () => {
      localStorage.removeItem('korpo_sb_url');
      localStorage.removeItem('korpo_sb_key');
      showScreen('screen-config');
    });

    function restoreRememberedCredentials() {
      try {
        const raw = localStorage.getItem('korpo_saved_creds_v1');
        const emailEl = document.getElementById('login-email');
        const pwdEl = document.getElementById('login-password');
        const remEl = document.getElementById('login-remember');
        const forgetBtn = document.getElementById('btn-forget-saved-login');
        if (!raw || !emailEl || !pwdEl) return;
        const parsed = JSON.parse(raw);
        if (parsed.email) emailEl.value = parsed.email;
        if (parsed.pwd) { lsSet('korpo_saved_creds_v1', JSON.stringify({ email: parsed.email || '' })); } // purge d'un ancien mot de passe mémorisé
        if (remEl) remEl.checked = true;
        if (forgetBtn && parsed.email) forgetBtn.classList.remove('hidden');
      } catch (e) {}
    }

    document.getElementById('btn-toggle-pwd-vis')?.addEventListener('click', () => {
      const pwdEl = document.getElementById('login-password');
      if (!pwdEl) return;
      pwdEl.type = pwdEl.type === 'password' ? 'text' : 'password';
    });

    document.getElementById('btn-forget-saved-login')?.addEventListener('click', () => {
      localStorage.removeItem('korpo_saved_creds_v1');
      document.getElementById('login-email').value = '';
      document.getElementById('login-password').value = '';
      document.getElementById('login-remember').checked = false;
      document.getElementById('btn-forget-saved-login').classList.add('hidden');
      toast('Identifiants mémorisés effacés');
    });

    document.getElementById('login-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = document.getElementById('login-error');
      const submitBtn = document.getElementById('login-submit');
      errBox.classList.add('hidden');
      const email = document.getElementById('login-email').value.trim();
      const password = document.getElementById('login-password').value;
      const remember = document.getElementById('login-remember')?.checked;

      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Connexion en cours...';
      }

      try {
        const { data, error } = await sb.auth.signInWithPassword({ email, password });
        if (error) {
          errBox.textContent = `Échec de connexion : ${error.message}`;
          errBox.classList.remove('hidden');
          return;
        }

        if (remember) {
          try {
            lsSet('korpo_saved_creds_v1', JSON.stringify({ email })); // jamais le mot de passe
            document.getElementById('btn-forget-saved-login')?.classList.remove('hidden');
          } catch (err) {}
        } else {
          localStorage.removeItem('korpo_saved_creds_v1');
          document.getElementById('btn-forget-saved-login')?.classList.add('hidden');
        }

        if (data?.user) {
          showStartupSplash('Connexion réussie 👋', 'Préparation de votre espace Korpo...');
          await handleAuthenticatedUser(data.user);
        }
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Accéder au portail';
        }
      }
    });

    async function performAppLogout() {
      document.getElementById('user-menu-dropdown')?.classList.add('hidden');
      stopAdminBackgroundSync();
      currentUser = null;
      currentProfile = null;
      authLoadingUserId = null;
      kvReset();

      // Purger les jetons de session et caches sensibles locaux immédiatement pour garantir la confidentialité sur appareil partagé
      try {
        const sensitiveKeys = new Set([
          'korpo_sale_audit_v1', 'korpo_sale_trash_v1', 'korpo_sale_bonus_overrides_v1',
          'korpo_carried_over_sales_v1', 'korpo_rep_targets_v1', 'korpo_company_targets_meta_v1',
          'korpo_client_targets_v1', 'korpo_kpi_condensed_v1', 'korpo_kpi_monthly_rdv_v1',
          'korpo_daily_rdv_v1', 'korpo_kpi_team_snapshot_v1', 'korpo_kpi_store_v1',
          'korpo_sale_proofs_v1', 'korpo_red_phone_cfg_v1', 'korpo_archived_reps_v1',
          'korpo_archived_entreprises_v1'
        ]);
        Object.keys(localStorage).forEach(k => {
          if ((k.startsWith('sb-') && k.endsWith('-auth-token')) || sensitiveKeys.has(k) || k.startsWith('korpo_kv_migrated_')) {
            localStorage.removeItem(k);
          }
        });
        window._initialDataSynced = false;
        state = { representants: [], entreprises: [], clients: [], taux: [], ventes: [], mesVentes: [], classement: [] };
        kpiStore = {};
        kpiHebdoRows = [];
        teamChatMessages = [];
        saleProofsStore = {};
      } catch (e) {}

      window._loggingOutNow = true;
      try {
        if (sb && sb.auth) {
          await Promise.race([
            sb.auth.signOut({ scope: 'local' }),
            new Promise(res => setTimeout(res, 250))
          ]);
        }
      } catch (e) {} finally {
        window._loggingOutNow = false;
      }

      restoreRememberedCredentials();
      showScreen('screen-login');
      toast('Vous êtes déconnecté');
    }

    document.getElementById('btn-logout')?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      performAppLogout();
    });

    function setRefreshButtonSpinning(btnEl, isSpinning) {
      if (!btnEl) return;
      if (!document.getElementById('korpo-spin-keyframes')) {
        const st = document.createElement('style');
        st.id = 'korpo-spin-keyframes';
        st.textContent = '@keyframes korpoRefreshSpin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } } .korpo-spinning-icon { display: inline-block; animation: korpoRefreshSpin 0.75s linear infinite; transform-origin: center; }';
        document.head.appendChild(st);
      }
      const iconTarget = btnEl.querySelector('svg') || btnEl.querySelector('span') || btnEl;
      if (isSpinning) {
        btnEl.classList.add('opacity-80', 'cursor-wait');
        iconTarget.classList.add('korpo-spinning-icon', 'animate-spin');
      } else {
        btnEl.classList.remove('opacity-80', 'cursor-wait');
        iconTarget.classList.remove('korpo-spinning-icon', 'animate-spin');
      }
    }

    document.getElementById('btn-refresh')?.addEventListener('click', async () => {
      const btn = document.getElementById('btn-refresh');
      btn.disabled = true;
      setRefreshButtonSpinning(btn, true);
      const minSpinDelay = new Promise(res => setTimeout(res, 450));
      try {
        const [loaded] = await Promise.all([loadAllData(), minSpinDelay]);
        if (loaded !== false) toast('Données actualisées');
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        setRefreshButtonSpinning(btn, false);
        btn.disabled = false;
      }
    });

    const today = new Date();
    const currentMonthStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
    const currentDateStr = localYmd(today);
    if (document.getElementById('filter-rep-month')) document.getElementById('filter-rep-month').value = currentMonthStr;
    if (document.getElementById('filter-rep-start')) document.getElementById('filter-rep-start').value = `${currentMonthStr}-01`;
    if (document.getElementById('filter-rep-end')) document.getElementById('filter-rep-end').value = currentDateStr;
    document.getElementById('vente-date').value = currentDateStr;
    document.getElementById('vente-mois-comm').value = currentMonthStr;

    function getCurrentWeekBounds(refDate = new Date()) {
      const d = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
      const dayOfWeek = d.getDay(); // 0 = dimanche, 1 = lundi
      const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
      const monday = new Date(d);
      monday.setDate(d.getDate() + diffToMonday);
      const sunday = new Date(monday);
      sunday.setDate(monday.getDate() + 6);
      return { start: localYmd(monday), end: localYmd(sunday) };
    }

    function getQuarterForMonth(ym) {
      if (!ym || ym.length < 7) return null;
      const y = ym.slice(0, 4);
      const m = parseInt(ym.slice(5, 7), 10);
      if (isNaN(m)) return null;
      return `${y}-Q${Math.ceil(m / 3)}`;
    }

    function readPeriodFilterState(prefix) {
      const mode = document.getElementById(`${prefix}-period`)?.value || 'all';
      const monthVal = document.getElementById(`${prefix}-month`)?.value || currentMonthStr;
      const dateVal = document.getElementById(`${prefix}-date`)?.value || currentDateStr;
      const startVal = document.getElementById(`${prefix}-start`)?.value || `${currentMonthStr}-01`;
      const endVal = document.getElementById(`${prefix}-end`)?.value || currentDateStr;
      const weekBounds = getCurrentWeekBounds(today);
      const currentQuarter = getQuarterForMonth(currentMonthStr);
      const currentYear = String(today.getFullYear());

      let label = 'Cumul global (Toutes les périodes)';
      let singleMonth = '';
      if (mode === 'this_week') label = `Cette semaine (${formatDateLabelFr(weekBounds.start)} → ${formatDateLabelFr(weekBounds.end)})`;
      else if (mode === 'this_month') { label = `Ce mois-ci (${formatYearMonthLabelFr(currentMonthStr)})`; singleMonth = currentMonthStr; }
      else if (mode === 'this_quarter') label = `Ce trimestre (${currentQuarter.replace('-Q', ' • T')})`;
      else if (mode === 'this_year') label = `Cette année (${currentYear})`;
      else if (mode === 'future') label = `Vue Futur (Dates à venir > ${formatDateLabelFr(currentDateStr)})`;
      else if (mode === 'specific_month') { label = formatYearMonthLabelFr(monthVal); singleMonth = monthVal; }
      else if (mode === 'specific_date') { label = formatDateLabelFr(dateVal); singleMonth = dateVal ? dateVal.slice(0, 7) : ''; }
      else if (mode === 'custom_range') {
        const s = startVal <= endVal ? startVal : endVal;
        const e = startVal <= endVal ? endVal : startVal;
        label = `Du ${formatDateLabelFr(s)} au ${formatDateLabelFr(e)}`;
        if (s && e && s.slice(0, 7) === e.slice(0, 7)) singleMonth = s.slice(0, 7);
      }

      return { mode, monthVal, dateVal, startVal, endVal, weekBounds, currentQuarter, currentYear, label, singleMonth };
    }

