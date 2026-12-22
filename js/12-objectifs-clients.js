    // =========================================================================
    let clientTargetsStore = lsGetJson('korpo_client_targets_v1', '[]');
    let companyTargetsMetaStore = lsGetJson('korpo_company_targets_meta_v1', '{}');

    function saveClientTargetsStore() {
      lsSet('korpo_client_targets_v1', JSON.stringify(clientTargetsStore));
    }

    async function saveCompanyTargetMeta(entNom, repNom, metaObj, scopeYm = 'ALL') {
      const key = scopeYm && scopeYm !== 'ALL'
        ? `${entNom}__${repNom || 'ALL'}__${scopeYm}`
        : `${entNom}__${repNom || 'ALL'}`;
      companyTargetsMetaStore[key] = { ...metaObj, entNom, repNom: repNom || 'ALL', monthScope: scopeYm || 'ALL' };
      lsSet('korpo_company_targets_meta_v1', JSON.stringify(companyTargetsMetaStore));
      applyCompanyTargetsMetaToStore();
      if (sb && currentProfile) {
        await safeUpsertKpiHebdoRow({
          mois_commission: key,
          semaine_index: -8,
          representant_nom: JSON.stringify(companyTargetsMetaStore[key]),
          booke: 0,
          rdv_realise: 0,
          updated_at: new Date().toISOString()
        });
      }
    }

    async function removeCompanyTargetMeta(key) {
      delete companyTargetsMetaStore[key];
      lsSet('korpo_company_targets_meta_v1', JSON.stringify(companyTargetsMetaStore));
      if (sb && currentProfile) {
        try {
          await sb.from('kpi_hebdo').delete().eq('mois_commission', key).eq('semaine_index', -8);
        } catch (e) {}
      }
    }

    function applyCompanyTargetsMetaToStore() {
      if (!companyTargetsMetaStore || typeof companyTargetsMetaStore !== 'object') return;
      const entries = Object.entries(companyTargetsMetaStore);
      if (!entries.length) return;

      // D'abord appliquer les règles globales ('ALL'), puis les règles spécifiques à un mois ('YYYY-MM')
      const sortedEntries = entries.sort((a, b) => {
        const scA = a[1]?.monthScope || (a[0].split('__')[2] || 'ALL');
        const scB = b[1]?.monthScope || (b[0].split('__')[2] || 'ALL');
        if (scA === scB) return 0;
        return scA === 'ALL' ? -1 : 1;
      });

      sortedEntries.forEach(([key, meta]) => {
        if (!meta || typeof meta !== 'object') return;
        const parts = key.split('__');
        const entNom = meta.entNom || parts[0];
        const repNom = meta.repNom || parts[1] || 'ALL';
        const monthScope = meta.monthScope || parts[2] || 'ALL';
        const monthlyAmt = Number(meta.monthlyAmount || (meta.annualAmount ? Math.round((Number(meta.annualAmount) / 12) * 100) / 100 : 0));
        if (!entNom || monthlyAmt <= 0) return;

        const targetMonths = monthScope === 'ALL' ? Object.keys(kpiStore) : (kpiStore[monthScope] ? [monthScope] : []);
        targetMonths.forEach(ym => {
          const mObj = kpiStore[ym];
          if (!mObj || !mObj.entreprises) return;
          if (!mObj.entreprises[entNom]) {
            const nw = mObj.num_weeks || 4;
            mObj.entreprises[entNom] = {
              reps: {
                'Olivier': { weeks: Array(nw).fill(0), cumul: 0, objectif: 0 },
                'Jean-Sébastien': { weeks: Array(nw).fill(0), cumul: 0, objectif: 0 },
                'Gabryel': { weeks: Array(nw).fill(0), cumul: 0, objectif: 0 },
                'Samuel': { weeks: Array(nw).fill(0), cumul: 0, objectif: 0 },
                'Alexandre': { weeks: Array(nw).fill(0), cumul: 0, objectif: 0 }
              },
              total: { weeks: Array(nw).fill(0), cumul: 0, objectif: 0 }
            };
          }
          if (repNom === 'ALL') {
            mObj.entreprises[entNom].total.objectif = monthlyAmt;
          } else if (mObj.entreprises[entNom].reps[repNom]) {
            mObj.entreprises[entNom].reps[repNom].objectif = monthlyAmt;
            // Recalculer le total compagnie uniquement si aucune règle globale 'ALL' explicite n'a été posée sur cette compagnie
            const hasExplicitAll = Boolean(companyTargetsMetaStore[`${entNom}__ALL`] || companyTargetsMetaStore[`${entNom}__ALL__${ym}`]);
            if (!hasExplicitAll) {
              mObj.entreprises[entNom].total.objectif = Object.values(mObj.entreprises[entNom].reps)
                .reduce((s, r) => s + Number(r.objectif || 0), 0);
            }
          }
        });
      });
    }

    window.openClientTargetsPanel = (presetEnt = '', presetClient = '') => {
      if (currentProfile?.role !== 'admin') return;
      const panel = document.getElementById('kpi-targets-panel');
      panel.classList.remove('hidden');
      populateTargetFormOptions();
      if (presetEnt) document.getElementById('target-ent-select').value = presetEnt;
      updateTargetClientDatalist();
      if (presetClient) document.getElementById('target-client-input').value = presetClient;
      renderActiveClientTargetsList();
      panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    };

    function populateTargetFormOptions() {
      const entSel = document.getElementById('target-ent-select');
      if (!entSel) return;
      const entNames = new Set(['Toitex', 'MonSpray', 'VerreVDM', 'Groupe Diamant Pro', 'MaClim', ...state.entreprises.map(e => e.nom)].filter(en => !isEntrepriseArchived(en)));
      const cur = entSel.value;
      entSel.innerHTML = Array.from(entNames).map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
      if (cur && entNames.has(cur)) entSel.value = cur;
      updateTargetClientDatalist();
    }

    function uniqueClientsByName(list) {
      const seen = new Set();
      return (list || []).filter(c => {
        const k = normClientKey(c.nom);
        if (!k || seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    }

    function updateTargetClientDatalist() {
      const entName = document.getElementById('target-ent-select')?.value;
      const dl = document.getElementById('target-clients-datalist');
      if (!dl) return;
      const entObj = state.entreprises.find(e => e.nom === entName);
      const matchingClients = uniqueClientsByName(
        entObj ? state.clients.filter(c => String(c.entreprise_id) === String(entObj.id)) : state.clients
      );
      dl.innerHTML = matchingClients.map(c => `<option value="${esc(c.nom)}">`).join('');
    }

    function renderActiveClientTargetsList() {
      const box = document.getElementById('active-client-targets-list');
      if (!box) return;
      const companyEntries = Object.entries(companyTargetsMetaStore || {}).filter(([, m]) => m && Number(m.monthlyAmount || m.annualAmount) > 0);
      if (!clientTargetsStore.length && !companyEntries.length) {
        box.innerHTML = `<div class="col-span-full text-xs text-slate-400 italic py-2">Aucun objectif personnalisé par compagnie ou client pour le moment. Utilisez le formulaire ci-dessus pour en activer un.</div>`;
        return;
      }

      const companyCardsHtml = companyEntries.map(([key, m]) => {
        const entN = m.entNom || key.split('__')[0];
        const repN = m.repNom || key.split('__')[1] || 'ALL';
        const isAnn = m.periodicity === 'annual';
        const labelVal = isAnn
          ? `${fmtMoney0(m.annualAmount)}/an (${fmtMoney0(m.monthlyAmount)}/mois)`
          : `${fmtMoney0(m.monthlyAmount)}/mois (${fmtMoney0(m.annualAmount || (m.monthlyAmount * 12))}/an)`;
        const safeKey = key;
        return `
          <div class="flex items-center justify-between p-3 rounded-xl border bg-indigo-50/50 border-indigo-200">
            <div class="min-w-0 pr-2">
              <div class="text-xs font-extrabold text-indigo-950 truncate">🏢 ${esc(entN)} <span class="text-[10px] font-bold px-1.5 py-0.2 rounded bg-indigo-100 text-indigo-700">${isAnn ? 'Annuel' : 'Mensuel'}</span></div>
              <div class="text-[11px] text-slate-700 tabular-nums mt-0.5">Cible : <strong>${labelVal}</strong> • ${esc(repN === 'ALL' ? 'Équipe' : repN)}</div>
            </div>
            <button type="button" onclick="deleteCompanyTargetEntry('${escJs(safeKey)}')" title="Supprimer cet objectif compagnie" class="px-2 py-1 text-[10px] font-bold text-rose-600 hover:bg-rose-50 rounded-lg shrink-0">✕</button>
          </div>
        `;
      }).join('');

      const clientCardsHtml = clientTargetsStore.map((t, idx) => `
        <div class="flex items-center justify-between p-3 rounded-xl border ${t.active !== false ? 'bg-emerald-50/50 border-emerald-200' : 'bg-slate-50 border-slate-200 opacity-60'}">
          <div class="min-w-0 pr-2">
            <div class="text-xs font-extrabold text-slate-900 truncate">👤 ${esc(t.clientNom || 'Toute la compagnie')} <span class="text-[10px] font-semibold text-slate-500">(${esc(t.entNom)})</span></div>
            <div class="text-[11px] text-slate-600 tabular-nums">Cible : <strong>${t.periodicity === 'annual' ? `${fmtMoney0(t.annualObjectif || (t.objectif * 12))}/an` : `${fmtMoney0(t.objectif)}/mois`}</strong> • ${esc(t.repNom === 'ALL' ? 'Équipe' : t.repNom)}</div>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <button type="button" onclick="toggleClientTargetActive(${idx})" title="Activer / Désactiver" class="px-2 py-1 text-[10px] font-bold rounded-lg ${t.active !== false ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-700'}">
              ${t.active !== false ? 'Actif' : 'Inactif'}
            </button>
            <button type="button" onclick="removeClientTarget(${idx})" title="Supprimer" class="px-2 py-1 text-[10px] font-bold text-rose-600 hover:bg-rose-50 rounded-lg">✕</button>
          </div>
        </div>
      `).join('');

      box.innerHTML = companyCardsHtml + clientCardsHtml;
    }

    window.deleteCompanyTargetEntry = async (key) => {
      await removeCompanyTargetMeta(key);
      renderActiveClientTargetsList();
      korpoSafe('renderKpiDashboard', () => renderKpiDashboard());
      toast('Objectif compagnie supprimé');
    };

    window.toggleClientTargetActive = (idx) => {
      if (!clientTargetsStore[idx]) return;
      clientTargetsStore[idx].active = clientTargetsStore[idx].active === false ? true : false;
      saveClientTargetsStore();
      renderActiveClientTargetsList();
      korpoSafe('renderKpiDashboard', () => renderKpiDashboard());
      toast(clientTargetsStore[idx].active ? 'Objectif client activé' : 'Objectif client mis en pause');
    };

    window.removeClientTarget = (idx) => {
      clientTargetsStore.splice(idx, 1);
      saveClientTargetsStore();
      renderActiveClientTargetsList();
      korpoSafe('renderKpiDashboard', () => renderKpiDashboard());
      toast('Objectif client supprimé');
    };

    let repTargetsOverrides = lsGetJson('korpo_rep_targets_v1', '{}');

    function applyRepTargetsOverridesToStore() {
      Object.entries(repTargetsOverrides).forEach(([key, vals]) => {
        const [scopeYm, rn] = key.split('_');
        const targetMonths = scopeYm === 'ALL' ? Object.keys(kpiStore) : (kpiStore[scopeYm] ? [scopeYm] : []);
        targetMonths.forEach(ym => {
          const mObj = kpiStore[ym];
          if (!mObj || !mObj.reps || !mObj.reps[rn]) return;
          mObj.reps[rn]['Vente $'].objectif = Number(vals.dollars || 0);
          mObj.reps[rn]['Booké'].objectif = Number(vals.booke || 0);
          mObj.reps[rn]['RDV Réalisé'].objectif = Number(vals.rdv || 0);
          mObj.reps[rn]['Ventes OTS'].objectif = Number(vals.ots || 0);
          mObj.reps[rn]['Ventes SUIVI'].objectif = Number(vals.suivi || 0);
          mObj.reps[rn]['% Close'].objectif = Number(vals.close || 0);
          recalcTeamObjectivesForMonth(mObj);
        });
      });
    }

    function recalcTeamObjectivesForMonth(mObj) {
      if (!mObj || !mObj.team || !mObj.reps) return;
      const ym = mObj.ym || '';
      const reps = Object.keys(mObj.reps);
      reps.forEach(rn => {
        const factor = isRepArchived(rn) ? (isValidYearMonth(ym) ? getRepArchiveMonthFactor(rn, ym) : 0) : 1;
        if (factor < 1) {
          const entry = findArchivedRepEntry(rn);
          const snapObj = entry?.targets || {};
          const applyFactor = (mk, baseVal) => {
            if (!mObj.reps[rn][mk]) return;
            const rawBase = Number(baseVal || mObj.reps[rn][mk].objectif || 0);
            mObj.reps[rn][mk].objectif = Math.round(rawBase * factor * 100) / 100;
          };
          applyFactor('Vente $', snapObj.dollars);
          applyFactor('Booké', snapObj.booke);
          applyFactor('RDV Réalisé', snapObj.rdv);
          applyFactor('Ventes OTS', snapObj.ots);
          applyFactor('Ventes SUIVI', snapObj.suivi);
          if (factor === 0 && mObj.reps[rn]['% Close']) mObj.reps[rn]['% Close'].objectif = 0;
        }
      });
      mObj.team['Booké'].objectif = Math.round(reps.reduce((s, rn) => s + Number(mObj.reps[rn]['Booké']?.objectif || 0), 0));
      mObj.team['RDV RÉA'].objectif = Math.round(reps.reduce((s, rn) => s + Number(mObj.reps[rn]['RDV Réalisé']?.objectif || 0), 0));
      mObj.team['VENTE OTS'].objectif = Math.round(reps.reduce((s, rn) => s + Number(mObj.reps[rn]['Ventes OTS']?.objectif || 0), 0));
      mObj.team['VENTE SUIVI'].objectif = Math.round(reps.reduce((s, rn) => s + Number(mObj.reps[rn]['Ventes SUIVI']?.objectif || 0), 0));
      mObj.team['VENTE TOTAL'].objectif = mObj.team['VENTE OTS'].objectif + mObj.team['VENTE SUIVI'].objectif;
      mObj.team['VENTE $'].objectif = Math.round(reps.reduce((s, rn) => s + Number(mObj.reps[rn]['Vente $']?.objectif || 0), 0) * 100) / 100;
    }

    function syncRepTargetInputs() {
      const repSel = document.getElementById('rep-target-select');
      if (!repSel) return;
      const rn = repSel.value;
      const curSelMonth = document.getElementById('kpi-select-month')?.value || currentMonthStr;
      const ym = curSelMonth.startsWith('YEAR_') ? currentMonthStr : curSelMonth;
      const mObj = ensureKpiMonthStructure(ym);
      const rData = mObj.reps[rn] || {};
      const commEl = document.getElementById('rep-obj-comm');
      if (commEl) commEl.value = getCommissionTargetForRep(rn, ym);
      const bonusEl = document.getElementById('rep-obj-bonus');
      if (bonusEl) bonusEl.value = Math.round(getBonusPctForRep(rn, ym) * 10000) / 100;
      document.getElementById('rep-obj-dollars').value = rData['Vente $']?.objectif ?? 150000;
      document.getElementById('rep-obj-booke').value = rData['Booké']?.objectif ?? 80;
      document.getElementById('rep-obj-rdv').value = rData['RDV Réalisé']?.objectif ?? 60;
      document.getElementById('rep-obj-ots').value = rData['Ventes OTS']?.objectif ?? 10;
      document.getElementById('rep-obj-suivi').value = rData['Ventes SUIVI']?.objectif ?? 20;
      document.getElementById('rep-obj-close').value = rData['% Close']?.objectif ?? 35;
    }

    window.openRepTargetsPanel = (presetRep = '') => {
      if (currentProfile?.role !== 'admin') return;
      const panel = document.getElementById('kpi-targets-panel');
      panel.classList.remove('hidden');
      const activeFilterRep = presetRep || document.getElementById('kpi-select-rep')?.value;
      const repSel = document.getElementById('rep-target-select');
      if (repSel && activeFilterRep && activeFilterRep !== 'ALL' && ALL_KPI_REPS.includes(activeFilterRep)) {
        repSel.value = activeFilterRep;
      }
      syncRepTargetInputs();
      populateTargetFormOptions();
      renderActiveClientTargetsList();
      panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    };

    function initClientTargetsControls() {
      applyRepTargetsOverridesToStore();
      const btnToggle = document.getElementById('btn-kpi-targets-toggle');
      if (btnToggle) {
        btnToggle.addEventListener('click', () => {
          const panel = document.getElementById('kpi-targets-panel');
          panel.classList.toggle('hidden');
          if (!panel.classList.contains('hidden')) {
            const activeFilterRep = document.getElementById('kpi-select-rep')?.value;
            const repSel = document.getElementById('rep-target-select');
            if (repSel && activeFilterRep && activeFilterRep !== 'ALL' && ALL_KPI_REPS.includes(activeFilterRep)) {
              repSel.value = activeFilterRep;
            }
            syncRepTargetInputs();
            populateTargetFormOptions();
            renderActiveClientTargetsList();
          }
        });
      }

      const repTargetSel = document.getElementById('rep-target-select');
      if (repTargetSel) repTargetSel.addEventListener('change', syncRepTargetInputs);

      const formRepTarget = document.getElementById('form-rep-target');
      if (formRepTarget) {
        formRepTarget.addEventListener('submit', async (e) => {
          e.preventDefault();
          const rn = document.getElementById('rep-target-select').value;
          const commGoal = parseFloat(document.getElementById('rep-obj-comm')?.value) || 0;
          const dollars = parseFloat(document.getElementById('rep-obj-dollars').value) || 0;
          const bonusPctInput = parseFloat(document.getElementById('rep-obj-bonus')?.value);
          const bonusPctDec = isNaN(bonusPctInput) ? getBonusPctForRep(rn, currentMonthStr) : Math.max(0, bonusPctInput / 100);
          const booke = parseFloat(document.getElementById('rep-obj-booke').value) || 0;
          const rdv = parseFloat(document.getElementById('rep-obj-rdv').value) || 0;
          const ots = parseFloat(document.getElementById('rep-obj-ots').value) || 0;
          const suivi = parseFloat(document.getElementById('rep-obj-suivi').value) || 0;
          const close = parseFloat(document.getElementById('rep-obj-close').value) || 0;
          const applyAll = document.getElementById('rep-target-apply-all').checked;

          const curSelMonth = document.getElementById('kpi-select-month')?.value || currentMonthStr;
          const activeYm = curSelMonth.startsWith('YEAR_') ? currentMonthStr : curSelMonth;
          ensureKpiMonthStructure(activeYm);

          const scopeKey = applyAll ? `ALL_${rn}` : `${activeYm}_${rn}`;
          repTargetsOverrides[scopeKey] = { dollars, booke, rdv, ots, suivi, close, comm: commGoal, bonusPct: bonusPctDec };
          lsSet('korpo_rep_targets_v1', JSON.stringify(repTargetsOverrides));

          await saveRepTargetsToStorageAndCloud(rn, activeYm, dollars, commGoal, applyAll, bonusPctDec);

          const monthsToUpdate = applyAll ? Object.keys(kpiStore) : [activeYm];
          monthsToUpdate.forEach(ym => {
            const mObj = ensureKpiMonthStructure(ym);
            if (!mObj.reps[rn]) return;
            mObj.reps[rn]['Vente $'].objectif = dollars;
            mObj.reps[rn]['Booké'].objectif = booke;
            mObj.reps[rn]['RDV Réalisé'].objectif = rdv;
            mObj.reps[rn]['Ventes OTS'].objectif = ots;
            mObj.reps[rn]['Ventes SUIVI'].objectif = suivi;
            mObj.reps[rn]['% Close'].objectif = close;
            recalcTeamObjectivesForMonth(mObj);
          });

          lsSet('korpo_kpi_store_v1', JSON.stringify(kpiStore));
          korpoSafe('renderKpiDashboard', () => renderKpiDashboard());
          korpoSafe('renderMesVentes', () => renderMesVentes());
          toast(`Objectifs mis à jour pour ${rn} : ${fmtMoney0(commGoal)} comm. / ${fmtMoney0(dollars)} ventes ✓`);
        });
      }
      const btnClose = document.getElementById('btn-kpi-close-targets');
      if (btnClose) {
        btnClose.addEventListener('click', () => {
          document.getElementById('kpi-targets-panel').classList.add('hidden');
        });
      }
      const entSel = document.getElementById('target-ent-select');
      if (entSel) entSel.addEventListener('change', updateTargetClientDatalist);

      const perSel = document.getElementById('target-periodicity-select');
      if (perSel) {
        perSel.addEventListener('change', () => {
          const isAnnual = perSel.value === 'annual';
          const wrap = document.getElementById('target-all-months-wrapper');
          if (wrap) wrap.classList.toggle('hidden', isAnnual);
        });
      }

      const form = document.getElementById('form-client-target');
      if (form) {
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const entNom = document.getElementById('target-ent-select').value;
          const clientNom = document.getElementById('target-client-input').value.trim();
          const repNom = document.getElementById('target-rep-select').value;
          const periodicity = document.getElementById('target-periodicity-select')?.value || 'monthly';
          const isAnnualInput = periodicity === 'annual';
          const rawAmount = parseAmount(document.getElementById('target-amount-input').value);
          const allMonths = isAnnualInput ? true : document.getElementById('target-apply-all-months').checked;
          const curSelMonth = document.getElementById('kpi-select-month').value;
          const targetMonth = allMonths ? 'ALL' : (curSelMonth.startsWith('YEAR_') ? currentMonthStr : curSelMonth);

          if (!rawAmount || isNaN(rawAmount) || rawAmount <= 0) return toast('Entrez un objectif supérieur à 0 $', 'error');

          const monthlyEquivalent = isAnnualInput ? Math.round((rawAmount / 12) * 100) / 100 : rawAmount;
          const annualEquivalent = isAnnualInput ? rawAmount : (rawAmount * 12);

          // Si aucun client précis n'est saisi, mettre à jour l'objectif de la compagnie dans kpiStore
          if (!clientNom) {
            const monthsToUpdate = allMonths ? Object.keys(kpiStore) : [targetMonth];
            monthsToUpdate.forEach(ym => ensureKpiMonthStructure(ym));
            await saveCompanyTargetMeta(entNom, repNom, {
              periodicity,
              monthlyAmount: monthlyEquivalent,
              annualAmount: annualEquivalent
            }, targetMonth);
            lsSet('korpo_kpi_store_v1', JSON.stringify(kpiStore));
            toast(isAnnualInput
              ? `Objectif annuel mis à jour pour ${entNom} : ${fmtMoney0(annualEquivalent)}/an (${fmtMoney0(monthlyEquivalent)}/mois)`
              : `Objectif mensuel mis à jour pour ${entNom} : ${fmtMoney0(monthlyEquivalent)}/mois`);
          } else {
            // Enregistrer ou remplacer l'objectif spécifique à ce client
            const existingIdx = clientTargetsStore.findIndex(x =>
              x.entNom.toLowerCase() === entNom.toLowerCase() &&
              x.clientNom.toLowerCase() === clientNom.toLowerCase() &&
              x.repNom === repNom
            );
            const entry = {
              entNom,
              clientNom,
              repNom,
              objectif: monthlyEquivalent,
              annualObjectif: isAnnualInput ? annualEquivalent : null,
              periodicity,
              monthScope: targetMonth,
              active: true
            };
            if (existingIdx >= 0) clientTargetsStore[existingIdx] = entry;
            else clientTargetsStore.push(entry);
            saveClientTargetsStore();
            toast(isAnnualInput
              ? `Objectif annuel activé pour ${clientNom} (${fmtMoney0(annualEquivalent)}/an)`
              : `Objectif mensuel activé pour ${clientNom} (${fmtMoney0(monthlyEquivalent)}/mois)`);
          }

          document.getElementById('target-client-input').value = '';
          document.getElementById('target-amount-input').value = '';
          renderActiveClientTargetsList();
          korpoSafe('renderKpiDashboard', () => renderKpiDashboard());
        });
      }
    }

    function renderClientObjectivesGrid(selVal, repFilter, entFilter = 'ALL') {
      const grid = document.getElementById('kpi-client-objectives-grid');
      const badge = document.getElementById('kpi-client-obj-badge');
      if (!grid || !badge) return;

      const kpiMode = document.getElementById('kpi-period-mode')?.value || '';
      const isAll = kpiMode === 'all';
      const isWeek = kpiMode === 'this_week';
      const isCustomRange = kpiMode === 'custom_range';
      const isYear = !isWeek && !isCustomRange && selVal && selVal.startsWith('YEAR_');
      const isQuarter = !isWeek && !isCustomRange && selVal && selVal.startsWith('QUARTER_');
      const yearPrefix = isYear ? selVal.replace('YEAR_', '') : null;
      const quarterTarget = isQuarter ? selVal.replace('QUARTER_', '') : null;
      const activeTargets = clientTargetsStore.filter(t => {
        if (t.active === false) return false;
        if (entFilter && entFilter !== 'ALL' && t.entNom.toLowerCase() !== entFilter.toLowerCase()) return false;
        if (repFilter !== 'ALL' && t.repNom !== 'ALL' && t.repNom !== repFilter) return false;
        if (!isAll && !isYear && !isQuarter && !isWeek && !isCustomRange && t.monthScope !== 'ALL' && t.monthScope !== selVal) return false;
        return true;
      });

      badge.textContent = `${activeTargets.length} actif(s)`;

      if (!activeTargets.length) {
        grid.innerHTML = `
          <div class="col-span-full rounded-2xl border border-dashed border-slate-300 p-6 text-center space-y-2">
            <div class="text-xs font-bold text-slate-700">Aucun objectif client activé pour cette sélection</div>
            <p class="text-[11px] text-slate-500 max-w-md mx-auto">Cliquez sur « + Ajouter / Modifier un objectif client » pour définir une cible mensuelle en dollars sur un client précis (ex. un compte clé Toitex, MaClim ou MonSpray).</p>
          </div>
        `;
        return;
      }

      const customRangeFactor = isCustomRange
        ? computeCustomRangeMonthFactor(
            document.getElementById('kpi-custom-start')?.value || `${currentMonthStr}-01`,
            document.getElementById('kpi-custom-end')?.value || currentDateStr
          )
        : (isWeek ? (5 / Math.max(1, countBusinessDaysInMonth(currentMonthStr))) : 1);

      const monthsCount = isAll
        ? Object.keys(kpiStore).filter(isValidYearMonth).length || 1
        : (isYear
          ? Object.keys(kpiStore).filter(ym => ym.startsWith(yearPrefix)).length || 1
          : (isQuarter
            ? Object.keys(kpiStore).filter(ym => getQuarterForMonth(ym) === quarterTarget).length || 1
            : ((isWeek || isCustomRange) ? customRangeFactor : 1)));

      grid.innerHTML = activeTargets.map(t => {
        const targetAmount = Math.round((t.monthScope === 'ALL' ? (t.objectif * monthsCount) : (t.objectif * ((isWeek || isCustomRange) ? customRangeFactor : 1))));
        const matchedSales = state.ventes.filter(v => {
          const ent = state.entreprises.find(e => e.id === v.entreprise_id)?.nom || '';
          const cli = state.clients.find(c => c.id === v.client_id)?.nom || '';
          const rep = state.representants.find(r => r.id === v.representant_id)?.nom || '';
          if (ent.toLowerCase() !== t.entNom.toLowerCase()) return false;
          if (cli.toLowerCase() !== t.clientNom.toLowerCase()) return false;
          if (t.repNom !== 'ALL' && rep !== t.repNom) return false;
          if (repFilter !== 'ALL' && rep !== repFilter) return false;
          if (isWeek) return matchesSalePeriod(v, { mode: 'this_week', weekBounds: getCurrentWeekBounds(today) }, true);
          if (isCustomRange) {
            const sVal = document.getElementById('kpi-custom-start')?.value || '';
            const eVal = document.getElementById('kpi-custom-end')?.value || '';
            return matchesSalePeriod(v, { mode: 'custom_range', startVal: sVal, endVal: eVal }, true);
          }
          if (isAll) return true;
          const ym = getSaleStatsMonth(v);
          if (isYear) return ym.startsWith(yearPrefix);
          if (isQuarter) return getQuarterForMonth(ym) === quarterTarget;
          return ym === selVal;
        });

        const realized = matchedSales.reduce((s, v) => s + Number(v.valeur || 0), 0);
        const pct = targetAmount > 0 ? Math.round((realized / targetAmount) * 100) : 0;

        return `
          <div class="rounded-2xl border border-slate-200/90 p-4 bg-slate-50/40 flex flex-col justify-between space-y-3">
            <div class="space-y-2">
              <div class="flex items-center justify-between gap-2">
                <div class="font-extrabold text-sm text-slate-900 truncate">${esc(t.clientNom)}</div>
                ${entBadge(t.entNom)}
              </div>
              <div class="flex items-center justify-between text-[11px] text-slate-500">
                <span>Rep : <strong>${esc(t.repNom === 'ALL' ? 'Tous' : t.repNom)}</strong></span>
                <span class="font-extrabold ${pct >= 100 ? 'text-emerald-600' : 'text-slate-700'} tabular-nums">${pct} %</span>
              </div>
              <div class="flex items-baseline justify-between pt-0.5">
                <span class="text-xl font-extrabold text-slate-900 tabular-nums">${fmtMoney0(realized)}</span>
                <span class="text-[11px] text-slate-400">Obj : ${fmtMoney0(targetAmount)}</span>
              </div>
              <div class="w-full h-2 bg-slate-200/70 rounded-full overflow-hidden">
                <div class="h-full ${progressColor(pct)} rounded-full" style="width: ${Math.min(100, pct)}%"></div>
              </div>
            </div>
            <div class="flex items-center justify-between text-[11px] text-slate-400 pt-1 border-t border-slate-100">
              <span>${matchedSales.length} vente(s) enregistrée(s)</span>
              ${statusBadge(realized, targetAmount)}
            </div>
          </div>
        `;
      }).join('');
    }

