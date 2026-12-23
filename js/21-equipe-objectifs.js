    function formatBonusPctShort(decimalRate) {
      const pctVal = Math.round(Number(decimalRate || 0) * 10000) / 100;
      return Number.isInteger(pctVal) ? `${pctVal}%` : `${pctVal.toFixed(2).replace(/\.?0+$/, '')}%`;
    }

    function getCloudRepTargetRow(repName, ym) {
      if (!Array.isArray(kpiHebdoRows)) return null;
      return kpiHebdoRows.find(r => Number(r.semaine_index) === -1 && r.representant_nom === repName && r.mois_commission === ym)
        || kpiHebdoRows.find(r => Number(r.semaine_index) === -1 && r.representant_nom === repName && r.mois_commission === 'ALL');
    }

    function getSalesTargetForRep(repName, ym) {
      if (isRepArchived(repName)) {
        const factor = getRepArchiveMonthFactor(repName, ym || currentMonthStr);
        if (factor <= 0) return 0;
        const baseD = Number(findArchivedRepEntry(repName)?.targets?.dollars || 0);
        return Math.round(baseD * factor * 100) / 100;
      }
      const cloudRow = getCloudRepTargetRow(repName, ym);
      if (cloudRow && Number(cloudRow.booke) > 0) return Number(cloudRow.booke);
      if (personalMonthlyTargets[`${repName}_${ym}`] > 0) return Number(personalMonthlyTargets[`${repName}_${ym}`]);
      if (personalMonthlyTargets[`${repName}_ALL`] > 0) return Number(personalMonthlyTargets[`${repName}_ALL`]);
      if (repTargetsOverrides[`${ym}_${repName}`]?.dollars > 0) return Number(repTargetsOverrides[`${ym}_${repName}`].dollars);
      if (repTargetsOverrides[`ALL_${repName}`]?.dollars > 0) return Number(repTargetsOverrides[`ALL_${repName}`].dollars);
      const mObj = kpiStore[ym];
      if (mObj?.reps?.[repName]?.['Vente $']?.objectif > 0) return Number(mObj.reps[repName]['Vente $'].objectif);
      return 150000;
    }

    // Vente « sans dépôt requis » : stockée comme dépôt confirmé (aucun report ni relance), repérée par la balise [SANSDEPOT] dans la note.
    function isNoDepositSale(v) {
      return /\[SANSDEPOT\]/i.test(String(v?.note || ''));
    }

    function getSelectedEntreprise() {
      const id = document.getElementById('vente-entreprise')?.value;
      return (state.entreprises || []).find(e => String(e.id) === String(id));
    }
    function companyNoDeposit(ent) {
      const e = ent || getSelectedEntreprise();
      return !!e && e.depot_requis === false;
    }
    // Seule la direction confirme un dépôt : la base refuse le changement venant d'un représentant
    function depotParDirection() {
      return currentProfile?.role !== 'admin';
    }
    // La règle de dépôt vient de la fiche de l'entreprise partenaire.
    function applyCompanyDepositRule() {
      const sel = document.getElementById('vente-statut-depot');
      if (!sel) return;
      const noDep = companyNoDeposit();
      const opt = sel.querySelector('option[value="sans_depot"]');
      if (opt) { opt.disabled = !noDep; opt.hidden = !noDep; }
      const recu = sel.querySelector('option[value="depot_recu"]');
      if (recu) recu.disabled = recu.hidden = depotParDirection();
      if (noDep) {
        sel.value = 'sans_depot';
        sel.disabled = true;
      } else {
        sel.disabled = depotParDirection();
        if (sel.value === 'sans_depot') sel.value = 'a_confirmer';
      }
      document.getElementById('drawer-depot-company-note')?.classList.toggle('hidden', !noDep);
      syncDepositFormUi();
    }
    document.getElementById('vente-entreprise')?.addEventListener('change', applyCompanyDepositRule);

    function syncDepositFormUi() {
      const isNoDep = document.getElementById('vente-statut-depot')?.value === 'sans_depot';
      document.getElementById('drawer-proof-block')?.classList.toggle('hidden', isNoDep);
      if (isNoDep) {
        pendingProofDataUrl = '';
        const pf = document.getElementById('vente-proof-file'); if (pf) pf.value = '';
        const cm = document.getElementById('vente-camera-input'); if (cm) cm.value = '';
        document.getElementById('vente-proof-preview-box')?.classList.add('hidden');
      }
    }
    document.getElementById('vente-statut-depot')?.addEventListener('change', syncDepositFormUi);

    // Vrai si un objectif a réellement été fixé (cloud, local, surcharge admin) ou préréglé pour l'équipe historique.
    function hasExplicitSalesTarget(repName, ym) {
      const c = getCloudRepTargetRow(repName, ym);
      if (c && Number(c.booke) > 0) return true;
      if (personalMonthlyTargets[`${repName}_${ym}`] > 0 || personalMonthlyTargets[`${repName}_ALL`] > 0) return true;
      if (repTargetsOverrides[`${ym}_${repName}`]?.dollars > 0 || repTargetsOverrides[`ALL_${repName}`]?.dollars > 0) return true;
      return DEFAULT_KPI_REPS.includes(repName) && Number(kpiStore[ym]?.reps?.[repName]?.['Vente $']?.objectif) > 0;
    }

    function hasExplicitCommTarget(repName, ym) {
      const c = getCloudRepTargetRow(repName, ym);
      if (c && Number(c.rdv_realise) > 0) return true;
      if (personalCommTargets[`${repName}_${ym}`] > 0 || personalCommTargets[`${repName}_ALL`] > 0) return true;
      if (repTargetsOverrides[`${ym}_${repName}`]?.comm > 0 || repTargetsOverrides[`ALL_${repName}`]?.comm > 0) return true;
      return hasExplicitSalesTarget(repName, ym); // l'estimation (~5,5 %) repose sur un objectif de ventes réel
    }

    function getCommissionTargetForRep(repName, ym) {
      if (isRepArchived(repName)) {
        const factor = getRepArchiveMonthFactor(repName, ym || currentMonthStr);
        if (factor <= 0) return 0;
        const baseC = Number(findArchivedRepEntry(repName)?.targets?.comm || 0);
        return Math.round(baseC * factor * 100) / 100;
      }
      const cloudRow = getCloudRepTargetRow(repName, ym);
      if (cloudRow && Number(cloudRow.rdv_realise) > 0) return Number(cloudRow.rdv_realise);
      if (personalCommTargets[`${repName}_${ym}`] > 0) return Number(personalCommTargets[`${repName}_${ym}`]);
      if (personalCommTargets[`${repName}_ALL`] > 0) return Number(personalCommTargets[`${repName}_ALL`]);
      if (repTargetsOverrides[`${ym}_${repName}`]?.comm > 0) return Number(repTargetsOverrides[`${ym}_${repName}`].comm);
      if (repTargetsOverrides[`ALL_${repName}`]?.comm > 0) return Number(repTargetsOverrides[`ALL_${repName}`].comm);
      // Estimation par défaut (~5.5% de l'objectif de ventes si non encore personnalisé)
      const salesT = getSalesTargetForRep(repName, ym);
      return Math.max(2500, Math.round((salesT * 0.055) / 500) * 500);
    }

    async function saveRepTargetsToStorageAndCloud(repName, activeYm, salesGoal, commGoal, applyAll = true, bonusPct = null) {
      if (currentProfile?.role !== 'admin') return toast('Seul l’administrateur peut modifier les targets.', 'error');
      const effectiveBonusPct = (bonusPct !== null && !isNaN(bonusPct))
        ? Math.max(0, Number(bonusPct))
        : getBonusPctForRep(repName, activeYm);

      personalMonthlyTargets[`${repName}_${activeYm}`] = salesGoal;
      personalCommTargets[`${repName}_${activeYm}`] = commGoal;
      personalBonusPctTargets[`${repName}_${activeYm}`] = effectiveBonusPct;
      if (applyAll) {
        personalMonthlyTargets[`${repName}_ALL`] = salesGoal;
        personalCommTargets[`${repName}_ALL`] = commGoal;
        personalBonusPctTargets[`${repName}_ALL`] = effectiveBonusPct;
      }
      lsSet('korpo_personal_monthly_targets_v1', JSON.stringify(personalMonthlyTargets));
      lsSet('korpo_personal_comm_targets_v1', JSON.stringify(personalCommTargets));
      lsSet('korpo_personal_bonus_pct_v1', JSON.stringify(personalBonusPctTargets));

      const scopes = applyAll ? [activeYm, 'ALL'] : [activeYm];
      scopes.forEach(sc => {
        const idx = kpiHebdoRows.findIndex(r => Number(r.semaine_index) === -1 && r.representant_nom === repName && r.mois_commission === sc);
        if (idx >= 0) {
          kpiHebdoRows[idx].booke = salesGoal;
          kpiHebdoRows[idx].rdv_realise = commGoal;
        } else {
          kpiHebdoRows.push({ mois_commission: sc, semaine_index: -1, representant_nom: repName, booke: salesGoal, rdv_realise: commGoal });
        }
      });

      if (sb && currentProfile) {
        const rows = scopes.map(sc => ({
          mois_commission: sc,
          semaine_index: -1,
          representant_nom: repName,
          booke: salesGoal,
          rdv_realise: commGoal,
          updated_at: new Date().toISOString()
        }));
        const { error } = await sb.from('kpi_hebdo').upsert(rows, { onConflict: 'mois_commission,semaine_index,representant_nom' });
        if (error) console.warn('Sync targets cloud:', error.message);

        for (const sc of scopes) {
          await safeUpsertKpiHebdoRow({
            mois_commission: `${repName}_${sc}`,
            semaine_index: -7,
            representant_nom: JSON.stringify({ bonusPct: effectiveBonusPct }),
            booke: 0,
            rdv_realise: 0,
            updated_at: new Date().toISOString()
          });
        }
      }
    }

    function ensureMiniBarRocketStyles() {
      if (document.getElementById('korpo-mini-bar-rocket-css')) return;
      const st = document.createElement('style');
      st.id = 'korpo-mini-bar-rocket-css';
      st.textContent = `
        @keyframes korpoMiniRocketBob {
          0%, 100% { transform: translate(-50%, -50%) rotate(45deg) scale(1); }
          50% { transform: translate(-50%, -54%) rotate(48deg) scale(1.1); }
        }
        .korpo-mini-rocket-badge {
          position: absolute;
          top: 50%;
          z-index: 10;
          pointer-events: none;
          user-select: none;
          line-height: 1;
          font-size: 15px;
          filter: drop-shadow(0 1px 4px rgba(15, 23, 42, 0.35));
          transition: left 0.7s cubic-bezier(0.22, 1, 0.36, 1);
          animation: korpoMiniRocketBob 1.3s ease-in-out infinite;
        }
      `;
      document.head.appendChild(st);
    }

    function syncRocketOnProgressBar(fillEl, pctVal) {
      return; // fusée supprimée (design sobre)
      if (!fillEl) return;
      ensureMiniBarRocketStyles();
      const track = fillEl.parentElement;
      if (!track) return;
      track.classList.remove('overflow-hidden');
      track.classList.add('relative', 'overflow-visible');
      let rocketEl = track.querySelector('.korpo-mini-rocket-badge');
      if (!rocketEl) {
        rocketEl = document.createElement('span');
        rocketEl.className = 'korpo-mini-rocket-badge';
        rocketEl.textContent = '🚀';
        track.appendChild(rocketEl);
      }
      const clamped = Math.min(100, Math.max(2, Number(pctVal) || 0));
      rocketEl.style.left = `${clamped}%`;
    }

    function miniRocketProgressTrackHtml(fillClass, pctVal, heightClass = 'h-2.5', trackBgClass = 'bg-slate-100') {
      ensureMiniBarRocketStyles();
      const safePct = Math.min(100, Math.max(0, Number(pctVal) || 0));
      const rocketPos = Math.min(100, Math.max(2, safePct));
      return `
        <div class="relative w-full ${heightClass} ${trackBgClass} rounded-full overflow-visible">
          <div class="h-full ${fillClass} rounded-full transition-all duration-700 ease-out" style="width: ${safePct}%"></div>
          <span class="korpo-mini-rocket-badge" style="left: ${rocketPos}%">🚀</span>
        </div>
      `;
    }

    function updatePersonalGoalProgressBar(periodState, scopeFilter) {
      if (!currentProfile) return;
      const isAdmin = currentProfile.role === 'admin';
      const isInspectingRep = isAdmin && typeof scopeFilter === 'string' && scopeFilter.startsWith('rep:');
      const inspectedRepId = isInspectingRep ? scopeFilter.slice(4) : String(currentProfile.id);
      const inspectedRepObj = isInspectingRep
        ? state.representants.find(r => String(r.id) === inspectedRepId)
        : currentProfile;
      const pMode = periodState?.mode || 'this_month';
      const isMultiMonth = pMode === 'all' || pMode === 'this_year' || pMode === 'this_quarter';
      const activeYm = periodState?.singleMonth
        || (pMode === 'custom_range' && periodState?.startVal ? periodState.startVal.slice(0, 7) : '')
        || currentMonthStr;
      const inspectedRepName = inspectedRepObj?.nom || currentProfile.nom;

      const sourceRows = isInspectingRep
        ? (state.ventes || []).filter(v => String(v.representant_id) === inspectedRepId)
        : state.mesVentes;

      const myPeriodSales = sourceRows.filter(v => {
        if (!isInspectingRep && isAdmin && scopeFilter === 'direct') {
          if (String(v.representant_id) !== String(currentProfile.id)) return false;
        }
        return matchesSalePeriod(v, periodState, true);
      });

      const myOwnDirectSales = myPeriodSales.filter(v => String(v.representant_id) === inspectedRepId);

      let salesTarget = getSalesTargetForRep(inspectedRepName, activeYm);
      let commTarget = getCommissionTargetForRep(inspectedRepName, activeYm);
      const bizDaysInActiveMonth = Math.max(1, countBusinessDaysInMonth(activeYm));

      if (pMode === 'this_week') {
        const weekRatio = 5 / bizDaysInActiveMonth;
        salesTarget = Math.round(salesTarget * weekRatio);
        commTarget = Math.round(commTarget * weekRatio);
      } else if (pMode === 'specific_date') {
        const dayRatio = 1 / bizDaysInActiveMonth;
        salesTarget = Math.round(salesTarget * dayRatio);
        commTarget = Math.round(commTarget * dayRatio);
      } else if (pMode === 'custom_range') {
        const rangeRatio = computeCustomRangeMonthFactor(periodState?.startVal, periodState?.endVal);
        salesTarget = Math.round(salesTarget * rangeRatio);
        commTarget = Math.round(commTarget * rangeRatio);
      } else if (pMode === 'this_quarter') {
        salesTarget = salesTarget * 3;
        commTarget = commTarget * 3;
      } else if (pMode === 'this_year') {
        salesTarget = salesTarget * 12;
        commTarget = commTarget * 12;
      } else if (pMode === 'all') {
        const distinctSalesMonths = new Set(myOwnDirectSales.map(v => getSaleStatsMonth(v)).filter(Boolean));
        const salesMonthsList = distinctSalesMonths.size > 0 ? Array.from(distinctSalesMonths) : [currentMonthStr];
        salesTarget = salesMonthsList.reduce((sum, ym) => sum + getSalesTargetForRep(inspectedRepName, ym), 0);

        const distinctCommMonths = new Set(myPeriodSales.map(v => getSaleStatsMonth(v)).filter(Boolean));
        const commMonthsList = distinctCommMonths.size > 0 ? Array.from(distinctCommMonths) : [currentMonthStr];
        commTarget = commMonthsList.reduce((sum, ym) => sum + getCommissionTargetForRep(inspectedRepName, ym), 0);
      }

      const achievedSales = myOwnDirectSales.reduce((s, v) => s + Number(v.valeur || 0), 0);
      const achievedComm = myPeriodSales.reduce((s, v) => s + Number(v.commission_rep || 0), 0);

      const headerTitleEl = document.getElementById('goal-card-header-title');
      if (headerTitleEl) {
        const periodTag = periodState?.label || activeYm;
        headerTitleEl.textContent = isInspectingRep
          ? `Objectifs de ${inspectedRepName} — ${periodTag}`
          : (isMultiMonth ? `Mes objectifs — ${periodTag}` : `Mes objectifs — ${periodTag}`);
      }

      const salesExplicit = hasExplicitSalesTarget(inspectedRepName, activeYm);
      const commExplicit = hasExplicitCommTarget(inspectedRepName, activeYm);
      const undefinedGoalMsg = isAdmin ? 'À configurer dans Entreprises & Équipe' : 'Votre direction le fixera bientôt';

      // 1. Mise à jour de la barre TARGET COMMISSION ($)
      const commPct = commTarget > 0 ? Math.round((achievedComm / commTarget) * 100) : 0;
      const commRem = Math.max(0, commTarget - achievedComm);
      const cTitle = document.getElementById('comm-bar-title');
      const cSub = document.getElementById('comm-bar-subtitle');
      const cBadge = document.getElementById('comm-bar-pct-badge');
      const cFill = document.getElementById('comm-bar-fill');
      const cRem = document.getElementById('comm-bar-remaining');
      const cMsg = document.getElementById('comm-bar-status-msg');

      if (cTitle && cFill && !commExplicit) {
        cTitle.textContent = `Objectif de commission (${inspectedRepName})`;
        cSub.textContent = `${fmtMoney(achievedComm)} gagnés • objectif non défini`;
        cBadge.textContent = '—';
        cBadge.className = 'px-2 py-0.5 text-[11px] font-extrabold rounded-full bg-slate-100 text-slate-500 tabular-nums';
        cFill.style.width = '0%';
        syncRocketOnProgressBar(cFill, 0);
        cRem.textContent = 'Aucun objectif de commission pour le moment';
        cMsg.textContent = undefinedGoalMsg;
        cMsg.className = 'font-semibold text-slate-500';
      } else if (cTitle && cFill) {
        cTitle.textContent = `Objectif de commission (${inspectedRepName})`;
        cSub.textContent = `${fmtMoney(achievedComm)} / ${fmtMoney(commTarget)}`;
        cBadge.textContent = `${commPct} %`;
        cFill.style.width = `${Math.min(100, commPct)}%`;
        syncRocketOnProgressBar(cFill, commPct);
        if (commPct >= 100) {
          cBadge.className = 'px-2 py-0.5 text-[11px] font-extrabold rounded-full bg-emerald-600 text-white tabular-nums';
          cRem.textContent = `Dépassé de ${fmtMoney(achievedComm - commTarget)}`;
          cMsg.textContent = 'Objectif de commission atteint';
          cMsg.className = 'font-extrabold text-emerald-700';
        } else if (commPct >= 65) {
          cBadge.className = 'px-2 py-0.5 text-[11px] font-extrabold rounded-full bg-amber-100 text-amber-800 tabular-nums';
          cRem.textContent = `Reste à gagner : ${fmtMoney(commRem)}`;
          cMsg.textContent = 'Bien parti';
          cMsg.className = 'font-bold text-amber-700';
        } else {
          cBadge.className = 'px-2 py-0.5 text-[11px] font-extrabold rounded-full bg-emerald-100 text-emerald-800 tabular-nums';
          cRem.textContent = `Reste à gagner : ${fmtMoney(commRem)}`;
          cMsg.textContent = 'En progression';
          cMsg.className = 'font-semibold text-emerald-700/80';
        }
      }

      // 2. Mise à jour de la barre OBJECTIF VENTES ($)
      const salesPct = salesTarget > 0 ? Math.round((achievedSales / salesTarget) * 100) : 0;
      const salesRem = Math.max(0, salesTarget - achievedSales);
      const titleEl = document.getElementById('goal-bar-title');
      const subEl = document.getElementById('goal-bar-subtitle');
      const badgeEl = document.getElementById('goal-bar-pct-badge');
      const fillEl = document.getElementById('goal-bar-fill');
      const remEl = document.getElementById('goal-bar-remaining');
      const msgEl = document.getElementById('goal-bar-status-msg');

      if (!titleEl || !fillEl) return;
      titleEl.textContent = `Objectif de ventes (${inspectedRepName})`;
      if (!salesExplicit) {
        subEl.textContent = `${fmtMoney(achievedSales)} vendus • objectif non défini`;
        badgeEl.textContent = '—';
        badgeEl.className = 'px-2 py-0.5 text-[11px] font-extrabold rounded-full bg-slate-100 text-slate-500 tabular-nums';
        fillEl.style.width = '0%';
        syncRocketOnProgressBar(fillEl, 0);
        remEl.textContent = 'Aucun objectif de ventes pour le moment';
        msgEl.textContent = undefinedGoalMsg;
        msgEl.className = 'font-semibold text-slate-500';
        return;
      }
      subEl.textContent = `${fmtMoney(achievedSales)} / ${fmtMoney(salesTarget)}`;
      badgeEl.textContent = `${salesPct} %`;
      fillEl.style.width = `${Math.min(100, salesPct)}%`;
      syncRocketOnProgressBar(fillEl, salesPct);

      if (salesPct >= 100) {
        badgeEl.className = 'px-2 py-0.5 text-[11px] font-extrabold rounded-full bg-emerald-100 text-emerald-800 tabular-nums';
        fillEl.className = 'h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all duration-700 ease-out';
        remEl.textContent = `Dépassé de ${fmtMoney(achievedSales - salesTarget)}`;
        const bStr = formatBonusPctShort(getBonusPctForRep(inspectedRepName, activeYm));
        msgEl.textContent = isAdmin ? `Target atteint (+${bStr} Rep / -${bStr} Oli actif)` : `Bonus +${bStr} actif sur vos nouvelles ventes`;
        msgEl.className = 'font-extrabold text-emerald-600';
      } else if (salesPct >= 65) {
        badgeEl.className = 'px-2 py-0.5 text-[11px] font-extrabold rounded-full bg-amber-100 text-amber-800 tabular-nums';
        fillEl.className = 'h-full rounded-full bg-gradient-to-r from-indigo-600 via-amber-400 to-emerald-500 transition-all duration-700 ease-out';
        remEl.textContent = `Reste à vendre : ${fmtMoney(salesRem)}`;
        msgEl.textContent = 'Dernière ligne droite';
        msgEl.className = 'font-bold text-amber-700';
      } else {
        badgeEl.className = 'px-2 py-0.5 text-[11px] font-extrabold rounded-full bg-indigo-50 text-indigo-700 tabular-nums';
        fillEl.className = 'h-full rounded-full bg-gradient-to-r from-indigo-600 to-sky-500 transition-all duration-700 ease-out';
        remEl.textContent = `Reste à vendre : ${fmtMoney(salesRem)}`;
        msgEl.textContent = 'En progression';
        msgEl.className = 'font-semibold text-slate-500';
      }
    }

    function renderEquipeTargetsTable() {
      const tbody = document.getElementById('tbody-equipe-targets');
      if (!tbody) return;
      if (currentProfile?.role !== 'admin') {
        tbody.innerHTML = '';
        return;
      }
      const repNames = Array.from(new Set([
        ...getActiveKpiReps(),
        ...state.representants.map(r => r.nom)
      ])).filter(rn => !isRepArchived(rn));

      tbody.innerHTML = repNames.map(rn => {
        const repObj = state.representants.find(r => r.nom === rn);
        const roleLabel = repObj ? (repObj.role === 'admin' ? 'Admin' : 'Rep') : 'Rep';
        const commVal = getCommissionTargetForRep(rn, currentMonthStr);
        const salesVal = getSalesTargetForRep(rn, currentMonthStr);
        const bonusValPct = Math.round(getBonusPctForRep(rn, currentMonthStr) * 10000) / 100;
        const safeKey = rn;
        return `
          <tr class="hover:bg-slate-50/80 transition" data-target-rep="${esc(rn)}">
            <td class="py-3 px-4">
              <div class="font-bold text-slate-900 flex items-center gap-2">
                <span>${esc(rn)}</span>
                <span class="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">${roleLabel}</span>
              </div>
            </td>
            <td class="py-2.5 px-4">
              <div class="relative max-w-[170px]">
                <input type="number" step="100" min="0" data-comm-input="${esc(rn)}" value="${commVal}" class="w-full pl-3 pr-7 py-2 text-xs font-extrabold text-emerald-900 bg-emerald-50/50 border border-emerald-200 rounded-xl tabular-nums focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600" />
                <span class="absolute right-2.5 top-2 text-xs font-bold text-emerald-700">$</span>
              </div>
            </td>
            <td class="py-2.5 px-4">
              <div class="relative max-w-[170px]">
                <input type="number" step="500" min="0" data-sales-input="${esc(rn)}" value="${salesVal}" class="w-full pl-3 pr-7 py-2 text-xs font-bold text-slate-900 bg-slate-50 border border-slate-200 rounded-xl tabular-nums focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600" />
                <span class="absolute right-2.5 top-2 text-xs font-semibold text-slate-400">$</span>
              </div>
            </td>
            <td class="py-2.5 px-4">
              <div class="relative max-w-[130px]">
                <input type="number" step="0.25" min="0" max="50" data-bonus-input="${esc(rn)}" value="${bonusValPct}" class="w-full pl-3 pr-7 py-2 text-xs font-extrabold text-amber-900 bg-amber-50/60 border border-amber-200 rounded-xl tabular-nums focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500" />
                <span class="absolute right-2.5 top-2 text-xs font-bold text-amber-700">%</span>
              </div>
            </td>
            <td class="py-2.5 px-4 text-right">
              <button type="button" onclick="saveSingleEquipeTarget('${escJs(safeKey)}')" class="px-3 py-1.5 text-xs font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-xl transition">
                Enregistrer
              </button>
            </td>
          </tr>
        `;
      }).join('');
    }

    window.saveSingleEquipeTarget = async (repName) => {
      if (currentProfile?.role !== 'admin') return toast('Réservé à l’administrateur.', 'error');
      const commIn = document.querySelector(`input[data-comm-input="${repName}"]`);
      const salesIn = document.querySelector(`input[data-sales-input="${repName}"]`);
      const bonusIn = document.querySelector(`input[data-bonus-input="${repName}"]`);
      const newComm = parseFloat(commIn?.value) || 0;
      const newSales = parseFloat(salesIn?.value) || 0;
      const rawBonusPct = parseFloat(bonusIn?.value);
      const newBonusDec = isNaN(rawBonusPct) ? getBonusPctForRep(repName, currentMonthStr) : Math.max(0, rawBonusPct / 100);
      if (newComm <= 0 || newSales <= 0) return toast('Entrez des montants supérieurs à 0 $', 'error');

      await saveRepTargetsToStorageAndCloud(repName, currentMonthStr, newSales, newComm, true, newBonusDec);
      rebuildKpiStore();
      korpoSafe('renderMesVentes', () => renderMesVentes());
      korpoSafe('renderClassement', () => renderClassement());
      korpoSafe('renderKpiDashboard', () => renderKpiDashboard());
      korpoSafe('renderOverviewDashboard', () => renderOverviewDashboard());
      renderEquipeTargetsTable();
      toast(`Targets enregistrés pour ${repName} : ${fmtMoney0(newComm)} comm. / ${fmtMoney0(newSales)} ventes / +${formatBonusPctShort(newBonusDec)} bonus 🎯`);
    };

    document.getElementById('btn-save-all-equipe-targets')?.addEventListener('click', async () => {
      if (currentProfile?.role !== 'admin') return toast('Réservé à l’administrateur.', 'error');
      const rows = document.querySelectorAll('#tbody-equipe-targets tr[data-target-rep]');
      let count = 0;
      for (const tr of rows) {
        const rn = tr.getAttribute('data-target-rep');
        const newComm = parseFloat(tr.querySelector('input[data-comm-input]')?.value) || 0;
        const newSales = parseFloat(tr.querySelector('input[data-sales-input]')?.value) || 0;
        const rawBonusPct = parseFloat(tr.querySelector('input[data-bonus-input]')?.value);
        const newBonusDec = isNaN(rawBonusPct) ? getBonusPctForRep(rn, currentMonthStr) : Math.max(0, rawBonusPct / 100);
        if (rn && newComm > 0 && newSales > 0) {
          await saveRepTargetsToStorageAndCloud(rn, currentMonthStr, newSales, newComm, true, newBonusDec);
          count++;
        }
      }
      rebuildKpiStore();
      korpoSafe('renderMesVentes', () => renderMesVentes());
      korpoSafe('renderClassement', () => renderClassement());
      korpoSafe('renderKpiDashboard', () => renderKpiDashboard());
      korpoSafe('renderOverviewDashboard', () => renderOverviewDashboard());
      renderEquipeTargetsTable();
      toast(`${count} représentant(s) mis à jour 🎯`);
    });

    let commDisplayMode = localStorage.getItem('korpo_comm_display_mode_v1') || 'vendu';

    window.setCommDisplayMode = (mode) => {
      commDisplayMode = mode === 'confirme' ? 'confirme' : 'vendu';
      lsSet('korpo_comm_display_mode_v1', commDisplayMode);
      syncCommDisplayModeButtons();
      korpoSafe('renderMesVentes', () => renderMesVentes());
      if (currentProfile?.role === 'admin') {
        korpoSafe('renderAdminDashboard', () => renderAdminDashboard());
      }
    };

    function syncCommDisplayModeButtons() {
      const isConf = commDisplayMode === 'confirme';
      const rV = document.getElementById('btn-rep-comm-mode-vendu');
      const rC = document.getElementById('btn-rep-comm-mode-confirme');
      if (rV && rC) {
        rV.className = !isConf
          ? 'px-2.5 py-1 rounded bg-white text-slate-900 border border-slate-200 transition'
          : 'px-2.5 py-1 rounded text-slate-500 hover:text-slate-900 transition';
        rC.className = isConf
          ? 'px-2.5 py-1 rounded bg-white text-slate-900 border border-slate-200 transition'
          : 'px-2.5 py-1 rounded text-slate-500 hover:text-slate-900 transition';
      }
      const dV = document.getElementById('btn-dash-comm-mode-vendu');
      const dC = document.getElementById('btn-dash-comm-mode-confirme');
      if (dV && dC) {
        dV.className = !isConf
          ? 'px-3 py-1 rounded-lg bg-indigo-600 text-white shadow-2xs transition'
          : 'px-3 py-1 rounded-lg text-slate-600 hover:text-slate-900 transition';
        dC.className = isConf
          ? 'px-3 py-1 rounded-lg bg-emerald-600 text-white shadow-2xs transition'
          : 'px-3 py-1 rounded-lg text-slate-600 hover:text-slate-900 transition';
      }
    }

    window.toggleRepFutureCommQuickView = () => {
      const sel = document.getElementById('filter-rep-period');
      if (!sel) return;
      sel.value = sel.value === 'future' ? 'this_month' : 'future';
      syncPeriodInputsVisibility('filter-rep', false);
      if (sel.value === 'future') {
        switchTab('tab-mes-commissions');
        toast('🔮 Affichage de vos commissions prévues dans les prochains mois');
      }
      korpoSafe('renderMesVentes', () => renderMesVentes());
    };

    window.dismissRepDepositReminderBanner = () => {
      if (!currentProfile) return;
      try {
        localStorage.setItem(`korpo_deposit_reminder_dismissed_${currentProfile.id}_${currentDateStr}`, '1');
      } catch (e) {}
      document.getElementById('rep-deposit-reminder-banner')?.classList.add('hidden');
    };

    window.filterRepPendingDepositsOnly = () => {
      const statSel = document.getElementById('filter-rep-statut');
      if (statSel) {
        statSel.value = 'depot_attente';
        korpoSafe('renderMesVentes', () => renderMesVentes());
      }
    };

    function isPenultimateDayOfMonth(dateObj = new Date()) {
      const y = dateObj.getFullYear();
      const m = dateObj.getMonth();
      const lastDay = new Date(y, m + 1, 0).getDate();
      return dateObj.getDate() === (lastDay - 1);
    }

    function maybeSendPenultimateDayUnconfirmedPush(unconfirmedMonthSales) {
      if (!currentProfile || currentProfile.role === 'admin') return;
      if (!Array.isArray(unconfirmedMonthSales) || !unconfirmedMonthSales.length) return;
      const now = new Date();
      if (!isPenultimateDayOfMonth(now)) return;

      const sentKey = `korpo_penultimate_push_sent_${currentProfile.id}_${currentMonthStr}`;
      if (localStorage.getItem(sentKey) === '1') return;

      const clientNames = unconfirmedMonthSales.map(v => {
        const cli = v.client_nom || state.clients.find(c => String(c.id) === String(v.client_id))?.nom || 'Client';
        return `${cli} (${fmtMoney0(v.valeur)})`;
      });
      const previewClients = clientNames.slice(0, 3).join(', ') + (clientNames.length > 3 ? ` +${clientNames.length - 3}` : '');
      const title = `⏳ Fin de mois demain — ${unconfirmedMonthSales.length} dossier(s) non confirmé(s)`;
      const body = `Dépôt à confirmer pour ${formatYearMonthLabelFr(currentMonthStr)} : ${previewClients}. Ajoute la preuve avant la clôture !`;

      try {
        localStorage.setItem(sentKey, '1');
      } catch (e) {}

      if (isMentionPushCurrentlyEnabled()) {
        if (korpoSwRegistration && typeof korpoSwRegistration.showNotification === 'function') {
          korpoSwRegistration.showNotification(title, {
            body,
            tag: `korpo-month-end-${currentMonthStr}`,
            renotify: true,
            data: { url: './' }
          }).catch(() => {});
        } else if (Notification.permission === 'granted') {
          try {
            const n = new Notification(title, { body, tag: `korpo-month-end-${currentMonthStr}` });
            n.onclick = () => { window.focus(); filterRepPendingDepositsOnly(); n.close(); };
          } catch (e) {}
        }
      }
      toast(`${title} : ${previewClients}`);
    }

