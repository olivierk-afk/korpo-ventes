    // =========================================================================
    // ARCHITECTURE KPI UNIFIÉE : BASE FICHIER CONDENSÉ + FICHIER DE VENTES
    // =========================================================================
    const DEFAULT_KPI_REPS = ['Olivier', 'Jean-Sébastien', 'Gabryel', 'Samuel', 'Alexandre'];
    let ALL_KPI_REPS = [...DEFAULT_KPI_REPS];
    let archivedRepsStore = lsGetJson('korpo_archived_reps_v1', '{}');
    let archivedEntreprisesStore = lsGetJson('korpo_archived_entreprises_v1', '{}');

    function saveArchivedRepsStore() {
      lsSet('korpo_archived_reps_v1', JSON.stringify(archivedRepsStore));
    }

    function saveArchivedEntreprisesStore() {
      lsSet('korpo_archived_entreprises_v1', JSON.stringify(archivedEntreprisesStore));
    }

    function findArchivedRepEntry(repIdOrName) {
      if (!repIdOrName) return null;
      const key = String(repIdOrName).trim().toLowerCase();
      return Object.values(archivedRepsStore || {}).find(entry => {
        if (!entry) return false;
        if (entry.id && String(entry.id) === String(repIdOrName)) return true;
        if (entry.nom && String(entry.nom).trim().toLowerCase() === key) return true;
        return false;
      }) || null;
    }

    function isRepArchived(repIdOrName) {
      return Boolean(findArchivedRepEntry(repIdOrName));
    }

    function getRepArchiveMonthFactor(repIdOrName, ym) {
      const entry = findArchivedRepEntry(repIdOrName);
      if (!entry || !entry.archivedAt || !isValidYearMonth(ym)) return 1;
      const archDate = String(entry.archivedAt).slice(0, 10);
      const archYm = archDate.slice(0, 7);
      if (!isValidYearMonth(archYm)) return 0;
      if (ym < archYm) return 1;
      if (ym > archYm) return 0;
      const archDay = parseInt(archDate.slice(8, 10), 10) || 1;
      const totalBiz = Math.max(1, countBusinessDaysInMonth(ym));
      const activeBiz = countBusinessDaysInMonth(ym, archDay);
      return Math.min(1, Math.max(0, activeBiz / totalBiz));
    }

    function getArchivedRepNameById(repId) {
      if (!repId) return '';
      const found = Object.values(archivedRepsStore || {}).find(entry => entry && String(entry.id) === String(repId));
      return found?.nom || '';
    }

    function findArchivedEntrepriseEntry(entIdOrName) {
      if (!entIdOrName) return null;
      const key = String(entIdOrName).trim().toLowerCase();
      return Object.values(archivedEntreprisesStore || {}).find(entry => {
        if (!entry) return false;
        if (entry.id && String(entry.id) === String(entIdOrName)) return true;
        if (entry.nom && String(entry.nom).trim().toLowerCase() === key) return true;
        return false;
      }) || null;
    }

    function isEntrepriseArchived(entIdOrName) {
      return Boolean(findArchivedEntrepriseEntry(entIdOrName));
    }

    function getEntrepriseArchiveMonthFactor(entIdOrName, ym) {
      const entry = findArchivedEntrepriseEntry(entIdOrName);
      if (!entry || !entry.archivedAt || !isValidYearMonth(ym)) return 1;
      const archDate = String(entry.archivedAt).slice(0, 10);
      const archYm = archDate.slice(0, 7);
      if (!isValidYearMonth(archYm)) return 0;
      if (ym < archYm) return 1;
      if (ym > archYm) return 0;
      const archDay = parseInt(archDate.slice(8, 10), 10) || 1;
      const totalBiz = Math.max(1, countBusinessDaysInMonth(ym));
      const activeBiz = countBusinessDaysInMonth(ym, archDay);
      return Math.min(1, Math.max(0, activeBiz / totalBiz));
    }

    function getArchivedEntrepriseNameById(entId) {
      if (!entId) return '';
      const found = Object.values(archivedEntreprisesStore || {}).find(entry => entry && String(entry.id) === String(entId));
      return found?.nom || '';
    }

    function resolveSaleArchivedRepName(v) {
      if (!v) return '';
      if (v.representant_id) {
        const byId = getArchivedRepNameById(v.representant_id);
        if (byId) return byId;
      }
      const sid = v.id ? String(v.id) : '';
      if (sid) {
        const bySaleId = Object.values(archivedRepsStore || {}).find(entry => Array.isArray(entry?.saleIds) && entry.saleIds.includes(sid));
        if (bySaleId?.nom) return bySaleId.nom;
      }
      const mTag = String(v.note || '').match(/\[REP:([^\]]+)\]/i);
      if (mTag && mTag[1]) return mTag[1].trim();
      // Fallback si la vente a representant_id === null et provient d'un représentant archivé (ex. Gabryel)
      if (v.representant_id === null || v.representant_id === undefined || v.representant_id === '') {
        const archivedList = Object.values(archivedRepsStore || {}).filter(e => e && e.nom);
        if (archivedList.length === 1) return archivedList[0].nom;
        const auditEvs = sid ? (saleAuditStore[sid] || []) : [];
        const creatorEv = auditEvs.find(ev => ev && ev.by && !state.representants.some(r => r.nom === ev.by));
        if (creatorEv?.by) return creatorEv.by;
        const activeNamesLow = new Set((state.representants || []).map(r => String(r?.nom || '').trim().toLowerCase()));
        const missingDefaultReps = DEFAULT_KPI_REPS.filter(n => !activeNamesLow.has(n.toLowerCase()));
        if (missingDefaultReps.length === 1) return missingDefaultReps[0];
      }
      return '';
    }

    function resolveSaleArchivedEntName(v) {
      if (!v) return '';
      if (v.entreprise_id) {
        const byId = getArchivedEntrepriseNameById(v.entreprise_id);
        if (byId) return byId;
      }
      const sid = v.id ? String(v.id) : '';
      if (sid) {
        const bySaleId = Object.values(archivedEntreprisesStore || {}).find(entry => Array.isArray(entry?.saleIds) && entry.saleIds.includes(sid));
        if (bySaleId?.nom) return bySaleId.nom;
      }
      const mTag = String(v.note || '').match(/\[ENT:([^\]]+)\]/i);
      if (mTag && mTag[1]) return mTag[1].trim();
      if (v.entreprise_id === null || v.entreprise_id === undefined || v.entreprise_id === '') {
        const archivedEnts = Object.values(archivedEntreprisesStore || {}).filter(e => e && e.nom);
        if (archivedEnts.length === 1) return archivedEnts[0].nom;
      }
      return '';
    }

    function getActiveKpiReps() {
      return ALL_KPI_REPS.filter(rn => !isRepArchived(rn));
    }

    function syncAllKpiRepsFromState() {
      const seen = new Set();
      const merged = [];
      (state.representants || []).forEach(r => {
        const nom = String(r?.nom || '').trim();
        if (nom && !isRepArchived(nom) && !seen.has(nom)) {
          seen.add(nom);
          merged.push(nom);
        }
      });
      DEFAULT_KPI_REPS.forEach(nom => {
        if (!isRepArchived(nom) && !seen.has(nom)) {
          seen.add(nom);
          merged.push(nom);
        }
      });
      Object.values(archivedRepsStore || {}).forEach(entry => {
        const nom = String(entry?.nom || '').trim();
        if (nom && !seen.has(nom)) {
          seen.add(nom);
          merged.push(nom);
        }
      });
      ALL_KPI_REPS = merged;
      const activeRepsList = getActiveKpiReps();

      // Synchroniser aussi toutes les listes déroulantes de représentants dans le Tableau KPI (uniquement les actifs)
      const kpiSelRep = document.getElementById('kpi-select-rep');
      if (kpiSelRep) {
        const cur = kpiSelRep.value || 'ALL';
        const archivedWithHistory = Object.values(archivedRepsStore || {}).map(e => String(e?.nom || '').trim()).filter(n => n && !activeRepsList.includes(n));
        kpiSelRep.innerHTML = `<option value="ALL">👥 Toute l'équipe</option>` +
          activeRepsList.map(n => `<option value="${esc(n)}">${esc(n === 'Jean-Sébastien' ? 'Jean-Sébastien (J-S)' : n)}</option>`).join('') +
          (archivedWithHistory.length ? `<optgroup label="Anciens membres (Historique)">${archivedWithHistory.map(n => `<option value="${esc(n)}">${esc(n)} (Archivé)</option>`).join('')}</optgroup>` : '');
        const allAllowed = ['ALL', ...activeRepsList, ...archivedWithHistory];
        kpiSelRep.value = allAllowed.includes(cur) ? cur : 'ALL';
      }
      ['kpi-edit-rep', 'rep-target-select'].forEach(selId => {
        const el = document.getElementById(selId);
        if (!el) return;
        const cur = el.value;
        el.innerHTML = activeRepsList.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
        if (cur && activeRepsList.includes(cur)) el.value = cur;
      });
      const targetRepSel = document.getElementById('target-rep-select');
      if (targetRepSel) {
        const cur = targetRepSel.value || 'ALL';
        targetRepSel.innerHTML = `<option value="ALL">Toute l'équipe</option>` +
          activeRepsList.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
        targetRepSel.value = (cur === 'ALL' || activeRepsList.includes(cur)) ? cur : 'ALL';
      }

      const kpiSelEnt = document.getElementById('kpi-select-ent');
      if (kpiSelEnt) {
        const curEnt = kpiSelEnt.value || 'ALL';
        const activeEnts = Array.from(new Set([
          ...['Toitex', 'MonSpray', 'VerreVDM', 'Groupe Diamant Pro', 'MaClim'],
          ...(state.entreprises || []).map(e => String(e?.nom || '').trim())
        ].filter(n => n && !isEntrepriseArchived(n))));
        const archivedEnts = Object.values(archivedEntreprisesStore || {})
          .map(e => String(e?.nom || '').trim())
          .filter(n => n && !activeEnts.includes(n));
        kpiSelEnt.innerHTML = `<option value="ALL">🏢 Toutes les entreprises</option>` +
          activeEnts.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('') +
          (archivedEnts.length ? `<optgroup label="Anciennes entreprises (Historique)">${archivedEnts.map(n => `<option value="${esc(n)}">${esc(n)} (Archivée)</option>`).join('')}</optgroup>` : '');
        const allowedEnts = ['ALL', ...activeEnts, ...archivedEnts];
        kpiSelEnt.value = allowedEnts.includes(curEnt) ? curEnt : 'ALL';
      }
    }
    const isValidYearMonth = (ym) => typeof ym === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(ym.trim());

    let kpiStore = {};
    let kpiHebdoRows = [];
    let condensedBaselineStore = lsGetJson('korpo_kpi_condensed_v1', '{}');
    let monthlyRdvOverrides = lsGetJson('korpo_kpi_monthly_rdv_v1', '{}');
    let teamKpiSnapshotStore = lsGetJson('korpo_kpi_team_snapshot_v1', '{}');
    let lastSyncedKpiSnapshotHashes = {};
    let kpiSnapshotSyncTimer = null;

    function saveCondensedBaselineStore() {
      lsSet('korpo_kpi_condensed_v1', JSON.stringify(condensedBaselineStore));
    }

    let dailyRdvLogsStore = lsGetJson('korpo_daily_rdv_v1', '{}');

    function saveMonthlyRdvOverrides() {
      lsSet('korpo_kpi_monthly_rdv_v1', JSON.stringify(monthlyRdvOverrides));
    }

    function saveDailyRdvLogsStore() {
      lsSet('korpo_daily_rdv_v1', JSON.stringify(dailyRdvLogsStore));
    }

    async function persistDailyRdvToCloud(dateStr, repName, entryObj) {
      if (!sb || !currentProfile) return;
      const key = `${dateStr}__${repName}`;
      await safeUpsertKpiHebdoRow({
        mois_commission: key,
        semaine_index: -16,
        representant_nom: JSON.stringify(entryObj),
        booke: Number(entryObj.booke || 0),
        rdv_realise: Number(entryObj.rdv || 0),
        updated_at: new Date().toISOString()
      });
    }

    function getActiveDailyRdvRepName() {
      if (!currentProfile) return '';
      return resolveKpiRepName(currentProfile.nom || '') || String(currentProfile.nom || '').trim();
    }

    function getTodayDailyRdvEntry(repName = getActiveDailyRdvRepName()) {
      const todayKey = localYmd(new Date());
      const entry = dailyRdvLogsStore[`${todayKey}__${repName}`];
      return {
        dateStr: todayKey,
        booke: Math.max(0, Number(entry?.booke || 0)),
        rdv: Math.max(0, Number(entry?.rdv || 0))
      };
    }

    function renderDailyRdvTrackerCard() {
      const card = document.getElementById('daily-rdv-tracker-card');
      if (!card || !currentProfile) return;
      const repName = getActiveDailyRdvRepName();
      if (!repName) {
        card.classList.add('hidden');
        return;
      }
      card.classList.remove('hidden');
      const todayData = getTodayDailyRdvEntry(repName);
      const badgeEl = document.getElementById('daily-rdv-date-badge');
      if (badgeEl) {
        badgeEl.textContent = `Aujourd'hui (${formatDateLabelFr(todayData.dateStr)})`;
      }
      const bookeIn = document.getElementById('daily-rdv-booke-input');
      const rdvIn = document.getElementById('daily-rdv-realise-input');
      if (bookeIn && document.activeElement !== bookeIn) bookeIn.value = String(todayData.booke);
      if (rdvIn && document.activeElement !== rdvIn) rdvIn.value = String(todayData.rdv);

      // Cumul du mois calculé STRICTEMENT pour le représentant connecté (ses propres RDV bookés & réalisés du mois)
      const ym = todayData.dateStr.slice(0, 7);
      const repNorm = resolveKpiRepName(repName) || repName;
      let monthBooke = 0;
      let monthRdv = 0;
      let hasManualMonthOverride = false;

      Object.entries(monthlyRdvOverrides || {}).forEach(([k, rdvOv]) => {
        const [kYm, kRep] = k.split('_');
        if (kYm === ym && (resolveKpiRepName(kRep) || kRep) === repNorm && rdvOv) {
          monthBooke += Number(rdvOv.booke || 0);
          monthRdv += Number(rdvOv.rdv || 0);
          hasManualMonthOverride = true;
        }
      });

      if (!hasManualMonthOverride) {
        (kpiHebdoRows || []).forEach(row => {
          const wIdx = Number(row.semaine_index);
          if (wIdx >= 0 && wIdx < 4 && row.mois_commission === ym) {
            const rNorm = resolveKpiRepName(row.representant_nom) || String(row.representant_nom || '').trim();
            if (rNorm === repNorm) {
              monthBooke += Number(row.booke || 0);
              monthRdv += Number(row.rdv_realise || 0);
            }
          }
        });
      }

      const condEntry = condensedBaselineStore?.[ym]?.[repNorm];
      if (condEntry && typeof condEntry === 'object') {
        monthBooke += Number(condEntry.booke || 0);
        monthRdv += Number(condEntry.rdv || 0);
      }

      Object.entries(dailyRdvLogsStore || {}).forEach(([key, dEntry]) => {
        if (!dEntry || typeof dEntry !== 'object') return;
        const parts = key.split('__');
        const dStr = dEntry.date || parts[0] || '';
        const rNorm = resolveKpiRepName(dEntry.rep || parts[1] || '') || String(dEntry.rep || parts[1] || '').trim();
        if (dStr.slice(0, 7) === ym && rNorm === repNorm) {
          monthBooke += Number(dEntry.booke || 0);
          monthRdv += Number(dEntry.rdv || 0);
        }
      });

      const sumEl = document.getElementById('daily-rdv-month-summary');
      if (sumEl) {
        sumEl.textContent = `${Math.max(0, monthBooke)} booké(s) • ${Math.max(0, monthRdv)} réalisé(s)`;
      }
    }

    async function saveTodayDailyRdvValues(newBooke, newRdv) {
      if (!currentProfile) return;
      const repName = getActiveDailyRdvRepName();
      if (!repName) return;
      const todayStr = localYmd(new Date());
      const safeBooke = Math.max(0, Math.round(Number(newBooke) || 0));
      const safeRdv = Math.max(0, Math.round(Number(newRdv) || 0));
      const nowIso = new Date().toISOString();

      const payload = {
        date: todayStr,
        rep: repName,
        booke: safeBooke,
        rdv: safeRdv,
        updatedAt: nowIso
      };
      dailyRdvLogsStore[`${todayStr}__${repName}`] = payload;
      saveDailyRdvLogsStore();

      rebuildKpiStore();
      renderDailyRdvTrackerCard();
      korpoSafe('renderKpiDashboard', () => renderKpiDashboard());
      korpoSafe('renderOverviewDashboard', () => renderOverviewDashboard());

      await persistDailyRdvToCloud(todayStr, repName, payload);
      toast(`Rendez-vous du jour enregistrés (${safeBooke} bookés, ${safeRdv} réalisés) ✓`);
    }

    window.adjustDailyRdvCounter = async (field, delta) => {
      const cur = getTodayDailyRdvEntry();
      const nextBooke = field === 'booke' ? Math.max(0, cur.booke + delta) : cur.booke;
      const nextRdv = field === 'rdv' ? Math.max(0, cur.rdv + delta) : cur.rdv;
      await saveTodayDailyRdvValues(nextBooke, nextRdv);
    };

    window.setDailyRdvCounterFromInput = async (field, rawVal) => {
      const cur = getTodayDailyRdvEntry();
      const parsed = Math.max(0, Math.round(parseFloat(rawVal) || 0));
      const nextBooke = field === 'booke' ? parsed : cur.booke;
      const nextRdv = field === 'rdv' ? parsed : cur.rdv;
      await saveTodayDailyRdvValues(nextBooke, nextRdv);
    };

    // Vérification automatique du passage à minuit (00:00) pour remettre les compteurs du jour à 0
    let _lastTrackedDailyRdvDate = localYmd(new Date());
    setInterval(() => {
      const nowYmd = localYmd(new Date());
      if (nowYmd !== _lastTrackedDailyRdvDate) {
        _lastTrackedDailyRdvDate = nowYmd;
        if (typeof currentDateStr !== 'undefined') currentDateStr = nowYmd;
        if (typeof currentMonthStr !== 'undefined') currentMonthStr = nowYmd.slice(0, 7);
        rebuildKpiStore();
        renderDailyRdvTrackerCard();
        korpoSafe('renderKpiDashboard', () => renderKpiDashboard());
      }
    }, 30000);

    function hasActiveCondensedBaseline() {
      if (!condensedBaselineStore || typeof condensedBaselineStore !== 'object') return false;
      return Object.keys(condensedBaselineStore).some(ym => {
        if (!isValidYearMonth(ym)) return false;
        const m = condensedBaselineStore[ym];
        return m && typeof m === 'object' && Object.keys(m).some(k => !k.startsWith('_'));
      });
    }

    function normalizeKpiStoreReps() {
      if (!kpiStore || typeof kpiStore !== 'object') kpiStore = {};
      Object.keys(kpiStore).forEach(ym => {
        if (!isValidYearMonth(ym)) {
          delete kpiStore[ym];
          return;
        }
        const mObj = kpiStore[ym];
        if (!mObj || typeof mObj !== 'object') {
          delete kpiStore[ym];
          return;
        }
        const nw = mObj.num_weeks || 4;
        if (!mObj.reps || typeof mObj.reps !== 'object') mObj.reps = {};
        if (!mObj.team || typeof mObj.team !== 'object') {
          mObj.team = {
            'Booké': { weeks: Array(nw).fill(0), cumul: 0, objectif: 200 },
            'RDV RÉA': { weeks: Array(nw).fill(0), cumul: 0, objectif: 150 },
            'VENTE OTS': { weeks: Array(nw).fill(0), cumul: 0, objectif: 27 },
            'VENTE SUIVI': { weeks: Array(nw).fill(0), cumul: 0, objectif: 49 },
            'VENTE TOTAL': { weeks: Array(nw).fill(0), cumul: 0, objectif: 76 },
            'VENTE $': { weeks: Array(nw).fill(0), cumul: 0, objectif: 568000 }
          };
        }
        if (!mObj.entreprises || typeof mObj.entreprises !== 'object') mObj.entreprises = {};
        ALL_KPI_REPS.forEach(rn => {
          if (!mObj.reps[rn]) {
            mObj.reps[rn] = {
              'Booké': { weeks: Array(nw).fill(0), cumul: 0, objectif: 80 },
              'RDV Réalisé': { weeks: Array(nw).fill(0), cumul: 0, objectif: 60 },
              'Ventes OTS': { weeks: Array(nw).fill(0), cumul: 0, objectif: 10 },
              'Ventes SUIVI': { weeks: Array(nw).fill(0), cumul: 0, objectif: 20 },
              'Vente $': { weeks: Array(nw).fill(0), cumul: 0, objectif: 150000 },
              '% Close': { weeks: Array(nw).fill(0), cumul: 0, objectif: 35 }
            };
          } else {
            ['Booké', 'RDV Réalisé', 'Ventes OTS', 'Ventes SUIVI', 'Vente $', '% Close'].forEach(mk => {
              if (!mObj.reps[rn][mk]) {
                mObj.reps[rn][mk] = { weeks: Array(nw).fill(0), cumul: 0, objectif: 0 };
              }
            });
          }
        });
        Object.values(mObj.entreprises || {}).forEach(eObj => {
          if (!eObj.reps || typeof eObj.reps !== 'object') eObj.reps = {};
          const ew = eObj.total?.weeks?.length || nw;
          ALL_KPI_REPS.forEach(rn => {
            if (!eObj.reps[rn]) {
              eObj.reps[rn] = { weeks: Array(ew).fill(0), cumul: 0, objectif: 0 };
            }
          });
        });
      });
    }

    async function safeUpsertKpiHebdoRow(rowObj) {
      if (!sb || !currentProfile) return { error: null };
      if (Number(rowObj.semaine_index) >= -1) {
        try {
          const upRes = await sb.from('kpi_hebdo').upsert(rowObj, {
            onConflict: 'mois_commission,semaine_index,representant_nom'
          });
          if (!upRes.error) return upRes;
        } catch (e) {}
      }

      try {
        let q = sb.from('kpi_hebdo').select('id').eq('mois_commission', rowObj.mois_commission).eq('semaine_index', rowObj.semaine_index);
        if (Number(rowObj.semaine_index) >= -1) {
          q = q.eq('representant_nom', rowObj.representant_nom);
        }
        const { data: existingRows } = await q.limit(1);
        if (existingRows && existingRows.length > 0) {
          return await sb.from('kpi_hebdo').update({
            representant_nom: rowObj.representant_nom,
            booke: rowObj.booke,
            rdv_realise: rowObj.rdv_realise,
            updated_at: rowObj.updated_at || new Date().toISOString()
          }).eq('id', existingRows[0].id);
        } else {
          return await sb.from('kpi_hebdo').insert(rowObj);
        }
      } catch (err) {
        return { error: err };
      }
    }

    async function persistCondensedEntryToCloud(ym, repName, entryObj) {
      if (!sb || !currentProfile) return;
      const key = `${ym}__${repName}`;
      await safeUpsertKpiHebdoRow({
        mois_commission: key,
        semaine_index: -9,
        representant_nom: JSON.stringify(entryObj),
        booke: Number(entryObj.booke || 0),
        rdv_realise: Number(entryObj.rdv || 0),
        updated_at: new Date().toISOString()
      });
    }

    async function persistMonthlyRdvToCloud(ym, repName, rdvObj) {
      if (!sb || !currentProfile) return;
      const key = `${ym}_${repName}`;
      await safeUpsertKpiHebdoRow({
        mois_commission: key,
        semaine_index: -10,
        representant_nom: JSON.stringify(rdvObj),
        booke: Number(rdvObj.booke || 0),
        rdv_realise: Number(rdvObj.rdv || 0),
        updated_at: new Date().toISOString()
      });
    }

