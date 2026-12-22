    // =========================================================================
    // RECHERCHE GLOBALE CLIENT DEPUIS L'EN-TÊTE (LOUPE)
    // =========================================================================
    window.openGlobalClientSearch = () => {
      const modal = document.getElementById('global-client-search-modal');
      const input = document.getElementById('global-client-search-input');
      if (!modal || !input) return;
      modal.classList.remove('hidden');
      input.value = '';
      renderGlobalClientSearchResults('');
      setTimeout(() => input.focus(), 60);
    };

    window.closeGlobalClientSearch = () => {
      const modal = document.getElementById('global-client-search-modal');
      if (modal) modal.classList.add('hidden');
    };

    function getAllSearchableSalesForCurrentUser() {
      const isAdmin = currentProfile?.role === 'admin';
      const source = isAdmin ? (state.ventes || []) : (state.mesVentes || []);
      return source.map(v => {
        const cli = v.client_nom || state.clients.find(c => String(c.id) === String(v.client_id))?.nom || '—';
        const ent = v.entreprise_nom || state.entreprises.find(e => String(e.id) === String(v.entreprise_id))?.nom || '—';
        const rep = v.rep_nom || state.representants.find(r => String(r.id) === String(v.representant_id))?.nom || '—';
        const commVal = isAdmin ? Number(v.commission_olivier || 0) : Number(v.commission_rep || 0);
        return {
          ...v,
          _cli: cli,
          _ent: ent,
          _rep: rep,
          _comm: commVal
        };
      }).sort((a, b) => String(b.date_vente || '').localeCompare(String(a.date_vente || '')));
    }

    function renderGlobalClientSearchResults(rawQuery) {
      const box = document.getElementById('global-client-search-results');
      const countEl = document.getElementById('global-client-search-count');
      if (!box) return;

      const q = String(rawQuery || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
      const all = getAllSearchableSalesForCurrentUser();

      const matches = !q
        ? all.slice(0, 12)
        : all.filter(v => {
            const hay = `${v._cli} ${v._ent} ${v._rep} ${v.note || ''} ${v.date_vente || ''}`
              .toLowerCase()
              .normalize('NFD')
              .replace(/[̀-ͯ]/g, '');
            return hay.includes(q);
          }).slice(0, 30);

      if (countEl) {
        countEl.textContent = q
          ? `${matches.length} dossier(s) trouvé(s)`
          : `${all.length} dossier(s) au total`;
      }

      if (!matches.length) {
        box.innerHTML = `<div class="p-8 text-center text-xs text-slate-400">Aucun client ou dossier ne correspond à « ${esc(rawQuery)} ».</div>`;
        return;
      }

      const isAdmin = currentProfile?.role === 'admin';
      box.innerHTML = matches.map(v => {
        const isSuivi = (v.note || '').toUpperCase().includes('[SUIVI]');
        const cleanNote = cleanDisplaySaleNote(v.note);
        return `
          <button type="button" data-nav-sale-id="${v.id}" onclick="navigateToSaleRecord('${escJs(v.id)}')" style="touch-action: manipulation; -webkit-tap-highlight-color: transparent;" class="w-full text-left p-3.5 sm:px-5 hover:bg-indigo-50/70 active:bg-indigo-100/70 transition flex items-center justify-between gap-3 cursor-pointer">
            <div class="min-w-0 space-y-1">
              <div class="flex items-center flex-wrap gap-1.5">
                ${entBadge(v._ent)}
                <span class="font-extrabold text-sm text-slate-900 truncate">${esc(v._cli)}</span>
              </div>
              <div class="flex items-center flex-wrap gap-1.5 text-[11px] text-slate-500">
                <span class="font-semibold text-slate-700">${esc(v.date_vente || '—')}</span>
                ${isAdmin ? `<span>•</span><span class="font-semibold text-indigo-600">${esc(v._rep)}</span>` : ''}
                <span>•</span>
                <span class="px-1.5 py-0.2 text-[10px] font-extrabold rounded border ${isSuivi ? 'bg-purple-50 text-purple-700 border-purple-200' : 'bg-sky-50 text-sky-700 border-sky-200'}">${isSuivi ? 'SUIVI' : 'OTS'}</span>
                <span class="px-1.5 py-0.2 text-[10px] font-bold rounded-full ${v.statut_depot === 'depot_recu' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}">${v.statut_depot === 'depot_recu' ? (isNoDepositSale(v) ? 'Sans dépôt requis' : 'Dépôt reçu') : 'À confirmer'}</span>
                ${cleanNote ? `<span class="text-slate-400 truncate max-w-[160px]">• ${esc(cleanNote)}</span>` : ''}
              </div>
            </div>
            <div class="text-right shrink-0 tabular-nums">
              <div class="text-sm font-extrabold text-slate-900">${fmtMoney(v.valeur)}</div>
              <div class="text-[11px] font-bold text-emerald-600">+ ${fmtMoney(v._comm)}</div>
              <div class="text-[10px] font-bold text-indigo-600 mt-0.5">Ouvrir la fiche →</div>
            </div>
          </button>
        `;
      }).join('');
    }

    window._globalClientFilterQuery = '';
    function showActiveClientSearchBanner(cliNom) {
      let bar = document.getElementById('active-global-client-filter-bar');
      if (!cliNom) {
        if (bar) bar.remove();
        return;
      }
      if (!bar) {
        bar = document.createElement('div');
        bar.id = 'active-global-client-filter-bar';
        bar.className = 'fixed bottom-20 sm:bottom-6 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-full bg-slate-900 text-white text-xs font-bold shadow-2xl border border-indigo-400/50 flex items-center gap-2.5 no-print';
        document.body.appendChild(bar);
      }
      bar.innerHTML = `<span>🔍 Client : <strong class="text-emerald-300">${esc(cliNom)}</strong></span><button type="button" onclick="clearGlobalClientFilter()" class="px-2 py-0.5 rounded-full bg-white/15 hover:bg-white/25 text-[11px] font-extrabold transition">Tout afficher ✕</button>`;
    }

    window.clearGlobalClientFilter = () => {
      window._globalClientFilterQuery = '';
      showActiveClientSearchBanner('');
      korpoSafe('renderMesVentes', () => renderMesVentes());
      if (currentProfile?.role === 'admin') korpoSafe('renderAdminVentes', () => renderAdminVentes());
    };

    window.navigateToSaleRecord = (saleId) => {
      const sid = String(saleId);
      closeGlobalClientSearch();
      if (document.activeElement && typeof document.activeElement.blur === 'function') {
        document.activeElement.blur();
      }

      const isAdmin = currentProfile?.role === 'admin';
      const v = (isAdmin ? state.ventes : state.mesVentes).find(x => String(x.id) === sid)
        || (state.mesVentes || []).find(x => String(x.id) === sid)
        || (state.ventes || []).find(x => String(x.id) === sid);
      if (!v) return;

      const cliNom = v.client_nom || state.clients.find(c => String(c.id) === String(v.client_id))?.nom || '';

      window._globalClientFilterQuery = cliNom;
      showActiveClientSearchBanner(cliNom);

      if (isAdmin) {
        switchTab('tab-admin-ventes');
        const rIn = document.getElementById('admin-filter-rep');
        const eIn = document.getElementById('admin-filter-ent');
        const pIn = document.getElementById('admin-filter-period');
        const stIn = document.getElementById('admin-filter-statut');
        if (rIn) rIn.value = '';
        if (eIn) eIn.value = '';
        if (pIn) pIn.value = 'all';
        if (stIn) stIn.value = '';
        if (typeof syncPeriodInputsVisibility === 'function') syncPeriodInputsVisibility('admin-filter', false);
        korpoSafe('renderAdminVentes', () => renderAdminVentes());
      } else {
        switchTab('tab-mes-ventes');
        const stIn = document.getElementById('filter-rep-statut');
        const pIn = document.getElementById('filter-rep-period');
        if (stIn) stIn.value = '';
        if (pIn) pIn.value = 'all';
        if (typeof syncPeriodInputsVisibility === 'function') syncPeriodInputsVisibility('filter-rep', false);
        korpoSafe('renderMesVentes', () => renderMesVentes());
      }

      // Défiler jusqu'à la fiche exacte du client et l'illuminer (Desktop & Mobile)
      const scrollToExactCard = () => {
        const isMobile = window.innerWidth < 768;
        const containerSel = isAdmin
          ? (isMobile ? '#mobile-admin-ventes-cards' : '#tbody-admin-ventes')
          : (isMobile ? '#mobile-mes-ventes-cards' : '#tbody-mes-ventes');
        const container = document.querySelector(containerSel);
        const exactEl = container?.querySelector(`[data-sale-id="${sid}"]`) || container?.firstElementChild;
        if (!exactEl) return;

        const headerEl = document.querySelector('#screen-app header');
        const headerOffset = (headerEl ? headerEl.offsetHeight : 112) + 16;
        const rect = exactEl.getBoundingClientRect();
        const targetY = window.scrollY + rect.top - headerOffset;
        try {
          window.scrollTo({ top: Math.max(0, targetY), behavior: 'smooth' });
        } catch (e) {
          window.scrollTo(0, Math.max(0, targetY));
        }

        exactEl.classList.add('ring-2', 'ring-emerald-500', 'bg-emerald-50/60');
        setTimeout(() => {
          exactEl.classList.remove('ring-2', 'ring-emerald-500', 'bg-emerald-50/60');
        }, 2600);
      };

      setTimeout(scrollToExactCard, 150);
      setTimeout(scrollToExactCard, 500);
    };

