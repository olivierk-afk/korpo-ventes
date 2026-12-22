    function getRateForSale(repId, entId, clientId) {
      const rStr = String(repId || '');
      const eStr = String(entId || '');
      const cStr = clientId ? String(clientId) : '';
      return (cStr && state.taux.find(t => String(t.representant_id) === rStr && String(t.entreprise_id) === eStr && String(t.client_id || '') === cStr))
        || state.taux.find(t => String(t.representant_id) === rStr && String(t.entreprise_id) === eStr && !t.client_id);
    }

    // Volume vendu avant cette vente (par date de vente, puis ordre de saisie) : une vente faite avant
    // l'atteinte de l'objectif n'obtient jamais le bonus, même modifiée plus tard.
    function getRepMonthPriorSalesVolume(repId, ym, excludeSaleId = null, saleDate = null) {
      const rStr = String(repId || '');
      const targetYm = ym || currentMonthStr;
      const sourceList = (state.ventes && state.ventes.length) ? state.ventes : (state.mesVentes || []);
      const self = excludeSaleId ? sourceList.find(v => String(v.id) === String(excludeSaleId)) : null;
      const myDate = String(saleDate || self?.date_vente || '');
      const myOrder = String(self?.created_at || '\uffff'); // vente pas encore saisie : après toutes celles du même jour
      return sourceList.reduce((sum, v) => {
        if (excludeSaleId && String(v.id) === String(excludeSaleId)) return sum;
        if (String(v.representant_id) !== rStr) return sum;
        const d = String(v.date_vente || '');
        if (myDate && (d > myDate || (d === myDate && String(v.created_at || '') > myOrder))) return sum;
        const vYm = getSaleStatsMonth(v);
        if (vYm !== targetYm) return sum;
        return sum + Number(v.valeur || 0);
      }, 0);
    }

    function getEffectiveRatesWithTargetBonus(repId, entId, clientId, ym, excludeSaleId = null, customPriorVolume = null, saleDate = null) {
      let rateObj = getRateForSale(repId, entId, clientId);
      if (!rateObj && state.mesVentes && state.mesVentes.length) {
        const pastSale = state.mesVentes.find(v => String(v.representant_id) === String(repId) && String(v.entreprise_id) === String(entId) && Number(v.taux_rep_applique) > 0);
        if (pastSale) {
          rateObj = { taux: Number(pastSale.taux_rep_applique), taux_olivier: Number(pastSale.taux_olivier_applique || 0) };
        }
      }

      const baseRep = rateObj ? Number(rateObj.taux) : 0;
      const baseOli = rateObj ? Number(rateObj.taux_olivier) : 0;

      const repObj = state.representants.find(r => String(r.id) === String(repId))
        || (currentProfile && String(currentProfile.id) === String(repId) ? currentProfile : null);
      const repName = repObj?.nom || '';
      const activeYm = ym || currentMonthStr;
      const salesTarget = repName ? getSalesTargetForRep(repName, activeYm) : 0;
      const priorVolume = customPriorVolume !== null
        ? Number(customPriorVolume)
        : getRepMonthPriorSalesVolume(repId, activeYm, excludeSaleId, saleDate);

      // Le bonus configurable (+X% Rep / -X% Olivier) s'applique uniquement sur les nouvelles ventes une fois l'objectif mensuel atteint (non rétroactif)
      const isRepRole = !repObj || repObj.role !== 'admin';
      const configuredBonusPct = repName ? getBonusPctForRep(repName, activeYm) : 0.01;
      const bonusActive = Boolean(rateObj && isRepRole && configuredBonusPct > 0 && salesTarget > 0 && priorVolume >= salesTarget);
      const bonusDelta = bonusActive ? configuredBonusPct : 0;

      const finalRep = Math.round((baseRep + bonusDelta) * 100000) / 100000;
      const finalOli = bonusActive
        ? Math.max(0, Math.round((baseOli - bonusDelta) * 100000) / 100000)
        : baseOli;

      return {
        hasRule: Boolean(rateObj),
        baseRep,
        baseOli,
        tRep: finalRep,
        tOli: finalOli,
        bonusActive,
        bonusDelta,
        priorVolume,
        salesTarget
      };
    }

    function computeDrawerCommissions(valeur) {
      const eff = getDrawerComputedRates();
      const isHit = Boolean(document.getElementById('vente-is-hit')?.checked);
      const hitBearer = document.getElementById('vente-hit-bearer')?.value || 'rep';
      const rawHitAmt = parseFloat(document.getElementById('vente-hit-amount')?.value);
      const rawHitRep = parseFloat(document.getElementById('vente-hit-amount-rep')?.value);
      const rawHitOli = parseFloat(document.getElementById('vente-hit-amount-oli')?.value);

      const dedSingle = (!isNaN(rawHitAmt) && rawHitAmt > 0) ? Math.abs(rawHitAmt) : 0;
      const dedRepInput = (!isNaN(rawHitRep) && rawHitRep > 0) ? Math.abs(rawHitRep) : 0;
      const dedOliInput = (!isNaN(rawHitOli) && rawHitOli > 0) ? Math.abs(rawHitOli) : 0;

      const baseCRep = Math.round(valeur * eff.tRep * 100) / 100;
      const baseCOli = Math.round(valeur * eff.tOli * 100) / 100;
      let cRep = baseCRep;
      let cOli = baseCOli;
      let totalDedAmt = dedSingle;

      // Ne jamais mettre la commission à 0 automatiquement : déduire uniquement les montants saisis
      if (isHit) {
        if (hitBearer === 'rep' && dedSingle > 0) {
          cRep = Math.round((baseCRep - dedSingle) * 100) / 100;
          if (Object.is(cRep, -0)) cRep = 0;
          cOli = baseCOli;
          totalDedAmt = dedSingle;
        } else if (hitBearer === 'olivier' && dedSingle > 0) {
          cRep = baseCRep;
          cOli = Math.round((baseCOli - dedSingle) * 100) / 100;
          if (Object.is(cOli, -0)) cOli = 0;
          totalDedAmt = dedSingle;
        } else if (hitBearer === 'both') {
          cRep = Math.round((baseCRep - dedRepInput) * 100) / 100;
          cOli = Math.round((baseCOli - dedOliInput) * 100) / 100;
          if (Object.is(cRep, -0)) cRep = 0;
          if (Object.is(cOli, -0)) cOli = 0;
          totalDedAmt = Math.round((dedRepInput + dedOliInput) * 100) / 100;
        }
      }

      // Rien de financier n'a changé : reprendre les montants enregistrés au cent près
      const untouched = Boolean(eff.kept && eff.kept.sameHit);
      if (untouched) { cRep = eff.kept.cRep; cOli = eff.kept.cOli; }

      return {
        ...eff,
        untouched,
        cRep,
        cOli,
        isHit,
        hitBearer,
        hitAmount: totalDedAmt,
        hitAmountRep: hitBearer === 'both' ? dedRepInput : (hitBearer === 'rep' ? dedSingle : 0),
        hitAmountOli: hitBearer === 'both' ? dedOliInput : (hitBearer === 'olivier' ? dedSingle : 0)
      };
    }

    // Photo de la vente à l'ouverture de « Modifier » : tant que montant, client, entreprise et
    // représentant sont les mêmes, les taux d'origine sont conservés.
    let drawerOriginal = null;
    function drawerFinancialKeys() {
      const val = (id) => document.getElementById(id)?.value ?? '';
      const mode = val('vente-rate-mode') || 'auto';
      const hit = Boolean(document.getElementById('vente-is-hit')?.checked);
      return {
        deal: JSON.stringify([val('vente-rep'), val('vente-entreprise'), val('vente-client-nom').trim().toLowerCase(), Number(val('vente-valeur'))]),
        rate: JSON.stringify(mode === 'custom' ? [mode, Number(val('vente-custom-taux-rep')), Number(val('vente-custom-taux-oli'))] : [mode]),
        hit: JSON.stringify(hit ? [val('vente-hit-bearer'), val('vente-hit-amount'), val('vente-hit-amount-rep'), val('vente-hit-amount-oli')] : [])
      };
    }
    function keptDrawerSale() {
      const o = drawerOriginal;
      if (!o || String(document.getElementById('vente-edit-id')?.value || '') !== o.id) return null;
      const now = drawerFinancialKeys();
      if (now.deal !== o.keys.deal) return null;
      return { ...o, sameRateChoice: now.rate === o.keys.rate, sameHit: now.rate === o.keys.rate && now.hit === o.keys.hit };
    }

    function getDrawerComputedRates() {
      const editId = document.getElementById('vente-edit-id')?.value || null;
      const repId = document.getElementById('vente-rep').value;
      const entId = document.getElementById('vente-entreprise').value;
      const ym = document.getElementById('vente-mois-comm')?.value || currentMonthStr;
      const clientNom = document.getElementById('vente-client-nom').value.trim().toLowerCase();
      const matchedClient = state.clients.find(c => String(c.entreprise_id) === String(entId) && c.nom.toLowerCase() === clientNom);
      const eff = getEffectiveRatesWithTargetBonus(repId, entId, matchedClient?.id || null, ym, editId, null, document.getElementById('vente-date')?.value || null);

      const isAdmin = currentProfile?.role === 'admin';
      const rateMode = isAdmin ? (document.getElementById('vente-rate-mode')?.value || 'auto') : 'auto';
      const kept = keptDrawerSale();
      if (kept && kept.sameRateChoice) {
        return { ...eff, hasRule: true, rateMode, tRep: kept.tRep, tOli: kept.tOli, bonusActive: false, bonusDelta: 0, kept };
      }
      if (rateMode === 'no_bonus') {
        return {
          ...eff,
          rateMode: 'no_bonus',
          tRep: eff.baseRep,
          tOli: eff.baseOli,
          bonusActive: false,
          bonusDelta: 0
        };
      }
      if (rateMode === 'custom') {
        const rawR = parseFloat(document.getElementById('vente-custom-taux-rep')?.value);
        const rawO = parseFloat(document.getElementById('vente-custom-taux-oli')?.value);
        const cRepRate = isNaN(rawR) ? eff.tRep : Math.max(0, rawR / 100);
        const cOliRate = isNaN(rawO) ? eff.tOli : Math.max(0, rawO / 100);
        return {
          ...eff,
          hasRule: true,
          rateMode: 'custom',
          tRep: Math.round(cRepRate * 100000) / 100000,
          tOli: Math.round(cOliRate * 100000) / 100000,
          bonusActive: false,
          bonusDelta: 0
        };
      }
      return { ...eff, rateMode: 'auto' };
    }

    function updateDrawerCommissionPreview() {
      const val = parseFloat(document.getElementById('vente-valeur').value) || 0;
      const isAdmin = currentProfile?.role === 'admin';
      const overrideBox = document.getElementById('admin-drawer-rate-override-box');
      if (overrideBox) overrideBox.classList.toggle('hidden', !isAdmin);

      const rateMode = isAdmin ? (document.getElementById('vente-rate-mode')?.value || 'auto') : 'auto';
      const customRow = document.getElementById('vente-custom-rates-row');
      if (customRow) customRow.classList.toggle('hidden', rateMode !== 'custom');

      const isHitChecked = Boolean(document.getElementById('vente-is-hit')?.checked);
      const hitDetailsBox = document.getElementById('vente-hit-details');
      if (hitDetailsBox) hitDetailsBox.classList.toggle('hidden', !isHitChecked);

      const bearerSel = document.getElementById('vente-hit-bearer');
      if (bearerSel) {
        const oliOpt = bearerSel.querySelector('option[value="olivier"]');
        if (oliOpt) oliOpt.disabled = !isAdmin;
        if (!isAdmin && bearerSel.value === 'olivier') bearerSel.value = 'rep';
        const isBothMode = bearerSel.value === 'both';
        document.getElementById('vente-hit-single-box')?.classList.toggle('hidden', isBothMode);
        document.getElementById('vente-hit-both-box')?.classList.toggle('hidden', !isBothMode);
      }

      const comp = computeDrawerCommissions(val);
      const { hasRule, tRep, tOli, bonusActive, bonusDelta, cRep, cOli, isHit, hitBearer } = comp;
      const bStr = formatBonusPctShort(bonusDelta);

      const repEl = document.getElementById('preview-comm-rep');
      const oliEl = document.getElementById('preview-comm-olivier');
      const hitBadge = isHit
        ? ` <span class="inline-block ml-1 px-1.5 py-0.5 text-[10px] font-extrabold rounded-md bg-rose-100 text-rose-700">🚨 HIT (${hitBearer === 'rep' ? 'Rep' : (hitBearer === 'olivier' ? 'Olivier' : 'Rep + Oli')})</span>`
        : '';

      if (repEl) {
        repEl.className = cRep < 0
          ? 'text-sm font-extrabold text-rose-600 tabular-nums'
          : 'text-sm font-extrabold text-slate-900 tabular-nums';
      }
      if (oliEl) {
        oliEl.className = cOli < 0
          ? 'text-xs font-extrabold text-rose-600 tabular-nums'
          : 'text-xs font-bold text-emerald-600 tabular-nums';
      }

      if (isAdmin) {
        let tagHtml = '';
        if (rateMode === 'no_bonus') {
          tagHtml = ' <span class="inline-block ml-1 px-1.5 py-0.5 text-[10px] font-extrabold rounded-md bg-amber-100 text-amber-800">Bypass bonus</span>';
        } else if (rateMode === 'custom') {
          tagHtml = ' <span class="inline-block ml-1 px-1.5 py-0.5 text-[10px] font-extrabold rounded-md bg-indigo-100 text-indigo-800">Taux manuel</span>';
        } else if (bonusActive) {
          tagHtml = ` <span class="inline-block ml-1 px-1.5 py-0.5 text-[10px] font-extrabold rounded-md bg-emerald-100 text-emerald-800">🔥 +${esc(bStr)} Rep / -${esc(bStr)} Oli</span>`;
        }
        document.getElementById('preview-taux-label').innerHTML = hasRule
          ? `Règle : <strong>${fmtPct(tRep)}</strong> Rep / <strong>${fmtPct(tOli)}</strong> Olivier${tagHtml}${hitBadge}`
          : `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-100 text-amber-900 border border-amber-300 font-bold text-[11px]">⚠️ Aucun taux configuré pour ce rep/entreprise (0 % par défaut)</span>${hitBadge}`;
        repEl.textContent = `Rep : ${fmtMoney(cRep)}`;
        oliEl.textContent = `Olivier : ${fmtMoney(cOli)}`;
        oliEl.classList.remove('hidden');
      } else {
        document.getElementById('preview-taux-label').innerHTML = hasRule
          ? `Votre taux applicable : <strong>${fmtPct(tRep)}</strong>${bonusActive ? ` <span class="inline-block ml-1 px-1.5 py-0.5 text-[10px] font-extrabold rounded-md bg-emerald-100 text-emerald-800">🔥 Bonus +${esc(bStr)} actif</span>` : ''}${hitBadge}`
          : `<span class="inline-block px-2 py-1 rounded-lg bg-amber-50 text-amber-900 border border-amber-200 font-semibold text-[11px]">⏳ Taux en attente de configuration par l'administration — votre vente sera bien enregistrée et votre commission recalculée dès validation.</span>${hitBadge}`;
        repEl.textContent = hasRule ? `Ma commission : ${fmtMoney(cRep)}` : 'En attente du taux';
        oliEl.classList.add('hidden');
      }
    }

    window.openEditVenteDrawer = (id, duplicate = false) => {
      const v = state.ventes.find(item => item.id === id);
      if (!v) return;
      const cli = state.clients.find(c => c.id === v.client_id)?.nom || '';
      document.getElementById('vente-edit-id').value = duplicate ? '' : v.id;
      document.getElementById('drawer-title').textContent = duplicate ? 'Dupliquer la vente' : 'Modifier la vente';
      document.getElementById('drawer-subtitle').textContent = duplicate ? 'Crée un nouveau dossier à partir de cette vente' : 'La commission reste la même, sauf si vous changez le montant, le client, l’entreprise ou le représentant';
      document.getElementById('btn-submit-drawer').textContent = duplicate ? 'Créer la copie' : 'Mettre à jour';

      document.getElementById('vente-rep').value = v.representant_id;
      document.getElementById('vente-entreprise').value = v.entreprise_id;
      updateClientDatalist();
      document.getElementById('vente-client-nom').value = cli;
      document.getElementById('vente-valeur').value = v.valeur;
      document.getElementById('vente-date').value = duplicate ? localYmd() : v.date_vente;
      document.getElementById('vente-mois-comm').value = v.mois_commission;
      document.getElementById('vente-statut-depot').value = duplicate ? 'a_confirmer' : ((v.statut_depot === 'depot_recu' && isNoDepositSale(v)) ? 'sans_depot' : v.statut_depot);
      document.getElementById('vente-statut-paiement').value = duplicate ? 'non_paye' : v.statut_paiement;
      const rawN = v.note || '';
      const hasHitTag = /\[HIT(?::(REP|OLIVIER|BOTH))?\]/i.test(rawN) || Number(v.commission_rep) < 0 || Number(v.commission_olivier) < 0;
      const ovHit = !duplicate ? saleBonusOverridesStore[String(v.id)] : null;
      document.getElementById('vente-type-kpi').value = rawN.toUpperCase().includes('[SUIVI]') ? 'SUIVI' : 'OTS';
      applyDrawerRoleErgonomics();
      renderDrawerClientQuickSuggestions();
      document.getElementById('vente-note').value = rawN
        .replace(/^\[(OTS|SUIVI)\]\s*/i, '').replace(/\[(REP|ENT):[^\]]+\]\s*/ig, '').replace(/\[SANSDEPOT\]\s*/ig, '')
        .replace(/\[HIT(?::(?:REP|OLIVIER|BOTH))?\]\s*/ig, '')
        .trim();

      const hitCb = document.getElementById('vente-is-hit');
      const hitBearerSel = document.getElementById('vente-hit-bearer');
      const hitAmtIn = document.getElementById('vente-hit-amount');
      const hitAmtRepIn = document.getElementById('vente-hit-amount-rep');
      const hitAmtOliIn = document.getElementById('vente-hit-amount-oli');
      if (hitCb && hitBearerSel && hitAmtIn) {
        hitCb.checked = !duplicate && hasHitTag;
        if (!duplicate && hasHitTag) {
          const tagMatch = rawN.match(/\[HIT:(REP|OLIVIER|BOTH)\]/i);
          let bearer = ovHit?.hitBearer || (tagMatch ? tagMatch[1].toLowerCase() : null);
          if (!bearer) {
            if (Number(v.commission_rep) < 0 && Number(v.commission_olivier) >= 0) bearer = 'rep';
            else if (Number(v.commission_olivier) < 0 && Number(v.commission_rep) >= 0) bearer = 'olivier';
            else bearer = 'both';
          }
          hitBearerSel.value = bearer;
          if (bearer === 'both') {
            hitAmtIn.value = '';
            if (hitAmtRepIn) hitAmtRepIn.value = ovHit?.hitAmountRep > 0 ? ovHit.hitAmountRep : (ovHit?.hitAmount > 0 ? Math.round((ovHit.hitAmount / 2) * 100) / 100 : '');
            if (hitAmtOliIn) hitAmtOliIn.value = ovHit?.hitAmountOli > 0 ? ovHit.hitAmountOli : (ovHit?.hitAmount > 0 ? Math.round((ovHit.hitAmount / 2) * 100) / 100 : '');
          } else {
            hitAmtIn.value = ovHit?.hitAmount > 0 ? ovHit.hitAmount : '';
            if (hitAmtRepIn) hitAmtRepIn.value = '';
            if (hitAmtOliIn) hitAmtOliIn.value = '';
          }
        } else {
          hitBearerSel.value = 'both';
          hitAmtIn.value = '';
          if (hitAmtRepIn) hitAmtRepIn.value = '';
          if (hitAmtOliIn) hitAmtOliIn.value = '';
        }
      }

      const modeSel = document.getElementById('vente-rate-mode');
      const customRepIn = document.getElementById('vente-custom-taux-rep');
      const customOliIn = document.getElementById('vente-custom-taux-oli');
      if (modeSel && customRepIn && customOliIn) {
        const ov = !duplicate ? saleBonusOverridesStore[String(v.id)] : null;
        if (ov?.noBonus) {
          modeSel.value = 'no_bonus';
        } else if (ov?.customManual) {
          modeSel.value = 'custom';
          customRepIn.value = Math.round(Number(ov.tRep) * 10000) / 100;
          customOliIn.value = Math.round(Number(ov.tOli) * 10000) / 100;
        } else {
          modeSel.value = 'auto';
          customRepIn.value = Math.round(Number(v.taux_rep_applique || 0) * 10000) / 100;
          customOliIn.value = Math.round(Number(v.taux_olivier_applique || 0) * 10000) / 100;
        }
      }

      const existingProof = !duplicate ? getProofForSale(v) : '';
      pendingProofDataUrl = existingProof || '';
      window._editingOriginalHadProof = Boolean(existingProof);
      const pfIn = document.getElementById('vente-proof-file');
      if (pfIn) pfIn.value = '';
      const cmIn = document.getElementById('vente-camera-input');
      if (cmIn) cmIn.value = '';
      const prevBox = document.getElementById('vente-proof-preview-box');
      const prevImg = document.getElementById('vente-proof-preview-img');
      const btnClear = document.getElementById('btn-clear-proof');
      const statusBox = document.getElementById('vente-proof-status');
      if (existingProof) {
        if (prevImg) prevImg.src = existingProof;
        prevBox?.classList.remove('hidden');
        btnClear?.classList.remove('hidden');
        if (statusBox) {
          statusBox.textContent = '✓ Preuve actuelle attachée (cliquez sur « Retirer » pour la supprimer)';
          statusBox.classList.remove('hidden');
        }
      } else {
        if (prevImg) prevImg.src = '';
        prevBox?.classList.add('hidden');
        btnClear?.classList.add('hidden');
        statusBox?.classList.add('hidden');
      }

      drawerOriginal = null;
      updateDrawerCommissionPreview();
      if (!duplicate) {
        drawerOriginal = {
          id: String(v.id), keys: drawerFinancialKeys(),
          tRep: Number(v.taux_rep_applique || 0), tOli: Number(v.taux_olivier_applique || 0),
          cRep: Number(v.commission_rep || 0), cOli: Number(v.commission_olivier || 0)
        };
        updateDrawerCommissionPreview();
      }
      document.getElementById('sale-drawer-backdrop').classList.remove('hidden');
    };


    function applyDrawerRoleErgonomics() {
      applyCompanyDepositRule();
      const isAdmin = currentProfile?.role === 'admin';
      const repWrap = document.getElementById('drawer-rep-field-wrap');
      const repEntGrid = document.getElementById('drawer-rep-ent-grid');
      if (repWrap) repWrap.classList.toggle('hidden', !isAdmin);
      if (repEntGrid) {
        repEntGrid.className = isAdmin
          ? 'grid grid-cols-1 sm:grid-cols-2 gap-3.5'
          : 'grid grid-cols-1 gap-3.5';
      }

      const payWrap = document.getElementById('drawer-statut-paiement-wrap');
      const payNote = document.getElementById('drawer-pay-note');
      const statusGrid = document.getElementById('drawer-status-grid');
      if (payWrap) payWrap.classList.toggle('hidden', !isAdmin);
      if (payNote) payNote.classList.toggle('hidden', isAdmin);
      document.getElementById('drawer-pay-note')?.classList.toggle('hidden', isAdmin);
      if (statusGrid) {
        statusGrid.className = isAdmin
          ? 'grid grid-cols-1 sm:grid-cols-3 gap-3'
          : 'grid grid-cols-1 sm:grid-cols-2 gap-3';
      }

      const hitWrap = document.getElementById('drawer-hit-section-wrap');
      const isHitChecked = Boolean(document.getElementById('vente-is-hit')?.checked);
      if (hitWrap) hitWrap.classList.toggle('hidden', !isAdmin && !isHitChecked);
    }

    function populateDrawerSelects() {
      const isAdmin = currentProfile.role === 'admin';
      const entOptions = state.entreprises.map(e => `<option value="${e.id}">${esc(e.nom)}</option>`).join('');
      document.getElementById('vente-entreprise').innerHTML = entOptions;

      const repSel = document.getElementById('vente-rep');
      if (isAdmin && state.representants.length) {
        repSel.innerHTML = state.representants.map(r => `<option value="${r.id}">${esc(r.nom)}</option>`).join('');
        repSel.disabled = false;
      } else {
        repSel.innerHTML = `<option value="${currentProfile.id}">${esc(currentProfile.nom)}</option>`;
        repSel.value = currentProfile.id;
        repSel.disabled = true;
      }
      applyDrawerRoleErgonomics();
      updateClientDatalist();
      updateDrawerCommissionPreview();
    }

    function populateAdminSelects() {
      const prevFilterRep = document.getElementById('admin-filter-rep').value;
      const prevFilterEnt = document.getElementById('admin-filter-ent').value;

      const repOptions = state.representants.map(r => `<option value="${r.id}">${esc(r.nom)}</option>`).join('');
      const entOptions = state.entreprises.map(e => `<option value="${e.id}">${esc(e.nom)}</option>`).join('');

      korpoSafe('populateDrawerSelects', () => populateDrawerSelects());
      const tauxRepEl = document.getElementById('taux-rep');
      const tauxEntEl = document.getElementById('taux-ent');
      if (tauxRepEl) tauxRepEl.innerHTML = repOptions;
      if (tauxEntEl) tauxEntEl.innerHTML = entOptions;

      document.getElementById('admin-filter-rep').innerHTML = `<option value="">Tous les représentants</option>${repOptions}`;
      document.getElementById('admin-filter-ent').innerHTML = `<option value="">Toutes les entreprises</option>${entOptions}`;

      const scopeSel = document.getElementById('filter-admin-scope');
      if (scopeSel) {
        const prevScope = scopeSel.value || 'all';
        const otherRepsOpts = state.representants
          .filter(r => String(r.id) !== String(currentProfile?.id))
          .map(r => `<option value="rep:${r.id}">Vue de ${esc(r.nom)} (ses ventes & commissions)</option>`)
          .join('');
        scopeSel.innerHTML = `
          <option value="all">Toutes mes commissions (Directes + Équipe)</option>
          <option value="direct">Mes ventes directes uniquement</option>
          ${otherRepsOpts ? `<optgroup label="Inspecter la vue d'un représentant">${otherRepsOpts}</optgroup>` : ''}
        `;
        if (Array.from(scopeSel.options).some(o => o.value === prevScope)) {
          scopeSel.value = prevScope;
        }
      }

      if (prevFilterRep) document.getElementById('admin-filter-rep').value = prevFilterRep;
      if (prevFilterEnt) document.getElementById('admin-filter-ent').value = prevFilterEnt;

      updateTauxClientSelect();
    }

    function renderDrawerClientQuickSuggestions() {
      const box = document.getElementById('drawer-client-quick-suggestions');
      const input = document.getElementById('vente-client-nom');
      if (!box || !input) return;
      const q = input.value.trim().toLowerCase();
      if (q.length < 2) {
        box.classList.add('hidden');
        box.innerHTML = '';
        return;
      }
      const entId = document.getElementById('vente-entreprise')?.value || '';
      const pool = uniqueClientsByName(
        entId ? state.clients.filter(c => String(c.entreprise_id) === String(entId)) : state.clients
      );
      const matches = pool.filter(c => c.nom.toLowerCase().includes(q) && c.nom.toLowerCase() !== q).slice(0, 5);
      if (!matches.length) {
        box.classList.add('hidden');
        box.innerHTML = '';
        return;
      }
      box.classList.remove('hidden');
      box.innerHTML = `<span class="text-[10px] font-bold text-slate-400">Clients existants :</span>` + matches.map(c => `
        <button type="button" onclick="pickDrawerClientSuggestion('${escJs(c.nom)}')" class="px-2 py-0.5 text-[11px] font-bold rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 transition">
          ${esc(c.nom)}
        </button>
      `).join('');
    }

    window.pickDrawerClientSuggestion = (nom) => {
      const input = document.getElementById('vente-client-nom');
      if (!input) return;
      input.value = nom;
      renderDrawerClientQuickSuggestions();
      updateDrawerCommissionPreview();
    }
    document.getElementById('vente-client-nom')?.addEventListener('input', renderDrawerClientQuickSuggestions);;

    function updateClientDatalist() {
      const entId = document.getElementById('vente-entreprise').value;
      const list = uniqueClientsByName(state.clients.filter(c => String(c.entreprise_id) === String(entId)));
      document.getElementById('clients-datalist').innerHTML = list.map(c => `<option value="${esc(c.nom)}">`).join('');
      renderDrawerClientQuickSuggestions();
      updateDrawerCommissionPreview();
    }

    function updateTauxClientSelect() {
      const entEl = document.getElementById('taux-ent');
      const cliEl = document.getElementById('taux-client');
      if (!entEl || !cliEl) return;
      const entId = entEl.value;
      const list = state.clients.filter(c => c.entreprise_id === entId);
      cliEl.innerHTML = `<option value="">— Toute l'entreprise —</option>` +
        list.map(c => `<option value="${c.id}">${esc(c.nom)}</option>`).join('');
    }

    function updateBulkBar() {
      const bar = document.getElementById('bulk-action-bar');
      const count = selectedSaleIds.size;
      bar.classList.toggle('hidden', count === 0);
      document.getElementById('bulk-count-label').textContent = `${count} sélectionnée(s)`;
    }

