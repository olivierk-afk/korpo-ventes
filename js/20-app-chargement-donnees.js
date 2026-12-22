    // =========================================================================
    // Ventes de l'équipe sans commissions ni clients (fonction korpo_ventes_equipe). Tant que la base n'a pas
    // cette fonction, lecture directe comme avant.
    async function fetchTeamSales() {
      const newestFirst = (q) => q.order('date_vente', { ascending: false }).order('id');
      try {
        return await fetchAllRows(() => newestFirst(sb.rpc('korpo_ventes_equipe')));
      } catch (err) {
        if (err?.code !== 'PGRST202') console.warn('Ventes d’équipe indisponibles :', err?.message || err);
      }
      return fetchAllRows(() => newestFirst(sb.from('ventes')
        .select('id,representant_id,entreprise_id,valeur,date_vente,mois_commission,statut_depot,note,created_at'))).catch(() => []);
    }

    async function loadAllDataInner() {
      const isAdmin = currentProfile.role === 'admin';
      clearBulkSelection();

      const [classementRows, entRows, clientRows, kpiRows] = await Promise.all([
        fetchAllRows(() => sb.from('vue_classement_ventes').select('*')),
        fetchAllRows(() => sb.from('entreprises').select('*').order('nom').order('id')),
        fetchAllRows(() => sb.from('clients').select('*').order('nom').order('id')),
        // Les représentants ne téléchargent pas la corbeille (index -3) des autres
        fetchAllRows(() => {
          let q = sb.from('kpi_hebdo').select('*').order('id');
          if (!isAdmin) q = q.neq('semaine_index', -3).neq('semaine_index', -14);
          q = q.neq('semaine_index', -13); // anciens blocs média du chat : lus à la demande
          return q;
        })
      ]);

      state.classement = classementRows;
      state.entreprises = entRows;
      state.clients = clientRows;
      kpiHebdoRows = kpiRows;

      if (isAdmin) {
        const [repRows, tauxRows, venteRows] = await Promise.all([
          fetchAllRows(() => sb.from('representants').select('*').order('nom').order('id')),
          fetchAllRows(() => sb.from('taux_commission').select('*').order('id')),
          fetchAllRows(() => sb.from('ventes').select('*').order('date_vente', { ascending: false }).order('created_at', { ascending: false }).order('id', { ascending: false }))
        ]);
        state.representants = repRows;
        syncAllKpiRepsFromState();
        state.taux = tauxRows;
        state.ventes = venteRows;

        state.mesVentes = state.ventes.map(mapAdminPersonalSaleRow);

        document.getElementById('filter-admin-scope').classList.remove('hidden');
        document.getElementById('th-rep-col').classList.remove('hidden');
        const thGrpVentes = document.getElementById('th-group-ventes');
        if (thGrpVentes) thGrpVentes.colSpan = 5;
        document.getElementById('mes-ventes-subtitle').textContent = 'Vos ventes directes et vos commissions sur l’ensemble de l’équipe';

        mergeCloudAuditAndTrash();
        await runMonthlyAutoRolloverAndCarryOver();
        mergeCloudAuditAndTrash();
        syncSalesIntoKpi();
        syncGoogleAgendaIntoKpi();
        korpoSafe('populateAdminSelects', () => populateAdminSelects());
        await refreshProofUrls(state.ventes);
        migrateLegacyProofs(state.ventes);
        korpoSafe('renderAdminVentes', () => renderAdminVentes());
        korpoSafe('renderAdminDashboard', () => renderAdminDashboard());
        korpoSafe('renderAdminTaux', () => renderAdminTaux());
        korpoSafe('renderAdminEquipe', () => renderAdminEquipe());
        korpoSafe('renderAdminNotifications', () => renderAdminNotifications());
        korpoSafe('subscribeToNewSalesRealtime', () => subscribeToNewSalesRealtime());
      } else {
        const [mesVentesRows, myTauxRows, teamVentesPublicRows, allRepsPublicRows] = await Promise.all([
          fetchAllRows(() => sb.from('vue_ventes_representant').select('*').eq('representant_id', currentProfile.id).order('date_vente', { ascending: false }).order('created_at', { ascending: false })),
          fetchAllRows(() => sb.from('taux_commission').select('*').eq('representant_id', currentProfile.id)),
          fetchTeamSales(),
          fetchAllRows(() => sb.from('representants').select('id,nom,role').order('nom')).catch(() => [])
        ]);
        const noteByIdMap = new Map((teamVentesPublicRows || []).map(r => [String(r.id), r.note]));
        mesVentesRows.forEach(r => {
          if (r.note === undefined && noteByIdMap.has(String(r.id))) {
            r.note = noteByIdMap.get(String(r.id));
          }
        });
        document.getElementById('filter-admin-scope')?.classList.add('hidden');
        document.getElementById('th-rep-col')?.classList.add('hidden');
        state.representants = (allRepsPublicRows && allRepsPublicRows.length) ? allRepsPublicRows : [currentProfile];
        state.mesVentes = (mesVentesRows || []).map(normalizeRepPersonalSaleRow);
        const myOwnSaleIds = new Set(state.mesVentes.map(v => String(v.id)));
        const myOwnClientIds = new Set(state.mesVentes.map(v => String(v.client_id || '')).filter(Boolean));
        state.clients = (state.clients || []).filter(c => myOwnClientIds.has(String(c.id)));
        kpiHebdoRows = (kpiHebdoRows || []).filter(r => {
          const sIdx = Number(r.semaine_index);
          if (sIdx === -2 || sIdx === -4 || sIdx === -5) {
            return myOwnSaleIds.has(String(r.mois_commission));
          }
          if (sIdx === -14) return false; // Ne pas exposer le numéro personnel du directeur dans les données locales d'un rep
          return true;
        });
        mergeCloudAuditAndTrash();
        // Détecter automatiquement tout ancien membre présent dans l'historique KPI (-11 / -9) mais absent des représentants actifs
        const activeRepNamesLower = new Set((state.representants || []).map(r => String(r?.nom || '').trim().toLowerCase()));
        Object.values(teamKpiSnapshotStore || {}).forEach(snapMonth => {
          Object.keys(snapMonth || {}).forEach(rn => {
            const norm = resolveKpiRepName(rn);
            if (norm && !activeRepNamesLower.has(norm.toLowerCase()) && !isRepArchived(norm)) {
              archivedRepsStore[norm] = { id: `arch_rep_${norm.toLowerCase()}`, nom: norm, archivedAt: '2026-01-01' };
            }
          });
        });
        const hasUnassignedSales = (teamVentesPublicRows || []).some(v => v.representant_id === null || v.representant_id === undefined || v.representant_id === '');
        if (hasUnassignedSales) {
          DEFAULT_KPI_REPS.forEach(rn => {
            if (!activeRepNamesLower.has(rn.toLowerCase()) && !isRepArchived(rn)) {
              archivedRepsStore[rn] = { id: `arch_rep_${rn.toLowerCase()}`, nom: rn, archivedAt: '2026-01-01' };
            }
          });
        }
        syncAllKpiRepsFromState();

        const ownSalesNormalized = state.mesVentes.map(v => ({
          ...v,
          representant_id: v.representant_id || currentProfile.id,
          rep_nom: currentProfile.nom,
          entreprise_id: v.entreprise_id || state.entreprises.find(e => e.nom === v.entreprise_nom)?.id,
          client_id: v.client_id || state.clients.find(c => c.nom === v.client_nom)?.id
        }));
        const ownIds = new Set(ownSalesNormalized.map(v => String(v.id)));
        const otherRepsPublicSales = (teamVentesPublicRows || [])
          .filter(v => String(v.representant_id) !== String(currentProfile.id) && !ownIds.has(String(v.id)) && v.statut_depot === 'depot_recu')
          .map(v => {
            const rObj = state.representants.find(r => String(r.id) === String(v.representant_id));
            const cRow = (state.classement || []).find(c => String(c.representant_id) === String(v.representant_id));
            return {
              ...v,
              rep_nom: rObj?.nom || resolveSaleArchivedRepName(v) || cRow?.representant_nom || '',
              entreprise_nom: state.entreprises.find(e => String(e.id) === String(v.entreprise_id))?.nom || resolveSaleArchivedEntName(v) || '—',
              client_nom: 'Client confidentiel'
            };
          });
        state.ventes = [...ownSalesNormalized, ...otherRepsPublicSales];
        state.taux = myTauxRows;
        if (!state.taux.length) {
          const { data: rpcTaux } = await sb.rpc('get_mes_taux_commission');
          if (rpcTaux && rpcTaux.length) state.taux = rpcTaux;
        }
        mergeCloudAuditAndTrash();
        await runMonthlyAutoRolloverAndCarryOver();
        syncSalesIntoKpi();
        syncGoogleAgendaIntoKpi();
        korpoSafe('populateDrawerSelects', () => populateDrawerSelects());
      }

      await refreshClosedMonths();
      await refreshProofUrls([...(state.mesVentes || []), ...(state.ventes || [])]);
      migrateLegacyProofs(state.mesVentes);
      korpoSafe('renderMesVentes', () => renderMesVentes());
      korpoSafe('renderClassement', () => renderClassement());
      korpoSafe('renderKpiDashboard', () => renderKpiDashboard());
      korpoSafe('renderOverviewDashboard', () => renderOverviewDashboard());
      korpoSafe('subscribeToTeamChatRealtime', () => subscribeToTeamChatRealtime());
    }

    async function loadAllData() {
      try {
        await loadAllDataInner();
      } catch (err) {
        console.error('Erreur de chargement des données :', err);
        toast(`Erreur de chargement des données : ${err?.message || err}`, 'error');
        return false;
      }
    }

    let mesVentesSort = { col: 'date_vente', dir: 'desc' };
    let adminVentesSort = { col: 'date_vente', dir: 'desc' };

    function compareSaleValues(valA, valB, dir, isNumeric = false) {
      const mult = dir === 'asc' ? 1 : -1;
      if (isNumeric) {
        return (Number(valA || 0) - Number(valB || 0)) * mult;
      }
      return String(valA || '').localeCompare(String(valB || ''), 'fr', { numeric: true, sensitivity: 'base' }) * mult;
    }

    function updateSortIndicators(prefix, cols, activeSort) {
      cols.forEach(c => {
        const el = document.getElementById(`sort-ind-${prefix}-${c}`);
        if (!el) return;
        if (activeSort.col === c) {
          el.textContent = activeSort.dir === 'asc' ? '↑' : '↓';
          el.className = 'ml-1 text-indigo-600 font-extrabold';
        } else {
          el.textContent = '⇅';
          el.className = 'ml-1 text-slate-300 group-hover:text-indigo-400';
        }
      });
    }

    window.toggleSortMesVentes = (col) => {
      if (mesVentesSort.col === col) {
        mesVentesSort.dir = mesVentesSort.dir === 'asc' ? 'desc' : 'asc';
      } else {
        mesVentesSort = { col, dir: (col === 'date_vente' || col === 'valeur' || col === 'commission_rep') ? 'desc' : 'asc' };
      }
      korpoSafe('renderMesVentes', () => renderMesVentes());
    };

    window.toggleSortAdminVentes = (col) => {
      if (adminVentesSort.col === col) {
        adminVentesSort.dir = adminVentesSort.dir === 'asc' ? 'desc' : 'asc';
      } else {
        adminVentesSort = { col, dir: (col === 'date_vente' || col === 'valeur' || col === 'commission_rep' || col === 'commission_olivier') ? 'desc' : 'asc' };
      }
      korpoSafe('renderAdminVentes', () => renderAdminVentes());
    };

    let personalMonthlyTargets = lsGetJson('korpo_personal_monthly_targets_v1', '{}');
    let personalCommTargets = lsGetJson('korpo_personal_comm_targets_v1', '{}');
    let personalBonusPctTargets = lsGetJson('korpo_personal_bonus_pct_v1', '{}');

    function getBonusPctForRep(repName, ym) {
      if (personalBonusPctTargets[`${repName}_${ym}`] !== undefined) return Number(personalBonusPctTargets[`${repName}_${ym}`]);
      if (personalBonusPctTargets[`${repName}_ALL`] !== undefined) return Number(personalBonusPctTargets[`${repName}_ALL`]);
      if (repTargetsOverrides[`${ym}_${repName}`]?.bonusPct !== undefined) return Number(repTargetsOverrides[`${ym}_${repName}`].bonusPct);
      if (repTargetsOverrides[`ALL_${repName}`]?.bonusPct !== undefined) return Number(repTargetsOverrides[`ALL_${repName}`].bonusPct);
      return 0.01;
    }

