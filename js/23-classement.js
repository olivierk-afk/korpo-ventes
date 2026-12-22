    function wbKeyFromDate(ymd) {
      return String(ymd || currentDateStr);
    }

    window.closeWeeklyDigestModal = () => {
      document.getElementById('weekly-digest-modal')?.classList.add('hidden');
    };

    window.copyWeeklyDigestText = async () => {
      const txt = formatWeeklyDigestPlainText(buildWeeklyDigestSnapshot());
      try {
        await navigator.clipboard.writeText(txt);
        toast('Bilan hebdomadaire copié dans le presse-papiers 📋');
      } catch (e) {
        toast('Impossible de copier automatiquement', 'error');
      }
    };

    window.publishWeeklyDigestToTeamChat = async () => {
      const snap = buildWeeklyDigestSnapshot();
      const topLine = snap.repRanking.length
        ? snap.repRanking.slice(0, 3).map((r, i) => `${['🥇', '🥈', '🥉'][i]} ${r.nom} (${fmtMoney0(r.vol)})`).join(' • ')
        : 'Aucune vente enregistrée cette semaine';
      const msg = `📊 Bilan de la semaine (${formatDateLabelFr(snap.wb.start)} → ${formatDateLabelFr(snap.wb.end)}) : ${fmtMoney0(snap.weekVol)} signés (${snap.weekSales.length} dossiers) ! Podium : ${topLine} 🚀`;
      const inputEl = document.getElementById('chat-message-input');
      const formEl = document.getElementById('form-team-chat');
      if (inputEl && formEl) {
        inputEl.value = msg;
        formEl.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
        closeWeeklyDigestModal();
        toast('Bilan publié dans Korpo Top Earner 🏆');
      }
    };

    window.sendWeeklyDigestEmail = () => {
      const snap = buildWeeklyDigestSnapshot();
      const body = formatWeeklyDigestPlainText(snap);
      const subject = `Bilan hebdomadaire Korpo Solutions — Semaine du ${formatDateLabelFr(snap.wb.start)}`;
      const adminEmail = currentProfile?.courriel || '';
      window.open(`mailto:${encodeURIComponent(adminEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`, '_blank');
    };

    function maybeTriggerFridayWeeklyDigest() {
      if (!currentProfile || currentProfile.role !== 'admin') return;
      if (localStorage.getItem('korpo_weekly_digest_auto_friday_v1') === '0') return;
      const now = new Date();
      const isFridayAfter5pm = now.getDay() === 5 && now.getHours() >= 17;
      if (!isFridayAfter5pm) return;
      const wb = getCurrentWeekBounds(now);
      const seenKey = `korpo_weekly_digest_shown_${wbKeyFromDate(wb.start)}`;
      if (localStorage.getItem(seenKey) === '1') return;
      setTimeout(() => openWeeklyDigestModal(), 900);
    }

    function renderMesVentes() {
      syncCommDisplayModeButtons();
      syncRedPhoneUI();
      renderDailyRdvTrackerCard();
      const isAdmin = currentProfile.role === 'admin';
      const periodState = readPeriodFilterState('filter-rep');
      const futureQuickBtn = document.getElementById('btn-rep-future-comm');
      if (futureQuickBtn) {
        const isFutureActive = periodState.mode === 'future';
        futureQuickBtn.className = isFutureActive
          ? 'w-full sm:w-auto px-3.5 py-2 text-xs font-extrabold text-white bg-emerald-600 hover:bg-emerald-700 border border-emerald-600 rounded-xl transition flex items-center justify-center gap-1.5 shadow-xs'
          : 'w-full sm:w-auto px-3.5 py-2 text-xs font-extrabold text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded-xl transition flex items-center justify-center gap-1.5 shadow-2xs';
      }
      const statutFilter = document.getElementById('filter-rep-statut')?.value || '';
      const scopeSelEl = document.getElementById('filter-admin-scope');
      if (scopeSelEl && !isAdmin) scopeSelEl.classList.add('hidden');
      const scopeFilter = (isAdmin && scopeSelEl) ? scopeSelEl.value : 'all';
      const q = String(window._globalClientFilterQuery || '').trim().toLowerCase();
      const currentYear = new Date().getFullYear().toString();

      const isInspectingRep = isAdmin && typeof scopeFilter === 'string' && scopeFilter.startsWith('rep:');
      const inspectedRepId = isInspectingRep ? scopeFilter.slice(4) : null;
      const inspectedRepObj = isInspectingRep
        ? state.representants.find(r => String(r.id) === inspectedRepId)
        : null;
      const showRepCol = isAdmin && !isInspectingRep;
      const thRepColEl = document.getElementById('th-rep-col');
      if (thRepColEl) thRepColEl.classList.toggle('hidden', !showRepCol);
      const thRepCommColEl = document.getElementById('th-rep-comm-col');
      if (thRepCommColEl) thRepCommColEl.classList.toggle('hidden', !showRepCol);

      const subtitleEl = document.getElementById('mes-ventes-subtitle');
      const commCardTitleEl = document.getElementById('kpi-rep-comm-mois')?.parentElement?.querySelector('span');
      if (isInspectingRep && inspectedRepObj) {
        if (subtitleEl) subtitleEl.textContent = `Vue miroir de ${inspectedRepObj.nom} — ses ventes, ses commissions et ses objectifs`;
        if (commCardTitleEl) commCardTitleEl.textContent = `Commission de ${inspectedRepObj.nom} (Période)`;
      } else {
        if (subtitleEl) subtitleEl.textContent = activeMobilePersonalView === 'commissions'
          ? (isAdmin ? 'Vos commissions directes et d’équipe, paiements reçus et soldes à venir' : 'Vos gains confirmés, paiements reçus et soldes à venir')
          : (isAdmin ? 'Vos ventes directes et le suivi des dossiers de l’équipe' : 'Suivi confidentiel de vos dossiers fermés et de vos dépôts');
        if (commCardTitleEl) commCardTitleEl.textContent = 'Ma commission (Période)';
      }

      const scopeFilteredAll = isInspectingRep
        ? state.ventes
            .filter(v => String(v.representant_id) === inspectedRepId)
            .map(v => ({
              ...v,
              client_nom: state.clients.find(c => c.id === v.client_id)?.nom || '—',
              entreprise_nom: state.entreprises.find(e => e.id === v.entreprise_id)?.nom || '—',
              rep_nom: inspectedRepObj?.nom || '—',
              commission_rep: Number(v.commission_rep || 0)
            }))
        : state.mesVentes.filter(v => {
            if (isAdmin && scopeFilter === 'direct' && v.representant_id !== currentProfile.id) return false;
            return true;
          });

      renderRepDepositReminderBanner(scopeFilteredAll, isAdmin, isInspectingRep);

      const allFutureRepSales = scopeFilteredAll.filter(v => Boolean(getSaleTargetFutureMonth(v)));
      const repFutureBadge = document.getElementById('rep-future-comm-badge');
      const repFutureBtn = document.getElementById('btn-rep-future-comm');
      if (repFutureBadge) repFutureBadge.textContent = String(allFutureRepSales.length);
      if (repFutureBtn) {
        const isRepFuture = periodState.mode === 'future';
        repFutureBtn.className = isRepFuture
          ? 'w-full sm:w-auto px-3.5 py-2 text-xs font-extrabold text-white bg-emerald-600 hover:bg-emerald-700 border border-emerald-600 rounded-xl transition flex items-center justify-center gap-1.5 shadow-sm ring-2 ring-emerald-400/40'
          : 'w-full sm:w-auto px-3.5 py-2 text-xs font-extrabold text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded-xl transition flex items-center justify-center gap-1.5 shadow-2xs';
        if (repFutureBadge) {
          repFutureBadge.className = isRepFuture
            ? 'px-1.5 py-0.2 text-[10px] font-extrabold rounded-full bg-white text-emerald-800 tabular-nums'
            : 'px-1.5 py-0.2 text-[10px] font-extrabold rounded-full bg-emerald-600 text-white tabular-nums';
        }
      }

      const filtered = scopeFilteredAll.filter(v => {
        const inSelectedPeriod = activeMobilePersonalView === 'commissions'
          ? matchesSalePeriod(v, periodState, true)
          : (matchesSalePeriod(v, periodState, false) || matchesSalePeriod(v, periodState, true));
        if (!inSelectedPeriod) return false;
        if (statutFilter === 'en_attente' && v.statut_depot === 'depot_recu' && v.statut_paiement === 'paye') return false;
        if (statutFilter === 'depot_attente' && v.statut_depot !== 'a_confirmer') return false;
        if (statutFilter === 'non_paye' && v.statut_paiement !== 'non_paye') return false;
        if (statutFilter === 'paye' && v.statut_paiement !== 'paye') return false;
        if (q && !(v.client_nom || '').toLowerCase().includes(q) && !(v.entreprise_nom || '').toLowerCase().includes(q) && !(v.rep_nom || '').toLowerCase().includes(q)) return false;
        return true;
      });

      updateSortIndicators('mes', ['date_vente', 'entreprise_nom', 'client_nom', 'rep_nom', 'valeur', 'commission_rep', 'statut_depot', 'statut_paiement'], mesVentesSort);
      filtered.sort((a, b) => {
        const col = mesVentesSort.col;
        const dir = mesVentesSort.dir;
        if (col === 'valeur' || col === 'commission_rep') {
          return compareSaleValues(a[col], b[col], dir, true);
        }
        if (col === 'date_vente') {
          const cmp = compareSaleValues(a.date_vente, b.date_vente, dir, false);
          if (cmp !== 0) return cmp;
          const cmpCreated = compareSaleValues(a.created_at || '', b.created_at || '', dir, false);
          if (cmpCreated !== 0) return cmpCreated;
          return compareSaleValues(a.id || '', b.id || '', dir, false);
        }
        return compareSaleValues(a[col], b[col], dir, false);
      });

      const yearSales = scopeFilteredAll.filter(v => getSaleStatsMonth(v).startsWith(currentYear));
      const isConfirmedOnly = commDisplayMode === 'confirme';

      // Comptabiliser chaque dossier uniquement dans sa période active
      const statsPeriodSales = filtered;
      const carriedInPeriodCount = statsPeriodSales.filter(v => v._carriedOverFrom).length;

      const filteredConfirmed = filtered.filter(v => v.statut_depot === 'depot_recu');
      const statsPeriodConfirmed = statsPeriodSales.filter(v => v.statut_depot === 'depot_recu');
      const yearConfirmed = yearSales.filter(v => v.statut_depot === 'depot_recu');

      const commPeriodVendu = statsPeriodSales.reduce((s, v) => s + Number(v.commission_rep), 0);
      const commPeriodConfirme = filteredConfirmed.reduce((s, v) => s + Number(v.commission_rep), 0);
      const activePeriodSales = isConfirmedOnly ? filteredConfirmed : statsPeriodSales;
      const commPeriod = isConfirmedOnly ? commPeriodConfirme : commPeriodVendu;
      const paidPeriod = activePeriodSales.filter(v => v.statut_paiement === 'paye').reduce((s, v) => s + Number(v.commission_rep), 0);

      const commYearVendu = yearSales.reduce((s, v) => s + Number(v.commission_rep), 0);
      const commYearConfirme = yearConfirmed.reduce((s, v) => s + Number(v.commission_rep), 0);
      const activeYearSales = isConfirmedOnly ? yearConfirmed : yearSales;
      const commYear = isConfirmedOnly ? commYearConfirme : commYearVendu;
      const paidYear = activeYearSales.filter(v => v.statut_paiement === 'paye').reduce((s, v) => s + Number(v.commission_rep), 0);

      const signedInPeriodSales = periodState.mode === 'all'
        ? statsPeriodSales
        : statsPeriodSales.filter(v => matchesSalePeriod(v, periodState, false));
      const movedInMesSales = periodState.mode === 'all'
        ? []
        : statsPeriodSales.filter(v => !matchesSalePeriod(v, periodState, false) && matchesSalePeriod(v, periodState, true));
      const movedOutMesSales = signedInPeriodSales.filter(v => {
        const saleYm = (v.date_vente || '').trim().slice(0, 7);
        const statsYm = getSaleStatsMonth(v);
        if (!saleYm || !statsYm || saleYm === statsYm) return false;
        if (periodState.mode === 'all') return true;
        return !matchesSalePeriod(v, periodState, true);
      });

      const periodSalesTotal = signedInPeriodSales.reduce((s, v) => s + Number(v.valeur || 0), 0);
      const periodConfirmedTotal = signedInPeriodSales.filter(v => v.statut_depot === 'depot_recu').reduce((s, v) => s + Number(v.valeur || 0), 0);
      const movedOutMesTotal = movedOutMesSales.reduce((s, v) => s + Number(v.valeur || 0), 0);
      const movedInMesTotal = movedInMesSales.reduce((s, v) => s + Number(v.valeur || 0), 0);
      const billableMesSales = statsPeriodSales.filter(v => matchesSalePeriod(v, periodState, true));
      const billableMesTotal = Math.round(billableMesSales.reduce((s, v) => s + Number(v.valeur || 0), 0) * 100) / 100;

      document.getElementById('kpi-rep-ventes-mois').textContent = fmtMoney(periodSalesTotal);
      document.getElementById('kpi-rep-count-mois').textContent = `${signedInPeriodSales.length} contrat(s)${movedInMesSales.length > 0 ? ` + ${movedInMesSales.length} reporté(s)` : ''}`;
      const elMoisConf = document.getElementById('kpi-rep-ventes-mois-confirme');
      if (elMoisConf) elMoisConf.textContent = fmtMoney(periodConfirmedTotal);
      const elMoisMoved = document.getElementById('kpi-rep-ventes-mois-deplace');
      const elMoisMovedRow = document.getElementById('kpi-rep-ventes-mois-deplace-row');
      if (elMoisMoved) {
        const parts = [];
        if (movedOutMesSales.length > 0) parts.push(`- ${fmtMoney(movedOutMesTotal)} (${movedOutMesSales.length})`);
        if (movedInMesSales.length > 0) parts.push(`+ ${fmtMoney(movedInMesTotal)} (${movedInMesSales.length})`);
        elMoisMoved.textContent = parts.length ? parts.join(' • ') : `0,00 $ (0)`;
      }
      if (elMoisMovedRow) elMoisMovedRow.classList.remove('hidden');
      const elMoisFacturable = document.getElementById('kpi-rep-ventes-mois-facturable');
      if (elMoisFacturable) elMoisFacturable.textContent = `${fmtMoney(billableMesTotal)} (${billableMesSales.length})`;

      updatePersonalGoalProgressBar(periodState, scopeFilter);

      document.getElementById('kpi-rep-comm-mois').textContent = fmtMoney(commPeriod);
      const elSubMois = document.getElementById('kpi-rep-comm-mois-sublabel');
      if (elSubMois) elSubMois.textContent = isConfirmedOnly ? 'Sur total confirmé (Dépôt reçu)' : 'Sur total vendu';
      const elMoisVendu = document.getElementById('kpi-rep-comm-mois-vendu');
      if (elMoisVendu) elMoisVendu.textContent = fmtMoney(commPeriodVendu);
      const elMoisConfComm = document.getElementById('kpi-rep-comm-mois-confirme');
      if (elMoisConfComm) elMoisConfComm.textContent = fmtMoney(commPeriodConfirme);
      document.getElementById('kpi-rep-paid-split').textContent = `Payé : ${fmtMoney(paidPeriod)} • À venir : ${fmtMoney(Math.max(0, commPeriod - paidPeriod))}`;

      document.getElementById('kpi-rep-ventes-annee').textContent = fmtMoney(yearSales.reduce((s, v) => s + Number(v.valeur), 0));
      const elAnneeConf = document.getElementById('kpi-rep-ventes-annee-confirme');
      if (elAnneeConf) elAnneeConf.textContent = fmtMoney(yearConfirmed.reduce((s, v) => s + Number(v.valeur), 0));

      document.getElementById('kpi-rep-comm-annee').textContent = fmtMoney(commYear);
      const elSubAnnee = document.getElementById('kpi-rep-comm-annee-sublabel');
      if (elSubAnnee) elSubAnnee.textContent = isConfirmedOnly ? 'Sur total confirmé (Dépôt reçu)' : 'Sur total vendu';
      const elAnneeVendu = document.getElementById('kpi-rep-comm-annee-vendu');
      if (elAnneeVendu) elAnneeVendu.textContent = fmtMoney(commYearVendu);
      const elAnneeConfComm = document.getElementById('kpi-rep-comm-annee-confirme');
      if (elAnneeConfComm) elAnneeConfComm.textContent = fmtMoney(commYearConfirme);
      document.getElementById('kpi-rep-annee-paid-split').textContent = `Payé : ${fmtMoney(paidYear)} • À venir : ${fmtMoney(Math.max(0, commYear - paidYear))}`;

      const tbody = document.getElementById('tbody-mes-ventes');
      const tbodyComm = document.getElementById('tbody-mes-commissions');
      const mobileCardsBox = document.getElementById('mobile-mes-ventes-cards');
      const mobileCommCardsBox = document.getElementById('mobile-mes-commissions-cards');
      if (!filtered.length) {
        tbody.innerHTML = `<tr><td colspan="${showRepCol ? 6 : 5}" class="py-12 text-center text-sm text-slate-400">Aucune vente enregistrée pour cette période.</td></tr>`;
        if (tbodyComm) {
          tbodyComm.innerHTML = `<tr><td colspan="${showRepCol ? 7 : 6}" class="py-12 text-center text-sm text-slate-400">Aucune commission enregistrée pour cette période.</td></tr>`;
        }
        if (mobileCardsBox) {
          mobileCardsBox.innerHTML = `<div class="bg-white rounded-2xl border border-slate-200/80 p-8 text-center text-xs text-slate-400">Aucune vente enregistrée pour cette période.</div>`;
        }
        if (mobileCommCardsBox) {
          mobileCommCardsBox.innerHTML = `<div class="bg-white rounded-2xl border border-slate-200/80 p-8 text-center text-xs text-slate-400">Aucune commission enregistrée pour cette période.</div>`;
        }
        applyMobilePersonalSplitLayout();
        return;
      }

      if (mobileCardsBox) {
        mobileCardsBox.innerHTML = filtered.map(v => {
          const isSuivi = (v.note || '').toUpperCase().includes('[SUIVI]');
          const locked = isMonthClosed(v.mois_commission);
          const canToggleKpi = !locked && (isAdmin || (v.statut_depot === 'a_confirmer' && v.statut_paiement !== 'paye'));
          const canDelete = isAdmin && !locked && v.statut_depot === 'a_confirmer' && v.statut_paiement !== 'paye';
          const proofSrc = getProofForSale(v);
          const cleanNote = cleanDisplaySaleNote(v.note);
          const hitRow = isHitSale(v);
          return `
            <div data-sale-id="${v.id}" class="bg-white rounded-2xl border ${hitRow ? 'border-rose-300 bg-rose-50/20' : (locked ? 'border-slate-300/90 bg-slate-50/40' : 'border-slate-200/80')} p-4 shadow-xs space-y-3">
              <div class="flex items-start justify-between gap-2">
                <div class="space-y-1 min-w-0">
                  <div class="flex items-center flex-wrap gap-1.5">
                    ${entBadge(v.entreprise_nom)}
                    ${locked ? `<span class="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-extrabold rounded-md bg-slate-800 text-amber-300 border border-slate-700" title="Mois clôturé après l'envoi du relevé">${ventesIco('cadenas')} Clôturée</span>` : ''}
                    ${hitBadgeHtml(v)}
                    ${canToggleKpi
                      ? `<button type="button" onclick="toggleVenteKpiType('${escJs(v.id)}')" class="px-1.5 py-0.5 text-[10px] font-extrabold rounded-md border ${isSuivi ? 'bg-purple-50 text-purple-700 border-purple-200' : 'bg-sky-50 text-sky-700 border-sky-200'}">${isSuivi ? 'SUIVI' : 'OTS'}</button>`
                      : `<span class="px-1.5 py-0.5 text-[10px] font-extrabold rounded-md border ${isSuivi ? 'bg-purple-50 text-purple-700 border-purple-200' : 'bg-sky-50 text-sky-700 border-sky-200'}">${isSuivi ? 'SUIVI' : 'OTS'}</span>`
                    }
                    <span class="text-[11px] font-medium text-slate-400">${esc(v.date_vente)}</span>
                  </div>
                  <div class="font-extrabold text-sm text-slate-900 truncate">${esc(v.client_nom)}</div>
                  ${isAdmin ? `<div class="text-[11px] font-semibold text-indigo-600">Rep : ${esc(v.rep_nom || '—')}</div>` : ''}
                  ${cleanNote ? `<div class="text-[11px] text-slate-400 truncate">${esc(cleanNote)}</div>` : ''}
                  ${v._carriedOverFrom ? `<span class="inline-block px-1.5 py-0.5 text-[10px] font-bold rounded-md bg-amber-50 text-amber-800 border border-amber-200">${ventesIco('fleche')} Transférée de ${esc(v._carriedOverFrom)}</span>` : ''}
                </div>
                <div class="text-right shrink-0 tabular-nums">
                  <div class="text-base font-extrabold text-slate-900">${fmtMoney(v.valeur)}</div>
                  <div class="text-[10px] font-semibold text-slate-400">Montant vente</div>
                </div>
              </div>
              <div class="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                <div class="flex items-center flex-wrap gap-1.5">
                  <span class="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-full ${v.statut_depot === 'depot_recu' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}">
                    ${v.statut_depot === 'depot_recu' ? (isNoDepositSale(v) ? '✓ Sans dépôt requis' : '✓ Dépôt reçu') : '⏳ À confirmer'}
                  </span>
                  ${agingBadgeForDeposit(v)}
                </div>
                <div class="flex items-center gap-1.5">
                  ${proofSrc
                    ? `<button type="button" onclick="openProofModal('${escJs(v.id)}')" class="px-2 py-1 text-[11px] font-bold rounded-lg bg-indigo-50 text-indigo-700">${ventesIco('photo')} Preuve</button>`
                    : `<label class="cursor-pointer px-2 py-1 text-[11px] font-semibold rounded-lg bg-slate-100 text-slate-700">${ventesIco('plus')}${ventesIco('photo')}<input type="file" accept="image/*" class="sr-only" onchange="attachProofToExistingSale('${escJs(v.id)}', this.files[0])" /></label>`
                  }
                  <button type="button" onclick="openSaleAuditModal('${escJs(v.id)}')" class="px-2 py-1 text-[11px] font-semibold rounded-lg bg-slate-100 text-slate-700">${ventesIco('histo')}</button>
                  ${locked
                    ? `<button type="button" onclick="toast('🔒 Vente verrouillée : le relevé mensuel a été envoyé et le mois est clôturé.')" title="Vente verrouillée (mois clôturé)" class="px-2 py-1 text-[11px] font-extrabold rounded-lg bg-slate-800 text-amber-300">${ventesIco('cadenas')}</button>`
                    : (canDelete ? `<button type="button" onclick="deleteVente('${escJs(v.id)}')" class="px-2 py-1 text-[11px] font-semibold rounded-lg bg-rose-50 text-rose-600">Suppr.</button>` : '')
                  }
                </div>
              </div>
            </div>
          `;
        }).join('');
      }

      if (mobileCommCardsBox) {
        mobileCommCardsBox.innerHTML = filtered.map(v => {
          const baseR = getRateForSale(v.representant_id, v.entreprise_id, v.client_id);
          const diff = baseR ? Math.max(0, Number(v.taux_rep_applique) - Number(baseR.taux)) : 0.01;
          const myCommVal = Number(v.commission_rep || 0);
          const repCommVal = Number(v._repCommAmount || 0);
          const showTeamRepSub = isAdmin && !isInspectingRep && String(v.representant_id) !== String(currentProfile.id) && repCommVal !== 0;
          return `
            <div class="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs space-y-3">
              <div class="space-y-1 min-w-0">
                <div class="flex items-center flex-wrap gap-1.5">
                  ${entBadge(v.entreprise_nom)}
                  ${isMonthClosed(v.mois_commission) ? `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-extrabold rounded-md bg-slate-800 text-amber-300">${ventesIco('cadenas')} Clôturée</span>` : ''}
                  <span class="text-[11px] font-medium text-slate-400">${esc(v.date_vente)} (${esc(v.mois_commission)})</span>
                </div>
                <div class="font-extrabold text-sm text-slate-900 truncate">${esc(v.client_nom)}</div>
                ${isAdmin ? `<div class="text-[11px] font-semibold text-indigo-600">Rep : ${esc(v.rep_nom || '—')}</div>` : ''}
              </div>

              <div class="grid grid-cols-2 gap-2.5 p-2.5 rounded-xl bg-slate-50/90 border border-slate-200/70 tabular-nums">
                <div>
                  <div class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Montant vente</div>
                  <div class="text-sm font-extrabold text-slate-800 mt-0.5">${fmtMoney(v.valeur)}</div>
                </div>
                <div class="text-right border-l border-slate-200/80 pl-2.5">
                  <div class="text-[10px] font-bold uppercase tracking-wider text-emerald-700">Ma commission</div>
                  <div class="text-base font-extrabold mt-0.5 ${myCommVal < 0 ? 'text-rose-600' : 'text-emerald-600'}">${myCommVal < 0 ? fmtMoney(myCommVal) : `+ ${fmtMoney(myCommVal)}`}</div>
                  ${showTeamRepSub ? `<div class="text-[10px] font-semibold text-slate-500">Comm. Rep : ${fmtMoney(repCommVal)}</div>` : ''}
                  ${isHitSale(v) ? hitBadgeHtml(v) : (v._bonusApplied ? `<span class="inline-block mt-0.5 px-1.5 py-0.2 text-[10px] font-extrabold rounded bg-emerald-100 text-emerald-800">+${formatBonusPctShort(diff || 0.01)} bonus</span>` : '')}
                </div>
              </div>

              <div class="flex items-center justify-between gap-2 pt-1">
                <div class="flex items-center flex-wrap gap-1.5">
                  <span class="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-full ${v.statut_depot === 'depot_recu' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}">
                    ${v.statut_depot === 'depot_recu' ? (isNoDepositSale(v) ? 'Sans dépôt requis' : 'Dépôt reçu') : 'À confirmer'}
                  </span>
                  <span class="px-2 py-0.5 text-[11px] font-semibold rounded-full ${v.statut_paiement === 'paye' ? 'bg-indigo-100 text-indigo-800' : 'bg-slate-100 text-slate-600'}">
                    ${v.statut_paiement === 'paye' ? '✓ Payé' : 'À recevoir'}
                  </span>
                </div>
                <button type="button" onclick="openSaleAuditModal('${escJs(v.id)}')" class="px-2 py-1 text-[11px] font-semibold rounded-lg bg-slate-100 text-slate-700">${ventesIco('histo')} Historique</button>
              </div>
            </div>
          `;
        }).join('');
      }
      applyMobilePersonalSplitLayout();

      tbody.innerHTML = filtered.map(v => {
        const isSuivi = (v.note || '').toUpperCase().includes('[SUIVI]');
        const locked = isMonthClosed(v.mois_commission);
        const canToggleKpi = !locked && (isAdmin || (v.statut_depot === 'a_confirmer' && v.statut_paiement !== 'paye'));
        const cleanNote = cleanDisplaySaleNote(v.note);
        const proofSrc = getProofForSale(v);
        const canDelete = isAdmin && !locked && v.statut_depot === 'a_confirmer' && v.statut_paiement !== 'paye';
        const showMoisDiff = v.mois_commission && v.date_vente && !v.date_vente.startsWith(v.mois_commission);
        return `
        <tr data-sale-id="${v.id}" class="${locked ? 'bg-slate-50/60' : 'hover:bg-slate-50/90'} transition">
          <td class="py-3.5 px-4 whitespace-nowrap align-middle">
            <div class="font-semibold text-slate-800 tabular-nums">${esc(v.date_vente)}</div>
            ${showMoisDiff ? `<div class="text-[11px] text-slate-400">Paie ${esc(v.mois_commission)}</div>` : ''}
            ${v._carriedOverFrom ? `<span class="mt-0.5 inline-block px-1.5 py-0.5 text-[10px] font-bold rounded-md bg-amber-50 text-amber-800 border border-amber-200" title="Reportée de ${esc(v._carriedOverFrom)}">${ventesIco('fleche')} ${esc(v._carriedOverFrom)}</span>` : ''}
          </td>
          <td class="py-3.5 px-4 align-middle">
            <div class="flex items-center flex-wrap gap-2">
              ${entBadge(v.entreprise_nom)}
              <span class="font-bold text-slate-900">${esc(v.client_nom)}</span>
              ${locked ? `<span class="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-extrabold rounded-md bg-slate-800 text-amber-300 border border-slate-700" title="Mois clôturé après l'envoi du relevé">${ventesIco('cadenas')} Clôturée</span>` : ''}
            </div>
            <div class="flex items-center flex-wrap gap-1.5 mt-1">
              ${canToggleKpi
                ? `<button type="button" onclick="toggleVenteKpiType('${escJs(v.id)}')" title="Basculer OTS / SUIVI"
                    class="px-1.5 py-0.2 text-[10px] font-extrabold rounded border transition ${isSuivi ? 'bg-purple-50 text-purple-700 border-purple-200 hover:bg-purple-100' : 'bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100'}">
                    ${isSuivi ? 'SUIVI' : 'OTS'}
                  </button>`
                : `<span class="px-1.5 py-0.2 text-[10px] font-extrabold rounded border ${isSuivi ? 'bg-purple-50 text-purple-700 border-purple-200' : 'bg-sky-50 text-sky-700 border-sky-200'}">
                    ${isSuivi ? 'SUIVI' : 'OTS'}
                  </span>`
              }
              ${hitBadgeHtml(v)}
              ${cleanNote ? `<span class="text-[11px] text-slate-400 truncate max-w-[230px]">${esc(cleanNote)}</span>` : ''}
            </div>
          </td>
          ${showRepCol ? `<td class="py-3.5 px-4 text-xs font-semibold text-slate-700 whitespace-nowrap align-middle">${esc(v.rep_nom || '—')}</td>` : ''}
          <td class="py-3.5 px-4 text-right font-bold text-slate-900 tabular-nums whitespace-nowrap align-middle">${fmtMoney(v.valeur)}</td>
          <td class="py-3.5 px-4 whitespace-nowrap align-middle">
            <div class="flex items-center gap-1.5">
              <span class="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-full ${v.statut_depot === 'depot_recu' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}">
                <span class="w-1.5 h-1.5 rounded-full ${v.statut_depot === 'depot_recu' ? 'bg-emerald-500' : 'bg-amber-500'}"></span>
                ${v.statut_depot === 'depot_recu' ? (isNoDepositSale(v) ? 'Sans dépôt requis' : 'Dépôt reçu') : 'À confirmer'}
              </span>
              ${agingBadgeForDeposit(v)}
            </div>
          </td>
          <td class="py-3.5 px-4 text-right whitespace-nowrap align-middle">
            <div class="inline-flex items-center justify-end gap-1.5">
              ${proofSrc
                ? `<button type="button" onclick="openProofModal('${escJs(v.id)}')" title="Voir la preuve photo" class="px-2 py-1 text-xs font-bold rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200/70 transition">${ventesIco('photo')}</button>`
                : `<label title="Ajouter une preuve photo" class="cursor-pointer px-2 py-1 text-xs font-semibold rounded-lg bg-slate-100 text-slate-600 hover:bg-indigo-50 hover:text-indigo-700 transition">${ventesIco('plus')}${ventesIco('photo')}<input type="file" accept="image/*" class="sr-only" onchange="attachProofToExistingSale('${escJs(v.id)}', this.files[0])" /></label>`
              }
              <button type="button" onclick="openSaleAuditModal('${escJs(v.id)}')" title="Historique du dossier" class="px-2 py-1 text-xs rounded-lg bg-slate-100 text-slate-600 hover:text-indigo-700 hover:bg-indigo-50 transition">${ventesIco('histo')}</button>
              ${locked
                ? `<button type="button" onclick="toast('🔒 Vente verrouillée : le relevé mensuel a été envoyé et le mois est clôturé.')" title="Vente verrouillée (mois clôturé)" class="px-2 py-1 text-xs font-extrabold rounded-lg bg-slate-800 text-amber-300 hover:bg-slate-700 transition">${ventesIco('cadenas')}</button>`
                : (canDelete
                  ? `<button type="button" onclick="deleteVente('${escJs(v.id)}')" title="Supprimer" class="px-2 py-1 text-xs rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 transition">${ventesIco('poubelle')}</button>`
                  : '')
              }
            </div>
          </td>
        </tr>
      `;
      }).join('');

      if (tbodyComm) {
        tbodyComm.innerHTML = filtered.map(v => {
          const locked = isMonthClosed(v.mois_commission);
          const baseR = getRateForSale(v.representant_id, v.entreprise_id, v.client_id);
          const diff = baseR ? Math.max(0, Number(v.taux_rep_applique) - Number(baseR.taux)) : 0.01;
          return `
          <tr class="${locked ? 'bg-slate-50/60' : 'hover:bg-slate-50/90'} transition">
            <td class="py-3.5 px-4 whitespace-nowrap align-middle">
              <div class="font-semibold text-slate-800 tabular-nums">${esc(v.date_vente)}</div>
              <div class="text-[11px] text-slate-400">Paie ${esc(v.mois_commission)}</div>
            </td>
            <td class="py-3.5 px-4 align-middle">
              <div class="flex items-center flex-wrap gap-2">
                ${entBadge(v.entreprise_nom)}
                <span class="font-bold text-slate-900">${esc(v.client_nom)}</span>
                ${locked ? `<span class="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-extrabold rounded-md bg-slate-800 text-amber-300 border border-slate-700">${ventesIco('cadenas')} Clôturée</span>` : ''}
              </div>
            </td>
            ${showRepCol ? `<td class="py-3.5 px-4 text-xs font-semibold text-slate-700 whitespace-nowrap align-middle">${esc(v.rep_nom || '—')}</td>` : ''}
            <td class="py-3.5 px-4 text-right font-semibold text-slate-700 tabular-nums whitespace-nowrap align-middle">${fmtMoney(v.valeur)}</td>
            <td class="py-3.5 px-4 text-right tabular-nums whitespace-nowrap align-middle">
              <div class="font-extrabold ${Number(v.commission_rep) < 0 ? 'text-rose-600' : 'text-emerald-600'}">${Number(v.commission_rep) < 0 ? fmtMoney(v.commission_rep) : `+ ${fmtMoney(v.commission_rep)}`}</div>
              ${(isAdmin && !isInspectingRep && String(v.representant_id) !== String(currentProfile.id) && Number(v._repCommAmount || 0) !== 0) ? `<div class="text-[11px] font-semibold text-slate-500">Comm. Rep : ${fmtMoney(v._repCommAmount)}</div>` : ''}
              ${isHitSale(v) ? hitBadgeHtml(v) : (v._bonusApplied ? `<span class="inline-block mt-0.5 px-1.5 py-0.2 text-[10px] font-extrabold rounded bg-emerald-100 text-emerald-800">+${formatBonusPctShort(diff || 0.01)} bonus</span>` : '')}
            </td>
            <td class="py-3.5 px-4 whitespace-nowrap align-middle">
              <div class="flex items-center gap-1.5">
                <span class="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-full ${v.statut_depot === 'depot_recu' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}">
                  ${v.statut_depot === 'depot_recu' ? (isNoDepositSale(v) ? 'Sans dépôt requis' : 'Dépôt reçu') : 'À confirmer'}
                </span>
                <span class="px-2 py-0.5 text-[11px] font-semibold rounded-full ${v.statut_paiement === 'paye' ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-100 text-slate-500'}">
                  ${v.statut_paiement === 'paye' ? '✓ Payé' : 'À recevoir'}
                </span>
              </div>
            </td>
            <td class="py-3.5 px-4 text-right whitespace-nowrap align-middle">
              <button type="button" onclick="openSaleAuditModal('${escJs(v.id)}')" title="Historique du dossier" class="px-2.5 py-1 text-xs font-semibold rounded-lg bg-slate-100 text-slate-600 hover:text-indigo-700 hover:bg-indigo-50 transition">${ventesIco('histo')} Historique</button>
            </td>
          </tr>
        `;
        }).join('');
      }
    }

    window.setRankPeriodQuick = (mode) => {
      const sel = document.getElementById('filter-rank-period');
      if (!sel) return;
      sel.value = mode;
      syncPeriodInputsVisibility('filter-rank', false);
      korpoSafe('renderClassement', () => renderClassement());
    };

    const REP_AVATAR_GRADIENTS = [
      'from-indigo-600 to-blue-600',
      'from-emerald-600 to-teal-600',
      'from-violet-600 to-purple-600',
      'from-sky-600 to-cyan-600',
      'from-rose-600 to-pink-600',
      'from-amber-600 to-orange-600'
    ];

    function getRepAvatarGradient(name) {
      let h = 0;
      const s = String(name || '');
      for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
      return REP_AVATAR_GRADIENTS[Math.abs(h) % REP_AVATAR_GRADIENTS.length];
    }

    // Totaux par représentant pour une période : utilisé par la page Classement et par l'accueil
    function computeRanking(rankPeriod) {
      const totalsByRep = new Map();
      const ensureRepEntry = (id, nom) => {
        const key = String(id || nom);
        if (!totalsByRep.has(key)) {
          totalsByRep.set(key, {
            id: key,
            nom,
            total: 0,
            confirmedTotal: 0,
            dealsCount: 0,
            otsCount: 0,
            suiviCount: 0,
            bestSale: 0,
            byEnt: new Map(),
            monthsCount: new Set()
          });
        }
        return totalsByRep.get(key);
      };

      const isSubMonthMode = rankPeriod.mode === 'this_week' || rankPeriod.mode === 'specific_date' || rankPeriod.mode === 'custom_range';
      const hasFullVentesAccess = Boolean(state.ventes && state.ventes.length && currentProfile?.role === 'admin');

      if (hasFullVentesAccess) {
        state.representants.forEach(r => ensureRepEntry(r.id, r.nom));
        state.ventes.forEach(v => {
          const repObj = state.representants.find(r => String(r.id) === String(v.representant_id));
          const archRepNom = !repObj ? resolveSaleArchivedRepName(v) : '';
          const resolvedRepId = repObj ? repObj.id : (archRepNom ? `arch_rep_${archRepNom.toLowerCase()}` : '');
          const resolvedRepNom = repObj ? repObj.nom : archRepNom;
          if (!resolvedRepNom) return;
          const entry = ensureRepEntry(resolvedRepId, resolvedRepNom);
          if (matchesSalePeriod(v, rankPeriod, true)) {
            const val = Number(v.valeur || 0);
            const sYm = getSaleStatsMonth(v);
            entry.total += val;
            if (v.statut_depot === 'depot_recu') entry.confirmedTotal += val;
            entry.dealsCount += 1;
            if (val > entry.bestSale) entry.bestSale = val;
            if ((v.note || '').toUpperCase().includes('[SUIVI]')) entry.suiviCount += 1;
            else entry.otsCount += 1;
            const entName = state.entreprises.find(e => String(e.id) === String(v.entreprise_id))?.nom || resolveSaleArchivedEntName(v) || v.entreprise_nom || '';
            if (entName) entry.byEnt.set(entName, (entry.byEnt.get(entName) || 0) + val);
            if (sYm) entry.monthsCount.add(sYm);
          }
        });
      } else {
        // Pour un représentant : combiner ses propres ventes détaillées (`state.mesVentes`) + vue classement + KPI store pour les collègues
        const knownRepsMap = new Map();
        (state.representants || []).forEach(r => {
          if (r && r.nom) knownRepsMap.set(resolveKpiRepName(r.nom), { id: r.id, nom: r.nom });
        });
        ALL_KPI_REPS.forEach((n, i) => {
          const norm = resolveKpiRepName(n);
          if (norm && !knownRepsMap.has(norm)) {
            knownRepsMap.set(norm, { id: `arch_rep_${norm.toLowerCase()}`, nom: n });
          }
        });
        const knownReps = Array.from(knownRepsMap.values());
        knownReps.forEach(r => ensureRepEntry(r.id, r.nom));

        if (isSubMonthMode) {
          // Mode sous-mensuel (cette semaine / date sur mesure) pour un représentant :
          // 1) Compter ses propres ventes exactes depuis `state.mesVentes`
          const myIdStr = String(currentProfile?.id || '');
          (state.mesVentes || []).forEach(v => {
            if (!matchesSalePeriod(v, rankPeriod, true)) return;
            const entry = ensureRepEntry(v.representant_id || myIdStr, currentProfile?.nom || 'Moi');
            const val = Number(v.valeur || 0);
            entry.total += val;
            if (v.statut_depot === 'depot_recu') entry.confirmedTotal += val;
            entry.dealsCount += 1;
            if (val > entry.bestSale) entry.bestSale = val;
            if ((v.note || '').toUpperCase().includes('[SUIVI]')) entry.suiviCount += 1;
            else entry.otsCount += 1;
            const entN = v.entreprise_nom || state.entreprises.find(e => String(e.id) === String(v.entreprise_id))?.nom || '';
            if (entN) entry.byEnt.set(entN, (entry.byEnt.get(entN) || 0) + val);
          });
          // 2) Ajouter les ventes des collègues publiées dans le canal d'équipe sur cette période
          if (typeof teamChatMessages !== 'undefined' && Array.isArray(teamChatMessages)) {
            teamChatMessages.forEach(m => {
              if (!m || m.type !== 'sale' || !m.repNom) return;
              if (resolveKpiRepName(m.repNom) === resolveKpiRepName(currentProfile?.nom || '')) return;
              const dStr = (m.dateVente || m.createdAt || '').slice(0, 10);
              if (!dStr) return;
              const fakeSale = { date_vente: dStr, mois_commission: dStr.slice(0, 7) };
              if (!matchesSalePeriod(fakeSale, rankPeriod, true)) return;
              const repObj = state.representants.find(r => resolveKpiRepName(r.nom) === resolveKpiRepName(m.repNom));
              const entry = ensureRepEntry(repObj?.id || m.repNom, repObj?.nom || m.repNom);
              const val = Number(m.valeur || 0);
              entry.total += val;
              entry.dealsCount += 1;
              if (val > entry.bestSale) entry.bestSale = val;
              if ((m.typeKpi || '').toUpperCase() === 'SUIVI') entry.suiviCount += 1;
              else entry.otsCount += 1;
              if (m.entrepriseNom) entry.byEnt.set(m.entrepriseNom, (entry.byEnt.get(m.entrepriseNom) || 0) + val);
            });
          }
        } else {
          state.classement.forEach(row => {
            const normR = resolveKpiRepName(row.representant_nom || '');
            const existingByName = normR ? Array.from(totalsByRep.values()).find(e => resolveKpiRepName(e.nom) === normR) : null;
            const entry = existingByName || ensureRepEntry(row.representant_id || (normR ? `arch_rep_${normR.toLowerCase()}` : ''), row.representant_nom || normR);
            if (!entry) return;
            const fakeRow = { mois_commission: row.mois_commission, date_vente: `${row.mois_commission}-01` };
            if (matchesSalePeriod(fakeRow, rankPeriod, false)) {
              const adjTotal = Math.max(0, Number(row.total_ventes || 0));
              entry.total += adjTotal;
              entry.dealsCount += Number(row.nb_ventes || row.nombre_ventes || 0);
              if (row.mois_commission) entry.monthsCount.add(row.mois_commission);
            }
          });
        }

        // Enrichir TOUS les représentants avec les détails disponibles (state.ventes + teamChatMessages + kpiStore + state.mesVentes)
        const detailedSalesPool = new Map();
        (state.mesVentes || []).forEach(v => {
          if (v && v.id) detailedSalesPool.set(String(v.id), v);
        });
        (state.ventes || []).forEach(v => {
          if (v && v.id && !detailedSalesPool.has(String(v.id))) detailedSalesPool.set(String(v.id), v);
        });

        // 1) D'abord utiliser les ventes individuelles accessibles
        const perRepDetailed = new Map();
        detailedSalesPool.forEach(v => {
          if (!matchesSalePeriod(v, rankPeriod, true)) return;
          const rObj = state.representants.find(r => String(r.id) === String(v.representant_id));
          const rName = rObj?.nom || resolveSaleArchivedRepName(v) || v.rep_nom || '';
          const normRName = resolveKpiRepName(rName);
          if (!normRName) return;
          const entry = Array.from(totalsByRep.values()).find(e => resolveKpiRepName(e.nom) === normRName)
            || ensureRepEntry(rObj?.id || `arch_rep_${normRName.toLowerCase()}`, normRName);
          if (!entry) return;
          if (!perRepDetailed.has(entry.id)) {
            perRepDetailed.set(entry.id, { cnt: 0, conf: 0, best: 0, ots: 0, sui: 0, byEnt: new Map(), vol: 0 });
          }
          const acc = perRepDetailed.get(entry.id);
          const val = Number(v.valeur || 0);
          acc.cnt += 1;
          acc.vol += val;
          if (v.statut_depot === 'depot_recu') acc.conf += val;
          if (val > acc.best) acc.best = val;
          if ((v.note || '').toUpperCase().includes('[SUIVI]')) acc.sui += 1;
          else acc.ots += 1;
          const entN = v.entreprise_nom || state.entreprises.find(e => String(e.id) === String(v.entreprise_id))?.nom || '';
          if (entN) acc.byEnt.set(entN, (acc.byEnt.get(entN) || 0) + val);
        });

        // 2) Compléter avec les annonces de ventes du canal d'équipe (`teamChatMessages`) pour les collègues dont les lignes `ventes` sont masquées par RLS
        if (typeof teamChatMessages !== 'undefined' && Array.isArray(teamChatMessages)) {
          teamChatMessages.forEach(m => {
            if (!m || m.type !== 'sale' || !m.repNom) return;
            const dStr = (m.dateVente || m.createdAt || '').slice(0, 10);
            if (!dStr) return;
            const fakeSale = { date_vente: dStr, mois_commission: dStr.slice(0, 7) };
            if (!matchesSalePeriod(fakeSale, rankPeriod, true)) return;
            const entry = Array.from(totalsByRep.values()).find(e => resolveKpiRepName(e.nom) === resolveKpiRepName(m.repNom));
            if (!entry) return;
            // Si on a déjà les ventes individuelles de ce rep (ex: soi-même), ne pas recompter
            if (String(entry.id) === String(currentProfile?.id)) return;
            if (!perRepDetailed.has(entry.id)) {
              perRepDetailed.set(entry.id, { cnt: 0, conf: 0, best: 0, ots: 0, sui: 0, byEnt: new Map(), vol: 0 });
            }
            const acc = perRepDetailed.get(entry.id);
            const val = Number(m.valeur || 0);
            acc.cnt += 1;
            acc.vol += val;
            if (val > acc.best) acc.best = val;
            if ((m.typeKpi || '').toUpperCase() === 'SUIVI') acc.sui += 1;
            else acc.ots += 1;
            if (m.entrepriseNom) acc.byEnt.set(m.entrepriseNom, (acc.byEnt.get(m.entrepriseNom) || 0) + val);
          });
        }

        // 3) Compléter aussi OTS / Suivi / Entreprises depuis `kpiStore` si disponible sur la période mensuelle
        if (!isSubMonthMode) {
          Object.entries(kpiStore || {}).forEach(([ym, mObj]) => {
            if (!isValidYearMonth(ym) || !mObj?.reps) return;
            const fakeRow = { mois_commission: ym, date_vente: `${ym}-01` };
            if (!matchesSalePeriod(fakeRow, rankPeriod, false)) return;
            totalsByRep.forEach(entry => {
              const rn = resolveKpiRepName(entry.nom);
              const rKpi = mObj.reps[rn];
              if (!rKpi) return;
              const kOts = Number(rKpi['Ventes OTS']?.cumul || 0);
              const kSui = Number(rKpi['Ventes SUIVI']?.cumul || 0);
              if (kOts + kSui > 0) {
                entry.otsCount += kOts;
                entry.suiviCount += kSui;
                entry.dealsCount = Math.max(entry.dealsCount, entry.otsCount + entry.suiviCount);
              }
              Object.entries(mObj.entreprises || {}).forEach(([entName, eObj]) => {
                const eVal = Number(eObj?.reps?.[rn]?.cumul || 0);
                if (eVal > 0) {
                  entry.byEnt.set(entName, Math.max(entry.byEnt.get(entName) || 0, eVal));
                }
              });
            });
          });
        }

        perRepDetailed.forEach((acc, repId) => {
          const entry = totalsByRep.get(repId);
          if (!entry) return;
          if (acc.cnt > 0) {
            entry.dealsCount = Math.max(entry.dealsCount, acc.cnt);
            if (acc.best > entry.bestSale) entry.bestSale = acc.best;
            if (entry.otsCount === 0 && entry.suiviCount === 0) {
              entry.otsCount = acc.ots;
              entry.suiviCount = acc.sui;
            }
            if (entry.byEnt.size === 0 && acc.byEnt.size > 0) {
              entry.byEnt = acc.byEnt;
            }
            if (acc.conf > 0) entry.confirmedTotal = acc.conf;
            if (acc.vol > entry.total) entry.total = acc.vol;
          }
        });
        if (!isSubMonthMode) {
          totalsByRep.forEach(entry => {
            const rn = resolveKpiRepName(entry.nom);
            if (!rn) return;
            let kpiPeriodDol = 0;
            Object.entries(kpiStore || {}).forEach(([ym, mObj]) => {
              if (!isValidYearMonth(ym) || !mObj?.reps?.[rn]) return;
              const fakeRow = { mois_commission: ym, date_vente: `${ym}-01` };
              if (matchesSalePeriod(fakeRow, rankPeriod, false)) {
                kpiPeriodDol += Number(mObj.reps[rn]['Vente $']?.cumul || 0);
              }
            });
            if (kpiPeriodDol > entry.total) entry.total = kpiPeriodDol;
          });
        }
      }

      const activeYm = rankPeriod.singleMonth || (rankPeriod.mode === 'custom_range' && rankPeriod.startVal ? rankPeriod.startVal.slice(0, 7) : currentMonthStr);
      const bizDaysM = Math.max(1, countBusinessDaysInMonth(activeYm));
      const mult = rankPeriod.mode === 'custom_range'
        ? computeCustomRangeMonthFactor(rankPeriod.startVal, rankPeriod.endVal)
        : (rankPeriod.mode === 'this_week'
          ? (5 / bizDaysM)
          : (rankPeriod.mode === 'specific_date'
            ? (1 / bizDaysM)
            : (rankPeriod.mode === 'this_quarter'
              ? 3
              : (rankPeriod.mode === 'this_year'
                ? 12
                : (rankPeriod.mode === 'all' ? Math.max(1, Object.keys(kpiStore).length || 1) : 1)))));

      const rankCoveredMonths = Object.keys(kpiStore || {}).filter(ym => {
        if (!isValidYearMonth(ym)) return false;
        const fakeRow = { mois_commission: ym, date_vente: `${ym}-01` };
        return matchesSalePeriod(fakeRow, rankPeriod, false);
      });
      const enriched = Array.from(totalsByRep.values()).map(r => {
        let repTarget = 0;
        if (!isSubMonthMode && rankCoveredMonths.length > 0 && (rankPeriod.mode === 'this_year' || rankPeriod.mode === 'this_quarter' || rankPeriod.mode === 'all')) {
          repTarget = Math.round(rankCoveredMonths.reduce((s, ym) => s + getSalesTargetForRep(r.nom, ym), 0));
        } else {
          const unitTarget = getSalesTargetForRep(r.nom, activeYm);
          repTarget = Math.round(unitTarget * mult);
        }
        const targetPct = repTarget > 0 ? Math.round((r.total / repTarget) * 100) : 0;
        const remaining = Math.max(0, repTarget - r.total);
        const avgTicket = r.dealsCount > 0 ? (r.total / r.dealsCount) : 0;
        const topEntEntry = Array.from(r.byEnt.entries()).sort((a, b) => b[1] - a[1])[0];
        return {
          ...r,
          repTarget,
          targetPct,
          remaining,
          avgTicket,
          topEntName: topEntEntry ? topEntEntry[0] : '',
          topEntVal: topEntEntry ? topEntEntry[1] : 0
        };
      }).filter(r => !isRepArchived(r.nom) && !isRepArchived(r.id) || r.total > 0 || r.dealsCount > 0).sort((a, b) => b.total - a.total);

      return enriched;
    }

    function renderClassement() {
      const rankPeriod = readPeriodFilterState('filter-rank');
      const pillEl = document.getElementById('classement-period-pill');
      if (pillEl) pillEl.textContent = rankPeriod.label || 'Ce mois-ci';

      document.querySelectorAll('.rank-pill-btn').forEach(btn => {
        const isAct = btn.dataset.rankMode === rankPeriod.mode;
        btn.className = isAct
          ? 'rank-pill-btn shrink-0 px-3 py-2 sm:py-1.5 text-xs font-extrabold rounded-xl bg-indigo-600 text-white shadow-2xs transition whitespace-nowrap cursor-pointer'
          : 'rank-pill-btn shrink-0 px-3 py-2 sm:py-1.5 text-xs font-bold rounded-xl bg-slate-100 text-slate-600 hover:bg-slate-200 transition whitespace-nowrap cursor-pointer';
      });

      const enriched = computeRanking(rankPeriod);
      if (rankPeriod.mode === 'this_month') window._korpoRankMois = enriched.map(r => ({ nom: r.nom, total: r.total }));

      const teamTotalVol = enriched.reduce((s, r) => s + r.total, 0);
      const teamTotalTarget = enriched.reduce((s, r) => s + r.repTarget, 0);
      const teamTotalDeals = enriched.reduce((s, r) => s + r.dealsCount, 0);
      const teamAvgTicket = teamTotalDeals > 0 ? (teamTotalVol / teamTotalDeals) : 0;
      const teamPct = teamTotalTarget > 0 ? Math.round((teamTotalVol / teamTotalTarget) * 100) : 0;
      const unlockedRepsCount = enriched.filter(r => r.targetPct >= 100).length;

      // 1. BANDEAU OBJECTIF COLLECTIF DE L'ÉQUIPE
      const heroBox = document.getElementById('classement-team-hero');
      if (heroBox) {
        heroBox.innerHTML = `
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div class="flex items-center gap-2">
                <span class="px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider rounded-full bg-amber-400/20 text-amber-300 border border-amber-300/30">Objectif Collectif</span>
              </div>
              <div class="text-2xl sm:text-3xl font-extrabold text-white mt-1.5 tabular-nums">
                ${fmtMoney(teamTotalVol)}
                <span class="text-sm font-semibold text-indigo-300">/ ${fmtMoney0(teamTotalTarget)}</span>
              </div>
            </div>
            <div class="sm:text-right">
              <span class="inline-block px-3 py-1 rounded-xl text-sm font-extrabold tabular-nums ${teamPct >= 100 ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-400/40' : 'bg-white/10 text-amber-300 border border-white/15'}">
                ${teamPct >= 100 ? `🔥 ${teamPct} % — Objectif équipe atteint !` : `${teamPct} % de l'objectif équipe`}
              </span>
            </div>
          </div>

          <div class="w-full h-3 bg-white/10 rounded-full overflow-hidden p-0.5 border border-white/15">
            <div class="h-full rounded-full transition-all duration-700 ${teamPct >= 100 ? 'bg-gradient-to-r from-emerald-400 to-teal-300' : 'bg-gradient-to-r from-indigo-400 via-sky-400 to-emerald-400'}" style="width: ${Math.min(100, teamPct)}%"></div>
          </div>

          <div class="kx-team-tiles grid grid-cols-3 gap-2 sm:gap-3">
            <div class="bg-white/10 rounded-2xl p-3 border border-white/10">
              <div class="text-[11px] text-indigo-200 font-semibold">Dossiers</div>
              <div class="text-base sm:text-lg font-extrabold text-white tabular-nums mt-0.5">${teamTotalDeals > 0 ? teamTotalDeals : '—'}</div>
            </div>
            <div class="bg-white/10 rounded-2xl p-3 border border-white/10">
              <div class="text-[11px] text-indigo-200 font-semibold">Panier moyen</div>
              <div class="text-base sm:text-lg font-extrabold text-sky-300 tabular-nums mt-0.5">${teamAvgTicket > 0 ? fmtMoney0(teamAvgTicket) : '—'}</div>
            </div>
            <div class="bg-white/10 rounded-2xl p-3 border border-white/10">
              <div class="text-[11px] text-indigo-200 font-semibold">Objectifs</div>
              <div class="text-base sm:text-lg font-extrabold text-amber-300 tabular-nums mt-0.5">${unlockedRepsCount} / ${enriched.length}</div>
            </div>
          </div>
        `;
      }

      // 2. PODIUM TOP 3 (Sur mobile : #1 en haut, #2 puis #3 ; sur desktop : #2 à gauche, #1 au centre surélevé, #3 à droite)
      const podiumBox = document.getElementById('classement-podium');
      if (podiumBox) {
        const top3 = enriched.slice(0, 3);
        const podiumOrder = top3.length === 3
          ? [
              { r: top3[1], rank: 2, orderCls: 'order-2 md:order-1' },
              { r: top3[0], rank: 1, orderCls: 'order-1 md:order-2' },
              { r: top3[2], rank: 3, orderCls: 'order-3 md:order-3' }
            ]
          : top3.map((r, i) => ({ r, rank: i + 1, orderCls: `order-${i + 1}` }));

        podiumBox.innerHTML = podiumOrder.map(({ r, rank, orderCls }, pIdx) => {
          const isFirst = rank === 1;
          const isSecond = rank === 2;
          const isMe = r.nom === currentProfile.nom;
          const sharePct = teamTotalVol > 0 ? Math.round((r.total / teamTotalVol) * 100) : 0;
          const crownOrMedal = isFirst ? '👑' : (isSecond ? '🥈' : '🥉');
          const podiumCls = isFirst
            ? 'rank-podium-gold border-2 md:pb-7'
            : (isSecond ? 'rank-podium-silver border' : 'rank-podium-bronze border');
          const badgeStyle = isFirst
            ? 'bg-amber-400 text-slate-950 shadow-2xs'
            : (isSecond ? 'bg-slate-200 text-slate-800' : 'bg-orange-100 text-orange-900');
          const avatarBg = isFirst
            ? 'bg-gradient-to-br from-amber-400 via-amber-500 to-orange-500 text-slate-950 shadow-md'
            : `bg-gradient-to-br ${getRepAvatarGradient(r.nom)} text-white shadow-sm`;
          const barGradient = r.targetPct >= 100
            ? 'bg-gradient-to-r from-emerald-500 to-teal-400'
            : (isFirst ? 'bg-gradient-to-r from-amber-500 to-orange-400' : 'bg-gradient-to-r from-indigo-600 to-sky-500');

          return `
            <div style="animation-delay: ${(rank - 1) * 55}ms" class="${orderCls} rank-card-smooth rounded-3xl p-5 text-center space-y-3 ${podiumCls} ${isMe ? 'ring-2 ring-indigo-500/45' : ''}">
              <div class="flex items-center justify-center gap-2">
                <span class="px-3 py-0.5 text-[11px] font-extrabold rounded-full ${badgeStyle}">${crownOrMedal} #${rank}</span>
                ${isMe ? '<span class="px-2 py-0.5 text-[10px] font-extrabold uppercase rounded-full bg-indigo-600 text-white">Vous</span>' : ''}
              </div>
              <div class="w-12 h-12 mx-auto rounded-2xl ${avatarBg} font-extrabold text-base flex items-center justify-center">
                ${esc(r.nom.slice(0, 2).toUpperCase())}
              </div>
              <div>
                <div class="font-extrabold text-base text-slate-900 truncate">${esc(r.nom)}</div>
                <div class="text-[11px] font-semibold text-slate-500 mt-0.5">${sharePct} % du volume équipe</div>
              </div>
              <div class="text-lg sm:text-2xl font-extrabold ${isFirst ? 'text-amber-700' : 'text-slate-900'} tabular-nums break-words">
                ${fmtMoney(r.total)}
              </div>
              <div class="space-y-1.5 pt-1">
                <div class="flex items-center justify-between text-[11px] font-bold tabular-nums">
                  <span class="text-slate-500">Target : ${fmtMoney0(r.repTarget)}</span>
                  <span class="${r.targetPct >= 100 ? 'text-emerald-600' : 'text-indigo-700'}">${r.targetPct} %</span>
                </div>
                ${miniRocketProgressTrackHtml(barGradient, r.targetPct, 'h-2.5', 'bg-slate-100')}
              </div>
            </div>
          `;
        }).join('');
      }

      // 3. CARTES DÉTAILLÉES POUR TOUS LES REPRÉSENTANTS
      const medals = ['🥇', '🥈', '🥉'];
      const leaderVol = enriched[0]?.total || 0;

      document.getElementById('classement-cards').innerHTML = enriched.map((r, idx) => {
        const barWidth = Math.min(100, Math.max(r.total > 0 ? 4 : 0, r.targetPct));
        const isMe = r.nom === currentProfile.nom;
        const reached = r.targetPct >= 100;
        const sharePct = teamTotalVol > 0 ? Math.round((r.total / teamTotalVol) * 100) : 0;
        const gapToLeader = idx === 0 ? 0 : Math.max(0, leaderVol - r.total);
        const rankPillCls = idx === 0
          ? 'bg-amber-100 text-amber-900 border border-amber-300'
          : (idx === 1
            ? 'bg-slate-200/80 text-slate-800 border border-slate-300'
            : (idx === 2 ? 'bg-orange-100 text-orange-900 border border-orange-200' : 'bg-slate-100 text-slate-700 border border-slate-200'));
        const progressGradient = reached
          ? 'bg-gradient-to-r from-emerald-500 to-teal-400'
          : (r.targetPct >= 65
            ? 'bg-gradient-to-r from-indigo-600 via-sky-500 to-emerald-400'
            : 'bg-gradient-to-r from-indigo-600 to-sky-500');

        return `
          <div style="animation-delay: ${Math.min(idx * 45, 250)}ms" class="rank-card-smooth bg-white p-5 rounded-2xl border ${isMe ? 'border-indigo-400 ring-2 ring-indigo-600/20' : 'border-slate-200/80'} shadow-xs space-y-3.5">
            <div class="flex items-start justify-between gap-3">
              <div class="flex items-center gap-3 min-w-0">
                <div class="relative shrink-0">
                  <div class="w-11 h-11 rounded-2xl bg-gradient-to-br ${getRepAvatarGradient(r.nom)} text-white font-extrabold text-sm flex items-center justify-center shadow-xs">
                    ${esc(r.nom.slice(0, 2).toUpperCase())}
                  </div>
                  <span class="absolute -bottom-1.5 -right-1.5 px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${rankPillCls} shadow-2xs">
                    ${medals[idx] || `#${idx + 1}`}
                  </span>
                </div>
                <div class="min-w-0">
                  <div class="font-extrabold text-slate-900 flex items-center gap-2 truncate">
                    <span>${esc(r.nom)}</span>
                    ${isMe ? '<span class="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">Vous</span>' : ''}
                  </div>
                  <div class="text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5 mt-0.5">
                    <span class="font-semibold">${idx === 0 ? '👑 Leader' : `Rang #${idx + 1}`}</span>
                    <span>•</span>
                    <span class="font-bold text-indigo-600">${sharePct} % de l'équipe</span>
                  </div>
                </div>
              </div>
              <div class="text-right shrink-0 tabular-nums">
                <div class="text-lg font-extrabold text-slate-900">${fmtMoney(r.total)}</div>
                <div class="text-[11px] font-semibold text-slate-400">🎯 Target : ${fmtMoney0(r.repTarget)}</div>
              </div>
            </div>

            <!-- MINI INDICATEURS DE PERFORMANCE -->
            <div class="grid grid-cols-3 gap-2">
              <div class="rank-stat-tile bg-slate-50/90 rounded-xl p-2.5 border border-slate-100 text-center text-[11px] tabular-nums">
                <span class="text-slate-400 block text-[10px]">Dossiers</span>
                <strong class="text-slate-800">${r.dealsCount > 0 ? r.dealsCount : '—'}</strong>
                ${(r.otsCount > 0 || r.suiviCount > 0) ? `<span class="text-[9px] text-slate-400 block">${esc(r.otsCount)} OTS • ${esc(r.suiviCount)} Suivi</span>` : ''}
              </div>
              <div class="rank-stat-tile bg-slate-50/90 rounded-xl p-2.5 border border-slate-100 text-center text-[11px] tabular-nums">
                <span class="text-slate-400 block text-[10px]">Panier moyen</span>
                <strong class="text-slate-800">${r.avgTicket > 0 ? fmtMoney0(r.avgTicket) : '—'}</strong>
                ${r.bestSale > 0 ? `<span class="text-[9px] text-emerald-700 font-semibold block">Max : ${fmtMoney0(r.bestSale)}</span>` : ''}
              </div>
              <div class="rank-stat-tile bg-slate-50/90 rounded-xl p-2.5 border border-slate-100 text-center text-[11px] tabular-nums">
                <span class="text-slate-400 block text-[10px]">${r.topEntName ? 'Top partenaire' : 'Écart #1'}</span>
                <strong class="text-slate-800 truncate block px-1">${r.topEntName ? esc(r.topEntName) : (idx === 0 ? '👑 En tête' : `- ${fmtMoney0(gapToLeader)}`)}</strong>
                ${r.topEntVal > 0 ? `<span class="text-[9px] text-indigo-600 font-semibold block">${fmtMoney0(r.topEntVal)}</span>` : ''}
              </div>
            </div>

            <div class="space-y-1.5">
              <div class="flex items-center justify-between text-[11px] tabular-nums">
                <span class="font-bold ${reached ? 'text-emerald-600' : 'text-slate-600'}">
                  ${reached ? '🔥 Target atteint !' : `Reste ${fmtMoney0(r.remaining)} avant target`}
                </span>
                <span class="px-2 py-0.5 rounded-full font-extrabold ${reached ? 'bg-emerald-100 text-emerald-800' : (r.targetPct >= 65 ? 'bg-amber-100 text-amber-800' : 'bg-indigo-50 text-indigo-700')}">
                  ${r.targetPct} %
                </span>
              </div>
              ${miniRocketProgressTrackHtml(progressGradient, r.targetPct, 'h-2.5', 'bg-slate-100')}
            </div>
          </div>
        `;
      }).join('');
    }

