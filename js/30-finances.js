    // =========================================================================
    // SECTION FINANCES KORPO : ENCAISSEMENTS, PROFIT RÉEL, PRÉVISIONS & WAVE
    // =========================================================================
    const QC_TAX_RATE = 0.14975; // TPS 5 % + TVQ 9,975 %
    let finTaxMode = 'ht'; // 'ht' | 'ttc'
    let waveReconcileResults = null;

    function getFinExpensesStore() {
      return lsGetJson('korpo_fin_expenses_v1', '{}');
    }
    function saveFinExpensesStore(obj) {
      lsSet('korpo_fin_expenses_v1', JSON.stringify(obj || {}));
    }

    function getFinPartnerPaidStore() {
      return lsGetJson('korpo_fin_partner_paid_v1', '{}');
    }
    function saveFinPartnerPaidStore(obj) {
      lsSet('korpo_fin_partner_paid_v1', JSON.stringify(obj || {}));
    }

    window.setFinancesTaxMode = (mode) => {
      finTaxMode = mode === 'ttc' ? 'ttc' : 'ht';
      const btnHt = document.getElementById('btn-fin-tax-ht');
      const btnTtc = document.getElementById('btn-fin-tax-ttc');
      if (btnHt && btnTtc) {
        btnHt.className = finTaxMode === 'ht'
          ? 'px-3 py-1.5 rounded-lg bg-indigo-600 text-white shadow-2xs transition cursor-pointer'
          : 'px-3 py-1.5 rounded-lg text-slate-600 hover:text-slate-900 transition cursor-pointer';
        btnTtc.className = finTaxMode === 'ttc'
          ? 'px-3 py-1.5 rounded-lg bg-indigo-600 text-white shadow-2xs transition cursor-pointer'
          : 'px-3 py-1.5 rounded-lg text-slate-600 hover:text-slate-900 transition cursor-pointer';
      }
      renderAdminFinances();
    };

    function getFinPeriodMonths() {
      const mode = document.getElementById('fin-filter-period')?.value || 'this_month';
      const monthInp = document.getElementById('fin-filter-month');
      if (monthInp) {
        monthInp.classList.toggle('hidden', mode !== 'specific_month');
        if (mode === 'specific_month' && !monthInp.value) monthInp.value = currentMonthStr;
      }
      const allYms = new Set([currentMonthStr]);
      (state.ventes || []).forEach(v => {
        const ym = getSaleStatsMonth(v);
        if (isValidYearMonth(ym)) allYms.add(ym);
      });
      window.KorpoRevenus?.moisAvecRevenus().forEach(ym => allYms.add(ym));
      Object.values(getFinExpensesStore()).forEach(e => {
        if (e && e.ym && isValidYearMonth(e.ym)) allYms.add(e.ym);
      });
      const sortedAll = Array.from(allYms).sort();

      if (mode === 'this_month') return { label: formatYearMonthLabelFr(currentMonthStr), months: [currentMonthStr] };
      if (mode === 'last_month') {
        const prev = getPreviousYearMonth(currentMonthStr);
        return { label: formatYearMonthLabelFr(prev), months: [prev] };
      }
      if (mode === 'this_quarter') {
        const curQ = getQuarterForMonth(currentMonthStr);
        return { label: `Trimestre ${curQ.replace('-Q', ' T')}`, months: sortedAll.filter(ym => getQuarterForMonth(ym) === curQ) };
      }
      if (mode === 'this_year') {
        const y = String(today.getFullYear());
        return { label: `Année ${y}`, months: sortedAll.filter(ym => ym.startsWith(y)) };
      }
      if (mode === 'specific_month') {
        const m = monthInp?.value || currentMonthStr;
        return { label: formatYearMonthLabelFr(m), months: [m] };
      }
      return { label: 'Cumul complet', months: sortedAll };
    }

    function getPartnerBatchKey(entName, ym) {
      return `${ym}__${String(entName || '').trim()}`;
    }

    function isOlivierOrAdminRep(repId, repNomFallback = '') {
      const repObj = (state.representants || []).find(r => String(r.id) === String(repId));
      if (repObj) {
        if (repObj.role === 'admin') return true;
        if (normalizeMentionStr(repObj.nom).includes('olivier')) return true;
        return false;
      }
      const resolved = resolveKpiRepName(repNomFallback || '');
      return normalizeMentionStr(resolved).includes('olivier');
    }

    function isSaleBillableByKorpoToPartner(v, entNameResolved = '') {
      const entName = (entNameResolved || state.entreprises.find(e => String(e.id) === String(v.entreprise_id))?.nom || resolveSaleArchivedEntName(v) || '').trim();
      // Règle Toitex : Korpo facture uniquement les ventes personnelles d'Olivier (10 %)
      if (normalizeMentionStr(entName).includes('toitex')) {
        return isOlivierOrAdminRep(v.representant_id, v.rep_nom || resolveSaleArchivedRepName(v));
      }
      return true;
    }

    function computeKorpoGrossRevenueForSale(v) {
      const entName = (state.entreprises.find(e => String(e.id) === String(v.entreprise_id))?.nom || resolveSaleArchivedEntName(v) || '').trim();
      if (!isSaleBillableByKorpoToPartner(v, entName)) return 0;
      const cRep = Number(v.commission_rep || 0);
      const cOli = Number(v.commission_olivier || 0);
      // Pour Toitex (ventes propres d'Olivier), le montant facturé est 10 % (ou la somme cRep + cOli si déjà configurée)
      if (normalizeMentionStr(entName).includes('toitex')) {
        const val = Number(v.valeur || 0);
        const sumComm = Math.round((cRep + cOli) * 100) / 100;
        if (sumComm > 0) return sumComm;
        return Math.round(val * 0.10 * 100) / 100;
      }
      // Autres partenaires : revenu brut facturé par Korpo = part rep + part Korpo (Olivier)
      return Math.round((cRep + cOli) * 100) / 100;
    }

    window.togglePartnerBatchPaid = (batchKey) => {
      if (currentProfile?.role !== 'admin') return;
      const store = getFinPartnerPaidStore();
      if (store[batchKey]?.paid) {
        delete store[batchKey];
        toast('Facture partenaire remise en attente d’encaissement');
      } else {
        store[batchKey] = {
          paid: true,
          paidAt: localYmd(),
          by: currentProfile.nom || 'Admin'
        };
        toast('Encaissement partenaire confirmé ✓');
      }
      saveFinPartnerPaidStore(store);
      renderAdminFinances();
    };

    window.payAllReadyForRepInFinances = async (repId, monthsJson) => {
      if (currentProfile?.role !== 'admin') return;
      let months = [];
      try { months = JSON.parse(decodeURIComponent(monthsJson)); } catch (e) {}
      const partnerPaidStore = getFinPartnerPaidStore();
      const toPay = (state.ventes || []).filter(v => {
        if (String(v.representant_id) !== String(repId)) return false;
        if (v.statut_paiement === 'paye' || v.statut_depot !== 'depot_recu') return false;
        const ym = getSaleStatsMonth(v);
        if (months.length && !months.includes(ym)) return false;
        const entName = state.entreprises.find(e => String(e.id) === String(v.entreprise_id))?.nom || resolveSaleArchivedEntName(v) || '';
        if (!isSaleBillableByKorpoToPartner(v, entName)) return false;
        return Boolean(partnerPaidStore[getPartnerBatchKey(entName, ym)]?.paid);
      });
      if (!toPay.length) return toast('Aucune commission encaissée prête à verser pour ce représentant.', 'error');
      const repNom = state.representants.find(r => String(r.id) === String(repId))?.nom || 'Rep';
      const totalAmt = toPay.reduce((s, v) => s + Number(v.commission_rep || 0), 0);
      const ok = await askConfirm(
        `Marquer ${toPay.length} commission(s) payée(s) ?`,
        `Confirmer le versement de ${fmtMoney(totalAmt)} à ${repNom} (dossiers déjà encaissés par Korpo).`
      );
      if (!ok) return;
      const ids = toPay.map(v => v.id);
      const { error } = await sb.from('ventes').update({ statut_paiement: 'paye' }).in('id', ids);
      if (error) return toast(error.message, 'error');
      for (const id of ids) {
        await recordSaleAudit(id, 'Commission versée au représentant', `Payé depuis Finances Korpo (${fmtMoney(totalAmt)})`, '💸');
      }
      toast(`Versement de ${fmtMoney(totalAmt)} enregistré pour ${repNom} ✓`);
      await loadAllData();
    };

    window.deleteFinExpense = (expId) => {
      if (currentProfile?.role !== 'admin') return;
      const store = getFinExpensesStore();
      delete store[expId];
      saveFinExpensesStore(store);
      renderAdminFinances();
      toast('Dépense supprimée');
    };

    function enumerateYearMonthsInclusive(startYm, endYm) {
      if (!isValidYearMonth(startYm) || !isValidYearMonth(endYm) || startYm > endYm) return [];
      const out = [];
      let [y, m] = startYm.split('-').map(n => parseInt(n, 10));
      const [endY, endM] = endYm.split('-').map(n => parseInt(n, 10));
      let guard = 0;
      while ((y < endY || (y === endY && m <= endM)) && guard < 120) {
        out.push(`${y}-${String(m).padStart(2, '0')}`);
        m += 1;
        if (m > 12) { m = 1; y += 1; }
        guard++;
      }
      return out;
    }

    window.applyRecurringExpensesToMonth = (targetYm) => {
      if (currentProfile?.role !== 'admin') return;
      const ym = isValidYearMonth(targetYm) ? targetYm : currentMonthStr;
      const store = getFinExpensesStore();
      const existingTargetMonth = Object.values(store).filter(e => e && e.ym === ym);
      const recurringTemplates = new Map();
      Object.values(store).forEach(e => {
        if (e && e.recurring && e.label) {
          recurringTemplates.set(`${e.category}__${e.label.trim().toLowerCase()}`, e);
        }
      });
      if (!recurringTemplates.size) {
        return toast('Aucun frais fixe récurrent enregistré. Cochez « Frais fixe mensuel » lors de l’ajout d’une dépense.', 'error');
      }
      let added = 0;
      recurringTemplates.forEach((tpl, key) => {
        const alreadyExists = existingTargetMonth.some(x => `${x.category}__${String(x.label || '').trim().toLowerCase()}` === key);
        if (!alreadyExists) {
          const id = `exp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          store[id] = {
            id,
            date: `${ym}-01`,
            ym,
            category: tpl.category,
            label: tpl.label,
            amountHt: Number(tpl.amountHt || 0),
            recurring: true,
            createdAt: new Date().toISOString()
          };
          added++;
        }
      });
      const labelFr = formatYearMonthLabelFr(ym);
      if (!added) return toast(`Tous vos frais fixes (${recurringTemplates.size}) sont déjà présents pour ${labelFr}.`);
      saveFinExpensesStore(store);
      renderAdminFinances();
      toast(`${added} frais fixe(s) généré(s) pour ${labelFr} ✓`);
    };

    window.applyRecurringExpensesToCurrentMonth = () => window.applyRecurringExpensesToMonth(currentMonthStr);

    window.applyRecurringExpensesToPreviousMonth = () => {
      const prevYm = getPreviousYearMonth(currentMonthStr);
      const targetIn = document.getElementById('fin-recurring-target-month');
      if (targetIn) targetIn.value = prevYm;
      window.applyRecurringExpensesToMonth(prevYm);
    };

    window.applyRecurringExpensesToSelectedMonth = () => {
      const targetIn = document.getElementById('fin-recurring-target-month');
      const ym = targetIn && isValidYearMonth(targetIn.value) ? targetIn.value : currentMonthStr;
      window.applyRecurringExpensesToMonth(ym);
    };

    document.getElementById('form-fin-expense')?.addEventListener('submit', (e) => {
      e.preventDefault();
      if (currentProfile?.role !== 'admin') return;
      const dateVal = document.getElementById('fin-exp-date')?.value || localYmd();
      const catVal = document.getElementById('fin-exp-cat')?.value || 'Autre dépense';
      const labelVal = document.getElementById('fin-exp-label')?.value.trim() || '';
      const amtVal = parseFloat(document.getElementById('fin-exp-amount')?.value) || 0;
      const recVal = Boolean(document.getElementById('fin-exp-recurring')?.checked);
      const backfillFromYm = recVal ? (document.getElementById('fin-exp-backfill-from')?.value || '') : '';
      if (!labelVal || amtVal <= 0) return toast('Entrez une description et un montant valide.', 'error');

      const primaryYm = dateVal.slice(0, 7);
      const store = getFinExpensesStore();
      const normKey = `${catVal}__${labelVal.toLowerCase()}`;

      const id = `exp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      store[id] = {
        id,
        date: dateVal,
        ym: primaryYm,
        category: catVal,
        label: labelVal,
        amountHt: Math.round(amtVal * 100) / 100,
        recurring: recVal,
        createdAt: new Date().toISOString()
      };

      let extraMonthsAdded = 0;
      if (recVal && isValidYearMonth(backfillFromYm) && backfillFromYm < primaryYm) {
        const pastMonths = enumerateYearMonthsInclusive(backfillFromYm, getPreviousYearMonth(primaryYm));
        pastMonths.forEach(pYm => {
          const alreadyExists = Object.values(store).some(x => x && x.ym === pYm && `${x.category}__${String(x.label || '').trim().toLowerCase()}` === normKey);
          if (!alreadyExists) {
            const pId = `exp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            store[pId] = {
              id: pId,
              date: `${pYm}-01`,
              ym: pYm,
              category: catVal,
              label: labelVal,
              amountHt: Math.round(amtVal * 100) / 100,
              recurring: true,
              createdAt: new Date().toISOString()
            };
            extraMonthsAdded++;
          }
        });
      }

      saveFinExpensesStore(store);
      document.getElementById('fin-exp-label').value = '';
      document.getElementById('fin-exp-amount').value = '';
      document.getElementById('fin-exp-recurring').checked = false;
      const bfIn = document.getElementById('fin-exp-backfill-from');
      if (bfIn) bfIn.value = '';
      document.getElementById('fin-exp-backfill-wrap')?.classList.add('hidden');
      renderAdminFinances();
      if (extraMonthsAdded > 0) {
        toast(`Frais fixe enregistré + appliqué à ${extraMonthsAdded} mois antérieur(s) (${fmtMoney(amtVal)} HT/mois) ✓`);
      } else {
        toast(`Dépense enregistrée (${fmtMoney(amtVal)} HT) ✓`);
      }
    });

