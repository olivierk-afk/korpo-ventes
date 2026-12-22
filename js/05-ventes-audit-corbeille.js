    // =========================================================================
    // JOURNAL D'AUDIT DES VENTES & CORBEILLE DE RESTAURATION (30 JOURS)
    // =========================================================================
    let saleAuditStore = lsGetJson('korpo_sale_audit_v1', '{}');
    let saleTrashStore = lsGetJson('korpo_sale_trash_v1', '[]');
    const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

    function pruneExpiredTrash() {
      const now = Date.now();
      const before = saleTrashStore.length;
      saleTrashStore = saleTrashStore.filter(item => {
        const delTime = item.deletedAt ? new Date(item.deletedAt).getTime() : now;
        return (now - delTime) <= TRASH_RETENTION_MS;
      });
      if (saleTrashStore.length !== before) {
        lsSet('korpo_sale_trash_v1', JSON.stringify(saleTrashStore));
      }
    }

    function mergeCloudAuditAndTrash() {
      if (!Array.isArray(kpiHebdoRows)) return;
      [...kpiHebdoRows].sort((a, b) => String(a.updated_at || '').localeCompare(String(b.updated_at || ''))).forEach(r => {
        const sIdx = Number(r.semaine_index);
        if (sIdx === -2 && r.mois_commission && r.representant_nom) {
          try {
            const parsedEvents = JSON.parse(r.representant_nom);
            if (Array.isArray(parsedEvents)) {
              const sid = String(r.mois_commission);
              const existing = saleAuditStore[sid] || [];
              const merged = [...existing];
              parsedEvents.forEach(ev => {
                if (!merged.some(m => m.at === ev.at && m.action === ev.action && m.by === ev.by)) {
                  merged.push(ev);
                }
              });
              merged.sort((a, b) => (a.at || '').localeCompare(b.at || ''));
              saleAuditStore[sid] = merged;
            }
          } catch (e) {}
        } else if (sIdx === -4 && r.mois_commission && r.representant_nom) {
          try {
            const ovData = JSON.parse(r.representant_nom);
            if (ovData && typeof ovData === 'object') {
              saleBonusOverridesStore[String(r.mois_commission)] = ovData;
            }
          } catch (e) {}
        } else if (sIdx === -5 && r.mois_commission && r.representant_nom) {
          try {
            const coData = JSON.parse(r.representant_nom);
            if (coData && coData.origYm) {
              carriedOverSalesStore[String(r.mois_commission)] = coData;
            }
          } catch (e) {}
        } else if (sIdx === -8 && r.mois_commission && r.representant_nom) {
          try {
            const cMeta = JSON.parse(r.representant_nom);
            if (cMeta && typeof cMeta === 'object') {
              companyTargetsMetaStore[String(r.mois_commission)] = cMeta;
              lsSet('korpo_company_targets_meta_v1', JSON.stringify(companyTargetsMetaStore));
              applyCompanyTargetsMetaToStore();
            }
          } catch (e) {}
        } else if (sIdx === -7 && r.mois_commission && r.representant_nom) {
          try {
            const bData = JSON.parse(r.representant_nom);
            if (bData && typeof bData.bonusPct === 'number') {
              personalBonusPctTargets[String(r.mois_commission)] = bData.bonusPct;
              lsSet('korpo_personal_bonus_pct_v1', JSON.stringify(personalBonusPctTargets));
            }
          } catch (e) {}
        } else if (sIdx === -9 && r.mois_commission && r.representant_nom) {
          try {
            const cData = JSON.parse(r.representant_nom);
            const [cYm, cRep] = String(r.mois_commission).split('__');
            if (isValidYearMonth(cYm) && cRep && cData && typeof cData === 'object') {
              if (!condensedBaselineStore[cYm]) condensedBaselineStore[cYm] = {};
              const localEntry = condensedBaselineStore[cYm][cRep];
              if (!localEntry || !localEntry.updatedAt || (cData.updatedAt && cData.updatedAt >= localEntry.updatedAt)) {
                condensedBaselineStore[cYm][cRep] = cData;
              }
            }
          } catch (e) {}
        } else if (sIdx === -16 && r.mois_commission && r.representant_nom) {
          try {
            const dData = JSON.parse(r.representant_nom);
            const key = String(r.mois_commission);
            if (dData && typeof dData === 'object') {
              const localD = dailyRdvLogsStore[key];
              if (!localD || !localD.updatedAt || (dData.updatedAt && dData.updatedAt >= localD.updatedAt)) {
                dailyRdvLogsStore[key] = dData;
              }
            }
          } catch (e) {}
        } else if (sIdx === -10 && r.mois_commission && r.representant_nom) {
          try {
            const rdvData = JSON.parse(r.representant_nom);
            const key = String(r.mois_commission);
            if (rdvData && typeof rdvData === 'object') {
              const localR = monthlyRdvOverrides[key];
              if (!localR || !localR.updatedAt || (rdvData.updatedAt && rdvData.updatedAt >= localR.updatedAt)) {
                monthlyRdvOverrides[key] = rdvData;
              }
            }
          } catch (e) {}
        } else if (sIdx === -14 && r.mois_commission === 'red_phone_cfg' && r.representant_nom) {
          try {
            const parsedRp = JSON.parse(r.representant_nom);
            if (parsedRp && typeof parsedRp === 'object') {
              redPhoneConfig = { ...redPhoneConfig, ...parsedRp };
              lsSet('korpo_red_phone_cfg_v1', JSON.stringify(redPhoneConfig));
              syncRedPhoneUI();
            }
          } catch (e) {}
        } else if (sIdx === -12 && r.mois_commission === 'wave_company_seq_v1' && r.representant_nom) {
          try {
            const parsedSeq = JSON.parse(r.representant_nom);
            if (parsedSeq && typeof parsedSeq === 'object') {
              lsSet('korpo_wave_company_seq_v1', JSON.stringify(parsedSeq));
              renderAutoEmailCompanySeqInputs();
            }
          } catch (e) {}
        } else if (sIdx === -11 && r.mois_commission && r.representant_nom) {
          try {
            const snapData = JSON.parse(r.representant_nom);
            const ym = String(r.mois_commission);
            if (isValidYearMonth(ym) && snapData && typeof snapData === 'object') {
              teamKpiSnapshotStore[ym] = snapData;
            }
          } catch (e) {}
        } else if (sIdx === -3 && r.mois_commission && r.representant_nom) {
          try {
            const trashItem = JSON.parse(r.representant_nom);
            if (trashItem && trashItem.sale && trashItem.sale.id) {
              const tid = String(trashItem.sale.id);
              const stillActive = (state.ventes || []).some(v => String(v.id) === tid);
              if (!stillActive && !saleTrashStore.some(x => String(x.sale?.id) === tid)) {
                saleTrashStore.push(trashItem);
              }
            }
          } catch (e) {}
        }
      });
      pruneExpiredTrash();
      lsSet('korpo_sale_audit_v1', JSON.stringify(saleAuditStore));
      lsSet('korpo_sale_trash_v1', JSON.stringify(saleTrashStore));
      lsSet('korpo_sale_bonus_overrides_v1', JSON.stringify(saleBonusOverridesStore));
      lsSet('korpo_carried_over_sales_v1', JSON.stringify(carriedOverSalesStore));
      saveCondensedBaselineStore();
      saveMonthlyRdvOverrides();
      lsSet('korpo_kpi_team_snapshot_v1', JSON.stringify(teamKpiSnapshotStore));
      applySaleBonusOverridesToState();
      applyCarryOverMetadataToState();
      // Récupérer l'attribution des ventes déjà détachées (representant_id / entreprise_id null) lors d'une suppression précédente
      const archivedRepEntries = Object.values(archivedRepsStore || {});
      const archivedEntEntries = Object.values(archivedEntreprisesStore || {});
      if (archivedRepEntries.length === 1 || archivedEntEntries.length === 1) {
        (state.ventes || []).forEach(v => {
          if (v.representant_id === null && archivedRepEntries.length === 1) {
            const onlyRep = archivedRepEntries[0];
            if (onlyRep && Array.isArray(onlyRep.saleIds) && !onlyRep.saleIds.includes(String(v.id))) {
              onlyRep.saleIds.push(String(v.id));
            }
          }
          if (v.entreprise_id === null && archivedEntEntries.length === 1) {
            const onlyEnt = archivedEntEntries[0];
            if (onlyEnt && Array.isArray(onlyEnt.saleIds) && !onlyEnt.saleIds.includes(String(v.id))) {
              onlyEnt.saleIds.push(String(v.id));
            }
          }
        });
      }

      updateTrashBadges();
    }

    let saleBonusOverridesStore = lsGetJson('korpo_sale_bonus_overrides_v1', '{}');

    async function saveSaleBonusOverride(saleId, overrideObjOrNull) {
      if (!saleId) return;
      const sid = String(saleId);
      if (overrideObjOrNull) {
        saleBonusOverridesStore[sid] = overrideObjOrNull;
      } else {
        delete saleBonusOverridesStore[sid];
      }
      lsSet('korpo_sale_bonus_overrides_v1', JSON.stringify(saleBonusOverridesStore));

      if (sb && currentProfile) {
        try {
          if (overrideObjOrNull) {
            await safeUpsertKpiHebdoRow({
              mois_commission: sid,
              semaine_index: -4,
              representant_nom: JSON.stringify(overrideObjOrNull),
              booke: 0,
              rdv_realise: 0,
              updated_at: new Date().toISOString()
            });
          } else {
            await sb.from('kpi_hebdo').delete().eq('mois_commission', sid).eq('semaine_index', -4);
          }
        } catch (e) {}
      }
    }

    function mapAdminPersonalSaleRow(v) {
      const cOli = Number(v.commission_olivier || 0);
      const cRep = Number(v.commission_rep || 0);
      const isDirectOwnSale = currentProfile && String(v.representant_id) === String(currentProfile.id);
      const personalComm = (cOli !== 0 || !isDirectOwnSale) ? cOli : cRep;
      return {
        ...v,
        client_nom: state.clients.find(c => c.id === v.client_id)?.nom || '—',
        entreprise_nom: state.entreprises.find(e => e.id === v.entreprise_id)?.nom || resolveSaleArchivedEntName(v) || '—',
        rep_nom: state.representants.find(r => r.id === v.representant_id)?.nom || resolveSaleArchivedRepName(v) || '—',
        commission_rep: personalComm,
        _repCommAmount: cRep
      };
    }

    function normalizeRepPersonalSaleRow(v) {
      const rawComm = v.commission_rep ?? v.commission ?? v.commission_representant;
      const resolvedComm = (rawComm !== undefined && rawComm !== null && !Number.isNaN(Number(rawComm)))
        ? Number(rawComm)
        : Math.round(Number(v.valeur || 0) * Number(v.taux_rep_applique || 0) * 100) / 100;
      return {
        ...v,
        commission_rep: resolvedComm,
        _repCommAmount: resolvedComm
      };
    }

    function applySaleBonusOverridesToState() {
      const isAdmin = currentProfile?.role === 'admin';
      const applyToRow = (row, isMesVentesForAdmin = false) => {
        const sid = String(row.id);
        const ov = saleBonusOverridesStore[sid];
        if (!ov) return row;
        const baseR = getRateForSale(row.representant_id, row.entreprise_id, row.client_id);
        const isBonusHigher = baseR ? (Number(ov.tRep) > Number(baseR.taux) + 0.0001) : !ov.noBonus;
        const isDirectOwn = currentProfile && String(row.representant_id) === String(currentProfile.id);
        const adminPersonalOv = (Number(ov.cOli) !== 0 || !isDirectOwn) ? Number(ov.cOli) : Number(ov.cRep);
        const updated = {
          ...row,
          taux_rep_applique: Number(ov.tRep),
          taux_olivier_applique: Number(ov.tOli),
          commission_rep: isMesVentesForAdmin ? adminPersonalOv : Number(ov.cRep),
          _repCommAmount: Number(ov.cRep),
          commission_olivier: Number(ov.cOli),
          _isHit: Boolean(ov.isHit || Number(ov.cRep) < 0 || Number(ov.cOli) < 0),
          _hitBearer: ov.hitBearer || null,
          _bonusApplied: Boolean(!ov.isHit && isBonusHigher && !ov.noBonus),
          _customRateApplied: Boolean(!ov.isHit && (ov.customManual || ov.noBonus))
        };
        return updated;
      };
      if (Array.isArray(state.ventes)) {
        state.ventes = state.ventes.map(v => applyToRow(v, false));
      }
      if (Array.isArray(state.mesVentes)) {
        state.mesVentes = state.mesVentes.map(v => applyToRow(v, isAdmin));
      }
    }

