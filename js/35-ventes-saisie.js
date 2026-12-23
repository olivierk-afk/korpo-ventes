    document.getElementById('global-client-search-input')?.addEventListener('input', (e) => {
      renderGlobalClientSearchResults(e.target.value);
    });
    document.getElementById('global-client-search-input')?.addEventListener('keydown', (e) => {
      const items = [...document.querySelectorAll('#global-client-search-results [data-cmdk]')];
      if (!items.length) return;
      let i = Math.max(0, items.findIndex(el => el.classList.contains('is-sel')));
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        items[i].classList.remove('is-sel');
        i = (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        items[i].classList.add('is-sel');
        items[i].scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter') {
        e.preventDefault();
        items[i].click();
      }
    });
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !document.getElementById('screen-app')?.classList.contains('hidden')) {
        e.preventDefault();
        openGlobalClientSearch();
      }
    });
    document.getElementById('global-client-search-results')?.addEventListener('pointerdown', (e) => {
      const btn = e.target.closest('[data-nav-sale-id]');
      if (btn && e.pointerType === 'touch') {
        window._touchNavSaleId = btn.getAttribute('data-nav-sale-id');
        window._touchNavStartY = e.clientY;
      }
    });
    document.getElementById('global-client-search-results')?.addEventListener('pointerup', (e) => {
      const btn = e.target.closest('[data-nav-sale-id]');
      if (btn && e.pointerType === 'touch' && window._touchNavSaleId === btn.getAttribute('data-nav-sale-id')) {
        if (Math.abs(e.clientY - (window._touchNavStartY || 0)) < 12) {
          e.preventDefault();
          navigateToSaleRecord(window._touchNavSaleId);
        }
        window._touchNavSaleId = null;
      }
    });
    document.getElementById('global-client-search-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'global-client-search-modal') closeGlobalClientSearch();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const gModal = document.getElementById('global-client-search-modal');
        if (gModal && !gModal.classList.contains('hidden')) closeGlobalClientSearch();
      }
    });

    document.getElementById('filter-admin-scope')?.addEventListener('change', renderMesVentes);
    document.getElementById('dash-future-month-filter')?.addEventListener('change', renderFutureMonthsBreakdown);

    document.getElementById('vente-entreprise')?.addEventListener('change', updateClientDatalist);
    document.getElementById('taux-ent')?.addEventListener('change', updateTauxClientSelect);

    document.getElementById('form-new-vente')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      // Un deuxième clic pendant l'enregistrement créerait une deuxième vente
      if (window._saleSubmitBusy) return;
      const submitLock = window._saleSubmitBusy = {};
      const saleSubmitBtn = document.getElementById('btn-submit-drawer');
      if (saleSubmitBtn) saleSubmitBtn.disabled = true;
      const releaseSubmit = () => {
        if (window._saleSubmitBusy !== submitLock) return; // une autre vente est déjà en cours d'enregistrement
        window._saleSubmitBusy = null;
        if (saleSubmitBtn) saleSubmitBtn.disabled = false;
      };
      try {
        const editId = document.getElementById('vente-edit-id').value;
        const repId = currentProfile.role === 'admin' ? document.getElementById('vente-rep').value : currentProfile.id;
        const entId = document.getElementById('vente-entreprise').value;
        const clientNom = document.getElementById('vente-client-nom').value;
        {
          const entRule = (state.entreprises || []).find(x => String(x.id) === String(entId));
          const depotSelEl = document.getElementById('vente-statut-depot');
          if (entRule && entRule.depot_requis === false) depotSelEl.value = 'sans_depot';
          else if (entRule && depotSelEl.value === 'sans_depot') throw new Error('Cette entreprise exige un dépôt : choisissez « Dépôt reçu » ou « À confirmer ».');
        }
        if (!entId) throw new Error('Choisissez l\'entreprise partenaire.');
        if (!clientNom.trim()) throw new Error('Il manque le nom du client.');
        if (!document.getElementById('vente-date').value) throw new Error('Il manque la date réelle de la vente.');
        if (!document.getElementById('vente-mois-comm').value) throw new Error('Il manque le mois de commission.');
        const clientId = await getOrCreateClient(clientNom, entId);
        const valeur = parseFloat(document.getElementById('vente-valeur').value);
        if (!Number.isFinite(valeur) || valeur <= 0) throw new Error('Montant de vente invalide.');
        {
          const ymGuard = document.getElementById('vente-mois-comm')?.value;
          const oldGuard = editId ? findSaleById(editId) : null;
          if (isMonthClosed(ymGuard) || (oldGuard && isMonthClosed(oldGuard.mois_commission))) throw new Error(LOCK_MSG);
        }

        const payload = {
          representant_id: repId,
          entreprise_id: entId,
          client_id: clientId,
          valeur,
          date_vente: document.getElementById('vente-date').value,
          mois_commission: document.getElementById('vente-mois-comm').value,
          statut_depot: document.getElementById('vente-statut-depot').value === 'sans_depot' ? 'depot_recu' : document.getElementById('vente-statut-depot').value,
          statut_paiement: document.getElementById('vente-statut-paiement').value,
          note: (() => {
            const rawNote = document.getElementById('vente-note').value
              .trim()
              .replace(/^\[(OTS|SUIVI)\]\s*/i, '').replace(/\[(REP|ENT):[^\]]+\]\s*/ig, '').replace(/\[SANSDEPOT\]\s*/ig, '')
              .replace(/\[HIT(?::(?:REP|OLIVIER|BOTH))?\]\s*/ig, '')
              .trim();
            const typeKpi = document.getElementById('vente-type-kpi').value;
            const isHit = Boolean(document.getElementById('vente-is-hit')?.checked);
            const hitBearer = (document.getElementById('vente-hit-bearer')?.value || 'both').toUpperCase();
            const hitPrefix = isHit ? `[HIT:${hitBearer}] ` : '';
            const noDepTag = document.getElementById('vente-statut-depot').value === 'sans_depot' ? '[SANSDEPOT] ' : '';
            return rawNote ? `[${typeKpi}] ${hitPrefix}${noDepTag}${rawNote}` : `[${typeKpi}]${isHit ? ` [HIT:${hitBearer}]` : ''}${noDepTag ? ' [SANSDEPOT]' : ''}`;
          })()
        };

        // Un représentant ne change ni le dépôt ni le paiement : la vente garde les siens
        const avantModif = editId && currentProfile.role !== 'admin' ? findSaleById(editId) : null;
        if (avantModif) {
          payload.statut_depot = avantModif.statut_depot;
          payload.statut_paiement = avantModif.statut_paiement;
        }

        let insertedRow = null; // portée de toute la soumission (réconciliation des doublons plus bas)
        let proofRefSaved;      // valeur de preuve_url écrite : chemin Storage, null (supprimée) ou undefined (inchangée)
        if (editId) {
          const eff = computeDrawerCommissions(valeur);
          const { tRep, tOli, cRep, cOli, bonusActive, rateMode, isHit, hitBearer, hitAmount, hitAmountRep, hitAmountOli, untouched } = eff;
          payload.taux_rep_applique = tRep;
          payload.taux_olivier_applique = tOli;
          payload.commission_rep = cRep;
          payload.commission_olivier = cOli;
          proofRefSaved = await resolveProofForSave(window._editingOriginalHadProof);
          if (proofRefSaved !== undefined) payload.preuve_url = proofRefSaved;

          let { error } = await sb.from('ventes').update(payload).eq('id', editId);
          if (error && 'preuve_url' in payload && (error.message || '').includes('preuve_url')) {
            delete payload.preuve_url;
            const retryUp = await sb.from('ventes').update(payload).eq('id', editId);
            error = retryUp.error;
          }
          if (error) throw error;

          if (proofRefSaved === null) {
            delete saleProofsStore[String(editId)];
            const oldV = state.ventes.find(x => String(x.id) === String(editId));
            if (oldV) {
              const oldCli = oldV.client_nom || state.clients.find(c => String(c.id) === String(oldV.client_id))?.nom || '';
              delete saleProofsStore[`${oldV.date_vente}_${oldCli}_${oldV.valeur}`];
            }
            saveSaleProofsStore();
            await recordSaleAudit(editId, 'Preuve photo supprimée', 'Retirée lors de la modification du dossier', '🗑️');
          }

          if (untouched) {
            // montants et ajustement d'origine laissés tels quels
          } else if (isHit || bonusActive || rateMode === 'no_bonus' || rateMode === 'custom') {
            await sb.from('ventes').update({
              taux_rep_applique: tRep,
              taux_olivier_applique: tOli,
              commission_rep: cRep,
              commission_olivier: cOli
            }).eq('id', editId);
            await saveSaleBonusOverride(editId, {
              tRep,
              tOli,
              cRep,
              cOli,
              isHit,
              hitBearer,
              hitAmount,
              hitAmountRep,
              hitAmountOli,
              noBonus: rateMode === 'no_bonus',
              customManual: rateMode === 'custom'
            });
          } else {
            await saveSaleBonusOverride(editId, null);
          }

          const hitAuditTag = isHit
            ? ` • 🚨 HIT (${hitBearer === 'rep' ? 'Rep' : (hitBearer === 'olivier' ? 'Olivier' : 'Rep + Oli')}) : Rep ${fmtMoney(cRep)} / Oli ${fmtMoney(cOli)}`
            : '';
          const rateAuditTag = rateMode === 'no_bonus'
            ? ` • Bypass bonus (${fmtPct(tRep)} / ${fmtPct(tOli)})`
            : (rateMode === 'custom'
              ? ` • Taux manuel (${fmtPct(tRep)} / ${fmtPct(tOli)})`
              : (bonusActive ? ` • Bonus Target +${formatBonusPctShort(eff.bonusDelta)} Rep / -${formatBonusPctShort(eff.bonusDelta)} Olivier` : ''));
          await recordSaleAudit(editId, isHit ? 'Dossier modifié (HIT)' : 'Dossier modifié', `Montant : ${fmtMoney(valeur)}${hitAuditTag}${rateAuditTag} • Dépôt : ${payload.statut_depot === 'depot_recu' ? 'Reçu' : 'À confirmer'} • Paiement : ${payload.statut_paiement === 'paye' ? 'Payé' : 'Non payé'}`, isHit ? '🚨' : '✏️');
          toast(isHit ? 'Dossier HIT mis à jour 🚨' : 'Vente mise à jour');
        } else {
          const eff = computeDrawerCommissions(valeur);
          const { tRep, tOli, cRep, cOli, bonusActive, rateMode, isHit, hitBearer, hitAmount, hitAmountRep, hitAmountOli } = eff;
          payload.taux_rep_applique = tRep;
          payload.taux_olivier_applique = tOli;
          payload.commission_rep = cRep;
          payload.commission_olivier = cOli;

          window._justCreatedSaleClientSide = true;
          proofRefSaved = await resolveProofForSave(false);
          if (proofRefSaved) payload.preuve_url = proofRefSaved;
          let error;
          ({ data: insertedRow, error } = await sb.from('ventes').insert(payload).select().single());
          if (error && pendingProofDataUrl && (error.message || '').includes('preuve_url')) {
            delete payload.preuve_url;
            const retryRes = await sb.from('ventes').insert(payload).select().single();
            insertedRow = retryRes.data;
            error = retryRes.error;
          }
          if (error) throw error;

          const isAdminCreator = currentProfile.role === 'admin';
          let bonusRecorded = bonusActive;
          if (!isAdminCreator && insertedRow) {
            // Représentant : la base calcule elle-même le taux et le bonus. Afficher ce qui est réellement enregistré.
            payload.commission_rep = Number(insertedRow.commission_rep || 0);
            payload.commission_olivier = Number(insertedRow.commission_olivier || 0);
            const rowRep = Number(insertedRow.taux_rep_applique || 0);
            bonusRecorded = eff.hasRule && rowRep > Number(eff.baseRep) + 0.000001;
            eff.bonusDelta = bonusRecorded ? Math.round((rowRep - Number(eff.baseRep)) * 100000) / 100000 : 0;
            if (bonusRecorded) {
              await saveSaleBonusOverride(insertedRow.id, {
                tRep: rowRep,
                tOli: Number(insertedRow.taux_olivier_applique || 0),
                cRep: payload.commission_rep,
                cOli: payload.commission_olivier,
                noBonus: false,
                customManual: false
              });
            }
          }
          if (isAdminCreator && insertedRow?.id && (isHit || bonusActive || rateMode === 'no_bonus' || rateMode === 'custom')) {
            const { error: rateErr } = await sb.from('ventes').update({
              taux_rep_applique: tRep,
              taux_olivier_applique: tOli,
              commission_rep: cRep,
              commission_olivier: cOli
            }).eq('id', insertedRow.id);
            if (rateErr) toast('Vente enregistrée, mais son taux particulier a été refusé : ' + rateErr.message, 'error');
            else await saveSaleBonusOverride(insertedRow.id, {
              tRep,
              tOli,
              cRep,
              cOli,
              isHit,
              hitBearer,
              hitAmount,
              hitAmountRep,
              hitAmountOli,
              noBonus: rateMode === 'no_bonus',
              customManual: rateMode === 'custom'
            });
          }

          toast('Vente enregistrée avec succès');
          const repObjCel = state.representants.find(r => String(r.id) === String(repId));
          const entObjCel = state.entreprises.find(en => String(en.id) === String(entId));
          const shownComm = (currentProfile?.role === 'admin' && String(repId) !== String(currentProfile?.id))
            ? payload.commission_olivier
            : payload.commission_rep;
          if (!isHit) {
            triggerSaleCelebration(
              repObjCel?.nom || currentProfile?.nom || '',
              clientNom.trim(),
              entObjCel?.nom || '',
              valeur,
              shownComm
            );
          }
          if (insertedRow?.id) {
            const entN = entObjCel?.nom || '';
            const bonusNote = bonusRecorded ? ` • 🔥 Bonus Target +${formatBonusPctShort(eff.bonusDelta)} Rep / -${formatBonusPctShort(eff.bonusDelta)} Olivier` : '';
            await recordSaleAudit(insertedRow.id, 'Vente créée', `${entN} — ${clientNom.trim()} • ${fmtMoney(valeur)}${bonusNote}${pendingProofDataUrl ? ' (avec preuve photo)' : ''}`, '💵');
            const typeKpiVal = document.getElementById('vente-type-kpi')?.value || 'OTS';
            await publishAutoSaleToTeamChat(
              insertedRow,
              repObjCel?.nom || currentProfile?.nom || 'Rep',
              entN || 'Entreprise',
              clientNom.trim(),
              typeKpiVal
            );
          }
        }

        if (editId) {
          const sidStr = String(editId);
          const dateYm = (payload.date_vente && payload.date_vente.length >= 7) ? payload.date_vente.slice(0, 7) : payload.mois_commission;
          const commYm = payload.mois_commission || dateYm;
          if (dateYm && commYm && commYm > dateYm) {
            const coRec = {
              origYm: dateYm,
              movedToYm: commYm,
              movedAt: new Date().toISOString()
            };
            carriedOverSalesStore[sidStr] = coRec;
            lsSet('korpo_carried_over_sales_v1', JSON.stringify(carriedOverSalesStore));
            if (sb && currentProfile) {
              try {
                await safeUpsertKpiHebdoRow({
                  mois_commission: sidStr,
                  semaine_index: -5,
                  representant_nom: JSON.stringify(coRec),
                  booke: 0,
                  rdv_realise: 0,
                  updated_at: new Date().toISOString()
                });
              } catch (e) {}
            }
          } else if (carriedOverSalesStore[sidStr]) {
            delete carriedOverSalesStore[sidStr];
            lsSet('korpo_carried_over_sales_v1', JSON.stringify(carriedOverSalesStore));
            if (sb && currentProfile) {
              try {
                await sb.from('kpi_hebdo').delete().eq('mois_commission', sidStr).eq('semaine_index', -5);
              } catch (e) {}
            }
          }
        }

        const savedSaleYm = payload.mois_commission || ((payload.date_vente && payload.date_vente.length >= 7) ? payload.date_vente.slice(0, 7) : currentMonthStr);
        if (savedSaleYm && isValidYearMonth(savedSaleYm)) {
          ensureKpiMonthStructure(savedSaleYm);
          populateKpiMonthSelect(false);
          const kpiMonthSel = document.getElementById('kpi-select-month');
          if (kpiMonthSel) kpiMonthSel.value = savedSaleYm;
        }
        if (payload.statut_depot === 'depot_recu') {
          const targetId = editId || (insertedRow?.id ? insertedRow.id : null);
          if (targetId) {
            await loadAllData();
            warnPossibleDuplicateSales([targetId]);
            drawer.classList.add('hidden');
            return;
          }
        }
        drawer.classList.add('hidden');
        releaseSubmit(); // formulaire fermé : une nouvelle vente peut être saisie pendant le rechargement
        await loadAllData();
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        releaseSubmit();
      }
    });

    ['admin-filter-rep', 'admin-filter-ent', 'admin-filter-statut'].forEach(id => {
      document.getElementById(id)?.addEventListener('change', renderAdminVentes);
    });
    document.getElementById('btn-admin-clear-filters')?.addEventListener('click', () => {
      window._globalClientFilterQuery = '';
      showActiveClientSearchBanner('');
      document.getElementById('admin-filter-rep').value = '';
      document.getElementById('admin-filter-ent').value = '';
      document.getElementById('admin-filter-period').value = 'all';
      if (document.getElementById('admin-filter-month')) document.getElementById('admin-filter-month').value = '';
      if (document.getElementById('admin-filter-start')) document.getElementById('admin-filter-start').value = '';
      if (document.getElementById('admin-filter-end')) document.getElementById('admin-filter-end').value = '';
      document.getElementById('admin-filter-custom-box')?.classList.add('hidden');
      document.getElementById('admin-filter-statut').value = '';
      syncAllMonthPickers();
      korpoSafe('renderAdminVentes', () => renderAdminVentes());
    });
    syncAllMonthPickers();
    document.getElementById('btn-export-payroll-batch')?.addEventListener('click', () => {
      const dashPeriod = readPeriodFilterState('dash-filter');
      const m = dashPeriod.singleMonth;
      const list = state.ventes.filter(v => matchesSalePeriod(v, dashPeriod, true));
      const headers = ['Representant', 'Courriel', 'Dossiers_Total', 'Dossiers_Depot_Recu', 'Volume_Ventes_CAD', 'Commission_Totale_CAD', 'Deja_Paye_CAD', 'Solde_A_Verser_CAD'];
      const rows = state.representants.map(r => {
        const isOli = r.role === 'admin';
        const sub = list.filter(v => isOli ? true : v.representant_id === r.id);
        const totV = sub.reduce((s, v) => s + Number(v.valeur || 0), 0);
        const totC = sub.reduce((s, v) => s + Number(isOli ? v.commission_olivier : v.commission_rep), 0);
        const paidC = sub.filter(v => v.statut_paiement === 'paye').reduce((s, v) => s + Number(isOli ? v.commission_olivier : v.commission_rep), 0);
        const depotOk = sub.filter(v => v.statut_depot === 'depot_recu').length;
        return [csvCell(r.nom), csvCell(r.courriel), sub.length, depotOk, totV.toFixed(2), totC.toFixed(2), paidC.toFixed(2), (totC - paidC).toFixed(2)].join(',');
      });
      const blob = new Blob(['\ufeff' + [headers.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `korpo-paie-equipe-${m || 'cumul'}.csv`;
      a.click();
      toast('Fichier de paie consolidé exporté ✓');
    });

    document.getElementById('btn-delete-all-ventes')?.addEventListener('click', async () => {
      if (!state.ventes.length) return toast('Aucune vente à supprimer.', 'error');
      const ok = await askConfirm(
        `Mettre les ${state.ventes.length} ventes à la corbeille ?`,
        'Toutes les ventes seront archivées dans la corbeille pendant 30 jours afin que vous puissiez les restaurer si nécessaire.'
      );
      if (!ok) return;

      // On relit TOUTES les ventes de la base (pas seulement celles affichées) avant de supprimer
      let allVentes;
      try {
        allVentes = await fetchAllRows(() => sb.from('ventes').select('*').order('id'));
      } catch (err) {
        return toast(`Lecture des ventes impossible : ${err.message}`, 'error');
      }
      if (!allVentes.length) return toast('Aucune vente à supprimer.', 'error');

      const trashOk = await moveSalesToTrash(allVentes);
      if (!trashOk) return toast('La sauvegarde cloud de la corbeille a échoué : suppression annulée, aucune vente supprimée.', 'error');

      const ids = allVentes.map(v => v.id);
      for (let i = 0; i < ids.length; i += 200) {
        const { error } = await sb.from('ventes').delete().in('id', ids.slice(i, i + 200));
        if (error) {
          toast(error.message, 'error');
          await loadAllData();
          return;
        }
      }

      toast('Toutes les ventes ont été déplacées dans la corbeille 🗑️');
      await loadAllData();
    });

    document.getElementById('form-taux')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const repId = document.getElementById('taux-rep').value;
      const entId = document.getElementById('taux-ent').value;
      const clientId = document.getElementById('taux-client').value || null;
      const tauxRep = parseFloat(document.getElementById('taux-val-rep').value) / 100;
      const tauxOlivier = parseFloat(document.getElementById('taux-val-olivier').value) / 100;

      if (!isFinite(tauxRep) || !isFinite(tauxOlivier) || tauxRep < 0 || tauxOlivier < 0 || tauxRep > 1 || tauxOlivier > 1) {
        return toast('Taux invalide : entrez des pourcentages entre 0 et 100.', 'error');
      }

      // Sauvegarde de l'ancien taux : restauré si l'insertion échoue (avant : le taux était perdu)
      let selQuery = sb.from('taux_commission').select('*').eq('representant_id', repId).eq('entreprise_id', entId);
      selQuery = clientId ? selQuery.eq('client_id', clientId) : selQuery.is('client_id', null);
      const { data: backupRows } = await selQuery;

      let delQuery = sb.from('taux_commission').delete().eq('representant_id', repId).eq('entreprise_id', entId);
      delQuery = clientId ? delQuery.eq('client_id', clientId) : delQuery.is('client_id', null);
      const delRes = await delQuery;
      if (delRes.error) return toast(delRes.error.message, 'error');

      const { error } = await sb.from('taux_commission').insert({
        representant_id: repId,
        entreprise_id: entId,
        client_id: clientId,
        taux: tauxRep,
        taux_olivier: tauxOlivier
      });

      if (error) {
        if (backupRows && backupRows.length) await sb.from('taux_commission').insert(backupRows);
        return toast(`${error.message} (ancien taux conservé)`, 'error');
      }
      toast('Taux enregistré');
      await loadAllData();
    });

    document.getElementById('form-new-entreprise')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const nom = document.getElementById('new-entreprise-nom').value.trim();
      const depotChoice = document.getElementById('new-entreprise-depot')?.value || '';
      const objVal = parseFloat(document.getElementById('new-entreprise-obj')?.value || '');
      const billingEmail = document.getElementById('new-entreprise-email')?.value.trim() || '';
      if (!depotChoice) return toast('Indiquez si cette entreprise exige un dépôt.', 'error');
      let { error } = await sb.from('entreprises').insert({ nom, depot_requis: depotChoice === 'oui' });
      let columnMissing = false;
      if (error && /depot_requis/i.test(error.message || '')) {
        columnMissing = true;
        ({ error } = await sb.from('entreprises').insert({ nom }));
      }
      if (error) return toast(error.message, 'error');

      if (billingEmail) {
        const pStore = getPartnerProfilesStore();
        pStore[nom] = { ...(pStore[nom] || {}), billingEmail, updatedAt: new Date().toISOString() };
        savePartnerProfilesStore(pStore);
      }
      if (!isNaN(objVal) && objVal > 0) {
        await saveCompanyTargetMeta(nom, 'ALL', {
          periodicity: 'monthly',
          monthlyAmount: objVal,
          annualAmount: objVal * 12
        }, 'ALL');
      }

      document.getElementById('new-entreprise-nom').value = '';
      const depotSelNew = document.getElementById('new-entreprise-depot');
      if (depotSelNew) depotSelNew.value = '';
      if (document.getElementById('new-entreprise-obj')) document.getElementById('new-entreprise-obj').value = '';
      if (document.getElementById('new-entreprise-email')) document.getElementById('new-entreprise-email').value = '';
      toast(columnMissing
        ? '⚠️ Entreprise ajoutée, mais la colonne « depot_requis » est absente de Supabase : exécutez le SQL fourni pour enregistrer cette règle.'
        : 'Entreprise partenaire ajoutée ✓');
      await loadAllData();
      // Un courriel fourni : la fenêtre des ententes s'ouvre, il reste un clic pour envoyer
      const nouvelle = billingEmail && document.getElementById('new-entreprise-ententes')?.checked && state.entreprises.find(e => e.nom === nom);
      if (nouvelle) window.openEntentes(nouvelle.id);
    });

    window.openRatesForRep = (repId) => {
      switchTab('tab-admin-entreprises');
      if (repId) {
        document.querySelectorAll('#admin-entreprises-cards-grid [data-rate-field="repId"]').forEach(sel => {
          sel.value = String(repId);
        });
      }
      toast('Sélectionnez la compagnie partenaire pour ajuster ses taux ✓');
    };

    document.getElementById('form-new-rep')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const payload = {
        nom: document.getElementById('new-rep-nom').value.trim(),
        courriel: document.getElementById('new-rep-email').value.trim().toLowerCase(),
        role: document.getElementById('new-rep-role').value
      };
      if (payload.role === 'setter') {
        const rdv = document.getElementById('new-rep-prime-rdv'), vente = document.getElementById('new-rep-prime-vente');
        if (!rdv.value || !vente.value) return toast('Inscrivez les deux commissions du setter.', 'error');
        const { error: refus } = await sb.from('setters').insert({ nom: payload.nom, courriel: payload.courriel, prime_rdv: Number(rdv.value), prime_vente: Number(vente.value) });
        if (refus) return toast(refus.message, 'error');
        e.target.reset();
        document.getElementById('new-rep-primes').hidden = true;
        document.getElementById('new-rep-setup-banner')?.classList.add('hidden');
        toast(`${payload.nom} ajouté comme setter ✓ Créez son compte dans Supabase avec le même courriel.`);
        return renderEquipeSetters();
      }
      const { data: insertedRep, error } = await sb.from('representants').insert(payload).select().single();
      if (error) return toast(error.message, 'error');
      document.getElementById('new-rep-nom').value = '';
      document.getElementById('new-rep-email').value = '';
      toast(`${payload.nom} ajouté à l'équipe ✓`);
      await loadAllData();

      const setupBanner = document.getElementById('new-rep-setup-banner');
      if (setupBanner) {
        document.getElementById('new-rep-setup-title').textContent = `✅ ${payload.nom} ajouté ! 2 étapes pour activer son profil :`;
        document.getElementById('new-rep-setup-email').textContent = payload.courriel;
        const gotoBtn = document.getElementById('btn-new-rep-goto-rates');
        if (gotoBtn) {
          const targetId = insertedRep?.id || state.representants.find(r => r.courriel === payload.courriel)?.id || '';
          gotoBtn.onclick = () => openRatesForRep(targetId);
        }
        setupBanner.classList.remove('hidden');
      }
    });

    document.getElementById('new-rep-role')?.addEventListener('change', (e) => {
      document.getElementById('new-rep-primes').hidden = e.target.value !== 'setter';
    });

    document.getElementById('btn-csv-export')?.addEventListener('click', () => {
      const headers = ['date_vente', 'mois_commission', 'representant', 'entreprise', 'client', 'valeur', 'taux_rep', 'commission_rep', 'taux_olivier', 'commission_olivier', 'statut_depot', 'statut_paiement', 'note'];
      const rows = state.ventes.map(v => [
        csvCell(v.date_vente),
        csvCell(v.mois_commission),
        csvCell(state.representants.find(r => r.id === v.representant_id)?.nom || ''),
        csvCell(state.entreprises.find(e => e.id === v.entreprise_id)?.nom || ''),
        csvCell(state.clients.find(c => c.id === v.client_id)?.nom || ''),
        csvCell(v.valeur, false),
        csvCell(v.taux_rep_applique, false),
        csvCell(v.commission_rep, false),
        csvCell(v.taux_olivier_applique, false),
        csvCell(v.commission_olivier, false),
        csvCell(v.statut_depot),
        csvCell(v.statut_paiement),
        csvCell(v.note)
      ].join(','));

      const blob = new Blob(['\ufeff' + [headers.join(','), ...rows].join('\r\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `korpo-ventes-${localYmd()}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    });

    // Lecteur CSV complet : guillemets, "" échappés, séparateurs et retours à la ligne dans les champs
