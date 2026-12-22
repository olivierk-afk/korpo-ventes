    // =========================================================================
    const MONTH_NAMES_FR = {
      '01': 'Janvier', '02': 'Février', '03': 'Mars', '04': 'Avril',
      '05': 'Mai', '06': 'Juin', '07': 'Juillet', '08': 'Août',
      '09': 'Septembre', '10': 'Octobre', '11': 'Novembre', '12': 'Décembre'
    };

    function getWeekIndexFromDate(dateStr, numWeeks = 4) {
      if (!dateStr || dateStr.length < 10) return 0;
      const day = parseInt(dateStr.slice(8, 10), 10) || 1;
      const idx = Math.floor((day - 1) / 7);
      return Math.min(Math.max(0, idx), numWeeks - 1);
    }

    function createEmptyMonthKpiObject(ym) {
      const [y, m] = ym.split('-');
      const label = `${MONTH_NAMES_FR[m] || m} ${y}`;
      const numWeeks = 4;
      const makeEmptyRep = (objDol = 150000, objClose = 35) => ({
        'Booké': { weeks: [0, 0, 0, 0], cumul: 0, objectif: 80 },
        'RDV Réalisé': { weeks: [0, 0, 0, 0], cumul: 0, objectif: 60 },
        'Ventes OTS': { weeks: [0, 0, 0, 0], cumul: 0, objectif: 10 },
        'Ventes SUIVI': { weeks: [0, 0, 0, 0], cumul: 0, objectif: 20 },
        'Vente $': { weeks: [0, 0, 0, 0], cumul: 0, objectif: objDol },
        '% Close': { weeks: [0, 0, 0, 0], cumul: 0, objectif: objClose }
      });
      // Inclure toute l'équipe actuelle, pas seulement les noms d'origine : un nom absent ferait échouer le chargement
      const repNames = Array.from(new Set([...DEFAULT_KPI_REPS, ...ALL_KPI_REPS]));
      const makeEmptyEnt = () => ({
        reps: Object.fromEntries(repNames.map(rn => [rn, { weeks: [0, 0, 0, 0], cumul: 0, objectif: 0 }])),
        total: { weeks: [0, 0, 0, 0], cumul: 0, objectif: 0 }
      });
      return {
        ym,
        label,
        num_weeks: numWeeks,
        reps: {
          ...Object.fromEntries(repNames.map(rn => [rn, makeEmptyRep()])),
          'Olivier': makeEmptyRep(118000, 40),
          'Jean-Sébastien': makeEmptyRep(250000, 32),
          'Gabryel': makeEmptyRep(180000, 35),
          'Samuel': makeEmptyRep(200000, 33),
          'Alexandre': makeEmptyRep(150000, 35)
        },
        team: {
          'Booké': { weeks: [0, 0, 0, 0], cumul: 0, objectif: 200 },
          'RDV RÉA': { weeks: [0, 0, 0, 0], cumul: 0, objectif: 150 },
          'VENTE OTS': { weeks: [0, 0, 0, 0], cumul: 0, objectif: 27 },
          'VENTE SUIVI': { weeks: [0, 0, 0, 0], cumul: 0, objectif: 49 },
          'VENTE TOTAL': { weeks: [0, 0, 0, 0], cumul: 0, objectif: 76 },
          'VENTE $': { weeks: [0, 0, 0, 0], cumul: 0, objectif: 568000 }
        },
        entreprises: {
          'Toitex': makeEmptyEnt(),
          'MonSpray': makeEmptyEnt(),
          'VerreVDM': makeEmptyEnt(),
          'Groupe Diamant Pro': makeEmptyEnt(),
          'MaClim': makeEmptyEnt()
        }
      };
    }

    function ensureKpiMonthStructure(ym) {
      if (!isValidYearMonth(ym)) {
        ym = (typeof currentMonthStr !== 'undefined' && isValidYearMonth(currentMonthStr)) ? currentMonthStr : '2026-11';
      }
      if (!kpiStore[ym]) {
        kpiStore[ym] = createEmptyMonthKpiObject(ym);
      }
      return kpiStore[ym];
    }

    function resolveKpiRepName(raw) {
      if (!raw) return '';
      const norm = normalizeImportedRepName(raw);
      if (norm) return norm;
      const trimmed = String(raw).trim();
      const exact = ALL_KPI_REPS.find(r => r.toLowerCase() === trimmed.toLowerCase());
      return exact || trimmed;
    }

    function rebuildKpiStore() {
      const allVentes = [...(state.ventes || [])].sort((a, b) => {
        const dA = a.date_vente || `${a.mois_commission || '9999-99'}-01`;
        const dB = b.date_vente || `${b.mois_commission || '9999-99'}-01`;
        if (dA !== dB) return dA.localeCompare(dB);
        return String(a.created_at || a.id || '').localeCompare(String(b.created_at || b.id || ''));
      });

      // 1. Collecter tous les mois pertinents (fichier condensé + fichier de ventes + RDV saisis + mois courant)
      const validMonths = new Set();
      if (typeof currentMonthStr !== 'undefined' && isValidYearMonth(currentMonthStr)) {
        validMonths.add(currentMonthStr);
      }
      Object.keys(condensedBaselineStore || {}).forEach(ym => {
        if (isValidYearMonth(ym)) validMonths.add(ym);
      });
      allVentes.forEach(v => {
        const ym = getSaleStatsMonth(v);
        if (isValidYearMonth(ym)) validMonths.add(ym);
      });
      (state.classement || []).forEach(row => {
        if (isValidYearMonth(row.mois_commission)) validMonths.add(row.mois_commission);
      });
      Object.keys(monthlyRdvOverrides || {}).forEach(k => {
        const ym = k.split('_')[0];
        if (isValidYearMonth(ym)) validMonths.add(ym);
      });
      Object.entries(dailyRdvLogsStore || {}).forEach(([k, entry]) => {
        const dStr = entry?.date || k.split('__')[0] || '';
        const ym = dStr.slice(0, 7);
        if (isValidYearMonth(ym)) validMonths.add(ym);
      });
      (kpiHebdoRows || []).forEach(r => {
        if (Number(r.semaine_index) >= 0 && isValidYearMonth(r.mois_commission)) {
          validMonths.add(r.mois_commission);
        }
      });

      // 2. Reconstruire `kpiStore` à neuf sans aucun résidu de cache
      const freshStore = {};
      validMonths.forEach(ym => {
        freshStore[ym] = createEmptyMonthKpiObject(ym);
      });

      // 3. Appliquer la base du fichier condensé (si importé)
      Object.entries(condensedBaselineStore || {}).forEach(([ym, monthData]) => {
        if (!freshStore[ym] || !monthData || typeof monthData !== 'object') return;
        const mObj = freshStore[ym];
        ALL_KPI_REPS.forEach(rn => {
          const entry = monthData[rn];
          if (!entry || typeof entry !== 'object') return;
          mObj.reps[rn]['Booké'].weeks[0] = Number(entry.booke || 0);
          mObj.reps[rn]['RDV Réalisé'].weeks[0] = Number(entry.rdv || 0);
          mObj.reps[rn]['Ventes OTS'].weeks[0] = Number(entry.ots || 0);
          mObj.reps[rn]['Ventes SUIVI'].weeks[0] = Number(entry.suivi || 0);
          mObj.reps[rn]['Vente $'].weeks[0] = Math.round(Number(entry.dollars || 0) * 100) / 100;
        });

        // Entreprises partenaires éventuellement présentes dans le fichier condensé
        if (monthData._entreprises && typeof monthData._entreprises === 'object') {
          Object.entries(monthData._entreprises).forEach(([entName, repMap]) => {
            if (!mObj.entreprises[entName]) {
              mObj.entreprises[entName] = {
                reps: Object.fromEntries(ALL_KPI_REPS.map(rn => [rn, { weeks: [0, 0, 0, 0], cumul: 0, objectif: 0 }])),
                total: { weeks: [0, 0, 0, 0], cumul: 0, objectif: 0 }
              };
            }
            ALL_KPI_REPS.forEach(rn => {
              const val = Number(repMap?.[rn] || 0);
              if (val > 0) {
                mObj.entreprises[entName].reps[rn].weeks[0] = val;
              }
            });
          });
        }
      });

      // 4. Appliquer les RDV saisis manuellement (monthlyRdvOverrides ou kpi_hebdo semaine_index >= 0) + les saisies journalières des représentants
      Object.entries(monthlyRdvOverrides || {}).forEach(([key, rdvOv]) => {
        const [ym, rn] = key.split('_');
        if (!freshStore[ym] || !freshStore[ym].reps[rn] || !rdvOv) return;
        freshStore[ym].reps[rn]['Booké'].weeks[0] = Math.max(0, (freshStore[ym].reps[rn]['Booké'].weeks[0] || 0) + Number(rdvOv.booke || 0));
        freshStore[ym].reps[rn]['RDV Réalisé'].weeks[0] = Math.max(0, (freshStore[ym].reps[rn]['RDV Réalisé'].weeks[0] || 0) + Number(rdvOv.rdv || 0));
      });

      Object.entries(dailyRdvLogsStore || {}).forEach(([key, dEntry]) => {
        if (!dEntry || typeof dEntry !== 'object') return;
        const parts = key.split('__');
        const dStr = dEntry.date || parts[0] || '';
        const rn = resolveKpiRepName(dEntry.rep || parts[1] || '');
        const ym = dStr.slice(0, 7);
        if (!isValidYearMonth(ym) || !freshStore[ym] || !freshStore[ym].reps[rn]) return;
        const wIdx = getWeekIndexFromDate(dStr, freshStore[ym].num_weeks || 4);
        freshStore[ym].reps[rn]['Booké'].weeks[wIdx] = Math.max(0, (freshStore[ym].reps[rn]['Booké'].weeks[wIdx] || 0) + Number(dEntry.booke || 0));
        freshStore[ym].reps[rn]['RDV Réalisé'].weeks[wIdx] = Math.max(0, (freshStore[ym].reps[rn]['RDV Réalisé'].weeks[wIdx] || 0) + Number(dEntry.rdv || 0));
      });

      (kpiHebdoRows || []).forEach(row => {
        const wIdx = Number(row.semaine_index);
        if (wIdx < 0 || wIdx >= 4) return;
        const ym = row.mois_commission;
        const rn = resolveKpiRepName(row.representant_nom);
        if (!freshStore[ym] || !freshStore[ym].reps[rn]) return;
        // Ignorer si déjà géré par monthlyRdvOverrides pour ce mois/rep
        if (monthlyRdvOverrides[`${ym}_${rn}`]) return;
        freshStore[ym].reps[rn]['Booké'].weeks[wIdx] += Number(row.booke || 0);
        freshStore[ym].reps[rn]['RDV Réalisé'].weeks[wIdx] += Number(row.rdv_realise || 0);
      });

      // 5. Additionner chaque vente active du fichier de ventes (`state.ventes`)
      allVentes.forEach(v => {
        const ym = getSaleStatsMonth(v);
        if (!freshStore[ym]) return;
        const mObj = freshStore[ym];
        const nw = mObj.num_weeks || 4;

        const repObj = state.representants.find(r => String(r.id) === String(v.representant_id));
        const entObj = state.entreprises.find(e => String(e.id) === String(v.entreprise_id));
        const repName = resolveKpiRepName(repObj?.nom || resolveSaleArchivedRepName(v) || v.rep_nom || '');
        const entName = (entObj?.nom || resolveSaleArchivedEntName(v) || v.entreprise_nom || '').trim();
        if (!repName) return;

        const val = Number(v.valeur || 0);
        const wIdx = getWeekIndexFromDate(v.date_vente, nw);
        const noteUp = (v.note || '').toUpperCase();
        const isSuivi = noteUp.includes('[SUIVI]');

        if (mObj.reps[repName]) {
          mObj.reps[repName]['Vente $'].weeks[wIdx] = Math.round(((mObj.reps[repName]['Vente $'].weeks[wIdx] || 0) + val) * 100) / 100;
          if (isSuivi) {
            mObj.reps[repName]['Ventes SUIVI'].weeks[wIdx] += 1;
          } else {
            mObj.reps[repName]['Ventes OTS'].weeks[wIdx] += 1;
          }
        }

        if (entName) {
          if (!mObj.entreprises[entName]) {
            mObj.entreprises[entName] = {
              reps: Object.fromEntries(ALL_KPI_REPS.map(rn => [rn, { weeks: Array(nw).fill(0), cumul: 0, objectif: 0 }])),
              total: { weeks: Array(nw).fill(0), cumul: 0, objectif: 0 }
            };
          }
          if (!mObj.entreprises[entName].reps[repName]) {
            mObj.entreprises[entName].reps[repName] = { weeks: Array(nw).fill(0), cumul: 0, objectif: 0 };
          }
          mObj.entreprises[entName].reps[repName].weeks[wIdx] = Math.round(((mObj.entreprises[entName].reps[repName].weeks[wIdx] || 0) + val) * 100) / 100;
        }
      });

      // 5b. Pour un représentant connecté : synchroniser avec précision les statistiques des collègues
      const isAdminUser = currentProfile?.role === 'admin';
      const myRepName = resolveKpiRepName(currentProfile?.nom || '');
      const classementByYmAndRep = new Map();
      (state.classement || []).forEach(row => {
        const ym = row.mois_commission;
        const repName = resolveKpiRepName(row.representant_nom || '');
        if (!isValidYearMonth(ym) || !repName) return;
        const k = `${ym}__${repName}`;
        classementByYmAndRep.set(k, (classementByYmAndRep.get(k) || 0) + Number(row.total_ventes || 0));
      });

      if (!isAdminUser) {
        // Ajouter les mois présents dans teamKpiSnapshotStore s'ils ne sont pas encore dans freshStore
        Object.keys(teamKpiSnapshotStore || {}).forEach(ym => {
          if (isValidYearMonth(ym) && !freshStore[ym]) {
            freshStore[ym] = createEmptyMonthKpiObject(ym);
          }
        });

        Object.entries(freshStore).forEach(([ym, mObj]) => {
          ALL_KPI_REPS.forEach(rn => {
            if (rn === myRepName) return;
            const k = `${ym}__${rn}`;
            const snap = teamKpiSnapshotStore[ym]?.[rn];
            const liveClDol = Math.round((classementByYmAndRep.get(k) || 0) * 100) / 100;
            const directDol = Math.round((mObj.reps[rn]['Vente $'].weeks.reduce((a, b) => a + b, 0)) * 100) / 100;
            const directOts = mObj.reps[rn]['Ventes OTS'].weeks.reduce((a, b) => a + b, 0);
            const directSuivi = mObj.reps[rn]['Ventes SUIVI'].weeks.reduce((a, b) => a + b, 0);

            if (snap && typeof snap === 'object') {
              const snapDol = Math.round(Number(snap.dol || 0) * 100) / 100;
              const snapClDol = Math.round(Number(snap.clDol || 0) * 100) / 100;
              const liveDeltaDol = liveClDol > snapClDol + 0.01 ? Math.round((liveClDol - snapClDol) * 100) / 100 : 0;
              const bestDol = Math.max(directDol, Math.round((snapDol + liveDeltaDol) * 100) / 100);
              const bestOts = Math.max(directOts, Number(snap.ots || 0) + (liveDeltaDol > 0 && directOts <= Number(snap.ots || 0) ? 1 : 0));
              const bestSuivi = Math.max(directSuivi, Number(snap.suivi || 0));

              mObj.reps[rn]['Booké'].weeks = [Math.max(mObj.reps[rn]['Booké'].weeks[0] || 0, Number(snap.booke || 0)), 0, 0, 0];
              mObj.reps[rn]['RDV Réalisé'].weeks = [Math.max(mObj.reps[rn]['RDV Réalisé'].weeks[0] || 0, Number(snap.rdv || 0)), 0, 0, 0];
              mObj.reps[rn]['Ventes OTS'].weeks = [bestOts, 0, 0, 0];
              mObj.reps[rn]['Ventes SUIVI'].weeks = [bestSuivi, 0, 0, 0];
              mObj.reps[rn]['Vente $'].weeks = [bestDol, 0, 0, 0];

              if (Number(snap.objDol) > 0) mObj.reps[rn]['Vente $'].objectif = Number(snap.objDol);
              if (Number(snap.objClose) > 0) mObj.reps[rn]['% Close'].objectif = Number(snap.objClose);
              if (Number(snap.objBooke) > 0) mObj.reps[rn]['Booké'].objectif = Number(snap.objBooke);
              if (Number(snap.objRdv) > 0) mObj.reps[rn]['RDV Réalisé'].objectif = Number(snap.objRdv);
            } else if (liveClDol > directDol) {
              mObj.reps[rn]['Vente $'].weeks = [liveClDol, 0, 0, 0];
              mObj.reps[rn]['Ventes OTS'].weeks = [Math.max(directOts, 1), 0, 0, 0];
            }
          });
        });
      }

      // 6. Calculer tous les cumuls, % Close, totaux entreprises et totaux équipe
      Object.values(freshStore).forEach(mObj => {
        const nw = mObj.num_weeks || 4;
        ALL_KPI_REPS.forEach(rn => {
          const rData = mObj.reps[rn];
          ['Booké', 'RDV Réalisé', 'Ventes OTS', 'Ventes SUIVI', 'Vente $'].forEach(k => {
            rData[k].cumul = Math.round(rData[k].weeks.reduce((a, b) => a + b, 0) * 100) / 100;
          });
          for (let wi = 0; wi < nw; wi++) {
            const rdvW = rData['RDV Réalisé'].weeks[wi] || 0;
            const vW = (rData['Ventes OTS'].weeks[wi] || 0) + (rData['Ventes SUIVI'].weeks[wi] || 0);
            rData['% Close'].weeks[wi] = rdvW > 0 ? Math.round((vW / rdvW) * 10000) / 100 : 0;
          }
          const totRdv = rData['RDV Réalisé'].cumul;
          const totV = rData['Ventes OTS'].cumul + rData['Ventes SUIVI'].cumul;
          rData['% Close'].cumul = totRdv > 0 ? Math.round((totV / totRdv) * 10000) / 100 : 0;
        });

        Object.entries(mObj.entreprises).forEach(([eKey, eObj]) => {
          if (isEntrepriseArchived(eKey)) {
            const eFactor = getEntrepriseArchiveMonthFactor(eKey, mObj.ym || '');
            const archEnt = findArchivedEntrepriseEntry(eKey);
            const baseEntObj = Number(archEnt?.monthlyObjective || eObj.total?.objectif || 0);
            if (eObj.total) eObj.total.objectif = Math.round(baseEntObj * eFactor * 100) / 100;
            Object.values(eObj.reps || {}).forEach(rpObj => {
              if (rpObj) rpObj.objectif = Math.round(Number(rpObj.objectif || 0) * eFactor * 100) / 100;
            });
          }
          const sumW = Array(nw).fill(0);
          Object.values(eObj.reps).forEach(rpObj => {
            rpObj.cumul = Math.round(rpObj.weeks.reduce((a, b) => a + b, 0) * 100) / 100;
            for (let wi = 0; wi < nw; wi++) {
              sumW[wi] = Math.round((sumW[wi] + (rpObj.weeks[wi] || 0)) * 100) / 100;
            }
          });
          eObj.total.weeks = sumW;
          eObj.total.cumul = Math.round(sumW.reduce((a, b) => a + b, 0) * 100) / 100;
        });

        for (let wi = 0; wi < nw; wi++) {
          mObj.team['Booké'].weeks[wi] = ALL_KPI_REPS.reduce((s, rn) => s + (mObj.reps[rn]['Booké'].weeks[wi] || 0), 0);
          mObj.team['RDV RÉA'].weeks[wi] = ALL_KPI_REPS.reduce((s, rn) => s + (mObj.reps[rn]['RDV Réalisé'].weeks[wi] || 0), 0);
          mObj.team['VENTE OTS'].weeks[wi] = ALL_KPI_REPS.reduce((s, rn) => s + (mObj.reps[rn]['Ventes OTS'].weeks[wi] || 0), 0);
          mObj.team['VENTE SUIVI'].weeks[wi] = ALL_KPI_REPS.reduce((s, rn) => s + (mObj.reps[rn]['Ventes SUIVI'].weeks[wi] || 0), 0);
          mObj.team['VENTE TOTAL'].weeks[wi] = mObj.team['VENTE OTS'].weeks[wi] + mObj.team['VENTE SUIVI'].weeks[wi];
          mObj.team['VENTE $'].weeks[wi] = Math.round(ALL_KPI_REPS.reduce((s, rn) => s + (mObj.reps[rn]['Vente $'].weeks[wi] || 0), 0) * 100) / 100;
        }
        ['Booké', 'RDV RÉA', 'VENTE OTS', 'VENTE SUIVI', 'VENTE TOTAL', 'VENTE $'].forEach(k => {
          mObj.team[k].cumul = Math.round(mObj.team[k].weeks.reduce((a, b) => a + b, 0) * 100) / 100;
        });
      });

      kpiStore = freshStore;
      applyRepTargetsOverridesToStore();
      applyCompanyTargetsMetaToStore();
      updateKpiSourceBadge();
      populateKpiMonthSelect(true);

      if (currentProfile?.role === 'admin' && sb) {
        scheduleAdminKpiSnapshotSync();
      }
    }

    function scheduleAdminKpiSnapshotSync() {
      clearTimeout(kpiSnapshotSyncTimer);
      kpiSnapshotSyncTimer = setTimeout(async () => {
        if (!sb || currentProfile?.role !== 'admin') return;
        const classementByYmAndRep = new Map();
        (state.classement || []).forEach(row => {
          const ym = row.mois_commission;
          const rn = resolveKpiRepName(row.representant_nom || '');
          if (isValidYearMonth(ym) && rn) {
            const k = `${ym}__${rn}`;
            classementByYmAndRep.set(k, (classementByYmAndRep.get(k) || 0) + Number(row.total_ventes || 0));
          }
        });

        for (const [ym, mObj] of Object.entries(kpiStore)) {
          if (!isValidYearMonth(ym) || !mObj?.reps) continue;
          const snapPayload = {};
          ALL_KPI_REPS.forEach(rn => {
            const r = mObj.reps[rn];
            if (!r) return;
            snapPayload[rn] = {
              booke: Number(r['Booké']?.cumul || 0),
              rdv: Number(r['RDV Réalisé']?.cumul || 0),
              ots: Number(r['Ventes OTS']?.cumul || 0),
              suivi: Number(r['Ventes SUIVI']?.cumul || 0),
              dol: Math.round(Number(r['Vente $']?.cumul || 0) * 100) / 100,
              objDol: Number(r['Vente $']?.objectif || 0),
              objClose: Number(r['% Close']?.objectif || 35),
              objBooke: Number(r['Booké']?.objectif || 80),
              objRdv: Number(r['RDV Réalisé']?.objectif || 60),
              clDol: Math.round((classementByYmAndRep.get(`${ym}__${rn}`) || 0) * 100) / 100
            };
          });
          const serialized = JSON.stringify(snapPayload);
          const existsInDb = (kpiHebdoRows || []).some(r => Number(r.semaine_index) === -11 && String(r.mois_commission) === ym && r.representant_nom === serialized);
          if (existsInDb && lastSyncedKpiSnapshotHashes[ym] === serialized) continue;
          lastSyncedKpiSnapshotHashes[ym] = serialized;
          teamKpiSnapshotStore[ym] = snapPayload;
          await safeUpsertKpiHebdoRow({
            mois_commission: ym,
            semaine_index: -11,
            representant_nom: serialized,
            booke: 0,
            rdv_realise: 0,
            updated_at: new Date().toISOString()
          });
        }
        lsSet('korpo_kpi_team_snapshot_v1', JSON.stringify(teamKpiSnapshotStore));
      }, 600);
    }

    function updateKpiSourceBadge() {
      const badge = document.getElementById('kpi-source-badge');
      if (!badge) return;
      if (hasActiveCondensedBaseline()) {
        const countMonths = Object.keys(condensedBaselineStore).filter(isValidYearMonth).length;
        badge.textContent = `📄 Base condensée (${countMonths} mois) + 💵 Fichier de ventes`;
        badge.className = 'px-2.5 py-0.5 text-[11px] font-bold rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200';
      } else {
        badge.textContent = '💵 100 % basé sur le fichier de ventes';
        badge.className = 'px-2.5 py-0.5 text-[11px] font-bold rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200';
      }
    }

    function syncSalesIntoKpi() {
      rebuildKpiStore();
    }

    function progressColor(pct) {
      if (pct >= 100) return 'bg-emerald-500';
      if (pct >= 65) return 'bg-amber-400';
      return 'bg-rose-500';
    }

    window.setKpiSpecificMonthVal = (ymVal) => {
      if (!isValidYearMonth(ymVal)) return;
      ensureKpiMonthStructure(ymVal);
      populateKpiMonthSelect(true);
      const selMonth = document.getElementById('kpi-select-month');
      if (selMonth) selMonth.value = ymVal;
      const modeEl = document.getElementById('kpi-period-mode');
      if (modeEl) modeEl.value = 'specific_month';
      syncKpiEditorInputs();
      korpoSafe('renderKpiDashboard', () => renderKpiDashboard());
    };

    window.setKpiPeriodQuick = (mode) => {
      const modeEl = document.getElementById('kpi-period-mode');
      const selMonth = document.getElementById('kpi-select-month');
      const customBox = document.getElementById('kpi-custom-range-box');
      const specMonthBox = document.getElementById('kpi-specific-month-box');
      if (modeEl) modeEl.value = mode;
      if (specMonthBox) {
        const isSpecMonth = mode === 'specific_month';
        specMonthBox.classList.toggle('hidden', !isSpecMonth);
        if (isSpecMonth) {
          const mIn = document.getElementById('kpi-custom-month');
          const targetYm = (mIn && isValidYearMonth(mIn.value)) ? mIn.value : currentMonthStr;
          if (mIn && !mIn.value) mIn.value = targetYm;
          ensureKpiMonthStructure(targetYm);
          populateKpiMonthSelect(true);
          if (selMonth) selMonth.value = targetYm;
        }
      }
      if (customBox) {
        const isCustom = mode === 'custom_range';
        customBox.classList.toggle('hidden', !isCustom);
        if (isCustom) {
          const sIn = document.getElementById('kpi-custom-start');
          const eIn = document.getElementById('kpi-custom-end');
          if (sIn && !sIn.value) sIn.value = `${currentMonthStr}-01`;
          if (eIn && !eIn.value) eIn.value = currentDateStr;
        }
      }
      if (selMonth) {
        if (mode === 'this_month' && Array.from(selMonth.options).some(o => o.value === currentMonthStr)) {
          selMonth.value = currentMonthStr;
        } else if (mode === 'this_quarter') {
          const qVal = `QUARTER_${getQuarterForMonth(currentMonthStr)}`;
          if (Array.from(selMonth.options).some(o => o.value === qVal)) selMonth.value = qVal;
        } else if (mode === 'this_year') {
          const yVal = `YEAR_${today.getFullYear()}`;
          if (Array.from(selMonth.options).some(o => o.value === yVal)) selMonth.value = yVal;
        } else if (mode === 'all') {
          if (Array.from(selMonth.options).some(o => o.value === currentMonthStr)) selMonth.value = currentMonthStr;
        }
      }
      korpoSafe('renderKpiDashboard', () => renderKpiDashboard());
    };

    function computeCustomRangeMonthFactor(startYmd, endYmd) {
      if (!startYmd || !endYmd) return 1;
      const s = startYmd <= endYmd ? startYmd : endYmd;
      const e = startYmd <= endYmd ? endYmd : startYmd;
      const startDt = new Date(s + 'T00:00:00');
      const endDt = new Date(e + 'T00:00:00');
      if (isNaN(startDt.getTime()) || isNaN(endDt.getTime())) return 1;

      const bizDaysByMonth = new Map();
      const cur = new Date(startDt);
      while (cur <= endDt) {
        const dow = cur.getDay();
        const ym = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}`;
        if (!bizDaysByMonth.has(ym)) bizDaysByMonth.set(ym, 0);
        if (dow !== 0 && dow !== 6) {
          bizDaysByMonth.set(ym, bizDaysByMonth.get(ym) + 1);
        }
        cur.setDate(cur.getDate() + 1);
      }

      if (!bizDaysByMonth.size) return 1;
      let totalFactor = 0;
      bizDaysByMonth.forEach((selectedBizDays, ym) => {
        const totalMonthBizDays = Math.max(1, countBusinessDaysInMonth(ym));
        totalFactor += (selectedBizDays / totalMonthBizDays);
      });
      return totalFactor > 0 ? totalFactor : (1 / Math.max(1, countBusinessDaysInMonth(s.slice(0, 7))));
    }

    function buildSubMonthKpiObject(label, fakePeriodState) {
      const nw = 4;
      const refYm = fakePeriodState?.mode === 'custom_range' && fakePeriodState.startVal
        ? fakePeriodState.startVal.slice(0, 7)
        : currentMonthStr;
      const factor = fakePeriodState?.mode === 'custom_range'
        ? computeCustomRangeMonthFactor(fakePeriodState.startVal, fakePeriodState.endVal)
        : (fakePeriodState?.mode === 'this_week'
          ? (5 / Math.max(1, countBusinessDaysInMonth(currentMonthStr)))
          : 1);

      const scaleObj = (val, isMoney = false) => {
        const raw = Number(val || 0) * factor;
        return isMoney ? Math.round(raw) : Math.max(0, Math.round(raw * 10) / 10);
      };

      const refStoreMonth = kpiStore[refYm] || kpiStore[currentMonthStr];
      const makeRep = (rn) => {
        const refRep = refStoreMonth?.reps?.[rn];
        const salesTarget = getSalesTargetForRep(rn, refYm);
        return {
          'Booké': { weeks: [0, 0, 0, 0], cumul: 0, objectif: scaleObj(refRep?.['Booké']?.objectif || 80, false) },
          'RDV Réalisé': { weeks: [0, 0, 0, 0], cumul: 0, objectif: scaleObj(refRep?.['RDV Réalisé']?.objectif || 60, false) },
          'Ventes OTS': { weeks: [0, 0, 0, 0], cumul: 0, objectif: scaleObj(refRep?.['Ventes OTS']?.objectif || 10, false) },
          'Ventes SUIVI': { weeks: [0, 0, 0, 0], cumul: 0, objectif: scaleObj(refRep?.['Ventes SUIVI']?.objectif || 20, false) },
          'Vente $': { weeks: [0, 0, 0, 0], cumul: 0, objectif: scaleObj(salesTarget, true) },
          '% Close': { weeks: [0, 0, 0, 0], cumul: 0, objectif: refRep?.['% Close']?.objectif || 35 }
        };
      };
      const obj = {
        ym: refYm,
        label,
        num_weeks: nw,
        monthLabels: [label],
        reps: Object.fromEntries(ALL_KPI_REPS.map(rn => [rn, makeRep(rn)])),
        team: {
          'Booké': { weeks: [0, 0, 0, 0], cumul: 0, objectif: 0 },
          'RDV RÉA': { weeks: [0, 0, 0, 0], cumul: 0, objectif: 0 },
          'VENTE OTS': { weeks: [0, 0, 0, 0], cumul: 0, objectif: 0 },
          'VENTE SUIVI': { weeks: [0, 0, 0, 0], cumul: 0, objectif: 0 },
          'VENTE TOTAL': { weeks: [0, 0, 0, 0], cumul: 0, objectif: 0 },
          'VENTE $': { weeks: [0, 0, 0, 0], cumul: 0, objectif: 0 }
        },
        entreprises: {}
      };
      const entNames = new Set(['Toitex', 'MonSpray', 'VerreVDM', 'Groupe Diamant Pro', 'MaClim', ...(state.entreprises || []).map(e => e.nom)]);
      entNames.forEach(en => {
        const refEnt = refStoreMonth?.entreprises?.[en];
        obj.entreprises[en] = {
          reps: Object.fromEntries(ALL_KPI_REPS.map(rn => [rn, {
            weeks: [0, 0, 0, 0],
            cumul: 0,
            objectif: scaleObj(refEnt?.reps?.[rn]?.objectif || 0, true)
          }])),
          total: {
            weeks: [0, 0, 0, 0],
            cumul: 0,
            objectif: scaleObj(refEnt?.total?.objectif || 0, true)
          }
        };
      });

      (state.ventes || []).forEach(v => {
        if (!matchesSalePeriod(v, fakePeriodState, true)) return;
        const repObj = state.representants.find(r => String(r.id) === String(v.representant_id));
        const entObj = state.entreprises.find(e => String(e.id) === String(v.entreprise_id));
        const rn = resolveKpiRepName(repObj?.nom || v.rep_nom || '');
        const en = (entObj?.nom || v.entreprise_nom || '').trim();
        const val = Number(v.valeur || 0);
        const isSui = (v.note || '').toUpperCase().includes('[SUIVI]');
        if (rn && obj.reps[rn]) {
          obj.reps[rn]['Vente $'].cumul = Math.round((obj.reps[rn]['Vente $'].cumul + val) * 100) / 100;
          obj.reps[rn]['Vente $'].weeks[0] = obj.reps[rn]['Vente $'].cumul;
          if (isSui) {
            obj.reps[rn]['Ventes SUIVI'].cumul += 1;
            obj.reps[rn]['Ventes SUIVI'].weeks[0] += 1;
          } else {
            obj.reps[rn]['Ventes OTS'].cumul += 1;
            obj.reps[rn]['Ventes OTS'].weeks[0] += 1;
          }
        }
        if (en) {
          if (!obj.entreprises[en]) {
            obj.entreprises[en] = {
              reps: Object.fromEntries(ALL_KPI_REPS.map(r => [r, { weeks: [0, 0, 0, 0], cumul: 0, objectif: 0 }])),
              total: { weeks: [0, 0, 0, 0], cumul: 0, objectif: 0 }
            };
          }
          if (rn && obj.entreprises[en].reps[rn]) {
            obj.entreprises[en].reps[rn].cumul = Math.round((obj.entreprises[en].reps[rn].cumul + val) * 100) / 100;
            obj.entreprises[en].reps[rn].weeks[0] = obj.entreprises[en].reps[rn].cumul;
          }
          obj.entreprises[en].total.cumul = Math.round((obj.entreprises[en].total.cumul + val) * 100) / 100;
          obj.entreprises[en].total.weeks[0] = obj.entreprises[en].total.cumul;
        }
      });

      // Calculer les RDV Bookés et RDV Réalisés (et le % Close) sur la période sous-mensuelle / sur mesure
      const rangeStart = fakePeriodState?.mode === 'custom_range'
        ? (fakePeriodState.startVal <= fakePeriodState.endVal ? fakePeriodState.startVal : fakePeriodState.endVal)
        : (fakePeriodState?.weekBounds?.start || `${currentMonthStr}-01`);
      const rangeEnd = fakePeriodState?.mode === 'custom_range'
        ? (fakePeriodState.startVal <= fakePeriodState.endVal ? fakePeriodState.endVal : fakePeriodState.startVal)
        : (fakePeriodState?.weekBounds?.end || currentDateStr);

      const bizDaysPerMonth = new Map();
      if (rangeStart && rangeEnd) {
        const curDt = new Date(rangeStart + 'T00:00:00');
        const endDt = new Date(rangeEnd + 'T00:00:00');
        if (!isNaN(curDt.getTime()) && !isNaN(endDt.getTime())) {
          while (curDt <= endDt) {
            const ym = `${curDt.getFullYear()}-${String(curDt.getMonth() + 1).padStart(2, '0')}`;
            if (!bizDaysPerMonth.has(ym)) bizDaysPerMonth.set(ym, 0);
            const dow = curDt.getDay();
            if (dow !== 0 && dow !== 6) bizDaysPerMonth.set(ym, bizDaysPerMonth.get(ym) + 1);
            curDt.setDate(curDt.getDate() + 1);
          }
        }
      }
      if (!bizDaysPerMonth.size) {
        bizDaysPerMonth.set(refYm, Math.max(1, Math.round(countBusinessDaysInMonth(refYm) * factor)));
      }

      ALL_KPI_REPS.forEach(rn => {
        let sumBooke = 0;
        let sumRdv = 0;
        let sumBaseOts = 0;
        let sumBaseSuivi = 0;
        let sumBaseDol = 0;

        // 1) Additionner les RDV journaliers exacts compris entre rangeStart et rangeEnd
        const dailyMonthTotals = new Map();
        Object.entries(dailyRdvLogsStore || {}).forEach(([k, dEntry]) => {
          if (!dEntry || typeof dEntry !== 'object') return;
          const parts = k.split('__');
          const dStr = String(dEntry.date || parts[0] || '').trim().slice(0, 10);
          const entryRep = resolveKpiRepName(dEntry.rep || parts[1] || '');
          if (entryRep !== rn || dStr.length < 10) return;
          const dYm = dStr.slice(0, 7);
          const prevM = dailyMonthTotals.get(dYm) || { booke: 0, rdv: 0 };
          prevM.booke += Number(dEntry.booke || 0);
          prevM.rdv += Number(dEntry.rdv || 0);
          dailyMonthTotals.set(dYm, prevM);

          if ((!rangeStart || dStr >= rangeStart) && (!rangeEnd || dStr <= rangeEnd)) {
            sumBooke += Number(dEntry.booke || 0);
            sumRdv += Number(dEntry.rdv || 0);
          }
        });

        // 2) Additionner les RDV saisis au mois (base condensée ou saisie mensuelle sans date précise) au prorata des jours ouvrables
        bizDaysPerMonth.forEach((selBiz, ym) => {
          const totBiz = Math.max(1, countBusinessDaysInMonth(ym));
          const ratio = selBiz / totBiz;
          const cEntry = condensedBaselineStore?.[ym]?.[rn];
          const rdvOv = monthlyRdvOverrides?.[`${ym}_${rn}`];
          const hebdoRowsForRep = (kpiHebdoRows || []).filter(row =>
            Number(row.semaine_index) >= 0 && Number(row.semaine_index) < 4 &&
            row.mois_commission === ym &&
            resolveKpiRepName(row.representant_nom) === rn
          );

          let monthlyOnlyBooke = Number(cEntry?.booke || 0);
          let monthlyOnlyRdv = Number(cEntry?.rdv || 0);

          if (rdvOv && typeof rdvOv === 'object') {
            monthlyOnlyBooke += Number(rdvOv.booke || 0);
            monthlyOnlyRdv += Number(rdvOv.rdv || 0);
          } else if (hebdoRowsForRep.length > 0) {
            // Filtrer par semaine (semaine_index 0..3) si des lignes hebdomadaires existent
            hebdoRowsForRep.forEach(row => {
              const wIdx = Number(row.semaine_index);
              const wStartDay = wIdx * 7 + 1;
              const wEndDay = wIdx === 3 ? 31 : (wIdx + 1) * 7;
              const wStartStr = `${ym}-${String(wStartDay).padStart(2, '0')}`;
              const wEndStr = `${ym}-${String(Math.min(31, wEndDay)).padStart(2, '0')}`;
              const overlapStart = rangeStart && rangeStart > wStartStr ? rangeStart : wStartStr;
              const overlapEnd = rangeEnd && rangeEnd < wEndStr ? rangeEnd : wEndStr;
              if (overlapStart <= overlapEnd) {
                const d1 = new Date(wStartStr + 'T00:00:00');
                const d2 = new Date(wEndStr + 'T00:00:00');
                const o1 = new Date(overlapStart + 'T00:00:00');
                const o2 = new Date(overlapEnd + 'T00:00:00');
                const wDays = Math.max(1, Math.round((d2 - d1) / 86400000) + 1);
                const oDays = Math.max(0, Math.round((o2 - o1) / 86400000) + 1);
                const wRatio = Math.min(1, oDays / wDays);
                sumBooke += Number(row.booke || 0) * wRatio;
                sumRdv += Number(row.rdv_realise || 0) * wRatio;
              }
            });
          }

          sumBooke += Math.max(0, monthlyOnlyBooke) * ratio;
          sumRdv += Math.max(0, monthlyOnlyRdv) * ratio;

          if (cEntry) {
            sumBaseOts += Number(cEntry.ots || 0) * ratio;
            sumBaseSuivi += Number(cEntry.suivi || 0) * ratio;
            sumBaseDol += Number(cEntry.dollars || 0) * ratio;
          }
        });

        const rObj = obj.reps[rn];
        rObj['Booké'].cumul = Math.round(sumBooke);
        rObj['Booké'].weeks[0] = rObj['Booké'].cumul;
        rObj['RDV Réalisé'].cumul = Math.round(sumRdv);
        rObj['RDV Réalisé'].weeks[0] = rObj['RDV Réalisé'].cumul;

        if (sumBaseOts > 0 || sumBaseSuivi > 0 || sumBaseDol > 0) {
          rObj['Ventes OTS'].cumul += Math.round(sumBaseOts);
          rObj['Ventes OTS'].weeks[0] = rObj['Ventes OTS'].cumul;
          rObj['Ventes SUIVI'].cumul += Math.round(sumBaseSuivi);
          rObj['Ventes SUIVI'].weeks[0] = rObj['Ventes SUIVI'].cumul;
          rObj['Vente $'].cumul = Math.round((rObj['Vente $'].cumul + sumBaseDol) * 100) / 100;
          rObj['Vente $'].weeks[0] = rObj['Vente $'].cumul;
        }

        const totV = rObj['Ventes OTS'].cumul + rObj['Ventes SUIVI'].cumul;
        const totRdv = rObj['RDV Réalisé'].cumul;
        rObj['% Close'].cumul = totRdv > 0 ? Math.round((totV / totRdv) * 10000) / 100 : 0;
        rObj['% Close'].weeks[0] = rObj['% Close'].cumul;
      });

      recalcTeamObjectivesForMonth(obj);
      obj.team['Booké'].cumul = ALL_KPI_REPS.reduce((s, rn) => s + obj.reps[rn]['Booké'].cumul, 0);
      obj.team['Booké'].weeks[0] = obj.team['Booké'].cumul;
      obj.team['RDV RÉA'].cumul = ALL_KPI_REPS.reduce((s, rn) => s + obj.reps[rn]['RDV Réalisé'].cumul, 0);
      obj.team['RDV RÉA'].weeks[0] = obj.team['RDV RÉA'].cumul;
      obj.team['VENTE OTS'].cumul = ALL_KPI_REPS.reduce((s, rn) => s + obj.reps[rn]['Ventes OTS'].cumul, 0);
      obj.team['VENTE SUIVI'].cumul = ALL_KPI_REPS.reduce((s, rn) => s + obj.reps[rn]['Ventes SUIVI'].cumul, 0);
      obj.team['VENTE TOTAL'].cumul = obj.team['VENTE OTS'].cumul + obj.team['VENTE SUIVI'].cumul;
      obj.team['VENTE $'].cumul = Math.round(ALL_KPI_REPS.reduce((s, rn) => s + obj.reps[rn]['Vente $'].cumul, 0) * 100) / 100;
      return obj;
    }

    function getAggregatedKpiForSelection(selVal) {
      const kpiMode = document.getElementById('kpi-period-mode')?.value || '';
      if (kpiMode === 'this_week') {
        const wb = getCurrentWeekBounds(today);
        const lbl = `Cette semaine (${formatDateLabelFr(wb.start)} → ${formatDateLabelFr(wb.end)})`;
        return {
          isYear: false,
          isCustomSubMonth: true,
          data: buildSubMonthKpiObject(lbl, { mode: 'this_week', weekBounds: wb }),
          monthsIncluded: [currentMonthStr]
        };
      }
      if (kpiMode === 'custom_range') {
        const sVal = document.getElementById('kpi-custom-start')?.value || `${currentMonthStr}-01`;
        const eVal = document.getElementById('kpi-custom-end')?.value || currentDateStr;
        const s = sVal <= eVal ? sVal : eVal;
        const e = sVal <= eVal ? eVal : sVal;
        const lbl = `Du ${formatDateLabelFr(s)} au ${formatDateLabelFr(e)}`;
        return {
          isYear: false,
          isCustomSubMonth: true,
          data: buildSubMonthKpiObject(lbl, { mode: 'custom_range', startVal: s, endVal: e }),
          monthsIncluded: [s.slice(0, 7)]
        };
      }

      const isAllSel = kpiMode === 'all' || selVal === 'ALL';
      const isYearSel = selVal && selVal.startsWith('YEAR_');
      const isQuarterSel = selVal && selVal.startsWith('QUARTER_');
      if (!isAllSel && !isYearSel && !isQuarterSel) {
        return { isYear: false, data: kpiStore[selVal], monthsIncluded: [selVal] };
      }
      const yearPrefix = isYearSel ? selVal.replace('YEAR_', '') : (isQuarterSel ? selVal.replace('QUARTER_', '').slice(0, 4) : '');
      const quarterTarget = isQuarterSel ? selVal.replace('QUARTER_', '') : null;
      const matchingMonths = Object.keys(kpiStore)
        .filter(ym => isAllSel ? isValidYearMonth(ym) : (isYearSel ? ym.startsWith(yearPrefix) : getQuarterForMonth(ym) === quarterTarget))
        .sort();

      const allReps = ALL_KPI_REPS;
      const repMetrics = ['Booké', 'RDV Réalisé', 'Ventes OTS', 'Ventes SUIVI', 'Vente $', '% Close'];
      const teamMetrics = ['Booké', 'RDV RÉA', 'VENTE OTS', 'VENTE SUIVI', 'VENTE TOTAL', 'VENTE $'];

      const agg = {
        label: isAllSel
          ? `Cumul global (${matchingMonths.length} mois)`
          : (isQuarterSel
            ? `Trimestre ${quarterTarget.replace('-Q', ' T')} (${matchingMonths.length} mois)`
            : `Année ${yearPrefix} (${matchingMonths.length} mois)`),
        num_weeks: matchingMonths.length,
        monthLabels: matchingMonths.map(ym => yearPrefix ? kpiStore[ym].label.replace(` ${yearPrefix}`, '') : formatYearMonthLabelFr(ym, true)),
        reps: {},
        team: {},
        entreprises: {}
      };

      allReps.forEach(rn => {
        agg.reps[rn] = {};
        repMetrics.forEach(mk => {
          agg.reps[rn][mk] = { weeks: [], cumul: 0, objectif: 0 };
        });
      });
      teamMetrics.forEach(tk => {
        agg.team[tk] = { weeks: [], cumul: 0, objectif: 0 };
      });

      const allEntNames = new Set();
      matchingMonths.forEach(ym => {
        Object.keys(kpiStore[ym].entreprises || {}).forEach(en => allEntNames.add(en));
      });
      allEntNames.forEach(en => {
        agg.entreprises[en] = {
          reps: {},
          total: { weeks: [], cumul: 0, objectif: 0 }
        };
        allReps.forEach(rn => {
          agg.entreprises[en].reps[rn] = { weeks: [], cumul: 0, objectif: 0 };
        });
      });

      matchingMonths.forEach(ym => {
        const mObj = kpiStore[ym];
        allReps.forEach(rn => {
          const rSrc = mObj.reps[rn] || {};
          repMetrics.forEach(mk => {
            const cVal = Number(rSrc[mk]?.cumul || 0);
            const oVal = Number(rSrc[mk]?.objectif || 0);
            agg.reps[rn][mk].weeks.push(cVal);
            if (mk === '% Close') {
              if (oVal > 0) agg.reps[rn][mk].objectif = oVal;
            } else {
              agg.reps[rn][mk].cumul += cVal;
              agg.reps[rn][mk].objectif += oVal;
            }
          });
        });

        teamMetrics.forEach(tk => {
          const cVal = Number(mObj.team[tk]?.cumul || 0);
          const oVal = Number(mObj.team[tk]?.objectif || 0);
          agg.team[tk].weeks.push(cVal);
          agg.team[tk].cumul += cVal;
          agg.team[tk].objectif += oVal;
        });

        allEntNames.forEach(en => {
          const eSrc = mObj.entreprises[en];
          const tCumul = Number(eSrc?.total?.cumul || 0);
          const tObj = Number(eSrc?.total?.objectif || 0);
          agg.entreprises[en].total.weeks.push(tCumul);
          agg.entreprises[en].total.cumul += tCumul;
          agg.entreprises[en].total.objectif += tObj;

          allReps.forEach(rn => {
            const rCumul = Number(eSrc?.reps?.[rn]?.cumul || 0);
            const rObj = Number(eSrc?.reps?.[rn]?.objectif || 0);
            agg.entreprises[en].reps[rn].weeks.push(rCumul);
            agg.entreprises[en].reps[rn].cumul += rCumul;
            agg.entreprises[en].reps[rn].objectif += rObj;
          });
        });
      });

      allReps.forEach(rn => {
        const totRdv = agg.reps[rn]['RDV Réalisé'].cumul;
        const totV = agg.reps[rn]['Ventes OTS'].cumul + agg.reps[rn]['Ventes SUIVI'].cumul;
        agg.reps[rn]['% Close'].cumul = totRdv > 0 ? Math.round((totV / totRdv) * 10000) / 100 : 0;
      });

      return { isYear: true, data: agg, monthsIncluded: matchingMonths };
    }

    function getCompanyAnnualObjective(entName, repFilter, fallbackSumObj) {
      if (repFilter && repFilter !== 'ALL') {
        const repMeta = companyTargetsMetaStore[`${entName}__${repFilter}`];
        if (repMeta && Number(repMeta.annualAmount) > 0) return Number(repMeta.annualAmount);
        if (repMeta && Number(repMeta.monthlyAmount) > 0) return Number(repMeta.monthlyAmount) * 12;
        return fallbackSumObj;
      }
      const allMeta = companyTargetsMetaStore[`${entName}__ALL`];
      if (allMeta && Number(allMeta.annualAmount) > 0) return Number(allMeta.annualAmount);
      if (allMeta && Number(allMeta.monthlyAmount) > 0) return Number(allMeta.monthlyAmount) * 12;

      const repMetas = ALL_KPI_REPS
        .map(rn => companyTargetsMetaStore[`${entName}__${rn}`])
        .filter(Boolean);
      if (repMetas.length > 0) {
        return repMetas.reduce((sum, m) => sum + Number(m.annualAmount || (Number(m.monthlyAmount || 0) * 12)), 0);
      }
      return fallbackSumObj;
    }

    function renderKpiDashboard() {
      rebuildKpiStore();
      const activeKpiMode = document.getElementById('kpi-period-mode')?.value || 'this_month';
      document.querySelectorAll('.kpi-pill-btn').forEach(btn => {
        const isAct = btn.dataset.kpiMode === activeKpiMode;
        btn.className = isAct
          ? 'kpi-pill-btn shrink-0 px-3 py-2 sm:py-1.5 text-xs font-extrabold rounded-xl bg-indigo-600 text-white shadow-2xs transition whitespace-nowrap cursor-pointer'
          : 'kpi-pill-btn shrink-0 px-3 py-2 sm:py-1.5 text-xs font-bold rounded-xl bg-slate-100 text-slate-600 hover:bg-slate-200 transition whitespace-nowrap cursor-pointer';
      });
      const selMonthEl = document.getElementById('kpi-select-month');
      if (!selMonthEl.value) populateKpiMonthSelect(false);
      const selVal = activeKpiMode === 'all' ? 'ALL' : (selMonthEl.value || currentMonthStr);
      if (activeKpiMode !== 'all' && !selVal.startsWith('YEAR_') && !selVal.startsWith('QUARTER_') && !kpiStore[selVal]) {
        ensureKpiMonthStructure(selVal);
        populateKpiMonthSelect(true);
      }
      const entSelEl = document.getElementById('kpi-select-ent');
      const entFilter = entSelEl ? entSelEl.value : 'ALL';
      const isEntFiltered = entFilter && entFilter !== 'ALL';
      const repSelEl = document.getElementById('kpi-select-rep');
      const repFilter = repSelEl ? repSelEl.value : 'ALL';
      const { isYear, data: mObj, monthsIncluded } = getAggregatedKpiForSelection(selVal);
      if (!mObj) return;

      // Ventes réelles filtrées sur l'entreprise sélectionnée (si une entreprise précise est choisie)
      const entMatchedSales = isEntFiltered
        ? (state.ventes || []).filter(v => {
            const vEnt = (state.entreprises.find(e => String(e.id) === String(v.entreprise_id))?.nom || resolveSaleArchivedEntName(v) || v.entreprise_nom || '').trim();
            if (vEnt.toLowerCase() !== entFilter.toLowerCase()) return false;
            if (repFilter !== 'ALL') {
              const vRep = resolveKpiRepName(state.representants.find(r => String(r.id) === String(v.representant_id))?.nom || resolveSaleArchivedRepName(v) || v.rep_nom || '');
              if (vRep !== repFilter) return false;
            }
            if (activeKpiMode === 'this_week') {
              return matchesSalePeriod(v, { mode: 'this_week', weekBounds: getCurrentWeekBounds(today) }, true);
            }
            if (activeKpiMode === 'custom_range') {
              const sVal = document.getElementById('kpi-custom-start')?.value || `${currentMonthStr}-01`;
              const eVal = document.getElementById('kpi-custom-end')?.value || currentDateStr;
              return matchesSalePeriod(v, { mode: 'custom_range', startVal: sVal, endVal: eVal }, true);
            }
            if (activeKpiMode === 'all') return true;
            const ym = getSaleStatsMonth(v);
            if (selVal && selVal.startsWith('YEAR_')) return ym.startsWith(selVal.replace('YEAR_', ''));
            if (selVal && selVal.startsWith('QUARTER_')) return getQuarterForMonth(ym) === selVal.replace('QUARTER_', '');
            return ym === selVal;
          })
        : [];

      // 1. Cartes synthèse (4 étapes de l'entonnoir de vente)
      let booke = 0, rdv = 0, ots = 0, suivi = 0, ventesDol = 0, objDol = 0, objRdv = 0, objVentesCnt = 0;
      if (repFilter === 'ALL' || !mObj.reps?.[repFilter]) {
        booke = mObj.team?.['Booké']?.cumul || 0;
        rdv = mObj.team?.['RDV RÉA']?.cumul || 0;
        ots = mObj.team?.['VENTE OTS']?.cumul || 0;
        suivi = mObj.team?.['VENTE SUIVI']?.cumul || 0;
        ventesDol = mObj.team?.['VENTE $']?.cumul || 0;
        objDol = mObj.team?.['VENTE $']?.objectif || 0;
        objRdv = mObj.team?.['RDV RÉA']?.objectif || 0;
        objVentesCnt = mObj.team?.['VENTE TOTAL']?.objectif || 76;
      } else {
        const r = mObj.reps[repFilter];
        booke = r['Booké']?.cumul || 0;
        rdv = r['RDV Réalisé']?.cumul || 0;
        ots = r['Ventes OTS']?.cumul || 0;
        suivi = r['Ventes SUIVI']?.cumul || 0;
        ventesDol = r['Vente $']?.cumul || 0;
        objDol = r['Vente $']?.objectif || 0;
        objRdv = r['RDV Réalisé']?.objectif || 0;
        objVentesCnt = (r['Ventes OTS']?.objectif || 0) + (r['Ventes SUIVI']?.objectif || 0);
      }

      if (isEntFiltered) {
        const eNode = mObj.entreprises?.[entFilter];
        const entDolFromStore = repFilter === 'ALL'
          ? Number(eNode?.total?.cumul || 0)
          : Number(eNode?.reps?.[repFilter]?.cumul || 0);
        const entDolFromSales = Math.round(entMatchedSales.reduce((s, v) => s + Number(v.valeur || 0), 0) * 100) / 100;
        ventesDol = Math.max(entDolFromStore, entDolFromSales);

        const rawEntObj = repFilter === 'ALL'
          ? Number(eNode?.total?.objectif || 0)
          : Number(eNode?.reps?.[repFilter]?.objectif || 0);
        const isFullYearSel = selVal && selVal.startsWith('YEAR_') && activeKpiMode !== 'this_week' && activeKpiMode !== 'custom_range' && activeKpiMode !== 'all';
        objDol = isFullYearSel ? getCompanyAnnualObjective(entFilter, repFilter, rawEntObj) : rawEntObj;

        ots = entMatchedSales.filter(v => !(v.note || '').toUpperCase().includes('[SUIVI]')).length;
        suivi = entMatchedSales.filter(v => (v.note || '').toUpperCase().includes('[SUIVI]')).length;
      }

      const totalVentesCnt = ots + suivi;
      const closeRate = rdv > 0 ? ((totalVentesCnt / rdv) * 100) : 0;
      const targetClose = repFilter === 'ALL' ? 30 : (mObj.reps[repFilter]?.['% Close']?.objectif || 35);
      const showRate = booke > 0 ? Math.round((rdv / booke) * 100) : 0;
      const dolPct = objDol > 0 ? Math.round((ventesDol / objDol) * 100) : 0;

      document.getElementById('kpi-summary-cards').innerHTML = `
        <div class="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-2">
          <div class="flex items-center justify-between">
            <span class="text-xs font-bold text-slate-500">RDV réalisés</span>
            <span class="px-2 py-0.5 text-[11px] font-bold rounded-full bg-indigo-50 text-indigo-700">${showRate}% présence</span>
          </div>
          <div class="flex items-baseline gap-2">
            <span class="text-3xl font-extrabold text-slate-900 tabular-nums">${esc(rdv)}</span>
            <span class="text-xs font-semibold text-slate-400">/ ${esc(booke)} bookés</span>
          </div>
          <div class="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
            <div class="h-full bg-indigo-600 rounded-full" style="width: ${Math.min(100, objRdv > 0 ? Math.round((rdv / objRdv) * 100) : 0)}%"></div>
          </div>
          <div class="text-[11px] text-slate-400">Objectif RDV : ${objRdv}</div>
        </div>

        <div class="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-2">
          <div class="flex items-center justify-between">
            <span class="text-xs font-bold text-slate-500">${isEntFiltered ? `2. Contrats (${esc(entFilter)})` : 'Contrats'}</span>
            <span class="px-2 py-0.5 text-[11px] font-bold rounded-full bg-sky-50 text-sky-700">${esc(ots)} OTS • ${esc(suivi)} Suivi</span>
          </div>
          <div class="flex items-baseline gap-2">
            <span class="text-3xl font-extrabold text-slate-900 tabular-nums">${esc(totalVentesCnt)}</span>
            ${isEntFiltered
              ? `<span class="text-xs font-semibold text-slate-400">Panier moy. : ${totalVentesCnt > 0 ? fmtMoney0(ventesDol / totalVentesCnt) : '0 $'}</span>`
              : `<span class="text-xs font-semibold text-slate-400">/ ${objVentesCnt} objectif</span>`}
          </div>
          <div class="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
            <div class="h-full bg-sky-500 rounded-full" style="width: ${isEntFiltered ? (totalVentesCnt > 0 ? 100 : 0) : Math.min(100, objVentesCnt > 0 ? Math.round((totalVentesCnt / objVentesCnt) * 100) : 0)}%"></div>
          </div>
          <div class="text-[11px] text-slate-400">${isEntFiltered ? `${entMatchedSales.filter(v => v.statut_depot === 'depot_recu').length} confirmé(s) • ${entMatchedSales.filter(v => v.statut_depot !== 'depot_recu').length} à confirmer` : 'One-Time-Sit vs Suivis'}</div>
        </div>

        <div class="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-2">
          <div class="flex items-center justify-between">
            <span class="text-xs font-bold text-slate-500">${isEntFiltered ? `3. Part de volume (${esc(entFilter)})` : 'Closing'}</span>
            ${isEntFiltered
              ? `<span class="px-2 py-0.5 text-[11px] font-bold rounded-full bg-indigo-50 text-indigo-700">${(mObj.team?.['VENTE $']?.cumul || 0) > 0 ? Math.round((ventesDol / mObj.team['VENTE $'].cumul) * 100) : 0}% du total</span>`
              : statusBadge(closeRate, targetClose, true)}
          </div>
          ${isEntFiltered
            ? `
              <div class="flex items-baseline gap-2">
                <span class="text-3xl font-extrabold text-indigo-700 tabular-nums">${closeRate.toFixed(1)} %</span>
                <span class="text-xs font-semibold text-slate-400">conv. / ${esc(rdv)} RDV</span>
              </div>
              <div class="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                <div class="h-full bg-indigo-600 rounded-full" style="width: ${Math.min(100, (mObj.team?.['VENTE $']?.cumul || 0) > 0 ? Math.round((ventesDol / mObj.team['VENTE $'].cumul) * 100) : 0)}%"></div>
              </div>
              <div class="text-[11px] text-slate-400">Dépôts confirmés : ${fmtMoney0(entMatchedSales.filter(v => v.statut_depot === 'depot_recu').reduce((s, v) => s + Number(v.valeur || 0), 0))}</div>
            `
            : `
              <div class="flex items-baseline gap-2">
                <span class="text-3xl font-extrabold ${closeRate >= targetClose ? 'text-emerald-600' : 'text-slate-900'} tabular-nums">${closeRate.toFixed(1)} %</span>
                <span class="text-xs font-semibold text-slate-400">cible ${targetClose}%</span>
              </div>
              <div class="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                <div class="h-full ${closeRate >= targetClose ? 'bg-emerald-500' : 'bg-amber-400'} rounded-full" style="width: ${Math.min(100, Math.round((closeRate / Math.max(targetClose, 1)) * 100))}%"></div>
              </div>
              <div class="text-[11px] text-slate-400">Ventes ÷ RDV réalisés</div>
            `}
        </div>

        <div class="bg-gradient-to-br from-slate-900 to-indigo-950 p-5 rounded-2xl text-white shadow-md space-y-2">
          <div class="flex items-center justify-between">
            <span class="text-xs font-bold text-indigo-200">${isEntFiltered ? `4. Volume ${esc(entFilter)}` : 'Volume'}</span>
            <span class="px-2 py-0.5 text-[11px] font-extrabold rounded-full bg-emerald-500/20 text-emerald-300">${objDol > 0 ? `${dolPct} %` : '—'}</span>
          </div>
          <div class="text-2xl sm:text-3xl font-extrabold text-emerald-400 tabular-nums">${fmtMoney0(ventesDol)}</div>
          <div class="w-full h-2 bg-white/10 rounded-full overflow-hidden">
            <div class="h-full bg-emerald-400 rounded-full" style="width: ${Math.min(100, dolPct)}%"></div>
          </div>
          <div class="text-[11px] text-slate-300">Objectif : ${objDol > 0 ? fmtMoney0(objDol) : 'Non défini'}</div>
        </div>
      `;

      // 2. Tableau comparatif des représentants : inclure les actifs + les anciens qui ont des stats/objectifs sur la période affichée
      const allReps = ALL_KPI_REPS.filter(rn => {
        if (!isRepArchived(rn)) return true;
        const r = mObj.reps?.[rn];
        if (!r) return false;
        const hasActivity = (r['Booké']?.cumul || 0) > 0
          || (r['RDV Réalisé']?.cumul || 0) > 0
          || (r['Ventes OTS']?.cumul || 0) > 0
          || (r['Ventes SUIVI']?.cumul || 0) > 0
          || (r['Vente $']?.cumul || 0) > 0
          || (r['Vente $']?.objectif || 0) > 0;
        return hasActivity;
      });
      const entNodeForReps = isEntFiltered ? mObj.entreprises?.[entFilter] : null;
      const compareRows = allReps.map(rn => {
        const r = mObj.reps[rn];
        if (!r) return '';
        const b = r['Booké']?.cumul || 0;
        const rea = r['RDV Réalisé']?.cumul || 0;
        const repEntSales = isEntFiltered
          ? entMatchedSales.filter(v => resolveKpiRepName(state.representants.find(x => String(x.id) === String(v.representant_id))?.nom || resolveSaleArchivedRepName(v) || v.rep_nom || '') === rn)
          : [];
        const vOts = isEntFiltered
          ? repEntSales.filter(v => !(v.note || '').toUpperCase().includes('[SUIVI]')).length
          : (r['Ventes OTS']?.cumul || 0);
        const vSui = isEntFiltered
          ? repEntSales.filter(v => (v.note || '').toUpperCase().includes('[SUIVI]')).length
          : (r['Ventes SUIVI']?.cumul || 0);
        const vTot = vOts + vSui;
        const cl = rea > 0 ? ((vTot / rea) * 100) : 0;
        const clObj = r['% Close']?.objectif || 35;
        const dol = isEntFiltered
          ? Math.max(Number(entNodeForReps?.reps?.[rn]?.cumul || 0), Math.round(repEntSales.reduce((s, v) => s + Number(v.valeur || 0), 0) * 100) / 100)
          : (r['Vente $']?.cumul || 0);
        const rawRepEntObj = Number(entNodeForReps?.reps?.[rn]?.objectif || 0);
        const isFullYearSel = selVal && selVal.startsWith('YEAR_') && activeKpiMode !== 'this_week' && activeKpiMode !== 'custom_range' && activeKpiMode !== 'all';
        const dolObj = isEntFiltered
          ? (isFullYearSel ? getCompanyAnnualObjective(entFilter, rn, rawRepEntObj) : rawRepEntObj)
          : (r['Vente $']?.objectif || 0);
        const pctObj = dolObj > 0 ? Math.round((dol / dolObj) * 100) : 0;
        const isSelected = repFilter === rn;

        return `
          <tr onclick="selectKpiRep('${escJs(rn)}')" class="cursor-pointer transition ${isSelected ? 'bg-indigo-50/70' : 'hover:bg-slate-50'}">
            <td class="py-3.5 px-5">
              <div class="flex items-center gap-3">
                <span class="w-8 h-8 rounded-xl ${isSelected ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'} text-xs font-extrabold flex items-center justify-center">${esc(rn.slice(0, 2).toUpperCase())}</span>
                <div>
                  <div class="font-bold text-slate-900 flex items-center gap-1.5"><span>${esc(rn)}</span>${isRepArchived(rn) ? `<span class="px-1.5 py-0.2 text-[9px] font-bold rounded bg-slate-100 text-slate-500">Archivé</span>` : ''}</div>
                  <div class="text-[11px] text-slate-400">${isYear ? 'Voir mois par mois →' : 'Voir le détail du mois →'}</div>
                </div>
              </div>
            </td>
            <td class="py-3.5 px-4 text-center tabular-nums">
              <span class="font-bold text-slate-900">${esc(rea)}</span>
              <span class="text-xs text-slate-400"> / ${esc(b)}</span>
            </td>
            <td class="py-3.5 px-4 text-center tabular-nums">
              <span class="font-bold text-slate-900">${esc(vTot)}</span>
              <span class="text-[11px] text-slate-400 block">${esc(vOts)} OTS • ${esc(vSui)} Suivi</span>
            </td>
            <td class="py-3.5 px-4 text-center tabular-nums">
              <span class="font-extrabold ${cl >= clObj ? 'text-emerald-600' : 'text-slate-800'}">${cl.toFixed(1)} %</span>
              <span class="text-[11px] text-slate-400 block">cible ${clObj}%</span>
            </td>
            <td class="py-3.5 px-4 text-right tabular-nums">
              <div class="font-extrabold text-slate-900">${fmtMoney0(dol)}</div>
              <div class="text-[11px] text-slate-400">Obj : ${dolObj > 0 ? fmtMoney0(dolObj) : '—'}</div>
            </td>
            <td class="py-3.5 px-5 w-44">
              <div class="flex items-center justify-between text-[11px] font-bold mb-1">
                <span>${dolObj > 0 ? pctObj + ' %' : '—'}</span>
                ${statusBadge(dol, dolObj)}
              </div>
              <div class="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                <div class="h-full ${progressColor(pctObj)} rounded-full" style="width: ${Math.min(100, pctObj)}%"></div>
              </div>
            </td>
          </tr>
        `;
      }).join('');

      document.getElementById('table-kpi-team-compare').innerHTML = `
        <thead>
          <tr class="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase text-slate-500">
            <th class="py-3 px-5">🧑‍💼 Rep</th>
            <th class="py-3 px-4 text-center">📅 RDV</th>
            <th class="py-3 px-4 text-center">✍️ Ventes</th>
            <th class="py-3 px-4 text-center">📈 % Close</th>
            <th class="py-3 px-4 text-right">💵 Volume</th>
            <th class="py-3 px-5">🎯 Objectif</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100">${compareRows}</tbody>
      `;

      const mobileKpiCardsEl = document.getElementById('mobile-kpi-team-cards');
      if (mobileKpiCardsEl) {
        mobileKpiCardsEl.innerHTML = allReps.map(rn => {
          const r = mObj.reps[rn];
          if (!r) return '';
          const b = r['Booké']?.cumul || 0;
          const rea = r['RDV Réalisé']?.cumul || 0;
          const repEntSales = isEntFiltered
            ? entMatchedSales.filter(v => resolveKpiRepName(state.representants.find(x => String(x.id) === String(v.representant_id))?.nom || resolveSaleArchivedRepName(v) || v.rep_nom || '') === rn)
            : [];
          const vOts = isEntFiltered
            ? repEntSales.filter(v => !(v.note || '').toUpperCase().includes('[SUIVI]')).length
            : (r['Ventes OTS']?.cumul || 0);
          const vSui = isEntFiltered
            ? repEntSales.filter(v => (v.note || '').toUpperCase().includes('[SUIVI]')).length
            : (r['Ventes SUIVI']?.cumul || 0);
          const vTot = vOts + vSui;
          const cl = rea > 0 ? ((vTot / rea) * 100) : 0;
          const clObj = r['% Close']?.objectif || 35;
          const dol = isEntFiltered
            ? Math.max(Number(entNodeForReps?.reps?.[rn]?.cumul || 0), Math.round(repEntSales.reduce((s, v) => s + Number(v.valeur || 0), 0) * 100) / 100)
            : (r['Vente $']?.cumul || 0);
          const rawRepEntObj = Number(entNodeForReps?.reps?.[rn]?.objectif || 0);
          const isFullYearSel = selVal && selVal.startsWith('YEAR_') && activeKpiMode !== 'this_week' && activeKpiMode !== 'custom_range' && activeKpiMode !== 'all';
          const dolObj = isEntFiltered
            ? (isFullYearSel ? getCompanyAnnualObjective(entFilter, rn, rawRepEntObj) : rawRepEntObj)
            : (r['Vente $']?.objectif || 0);
          const pctObj = dolObj > 0 ? Math.round((dol / dolObj) * 100) : 0;
          const isSelected = repFilter === rn;
          return `
            <div onclick="selectKpiRep('${escJs(rn)}')" class="p-4 space-y-2.5 cursor-pointer transition ${isSelected ? 'bg-indigo-50/70' : 'bg-white active:bg-slate-50'}">
              <div class="flex items-center justify-between gap-2">
                <div class="flex items-center gap-2.5">
                  <span class="w-8 h-8 rounded-xl ${isSelected ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'} text-xs font-extrabold flex items-center justify-center">${esc(rn.slice(0, 2).toUpperCase())}</span>
                  <div>
                    <div class="font-extrabold text-sm text-slate-900 flex items-center gap-1.5"><span>${esc(rn)}</span>${isRepArchived(rn) ? `<span class="px-1.5 py-0.2 text-[9px] font-bold rounded bg-slate-100 text-slate-500">Archivé</span>` : ''}</div>
                    <div class="text-[11px] text-indigo-600 font-semibold">${isSelected ? 'Fermer le détail ↑' : 'Toucher pour le détail ↓'}</div>
                  </div>
                </div>
                <div class="text-right tabular-nums">
                  <div class="font-extrabold text-sm text-slate-900">${fmtMoney0(dol)}</div>
                  <div class="text-[10px] text-slate-400">Obj : ${dolObj > 0 ? fmtMoney0(dolObj) : '—'}</div>
                </div>
              </div>
              <div class="grid grid-cols-3 gap-2 bg-slate-50 rounded-xl p-2 text-center text-[11px] tabular-nums">
                <div>
                  <span class="text-slate-400 block text-[10px]">RDV Réa</span>
                  <strong class="text-slate-800">${esc(rea)} / ${esc(b)}</strong>
                </div>
                <div>
                  <span class="text-slate-400 block text-[10px]">Ventes</span>
                  <strong class="text-slate-800">${esc(vTot)}</strong> <span class="text-[10px] text-slate-500">(${esc(vOts)}/${esc(vSui)})</span>
                </div>
                <div>
                  <span class="text-slate-400 block text-[10px]">% Close</span>
                  <strong class="${cl >= clObj ? 'text-emerald-600' : 'text-slate-800'}">${cl.toFixed(1)}%</strong>
                </div>
              </div>
              <div class="space-y-1">
                <div class="flex items-center justify-between text-[11px] font-bold">
                  <span>Progression : ${dolObj > 0 ? pctObj + ' %' : '—'}</span>
                  ${statusBadge(dol, dolObj)}
                </div>
                <div class="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div class="h-full ${progressColor(pctObj)} rounded-full" style="width: ${Math.min(100, pctObj)}%"></div>
                </div>
              </div>
            </div>
          `;
        }).join('');
      }

      // 3. Détail ciblé d'un représentant (Mois par mois sur vue annuelle, OU décomposition Base condensée + Ventes enregistrées sur vue mensuelle)
      const weeklyContainer = document.getElementById('kpi-rep-weekly-detail');
      if (repFilter === 'ALL') {
        weeklyContainer.innerHTML = '';
      } else if (isYear) {
        const rData = mObj.reps[repFilter];
        const colLabels = mObj.monthLabels || [];
        const wHeaders = colLabels.map(lbl => `<th class="py-2.5 px-3 text-right whitespace-nowrap">${esc(lbl)}</th>`).join('');
        const metricsOrder = ['Booké', 'RDV Réalisé', 'Ventes OTS', 'Ventes SUIVI', 'Vente $', '% Close'];
        const rowsHtml = metricsOrder.map(mKey => {
          const item = rData[mKey];
          const isMoney = mKey === 'Vente $';
          const isPct = mKey === '% Close';
          const fmtCell = (val) => isMoney ? fmtMoney0(val) : (isPct ? `${Number(val).toFixed(1)} %` : val);
          return `
            <tr class="${isMoney ? 'bg-indigo-50/40 font-bold' : 'hover:bg-slate-50'}">
              <td class="py-2.5 px-5 font-semibold text-slate-800 whitespace-nowrap">${mKey}</td>
              ${item.weeks.map(w => `<td class="py-2.5 px-3 text-right tabular-nums text-slate-700">${fmtCell(w)}</td>`).join('')}
              <td class="py-2.5 px-4 text-right tabular-nums font-extrabold text-slate-900 bg-indigo-50/30">${fmtCell(item.cumul)}</td>
              <td class="py-2.5 px-5 text-right tabular-nums text-slate-500">${item.objectif > 0 ? fmtCell(item.objectif) : '—'}</td>
            </tr>
          `;
        }).join('');

        const mobileYearCardsHtml = colLabels.map((lbl, idx) => {
          const bW = rData['Booké'].weeks[idx] || 0;
          const rW = rData['RDV Réalisé'].weeks[idx] || 0;
          const oW = rData['Ventes OTS'].weeks[idx] || 0;
          const sW = rData['Ventes SUIVI'].weeks[idx] || 0;
          const dW = rData['Vente $'].weeks[idx] || 0;
          const cW = rData['% Close'].weeks[idx] || 0;
          return `
            <div class="p-3.5 bg-white space-y-2">
              <div class="flex items-center justify-between">
                <span class="text-xs font-extrabold text-slate-900">${esc(lbl)}</span>
                <span class="text-sm font-extrabold text-indigo-700 tabular-nums">${fmtMoney0(dW)}</span>
              </div>
              <div class="grid grid-cols-3 gap-1.5 bg-slate-50 rounded-xl p-2 text-center text-[11px] tabular-nums">
                <div><span class="text-slate-400 block text-[10px]">RDV Réa</span><strong>${rW} / ${bW}</strong></div>
                <div><span class="text-slate-400 block text-[10px]">Ventes</span><strong>${oW + sW}</strong> <span class="text-[10px] text-slate-500">(${oW}/${sW})</span></div>
                <div><span class="text-slate-400 block text-[10px]">% Close</span><strong>${Number(cW).toFixed(1)}%</strong></div>
              </div>
            </div>
          `;
        }).join('');

        weeklyContainer.innerHTML = `
          <div class="bg-white rounded-2xl border-2 border-indigo-200 shadow-xs overflow-hidden">
            <div class="px-4 sm:px-5 py-3.5 bg-indigo-950 text-white flex items-center justify-between gap-2">
              <span class="text-xs sm:text-sm font-extrabold truncate">Évolution mois par mois — ${esc(repFilter)}</span>
              <button onclick="selectKpiRep('ALL')" class="shrink-0 px-2.5 sm:px-3 py-1 text-[11px] sm:text-xs font-bold bg-white/10 hover:bg-white/20 rounded-lg transition">← Équipe</button>
            </div>
            <div class="md:hidden divide-y divide-slate-100">${mobileYearCardsHtml}</div>
            <div class="hidden md:block overflow-x-auto">
              <table class="w-full text-left border-collapse text-xs">
                <thead>
                  <tr class="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase text-slate-500">
                    <th class="py-2.5 px-5">Indicateur</th>
                    ${wHeaders}
                    <th class="py-2.5 px-4 text-right text-indigo-700">Cumul Année</th>
                    <th class="py-2.5 px-5 text-right">Objectif</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">${rowsHtml}</tbody>
              </table>
            </div>
          </div>
        `;
      } else {
        const baseEntry = condensedBaselineStore[selVal]?.[repFilter] || { booke: 0, rdv: 0, ots: 0, suivi: 0, dollars: 0 };
        const repMonthSales = (state.ventes || []).filter(v => {
          if (getSaleStatsMonth(v) !== selVal) return false;
          const rObj = state.representants.find(r => String(r.id) === String(v.representant_id));
          return resolveKpiRepName(rObj?.nom || v.rep_nom || '') === repFilter;
        });
        const appOts = repMonthSales.filter(v => !(v.note || '').toUpperCase().includes('[SUIVI]')).length;
        const appSuivi = repMonthSales.filter(v => (v.note || '').toUpperCase().includes('[SUIVI]')).length;
        const appDol = repMonthSales.reduce((s, v) => s + Number(v.valeur || 0), 0);
        const rData = mObj.reps[repFilter];

        const hideOtherRepClientNames = currentProfile?.role !== 'admin' && resolveKpiRepName(currentProfile?.nom || '') !== repFilter;
        const salesListHtml = repMonthSales.length
          ? repMonthSales.map(v => {
              const rawCli = v.client_nom || state.clients.find(c => String(c.id) === String(v.client_id))?.nom || '—';
              const cli = hideOtherRepClientNames ? 'Dossier confidentiel' : rawCli;
              const ent = v.entreprise_nom || state.entreprises.find(e => String(e.id) === String(v.entreprise_id))?.nom || '—';
              const isSui = (v.note || '').toUpperCase().includes('[SUIVI]');
              return `
                <tr class="hover:bg-slate-50">
                  <td class="py-2 px-4 text-slate-600 tabular-nums">${esc(v.date_vente || selVal)}</td>
                  <td class="py-2 px-4">${entBadge(ent)}</td>
                  <td class="py-2 px-4 font-bold text-slate-900">${esc(cli)}</td>
                  <td class="py-2 px-4">
                    <span class="px-2 py-0.5 text-[10px] font-extrabold rounded-full ${isSui ? 'bg-purple-50 text-purple-700 border border-purple-200' : 'bg-sky-50 text-sky-700 border border-sky-200'}">${isSui ? 'SUIVI' : 'OTS'}</span>
                  </td>
                  <td class="py-2 px-4 text-right font-extrabold text-slate-900 tabular-nums">${fmtMoney(v.valeur)}</td>
                </tr>
              `;
            }).join('')
          : `<tr><td colspan="5" class="py-4 px-4 text-center text-xs text-slate-400">Aucune vente individuelle enregistrée dans l'application pour ${esc(repFilter)} ce mois-ci.</td></tr>`;

        const mobileSalesCardsHtml = repMonthSales.length
          ? repMonthSales.map(v => {
              const rawCli = v.client_nom || state.clients.find(c => String(c.id) === String(v.client_id))?.nom || '—';
              const cli = hideOtherRepClientNames ? 'Dossier confidentiel' : rawCli;
              const ent = v.entreprise_nom || state.entreprises.find(e => String(e.id) === String(v.entreprise_id))?.nom || '—';
              const isSui = (v.note || '').toUpperCase().includes('[SUIVI]');
              return `
                <div class="p-3.5 bg-white flex items-center justify-between gap-2.5">
                  <div class="min-w-0 space-y-1">
                    <div class="font-bold text-xs text-slate-900 truncate">${esc(cli)}</div>
                    <div class="flex items-center flex-wrap gap-1.5">
                      ${entBadge(ent)}
                      <span class="px-1.5 py-0.5 text-[10px] font-extrabold rounded-md border ${isSui ? 'bg-purple-50 text-purple-700 border-purple-200' : 'bg-sky-50 text-sky-700 border-sky-200'}">${isSui ? 'SUIVI' : 'OTS'}</span>
                      <span class="text-[11px] text-slate-400 tabular-nums">${esc(v.date_vente || selVal)}</span>
                    </div>
                  </div>
                  <div class="text-right shrink-0 font-extrabold text-xs text-slate-900 tabular-nums">
                    ${fmtMoney(v.valeur)}
                  </div>
                </div>
              `;
            }).join('')
          : `<div class="p-4 text-center text-xs text-slate-400">Aucune vente individuelle enregistrée dans l'application pour ${esc(repFilter)} ce mois-ci.</div>`;

        weeklyContainer.innerHTML = `
          <div class="bg-white rounded-2xl border-2 border-indigo-200 shadow-xs overflow-hidden">
            <div class="px-4 sm:px-5 py-3.5 bg-indigo-950 text-white flex items-center justify-between gap-2">
              <span class="text-xs sm:text-sm font-extrabold truncate">Détail (${esc(mObj.label)}) — ${esc(repFilter)}</span>
              <button onclick="selectKpiRep('ALL')" class="shrink-0 px-2.5 sm:px-3 py-1 text-[11px] sm:text-xs font-bold bg-white/10 hover:bg-white/20 rounded-lg transition">← Équipe</button>
            </div>

            <!-- VUE MOBILE COMPACTE SANS DÉBORDEMENT (< 768px) -->
            <div class="md:hidden divide-y divide-slate-100">
              <div class="p-3.5 space-y-2.5 bg-slate-50/60">
                <div class="bg-white rounded-xl border border-slate-200/80 p-3 space-y-1.5">
                  <div class="flex items-center justify-between text-xs">
                    <span class="font-semibold text-slate-600">📄 Base fichier condensé</span>
                    <strong class="text-slate-800 tabular-nums">${fmtMoney0(baseEntry.dollars || 0)}</strong>
                  </div>
                  <div class="grid grid-cols-4 gap-1 text-center text-[10px] bg-slate-50 rounded-lg p-1.5 tabular-nums">
                    <div><span class="text-slate-400 block">Bookés</span><strong>${Number(baseEntry.booke || 0)}</strong></div>
                    <div><span class="text-slate-400 block">RDV Réa</span><strong>${Number(baseEntry.rdv || 0)}</strong></div>
                    <div><span class="text-sky-700 block">OTS</span><strong class="text-sky-700">${Number(baseEntry.ots || 0)}</strong></div>
                    <div><span class="text-purple-700 block">SUIVI</span><strong class="text-purple-700">${Number(baseEntry.suivi || 0)}</strong></div>
                  </div>
                </div>

                <div class="bg-white rounded-xl border border-emerald-200/80 p-3 space-y-1.5">
                  <div class="flex items-center justify-between text-xs">
                    <span class="font-semibold text-emerald-700">💵 Ventes App (${repMonthSales.length})</span>
                    <strong class="text-emerald-700 tabular-nums">+ ${fmtMoney0(appDol)}</strong>
                  </div>
                  <div class="grid grid-cols-2 gap-1.5 text-center text-[10px] bg-emerald-50/50 rounded-lg p-1.5 tabular-nums">
                    <div><span class="text-sky-700 block">Ventes OTS</span><strong class="text-sky-700">+ ${esc(appOts)}</strong></div>
                    <div><span class="text-purple-700 block">Ventes SUIVI</span><strong class="text-purple-700">+ ${esc(appSuivi)}</strong></div>
                  </div>
                </div>

                <div class="bg-indigo-50/80 rounded-xl border border-indigo-200 p-3 space-y-1.5">
                  <div class="flex items-center justify-between text-xs">
                    <span class="font-extrabold text-indigo-950">Total consolidé</span>
                    <strong class="text-sm font-extrabold text-indigo-900 tabular-nums">${fmtMoney0(rData['Vente $'].cumul)}</strong>
                  </div>
                  <div class="grid grid-cols-4 gap-1 text-center text-[10px] bg-white/80 rounded-lg p-1.5 tabular-nums">
                    <div><span class="text-slate-500 block">Bookés</span><strong>${rData['Booké'].cumul}</strong></div>
                    <div><span class="text-slate-500 block">RDV Réa</span><strong>${rData['RDV Réalisé'].cumul}</strong></div>
                    <div><span class="text-sky-800 block">OTS</span><strong class="text-sky-800">${rData['Ventes OTS'].cumul}</strong></div>
                    <div><span class="text-purple-800 block">SUIVI</span><strong class="text-purple-800">${rData['Ventes SUIVI'].cumul}</strong></div>
                  </div>
                </div>
              </div>

              <div class="px-3.5 py-2 bg-slate-100/80 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                Ventes individuelles du mois (${repMonthSales.length})
              </div>
              <div class="divide-y divide-slate-100">
                ${mobileSalesCardsHtml}
              </div>
            </div>

            <!-- VUE TABLEAU DESKTOP (>= 768px) -->
            <div class="hidden md:block">
              <div class="overflow-x-auto">
                <table class="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr class="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase text-slate-500">
                      <th class="py-2.5 px-4">Source</th>
                      <th class="py-2.5 px-3 text-center">RDV Bookés</th>
                      <th class="py-2.5 px-3 text-center">RDV Réalisés</th>
                      <th class="py-2.5 px-3 text-center text-sky-700">Ventes OTS</th>
                      <th class="py-2.5 px-3 text-center text-purple-700">Ventes SUIVI</th>
                      <th class="py-2.5 px-4 text-right">Volume ($)</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-100 tabular-nums">
                    <tr>
                      <td class="py-2.5 px-4 font-semibold text-slate-600">📄 Base fichier condensé</td>
                      <td class="py-2.5 px-3 text-center">${Number(baseEntry.booke || 0)}</td>
                      <td class="py-2.5 px-3 text-center">${Number(baseEntry.rdv || 0)}</td>
                      <td class="py-2.5 px-3 text-center font-bold text-sky-700">${Number(baseEntry.ots || 0)}</td>
                      <td class="py-2.5 px-3 text-center font-bold text-purple-700">${Number(baseEntry.suivi || 0)}</td>
                      <td class="py-2.5 px-4 text-right font-bold text-slate-700">${fmtMoney0(baseEntry.dollars || 0)}</td>
                    </tr>
                    <tr>
                      <td class="py-2.5 px-4 font-semibold text-emerald-700">💵 Fichier de ventes (${repMonthSales.length} vente(s))</td>
                      <td class="py-2.5 px-3 text-center text-slate-400">—</td>
                      <td class="py-2.5 px-3 text-center text-slate-400">—</td>
                      <td class="py-2.5 px-3 text-center font-bold text-sky-700">+ ${esc(appOts)}</td>
                      <td class="py-2.5 px-3 text-center font-bold text-purple-700">+ ${esc(appSuivi)}</td>
                      <td class="py-2.5 px-4 text-right font-bold text-emerald-700">+ ${fmtMoney0(appDol)}</td>
                    </tr>
                    <tr class="bg-indigo-50/50 font-extrabold text-slate-900">
                      <td class="py-2.5 px-4">Total consolidé</td>
                      <td class="py-2.5 px-3 text-center">${rData['Booké'].cumul}</td>
                      <td class="py-2.5 px-3 text-center">${rData['RDV Réalisé'].cumul}</td>
                      <td class="py-2.5 px-3 text-center text-sky-800">${rData['Ventes OTS'].cumul}</td>
                      <td class="py-2.5 px-3 text-center text-purple-800">${rData['Ventes SUIVI'].cumul}</td>
                      <td class="py-2.5 px-4 text-right text-indigo-900">${fmtMoney0(rData['Vente $'].cumul)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div class="border-t border-slate-200 overflow-x-auto">
                <table class="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr class="bg-slate-50/70 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-400">
                      <th class="py-2 px-4">Date</th>
                      <th class="py-2 px-4">Compagnie</th>
                      <th class="py-2 px-4">Client</th>
                      <th class="py-2 px-4">Type KPI</th>
                      <th class="py-2 px-4 text-right">Montant</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-100">${salesListHtml}</tbody>
                </table>
              </div>
            </div>
          </div>
        `;
      }

      // 4. Cartes visuelles par entreprise partenaire
      const entSubEl = document.getElementById('kpi-entreprises-subtitle');
      if (entSubEl) {
        entSubEl.textContent = isYear
          ? "Progression du volume de ventes ($) par rapport aux objectifs annuels de chaque entreprise"
          : "Progression du volume de ventes ($) par rapport aux objectifs mensuels de chaque entreprise";
      }

      const isAdminRole = currentProfile?.role === 'admin';
      const entList = Object.keys(mObj.entreprises).filter(en => {
        if (!isEntrepriseArchived(en)) return true;
        const eObj = mObj.entreprises[en];
        return (eObj?.total?.cumul || 0) > 0 || (eObj?.total?.objectif || 0) > 0;
      });
      document.getElementById('kpi-entreprises-cards').innerHTML = entList.map(entName => {
        const eObj = mObj.entreprises[entName];
        const totVal = repFilter === 'ALL' ? (eObj.total?.cumul || 0) : (eObj.reps[repFilter]?.cumul || 0);
        const rawSumObj = repFilter === 'ALL' ? (eObj.total?.objectif || 0) : (eObj.reps[repFilter]?.objectif || 0);
        const totObj = isYear
          ? getCompanyAnnualObjective(entName, repFilter, rawSumObj)
          : rawSumObj;
        const annualRef = isYear ? totObj : getCompanyAnnualObjective(entName, repFilter, rawSumObj * 12);
        const monthlyRef = isYear ? Math.round(totObj / 12) : totObj;
        const pct = totObj > 0 ? Math.round((totVal / totObj) * 100) : 0;
        const objScopeTag = isYear ? 'Obj. annuel' : 'Obj. mensuel';
        const isCardSelected = entFilter === entName;

        const activeReps = Object.entries(eObj.reps)
          .filter(([rn, rv]) => (repFilter === 'ALL' || rn === repFilter) && (rv.cumul > 0 || rv.objectif > 0))
          .map(([rn, rv]) => {
            const repObjVal = isYear
              ? getCompanyAnnualObjective(entName, rn, rv.objectif)
              : rv.objectif;
            return `
              <div class="flex items-center justify-between text-xs py-1 border-t border-slate-100">
                <span class="font-medium text-slate-600">${esc(rn)}</span>
                <span class="font-bold text-slate-900 tabular-nums">${fmtMoney0(rv.cumul)}${repObjVal > 0 ? ` <span class="text-slate-400 font-normal">/ ${fmtMoney0(repObjVal)}</span>` : ''}</span>
              </div>
            `;
          }).join('');

        return `
          <div onclick="selectKpiEntreprise('${escJs(entName)}')" class="cursor-pointer rounded-2xl border p-4 flex flex-col justify-between space-y-3 transition ${isCardSelected ? 'border-2 border-indigo-600 bg-indigo-50/40 shadow-sm' : 'border-slate-200/90 bg-slate-50/40 hover:border-indigo-300'}">
            <div class="space-y-2">
              <div class="flex items-center justify-between gap-2">
                ${entBadge(entName)}
                <div class="flex items-center gap-1.5">
                  <span class="px-2 py-0.5 text-[10px] font-bold rounded-full ${isYear ? 'bg-indigo-50 text-indigo-700 border border-indigo-200' : 'bg-slate-100 text-slate-600'}">${objScopeTag}</span>
                  <span class="text-xs font-extrabold ${pct >= 100 ? 'text-emerald-600' : 'text-slate-600'} tabular-nums">${totObj > 0 ? pct + ' %' : '—'}</span>
                  ${isAdminRole ? `<button type="button" onclick="event.stopPropagation(); openClientTargetsPanel('${escJs(entName)}')" title="Configurer l'objectif mensuel ou annuel de ${esc(entName)}" class="px-1.5 py-0.5 text-[11px] font-bold text-slate-500 hover:text-indigo-700 hover:bg-indigo-50 rounded-md transition">✎</button>` : ''}
                </div>
              </div>
              <div class="flex items-baseline justify-between pt-1">
                <span class="text-xl font-extrabold text-slate-900 tabular-nums">${fmtMoney0(totVal)}</span>
                <span class="text-[11px] text-slate-600 font-bold tabular-nums">${objScopeTag} : ${totObj > 0 ? fmtMoney0(totObj) : 'Aucun'}</span>
              </div>
              ${totObj > 0 ? `
                <div class="text-[10px] text-slate-400 flex justify-between tabular-nums">
                  <span>Mensuel : ${fmtMoney0(monthlyRef)}</span>
                  <span>Annuel (12 mois) : ${fmtMoney0(annualRef)}</span>
                </div>
              ` : ''}
              <div class="w-full h-2 bg-slate-200/70 rounded-full overflow-hidden">
                <div class="h-full ${progressColor(pct)} rounded-full" style="width: ${Math.min(100, pct)}%"></div>
              </div>
            </div>
            <div class="pt-1">
              ${activeReps || `<div class="text-[11px] text-slate-400 italic">${isYear ? 'Aucune vente cette année' : 'Aucune vente ce mois-ci'}</div>`}
            </div>
          </div>
        `;
      }).join('');

      // 4b. Panneau détaillé complet de l'entreprise sélectionnée (quand `isEntFiltered` est actif)
      let entDetailBox = document.getElementById('kpi-entreprise-full-detail');
      if (!entDetailBox) {
        entDetailBox = document.createElement('div');
        entDetailBox.id = 'kpi-entreprise-full-detail';
        const cardsGridEl = document.getElementById('kpi-entreprises-cards');
        if (cardsGridEl && cardsGridEl.parentNode) {
          cardsGridEl.parentNode.appendChild(entDetailBox);
        }
      }
      if (!isEntFiltered) {
        entDetailBox.innerHTML = '';
      } else {
        const myNormRep = resolveKpiRepName(currentProfile?.nom || '');
        const confirmedEntSales = entMatchedSales.filter(v => v.statut_depot === 'depot_recu');
        const pendingEntSales = entMatchedSales.filter(v => v.statut_depot !== 'depot_recu');
        const paidEntSales = entMatchedSales.filter(v => v.statut_paiement === 'paye');
        const confirmedEntVol = confirmedEntSales.reduce((s, v) => s + Number(v.valeur || 0), 0);
        const pendingEntVol = pendingEntSales.reduce((s, v) => s + Number(v.valeur || 0), 0);
        const avgEntTicket = entMatchedSales.length > 0 ? (ventesDol / entMatchedSales.length) : 0;
        const totCommRepEnt = entMatchedSales.reduce((s, v) => s + Number(v.commission_rep || 0), 0);
        const totCommOliEnt = entMatchedSales.reduce((s, v) => s + Number(v.commission_olivier || 0), 0);

        const sortedEntSales = [...entMatchedSales].sort((a, b) => String(b.date_vente || '').localeCompare(String(a.date_vente || '')));
        const entSalesRowsHtml = sortedEntSales.length
          ? sortedEntSales.map(v => {
              const rNom = resolveKpiRepName(state.representants.find(r => String(r.id) === String(v.representant_id))?.nom || resolveSaleArchivedRepName(v) || v.rep_nom || '') || '—';
              const isOwn = isAdminRole || rNom === myNormRep;
              const rawCli = v.client_nom || state.clients.find(c => String(c.id) === String(v.client_id))?.nom || '—';
              const cli = isOwn ? rawCli : 'Dossier confidentiel';
              const isSui = (v.note || '').toUpperCase().includes('[SUIVI]');
              const isDepOk = v.statut_depot === 'depot_recu';
              return `
                <tr class="hover:bg-slate-50">
                  <td class="py-2.5 px-4 text-slate-600 tabular-nums whitespace-nowrap">${esc(v.date_vente || '')}</td>
                  <td class="py-2.5 px-3 font-bold text-indigo-700 whitespace-nowrap">${esc(rNom)}</td>
                  <td class="py-2.5 px-3 font-bold text-slate-900">${esc(cli)}</td>
                  <td class="py-2.5 px-3">
                    <span class="px-2 py-0.5 text-[10px] font-extrabold rounded-full ${isSui ? 'bg-purple-50 text-purple-700 border border-purple-200' : 'bg-sky-50 text-sky-700 border border-sky-200'}">${isSui ? 'SUIVI' : 'OTS'}</span>
                  </td>
                  <td class="py-2.5 px-3">
                    <span class="px-2 py-0.5 text-[10px] font-extrabold rounded-full ${isDepOk ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-800 border border-amber-200'}">${isDepOk ? 'Confirmé' : 'À confirmer'}</span>
                  </td>
                  <td class="py-2.5 px-4 text-right font-extrabold text-slate-900 tabular-nums">${fmtMoney(v.valeur)}</td>
                </tr>
              `;
            }).join('')
          : `<tr><td colspan="6" class="py-5 px-4 text-center text-xs text-slate-400">Aucun dossier enregistré pour ${esc(entFilter)} sur cette période.</td></tr>`;

        entDetailBox.innerHTML = `
          <div class="mt-4 rounded-2xl border-2 border-indigo-200 bg-white shadow-xs overflow-hidden">
            <div class="px-5 py-3.5 bg-indigo-950 text-white flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2.5">
                <span class="text-base">🏢</span>
                <span class="text-sm font-extrabold">Statistiques détaillées — ${esc(entFilter)}</span>
                <span class="px-2 py-0.5 text-[10px] font-bold rounded-full bg-white/15 text-indigo-100">${esc(mObj.label || selVal)}</span>
              </div>
              <button type="button" onclick="selectKpiEntreprise('ALL')" class="px-3 py-1 text-xs font-bold bg-white/10 hover:bg-white/20 rounded-lg transition cursor-pointer">
                ← Toutes les entreprises
              </button>
            </div>

            <div class="p-4 sm:p-5 grid grid-cols-2 lg:grid-cols-4 gap-3 bg-slate-50/70 border-b border-slate-200/80 tabular-nums">
              <div class="bg-white p-3.5 rounded-xl border border-slate-200/80">
                <div class="text-[11px] font-semibold text-slate-500">Volume confirmé</div>
                <div class="text-lg font-extrabold text-emerald-700 mt-1">${fmtMoney0(confirmedEntVol)}</div>
                <div class="text-[10px] text-slate-400 mt-0.5">${confirmedEntSales.length} dossier(s) confirmé(s)</div>
              </div>
              <div class="bg-white p-3.5 rounded-xl border border-slate-200/80">
                <div class="text-[11px] font-semibold text-slate-500">En attente de dépôt</div>
                <div class="text-lg font-extrabold text-amber-600 mt-1">${fmtMoney0(pendingEntVol)}</div>
                <div class="text-[10px] text-slate-400 mt-0.5">${pendingEntSales.length} dossier(s) à confirmer</div>
              </div>
              <div class="bg-white p-3.5 rounded-xl border border-slate-200/80">
                <div class="text-[11px] font-semibold text-slate-500">Panier moyen & Mix</div>
                <div class="text-lg font-extrabold text-slate-900 mt-1">${fmtMoney0(avgEntTicket)}</div>
                <div class="text-[10px] text-slate-400 mt-0.5">${esc(ots)} OTS • ${esc(suivi)} Suivi</div>
              </div>
              <div class="bg-white p-3.5 rounded-xl border border-slate-200/80">
                <div class="text-[11px] font-semibold text-slate-500">${isAdminRole ? 'Commissions générées' : 'Dossiers payés'}</div>
                <div class="text-lg font-extrabold text-indigo-700 mt-1">${isAdminRole ? fmtMoney0(totCommRepEnt + totCommOliEnt) : `${paidEntSales.length} / ${entMatchedSales.length}`}</div>
                <div class="text-[10px] text-slate-400 mt-0.5">${isAdminRole ? `Reps : ${fmtMoney0(totCommRepEnt)} • Korpo : ${fmtMoney0(totCommOliEnt)}` : 'Statut versement'}</div>
              </div>
            </div>

            <div class="overflow-x-auto max-h-80">
              <table class="w-full text-left border-collapse text-xs">
                <thead>
                  <tr class="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500">
                    <th class="py-2.5 px-4">Date</th>
                    <th class="py-2.5 px-3">Rep</th>
                    <th class="py-2.5 px-3">Client</th>
                    <th class="py-2.5 px-3">Type</th>
                    <th class="py-2.5 px-3">Dépôt</th>
                    <th class="py-2.5 px-4 text-right">Montant</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">${entSalesRowsHtml}</tbody>
              </table>
            </div>
          </div>
        `;
      }

      renderClientObjectivesGrid(selVal, repFilter, entFilter);
    }

    window.selectKpiEntreprise = (entName) => {
      const sel = document.getElementById('kpi-select-ent');
      if (!sel) return;
      sel.value = (sel.value === entName && entName !== 'ALL') ? 'ALL' : entName;
      korpoSafe('renderKpiDashboard', () => renderKpiDashboard());
    };

    window.selectKpiRep = (repName) => {
      const sel = document.getElementById('kpi-select-rep');
      sel.value = (sel.value === repName && repName !== 'ALL') ? 'ALL' : repName;
      korpoSafe('renderKpiDashboard', () => renderKpiDashboard());
    };

    function exportKpiCsv() {
      if (currentProfile?.role !== 'admin') return;
      const selVal = document.getElementById('kpi-select-month').value;
      const { isYear, data: mObj } = getAggregatedKpiForSelection(selVal);
      if (!mObj) return;
      const rows = [['Periode', 'Representant', 'RDV_Bookes', 'RDV_Realises', 'Ventes_OTS', 'Ventes_SUIVI', 'Ventes_Dollars', 'Pct_Close', 'Objectif_Dollars']];
      ALL_KPI_REPS.forEach(rep => {
        const r = mObj.reps?.[rep];
        if (!r) return;
        rows.push([
          selVal,
          rep,
          r['Booké'].cumul,
          r['RDV Réalisé'].cumul,
          r['Ventes OTS'].cumul,
          r['Ventes SUIVI'].cumul,
          r['Vente $'].cumul,
          r['% Close'].cumul,
          r['Vente $'].objectif
        ]);
      });
      const csv = rows.map(r => r.join(',')).join('\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
      a.download = `korpo-kpi-${selVal.toLowerCase()}.csv`;
      a.click();
    }

    // =========================================================================
    // IMPORTATION DU FICHIER CONDENSÉ (EXCEL .XLSX / .XLS OU .CSV)
