    // =========================================================================
    // REPORT AUTOMATIQUE MENSUEL DES VENTES NON CONFIRMÉES (HORS STATS DU NOUVEAU MOIS)
    // =========================================================================
    let carriedOverSalesStore = lsGetJson('korpo_carried_over_sales_v1', '{}');

    function getSaleStatsMonth(v) {
      if (!v) return currentMonthStr;
      const sid = v.id ? String(v.id) : '';
      const co = sid ? carriedOverSalesStore[sid] : null;
      const origYm = co?.origYm || (v.date_vente && v.date_vente.length >= 7 ? v.date_vente.slice(0, 7) : '');
      const commYm = co?.movedToYm && (!v.mois_commission || v.mois_commission < co.movedToYm)
        ? co.movedToYm
        : (v.mois_commission || '');
      // Si un mois de commission postérieur à la date de vente a été choisi (ex. vente en nov., commission en déc.),
      // comptabiliser la vente et sa commission dans ce mois de commission !
      if (isValidYearMonth(commYm) && (!origYm || commYm >= origYm)) return commYm;
      if (origYm) return origYm;
      if (v._statsMonth) return v._statsMonth;
      return commYm || currentMonthStr;
    }

    function applyCarryOverMetadataToState() {
      const applyMeta = (row) => {
        const sid = String(row.id);
        const co = carriedOverSalesStore[sid];
        const origYm = co?.origYm || (row.date_vente && row.date_vente.length >= 7 ? row.date_vente.slice(0, 7) : row.mois_commission);
        let effectiveCommYm = co?.movedToYm && row.mois_commission < co.movedToYm ? co.movedToYm : row.mois_commission;
        if (row.statut_depot === 'a_confirmer' && ((origYm && origYm < currentMonthStr) || (effectiveCommYm && effectiveCommYm < currentMonthStr))) {
          effectiveCommYm = currentMonthStr;
        }
        const isCarried = Boolean(co || (origYm && effectiveCommYm && origYm < effectiveCommYm));
        return {
          ...row,
          mois_commission: effectiveCommYm,
          _statsMonth: isCarried ? effectiveCommYm : origYm,
          _carriedOverFrom: isCarried ? origYm : null
        };
      };
      // Aucune vente n'est masquée : un client peut signer plusieurs contrats.
      // Les doublons possibles sont signalés dans « Ménage doublons », où l'administrateur décide.
      if (Array.isArray(state.ventes)) state.ventes = state.ventes.map(applyMeta);
      if (Array.isArray(state.mesVentes)) state.mesVentes = state.mesVentes.map(applyMeta);
    }

    async function runMonthlyAutoRolloverAndCarryOver() {
      // 1. S'assurer que le mois courant existe toujours dans le Tableau KPI dès le 1er du mois
      ensureKpiMonthStructure(currentMonthStr);
      lsSet('korpo_kpi_store_v1', JSON.stringify(kpiStore));
      populateKpiMonthSelect(true);

      if (!sb || !currentProfile) return;

      // 2. Détecter toutes les ventes non confirmées (`a_confirmer`) des mois précédents (< currentMonthStr)
      const isAdminUser = currentProfile.role === 'admin';
      const allKnownSales = [...(state.ventes || [])];
      const toCarry = allKnownSales.filter(v => {
        if (!isAdminUser && String(v.representant_id) !== String(currentProfile.id)) return false;
        if (v.statut_depot !== 'a_confirmer') return false;
        const curCommYm = v.mois_commission || '';
        return curCommYm && curCommYm < currentMonthStr;
      });

      if (!toCarry.length) {
        applyCarryOverMetadataToState();
        return;
      }

      let movedCount = 0;
      for (const v of toCarry) {
        const sid = String(v.id);
        const origYm = carriedOverSalesStore[sid]?.origYm
          || (v.date_vente && v.date_vente.length >= 7 ? v.date_vente.slice(0, 7) : v.mois_commission);

        const record = {
          origYm,
          movedToYm: currentMonthStr,
          movedAt: new Date().toISOString()
        };
        carriedOverSalesStore[sid] = record;

        // Mettre à jour `mois_commission` vers le mois courant dans Supabase tout en conservant `date_vente` d'origine
        const { error } = await sb.from('ventes').update({ mois_commission: currentMonthStr }).eq('id', v.id);
        if (!error) {
          movedCount++;
          await recordSaleAudit(
            sid,
            `Transférée automatiquement vers ${currentMonthStr}`,
            `Dossier non confirmé de ${origYm} transféré vers ${currentMonthStr} (comptabilisé uniquement dans ${currentMonthStr})`,
            '↪️'
          );
          try {
            await safeUpsertKpiHebdoRow({
              mois_commission: sid,
              semaine_index: -5,
              representant_nom: JSON.stringify(record),
              booke: 0,
              rdv_realise: 0,
              updated_at: new Date().toISOString()
            });
          } catch (e) {}
        }
      }

      lsSet('korpo_carried_over_sales_v1', JSON.stringify(carriedOverSalesStore));
      applyCarryOverMetadataToState();

      if (movedCount > 0) {
        try {
          state.classement = await fetchAllRows(() => sb.from('vue_classement_ventes').select('*'));
        } catch (e) {}
        toast(`↪️ ${movedCount} vente(s) non confirmée(s) mise(s) à 0 sur le mois précédent et transférée(s) vers ${currentMonthStr}`);
      }
    }

    function updateTrashBadges() {
      pruneExpiredTrash();
      const isAdmin = currentProfile?.role === 'admin';
      const visibleTrash = isAdmin
        ? saleTrashStore
        : saleTrashStore.filter(t => String(t.sale?.representant_id) === String(currentProfile?.id));
      document.querySelectorAll('.trash-badge-count').forEach(el => {
        el.textContent = String(visibleTrash.length);
        el.className = visibleTrash.length > 0
          ? 'trash-badge-count px-1.5 py-0.2 text-[10px] font-extrabold rounded-full bg-rose-100 text-rose-700'
          : 'trash-badge-count px-1.5 py-0.2 text-[10px] font-extrabold rounded-full bg-slate-100 text-slate-600';
      });
    }

    async function recordSaleAudit(saleId, action, detail = '', icon = '📝') {
      if (!saleId) return;
      const sid = String(saleId);
      const actor = currentProfile?.nom || 'Système';
      const entry = {
        at: new Date().toISOString(),
        by: actor,
        action,
        detail,
        icon
      };
      if (!Array.isArray(saleAuditStore[sid])) saleAuditStore[sid] = [];
      saleAuditStore[sid].push(entry);
      lsSet('korpo_sale_audit_v1', JSON.stringify(saleAuditStore));

      if (sb && currentProfile) {
        try {
          await safeUpsertKpiHebdoRow({
            mois_commission: sid,
            semaine_index: -2,
            representant_nom: JSON.stringify(saleAuditStore[sid].slice(-25)),
            booke: 0,
            rdv_realise: 0,
            updated_at: new Date().toISOString()
          });
        } catch (e) {}
      }
    }

    async function moveSalesToTrash(salesArray) {
      if (!Array.isArray(salesArray) || !salesArray.length) return true;
      const actor = currentProfile?.nom || 'Utilisateur';
      const nowIso = new Date().toISOString();
      let cloudFailed = 0;

      for (const v of salesArray) {
        const sid = String(v.id);
        await recordSaleAudit(sid, 'Déplacée dans la corbeille', `Supprimée par ${actor} (restaurable pendant 30 jours)`, '🗑️');
        const repNom = v.rep_nom || state.representants.find(r => String(r.id) === String(v.representant_id))?.nom || '—';
        const entNom = v.entreprise_nom || state.entreprises.find(e => String(e.id) === String(v.entreprise_id))?.nom || '—';
        const cliNom = v.client_nom || state.clients.find(c => String(c.id) === String(v.client_id))?.nom || '—';
        const trashObj = {
          deletedAt: nowIso,
          deletedBy: actor,
          repNom,
          entNom,
          cliNom,
          proof: getProofRef(v) || '',
          audit: saleAuditStore[sid] || [],
          sale: {
            id: v.id,
            representant_id: v.representant_id,
            entreprise_id: v.entreprise_id,
            client_id: v.client_id,
            valeur: Number(v.valeur || 0),
            date_vente: v.date_vente,
            mois_commission: v.mois_commission,
            taux_rep_applique: Number(v.taux_rep_applique || 0),
            taux_olivier_applique: Number(v.taux_olivier_applique || 0),
            commission_rep: Number(v.commission_rep || 0),
            commission_olivier: Number(v.commission_olivier || 0),
            statut_depot: v.statut_depot || 'a_confirmer',
            statut_paiement: v.statut_paiement || 'non_paye',
            note: v.note || ''
          }
        };
        saleTrashStore = [trashObj, ...saleTrashStore.filter(x => String(x.sale?.id) !== sid)];

        if (sb && currentProfile) {
          try {
            // Copie cloud allégée : une grosse image base64 ferait échouer l'écriture (limite d'index)
            const cloudObj = { ...trashObj, proof: (trashObj.proof && trashObj.proof.length > 1500) ? '' : trashObj.proof };
            const cr = await safeUpsertKpiHebdoRow({
              mois_commission: sid,
              semaine_index: -3,
              representant_nom: JSON.stringify(cloudObj),
              booke: 0,
              rdv_realise: 0,
              updated_at: nowIso
            });
            if (cr && cr.error) cloudFailed++;
          } catch (e) { cloudFailed++; }
        } else {
          cloudFailed++;
        }
      }
      lsSet('korpo_sale_trash_v1', JSON.stringify(saleTrashStore));
      updateTrashBadges();
      return cloudFailed === 0;
    }

    function fmtAuditDateTime(isoStr) {
      if (!isoStr) return '';
      try {
        const d = new Date(isoStr);
        return d.toLocaleDateString('fr-CA', { year: 'numeric', month: 'short', day: 'numeric' }) +
          ' à ' + d.toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' });
      } catch (e) {
        return isoStr;
      }
    }

    window.openSaleAuditModal = (saleId) => {
      const sid = String(saleId);
      const v = state.ventes.find(x => String(x.id) === sid) || state.mesVentes.find(x => String(x.id) === sid);
      if (!v) return;

      const repNom = v.rep_nom || state.representants.find(r => String(r.id) === String(v.representant_id))?.nom || '—';
      const entNom = v.entreprise_nom || state.entreprises.find(e => String(e.id) === String(v.entreprise_id))?.nom || '—';
      const cliNom = v.client_nom || state.clients.find(c => String(c.id) === String(v.client_id))?.nom || '—';

      document.getElementById('audit-modal-title').textContent = `Journal d'audit — ${cliNom}`;
      document.getElementById('audit-modal-subtitle').textContent = `${entNom} • Rep : ${repNom} • ${fmtMoney(v.valeur)} (${v.date_vente})`;

      const recorded = [...(saleAuditStore[sid] || [])];
      // Si la vente n'a pas encore d'entrée de création enregistrée (dossier importé ou antérieur), synthétiser sa trace initiale
      if (!recorded.some(e => e.action === 'Vente créée')) {
        recorded.unshift({
          at: v.created_at || (v.date_vente ? `${v.date_vente}T12:00:00` : new Date().toISOString()),
          by: repNom,
          action: 'Vente enregistrée',
          detail: `Dossier ${entNom} — ${cliNom} (${fmtMoney(v.valeur)})`,
          icon: '💵'
        });
      }

      const body = document.getElementById('audit-modal-body');
      body.innerHTML = `
        <div class="bg-white rounded-xl border border-slate-200/90 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <span class="text-slate-400">Statut actuel :</span>
            <strong class="${v.statut_depot === 'depot_recu' ? 'text-emerald-700' : 'text-amber-700'}">${v.statut_depot === 'depot_recu' ? (isNoDepositSale(v) ? 'Sans dépôt requis' : 'Dépôt reçu') : 'À confirmer'}</strong>
            <span class="mx-1 text-slate-300">•</span>
            <strong class="${v.statut_paiement === 'paye' ? 'text-indigo-700' : 'text-slate-700'}">${v.statut_paiement === 'paye' ? 'Payé' : 'Non payé'}</strong>
          </div>
          <span class="text-[11px] font-semibold text-slate-500">${recorded.length} événement(s)</span>
        </div>

        <div class="relative pl-6 space-y-3 before:content-[''] before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200">
          ${recorded.slice().reverse().map(ev => `
            <div class="relative bg-white rounded-xl border border-slate-200/80 p-3 shadow-2xs">
              <span class="absolute -left-6 top-3 w-5 h-5 rounded-full bg-indigo-50 border border-indigo-200 flex items-center justify-center text-[11px]">${esc(ev.icon || '📝')}</span>
              <div class="flex items-center justify-between gap-2">
                <span class="text-xs font-extrabold text-slate-900">${esc(ev.action)}</span>
                <span class="text-[10px] font-semibold text-slate-400 tabular-nums">${fmtAuditDateTime(ev.at)}</span>
              </div>
              ${ev.detail ? `<div class="text-xs text-slate-600 mt-0.5">${esc(ev.detail)}</div>` : ''}
              <div class="text-[11px] font-semibold text-indigo-600 mt-1">Par : ${esc(ev.by)}</div>
            </div>
          `).join('')}
        </div>
      `;
      document.getElementById('audit-modal').classList.remove('hidden');
    };

    window.openTrashModal = () => {
      pruneExpiredTrash();
      const isAdmin = currentProfile?.role === 'admin';
      const visibleTrash = isAdmin
        ? saleTrashStore
        : saleTrashStore.filter(t => String(t.sale?.representant_id) === String(currentProfile?.id));

      document.getElementById('trash-count-summary').textContent = `${visibleTrash.length} vente(s) dans la corbeille`;
      const emptyBtn = document.getElementById('btn-empty-trash');
      if (emptyBtn) emptyBtn.classList.toggle('hidden', !(isAdmin && visibleTrash.length > 0));

      const body = document.getElementById('trash-modal-body');
      if (!visibleTrash.length) {
        body.innerHTML = `<div class="py-12 text-center text-xs text-slate-400">La corbeille est vide. Les ventes supprimées apparaîtront ici pendant 30 jours.</div>`;
      } else {
        body.innerHTML = visibleTrash.map(item => {
          const s = item.sale || {};
          const sid = String(s.id);
          const daysLeft = Math.max(1, 30 - Math.floor((Date.now() - new Date(item.deletedAt).getTime()) / (1000 * 60 * 60 * 24)));
          return `
            <div class="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div class="space-y-1 min-w-0">
                <div class="flex items-center flex-wrap gap-2">
                  ${entBadge(item.entNom || '—')}
                  <span class="font-extrabold text-sm text-slate-900 truncate">${esc(item.cliNom || 'Client')}</span>
                  <span class="text-xs font-bold text-indigo-600">(${esc(item.repNom || '—')})</span>
                </div>
                <div class="text-xs text-slate-600 tabular-nums">
                  Date vente : <strong>${esc(s.date_vente || '—')}</strong> • Montant : <strong>${fmtMoney(s.valeur)}</strong> • Comm. Rep : <strong class="text-emerald-700">${fmtMoney(s.commission_rep)}</strong>
                </div>
                <div class="text-[11px] text-slate-400">
                  Supprimée par <strong>${esc(item.deletedBy)}</strong> le ${fmtAuditDateTime(item.deletedAt)} • <span class="text-amber-700 font-semibold">${daysLeft}j restant(s)</span>
                </div>
              </div>
              <div class="flex items-center gap-2 shrink-0">
                <button type="button" onclick="restoreSaleFromTrash('${escJs(sid)}')" class="px-3.5 py-2 text-xs font-extrabold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-xs transition">
                  ♻️ Restaurer
                </button>
                ${isAdmin ? `<button type="button" onclick="permanentlyDeleteFromTrash('${escJs(sid)}')" class="px-2.5 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 rounded-xl transition">Supprimer</button>` : ''}
              </div>
            </div>
          `;
        }).join('');
      }
      document.getElementById('trash-modal').classList.remove('hidden');
    };

    window.restoreSaleFromTrash = async (saleId) => {
      const sid = String(saleId);
      const item = saleTrashStore.find(x => String(x.sale?.id) === sid);
      if (!item || !item.sale) return;

      const s = item.sale;
      const clientId = await getOrCreateClient(item.cliNom || 'Client restauré', s.entreprise_id);
      const insertPayload = {
        representant_id: s.representant_id,
        entreprise_id: s.entreprise_id,
        client_id: clientId,
        valeur: s.valeur,
        date_vente: s.date_vente,
        mois_commission: s.mois_commission,
        taux_rep_applique: s.taux_rep_applique,
        taux_olivier_applique: s.taux_olivier_applique,
        commission_rep: s.commission_rep,
        commission_olivier: s.commission_olivier,
        statut_depot: s.statut_depot || 'a_confirmer',
        statut_paiement: s.statut_paiement || 'non_paye',
        note: s.note || '[OTS]'
      };
      if (item.proof) insertPayload.preuve_url = item.proof;

      let { data: restoredRow, error } = await sb.from('ventes').insert(insertPayload).select().single();
      if (error && item.proof && (error.message || '').includes('preuve_url')) {
        delete insertPayload.preuve_url;
        const retry = await sb.from('ventes').insert(insertPayload).select().single();
        restoredRow = retry.data;
        error = retry.error;
      }
      if (error) return toast('Erreur de restauration : ' + error.message, 'error');

      const newId = String(restoredRow.id);
      // La base recalcule les taux à l'insertion : remettre ceux de la vente d'origine (taux manuel, bonus, HIT)
      const rateFields = ['taux_rep_applique', 'taux_olivier_applique', 'commission_rep', 'commission_olivier'];
      let ratesRestored = true;
      if (currentProfile?.role === 'admin' && rateFields.some(k => Math.abs(Number(s[k] || 0) - Number(restoredRow[k] || 0)) > 0.000001)) {
        const { error: rateErr } = await sb.from('ventes')
          .update(Object.fromEntries(rateFields.map(k => [k, Number(s[k] || 0)]))).eq('id', newId);
        ratesRestored = !rateErr;
      }
      const oldOverride = saleBonusOverridesStore[sid];
      if (oldOverride && ratesRestored) {
        await saveSaleBonusOverride(newId, oldOverride);
        await saveSaleBonusOverride(sid, null);
      }
      saleAuditStore[newId] = [...(item.audit || [])];
      await recordSaleAudit(newId, 'Restaurée depuis la corbeille', `Restaurée par ${currentProfile?.nom || 'Utilisateur'}`, '♻️');

      saleTrashStore = saleTrashStore.filter(x => String(x.sale?.id) !== sid);
      lsSet('korpo_sale_trash_v1', JSON.stringify(saleTrashStore));
      if (sb && currentProfile) {
        try {
          await sb.from('kpi_hebdo').delete().eq('mois_commission', sid).eq('semaine_index', -3);
        } catch (e) {}
      }

      updateTrashBadges();
      document.getElementById('trash-modal').classList.add('hidden');
      if (ratesRestored) toast('Vente restaurée avec succès ♻️');
      else toast('Vente restaurée, mais son taux d’origine n’a pas pu être remis : vérifiez la commission.', 'error');
      await loadAllData();
    };

    window.permanentlyDeleteFromTrash = async (saleId) => {
      const sid = String(saleId);
      const ok = await askConfirm('Supprimer définitivement ?', 'Cette vente ne pourra plus être restaurée.');
      if (!ok) return;
      saleTrashStore = saleTrashStore.filter(x => String(x.sale?.id) !== sid);
      lsSet('korpo_sale_trash_v1', JSON.stringify(saleTrashStore));
      if (sb && currentProfile) {
        try {
          await sb.from('kpi_hebdo').delete().eq('mois_commission', sid).eq('semaine_index', -3);
        } catch (e) {}
      }
      updateTrashBadges();
      openTrashModal();
      toast('Supprimée définitivement');
    };

    document.getElementById('vente-rate-mode')?.addEventListener('change', () => {
      const mode = document.getElementById('vente-rate-mode').value;
      if (mode === 'custom') {
        const repId = document.getElementById('vente-rep').value;
        const entId = document.getElementById('vente-entreprise').value;
        const ym = document.getElementById('vente-mois-comm')?.value || currentMonthStr;
        const clientNom = document.getElementById('vente-client-nom').value.trim().toLowerCase();
        const matchedClient = state.clients.find(c => String(c.entreprise_id) === String(entId) && c.nom.toLowerCase() === clientNom);
        const eff = getEffectiveRatesWithTargetBonus(repId, entId, matchedClient?.id || null, ym, document.getElementById('vente-edit-id')?.value || null);
        const inR = document.getElementById('vente-custom-taux-rep');
        const inO = document.getElementById('vente-custom-taux-oli');
        if (inR && !inR.value) inR.value = Math.round(eff.tRep * 10000) / 100;
        if (inO && !inO.value) inO.value = Math.round(eff.tOli * 10000) / 100;
      }
      updateDrawerCommissionPreview();
    });
    document.getElementById('vente-custom-taux-rep')?.addEventListener('input', (ev) => updateDrawerCommissionPreview(ev));
    document.getElementById('vente-custom-taux-oli')?.addEventListener('input', (ev) => updateDrawerCommissionPreview(ev));
    document.getElementById('vente-is-hit')?.addEventListener('change', (e) => {
      updateDrawerCommissionPreview();
      if (e.target.checked) {
        const bVal = document.getElementById('vente-hit-bearer')?.value || 'rep';
        const targetEl = bVal === 'both' ? document.getElementById('vente-hit-amount-rep') : document.getElementById('vente-hit-amount');
        setTimeout(() => targetEl?.focus(), 50);
      }
    });
    document.getElementById('vente-hit-bearer')?.addEventListener('change', () => {
      updateDrawerCommissionPreview();
      const bVal = document.getElementById('vente-hit-bearer')?.value || 'rep';
      const targetEl = bVal === 'both' ? document.getElementById('vente-hit-amount-rep') : document.getElementById('vente-hit-amount');
      setTimeout(() => targetEl?.focus(), 30);
    });
    document.getElementById('vente-hit-amount')?.addEventListener('input', (ev) => updateDrawerCommissionPreview(ev));
    document.getElementById('vente-hit-amount-rep')?.addEventListener('input', (ev) => updateDrawerCommissionPreview(ev));
    document.getElementById('vente-hit-amount-oli')?.addEventListener('input', (ev) => updateDrawerCommissionPreview(ev));

    function updateRateAdjustModalPreview() {
      const sid = document.getElementById('rate-adjust-sale-id')?.value;
      const v = state.ventes.find(x => String(x.id) === String(sid));
      if (!v) return;
      const val = Number(v.valeur || 0);
      const rPct = parseFloat(document.getElementById('rate-adjust-in-rep')?.value) || 0;
      const oPct = parseFloat(document.getElementById('rate-adjust-in-oli')?.value) || 0;
      document.getElementById('rate-adjust-preview-rep').textContent = `Comm. Rep : ${fmtMoney(val * (rPct / 100))}`;
      document.getElementById('rate-adjust-preview-oli').textContent = `Comm. Olivier : ${fmtMoney(val * (oPct / 100))}`;
    }

    window.openRateAdjustModal = (saleId) => {
      if (currentProfile?.role !== 'admin') return;
      const v = state.ventes.find(x => String(x.id) === String(saleId));
      if (!v) return;
      const rep = state.representants.find(r => String(r.id) === String(v.representant_id))?.nom || '—';
      const ent = state.entreprises.find(e => String(e.id) === String(v.entreprise_id))?.nom || '—';
      const cli = state.clients.find(c => String(c.id) === String(v.client_id))?.nom || '—';

      document.getElementById('rate-adjust-sale-id').value = v.id;
      document.getElementById('rate-adjust-subtitle').textContent = `${rep} • ${ent} — ${cli} (${v.date_vente})`;
      document.getElementById('rate-adjust-sale-val').textContent = fmtMoney(v.valeur);
      document.getElementById('rate-adjust-in-rep').value = Math.round(Number(v.taux_rep_applique || 0) * 10000) / 100;
      document.getElementById('rate-adjust-in-oli').value = Math.round(Number(v.taux_olivier_applique || 0) * 10000) / 100;
      updateRateAdjustModalPreview();
      document.getElementById('rate-adjust-modal').classList.remove('hidden');
    };

    document.getElementById('rate-adjust-in-rep')?.addEventListener('input', updateRateAdjustModalPreview);
    document.getElementById('rate-adjust-in-oli')?.addEventListener('input', updateRateAdjustModalPreview);

    document.getElementById('btn-rate-adjust-reset-base')?.addEventListener('click', () => {
      const sid = document.getElementById('rate-adjust-sale-id')?.value;
      const v = state.ventes.find(x => String(x.id) === String(sid));
      if (!v) return;
      const eff = getEffectiveRatesWithTargetBonus(v.representant_id, v.entreprise_id, v.client_id, getSaleStatsMonth(v), v.id);
      document.getElementById('rate-adjust-in-rep').value = Math.round(eff.baseRep * 10000) / 100;
      document.getElementById('rate-adjust-in-oli').value = Math.round(eff.baseOli * 10000) / 100;
      updateRateAdjustModalPreview();
    });

    document.getElementById('btn-rate-adjust-reset-auto')?.addEventListener('click', () => {
      const sid = document.getElementById('rate-adjust-sale-id')?.value;
      const v = state.ventes.find(x => String(x.id) === String(sid));
      if (!v) return;
      const eff = getEffectiveRatesWithTargetBonus(v.representant_id, v.entreprise_id, v.client_id, getSaleStatsMonth(v), v.id);
      document.getElementById('rate-adjust-in-rep').value = Math.round(eff.tRep * 10000) / 100;
      document.getElementById('rate-adjust-in-oli').value = Math.round(eff.tOli * 10000) / 100;
      updateRateAdjustModalPreview();
    });

    document.getElementById('form-rate-adjust')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (currentProfile?.role !== 'admin') return;
      const sid = document.getElementById('rate-adjust-sale-id')?.value;
      const v = state.ventes.find(x => String(x.id) === String(sid));
      if (!v) return;

      const tRep = Math.round(Math.max(0, (parseFloat(document.getElementById('rate-adjust-in-rep').value) || 0) / 100) * 100000) / 100000;
      const tOli = Math.round(Math.max(0, (parseFloat(document.getElementById('rate-adjust-in-oli').value) || 0) / 100) * 100000) / 100000;
      const val = Number(v.valeur || 0);
      const cRep = Math.round(val * tRep * 100) / 100;
      const cOli = Math.round(val * tOli * 100) / 100;

      const baseR = getRateForSale(v.representant_id, v.entreprise_id, v.client_id);
      const isExactlyBase = baseR && Math.abs(Number(baseR.taux) - tRep) < 0.00005 && Math.abs(Number(baseR.taux_olivier) - tOli) < 0.00005;

      const { error } = await sb.from('ventes').update({
        taux_rep_applique: tRep,
        taux_olivier_applique: tOli,
        commission_rep: cRep,
        commission_olivier: cOli
      }).eq('id', sid);
      if (error) return toast(error.message, 'error');

      await saveSaleBonusOverride(sid, {
        tRep,
        tOli,
        cRep,
        cOli,
        noBonus: Boolean(isExactlyBase),
        customManual: Boolean(!isExactlyBase)
      });

      await recordSaleAudit(
        sid,
        'Taux de commission ajusté',
        `Rep : ${fmtPct(tRep)} (${fmtMoney(cRep)}) • Olivier : ${fmtPct(tOli)} (${fmtMoney(cOli)})`,
        '⚖️'
      );

      document.getElementById('rate-adjust-modal').classList.add('hidden');
      toast(`Taux mis à jour : ${fmtPct(tRep)} Rep / ${fmtPct(tOli)} Olivier ✓`);
      await loadAllData();
    });

    document.getElementById('btn-close-rate-adjust')?.addEventListener('click', () => {
      document.getElementById('rate-adjust-modal').classList.add('hidden');
    });
    document.getElementById('btn-cancel-rate-adjust')?.addEventListener('click', () => {
      document.getElementById('rate-adjust-modal').classList.add('hidden');
    });
    document.getElementById('rate-adjust-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'rate-adjust-modal') document.getElementById('rate-adjust-modal').classList.add('hidden');
    });

    document.getElementById('btn-close-audit')?.addEventListener('click', () => {
      document.getElementById('audit-modal').classList.add('hidden');
    });
    document.getElementById('audit-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'audit-modal') document.getElementById('audit-modal').classList.add('hidden');
    });
    document.getElementById('btn-close-trash')?.addEventListener('click', () => {
      document.getElementById('trash-modal').classList.add('hidden');
    });
    document.getElementById('trash-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'trash-modal') document.getElementById('trash-modal').classList.add('hidden');
    });
    document.getElementById('btn-empty-trash')?.addEventListener('click', async () => {
      if (currentProfile?.role !== 'admin') return;
      const ok = await askConfirm('Vider la corbeille ?', 'Toutes les ventes dans la corbeille seront définitivement supprimées.');
      if (!ok) return;
      const ids = saleTrashStore.map(x => String(x.sale?.id)).filter(Boolean);
      saleTrashStore = [];
      lsSet('korpo_sale_trash_v1', '[]');
      if (sb && ids.length) {
        try {
          await sb.from('kpi_hebdo').delete().in('mois_commission', ids).eq('semaine_index', -3);
        } catch (e) {}
      }
      updateTrashBadges();
      openTrashModal();
      toast('Corbeille vidée');
    });

    function syncGoogleAgendaIntoKpi() {
      rebuildKpiStore();
    }


