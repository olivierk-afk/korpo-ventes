    // =========================================================================
    let parsedCondensedRows = []; // [{ ym, rep, booke, rdv, ots, suivi, dollars }]

    const kpiImportModal = document.getElementById('kpi-import-modal');
    document.getElementById('btn-kpi-import-open')?.addEventListener('click', () => {
      if (currentProfile?.role !== 'admin') return;
      kpiImportModal.classList.remove('hidden');
    });
    document.getElementById('btn-close-kpi-import')?.addEventListener('click', () => {
      kpiImportModal.classList.add('hidden');
    });
    kpiImportModal?.addEventListener('click', (e) => {
      if (e.target === kpiImportModal) kpiImportModal.classList.add('hidden');
    });

    document.getElementById('btn-download-kpi-template')?.addEventListener('click', () => {
      const sample = [
        ['Periode', 'Representant', 'RDV_Bookes', 'RDV_Realises', 'Ventes_OTS', 'Ventes_Suivi', 'Ventes_Dollars'],
        ['2026-03', 'Olivier', 13, 13, 2, 3, 50165],
        ['2026-03', 'Jean-Sébastien', 32, 28, 5, 4, 82559],
        ['2026-03', 'Gabryel', 31, 31, 6, 4, 46480],
        ['2026-04', 'Olivier', 31, 24, 7, 4, 164870],
        ['2026-04', 'Jean-Sébastien', 66, 62, 9, 15, 232152],
        ['2026-04', 'Gabryel', 74, 68, 13, 19, 189688]
      ];
      const csv = sample.map(r => r.join(',')).join('\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
      a.download = 'modele-fichier-condense-korpo.csv';
      a.click();
    });

    function normalizeImportedRepName(raw) {
      if (!raw) return null;
      const simplify = x => String(x).trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
      const s = simplify(raw);
      // Le nom exact d'un membre passe avant les raccourcis (ex. « Samuel Roy » n'est pas « Samuel »)
      const exactRep = ALL_KPI_REPS.find(rn => simplify(rn) === s);
      if (exactRep) return exactRep;
      if (s.includes('olivier')) return 'Olivier';
      if (s.includes('jean') || s === 'j-s' || s === 'js') return 'Jean-Sébastien';
      if (s.includes('gabryel') || s.includes('gabriel')) return 'Gabryel';
      if (s.includes('samuel')) return 'Samuel';
      if (s.includes('alexandre') || s === 'alex') return 'Alexandre';
      return null;
    }

    function normalizeImportedMetricName(raw) {
      if (!raw) return null;
      const s = String(raw).trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
      if (s.includes('vente total') || s.includes('ventes total')) return null;
      if (s === 'booke' || s.includes('book')) return 'booke';
      if (s.includes('rdv') && (s.includes('rea') || s.includes('fait') || s.includes('comple'))) return 'rdv';
      if (s.includes('ots')) return 'ots';
      if (s.includes('suivi')) return 'suivi';
      if (s.includes('vente') && (s.includes('$') || s.includes('dol') || s.includes('vol') || s.includes('ca'))) return 'dollars';
      return null;
    }

    function parseSheetNameToYm(sheetName, fallbackYear = String(new Date().getFullYear())) {
      const s = String(sheetName || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
      if (/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) return s;
      const yearMatch = s.match(/(20\d{2})/);
      const year = yearMatch ? yearMatch[1] : fallbackYear;
      const monthMap = {
        'janvier': '01', 'jan': '01', 'fevrier': '02', 'fev': '02', 'mars': '03', 'mar': '03',
        'avril': '04', 'avr': '04', 'mai': '05', 'juin': '06', 'juillet': '07', 'juil': '07',
        'aout': '08', 'septembre': '09', 'sept': '09', 'sep': '09', 'octobre': '10', 'oct': '10',
        'novembre': '11', 'nov': '11', 'decembre': '12', 'dec': '12'
      };
      for (const [k, v] of Object.entries(monthMap)) {
        if (s.includes(k)) return `${year}-${v}`;
      }
      return null;
    }

    function cleanNumCell(val) {
      if (val === null || val === undefined || val === '') return 0;
      if (typeof val === 'number') return Math.round(val * 100) / 100;
      const n = parseAmount(val);
      return isNaN(n) ? 0 : Math.round(n * 100) / 100;
    }

    function parseCondensedSheetToRecords(aoa, sheetName, fallbackYear = String(new Date().getFullYear())) {
      const map = new Map(); // key: `${ym}__${rep}` -> { ym, rep, booke, rdv, ots, suivi, dollars }
      const getRec = (ym, rep) => {
        const k = `${ym}__${rep}`;
        if (!map.has(k)) {
          map.set(k, { ym, rep, booke: 0, rdv: 0, ots: 0, suivi: 0, dollars: 0 });
        }
        return map.get(k);
      };

      const sheetRep = normalizeImportedRepName(sheetName);
      const sheetYm = parseSheetNameToYm(sheetName, fallbackYear);

      let currentRep = sheetRep || null;
      let currentYm = sheetYm || null;
      let monthCols = []; // [{ idx, ym }]
      let metricCols = {}; // { booke: idx, rdv: idx, ots: idx, suivi: idx, dollars: idx }
      let skipPartnerSection = false;

      for (let r = 0; r < aoa.length; r++) {
        const row = aoa[r] || [];
        const nonEmpty = row.map((c, idx) => ({ val: String(c ?? '').trim(), idx })).filter(x => x.val !== '');
        if (!nonEmpty.length) continue;

        // 1. Format CSV condensé direct (1 ligne = Periode, Representant, Booke, RDV, OTS, Suivi, Dollars)
        if (nonEmpty.length >= 6) {
          const ymDirect = parseSheetNameToYm(nonEmpty[0].val, fallbackYear);
          const repDirect = normalizeImportedRepName(nonEmpty[1].val);
          if (ymDirect && repDirect && !normalizeImportedMetricName(nonEmpty[2].val)) {
            const c0 = nonEmpty[0].idx;
            const rec = getRec(ymDirect, repDirect);
            rec.booke = cleanNumCell(row[c0 + 2]);
            rec.rdv = cleanNumCell(row[c0 + 3]);
            rec.ots = cleanNumCell(row[c0 + 4]);
            rec.suivi = cleanNumCell(row[c0 + 5]);
            rec.dollars = cleanNumCell(row[c0 + 6]);
            continue;
          }
        }

        // 2. Format CSV Korpo exporté (Periode, Representant, Indicateur, ..., Cumul)
        if (nonEmpty.length >= 4) {
          const ymFlat = parseSheetNameToYm(nonEmpty[0].val, fallbackYear);
          const repFlat = normalizeImportedRepName(nonEmpty[1].val);
          const metFlat = normalizeImportedMetricName(nonEmpty[2].val);
          if (ymFlat && repFlat && metFlat) {
            const c0 = nonEmpty[0].idx;
            const rec = getRec(ymFlat, repFlat);
            // Prendre la colonne Cumul (index +8) si présente, sinon la 4e colonne (index +3)
            const valCell = (row[c0 + 8] !== undefined && String(row[c0 + 8]).trim() !== '') ? row[c0 + 8] : row[c0 + 3];
            rec[metFlat] = cleanNumCell(valCell);
            continue;
          }
        }

        // 3. Détecter une ligne d'en-tête avec les MOIS en colonnes (Mars, Avril, Mai...)
        const rowMonthCols = [];
        nonEmpty.forEach(cell => {
          const ymCol = parseSheetNameToYm(cell.val, fallbackYear);
          if (ymCol && !normalizeImportedRepName(cell.val) && !normalizeImportedMetricName(cell.val)) {
            rowMonthCols.push({ idx: cell.idx, ym: ymCol });
          }
        });
        if (rowMonthCols.length >= 2) {
          monthCols = rowMonthCols;
          metricCols = {};
          skipPartnerSection = false;
          const repOnHeader = nonEmpty.map(c => normalizeImportedRepName(c.val)).find(Boolean);
          if (repOnHeader) currentRep = repOnHeader;
          continue;
        }

        // 4. Détecter une ligne d'en-tête avec les INDICATEURS en colonnes (Booké, RDV Réalisé, OTS, Suivi, Vente $)
        const detectedMetricHeaders = {};
        nonEmpty.forEach(cell => {
          const mk = normalizeImportedMetricName(cell.val);
          if (mk && detectedMetricHeaders[mk] === undefined) {
            detectedMetricHeaders[mk] = cell.idx;
          }
        });
        if (Object.keys(detectedMetricHeaders).length >= 3) {
          metricCols = detectedMetricHeaders;
          monthCols = [];
          skipPartnerSection = false;
          const repOnHeader = nonEmpty.map(c => normalizeImportedRepName(c.val)).find(Boolean);
          if (repOnHeader) currentRep = repOnHeader;
          continue;
        }

        const firstLow = nonEmpty[0].val.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

        // Ignorer les blocs récapitulatifs d'équipe ou entreprises
        if (
          firstLow.includes('total equipe') ||
          firstLow.includes('equipe') ||
          firstLow.includes('partenaire') ||
          firstLow.includes('compagnie') ||
          firstLow.includes('toitex') ||
          firstLow.includes('maclim') ||
          firstLow.includes('monspray') ||
          firstLow.includes('verrevdm') ||
          firstLow.includes('diamant')
        ) {
          skipPartnerSection = true;
          currentRep = null;
          continue;
        }

        // Détecter un titre de représentant sur une ligne dédiée
        if (nonEmpty.length <= 2) {
          const repTitle = normalizeImportedRepName(nonEmpty[0].val);
          if (repTitle && !normalizeImportedMetricName(nonEmpty[0].val)) {
            currentRep = repTitle;
            skipPartnerSection = false;
            continue;
          }
          const ymTitle = parseSheetNameToYm(nonEmpty[0].val, fallbackYear);
          if (ymTitle && Object.keys(metricCols).length >= 3) {
            currentYm = ymTitle;
            continue;
          }
        }

        if (skipPartnerSection) continue;

        // Cas Layout A : Mois en colonnes (`monthCols.length >= 2`), Indicateur en ligne
        if (monthCols.length >= 2) {
          const inlineRep = nonEmpty.length >= 3 ? normalizeImportedRepName(nonEmpty[0].val) : null;
          const activeRep = inlineRep || currentRep;
          const metricStr = inlineRep ? nonEmpty[1]?.val : nonEmpty[0]?.val;
          const mk = normalizeImportedMetricName(metricStr);
          if (activeRep && mk) {
            monthCols.forEach(mc => {
              const rec = getRec(mc.ym, activeRep);
              rec[mk] = cleanNumCell(row[mc.idx]);
            });
          }
          continue;
        }

        // Cas Layout B : Indicateurs en colonnes (`Object.keys(metricCols).length >= 3`), Mois (ou Rep) en ligne
        if (Object.keys(metricCols).length >= 3) {
          const inlineRep = nonEmpty.map(c => normalizeImportedRepName(c.val)).find(Boolean);
          const inlineYm = nonEmpty.map(c => parseSheetNameToYm(c.val, fallbackYear)).find(Boolean);
          const activeRep = inlineRep || currentRep;
          const activeYm = inlineYm || currentYm;
          if (activeRep && activeYm) {
            const rec = getRec(activeYm, activeRep);
            Object.entries(metricCols).forEach(([mk, cIdx]) => {
              rec[mk] = cleanNumCell(row[cIdx]);
            });
          }
        }
      }

      return Array.from(map.values()).filter(r =>
        r.booke > 0 || r.rdv > 0 || r.ots > 0 || r.suivi > 0 || r.dollars > 0
      );
    }

    function showCondensedImportPreview() {
      const box = document.getElementById('kpi-import-preview-box');
      const tbody = document.getElementById('tbody-kpi-import-preview');
      const sumEl = document.getElementById('kpi-import-summary');

      if (!parsedCondensedRows.length) {
        box.classList.add('hidden');
        return false;
      }

      parsedCondensedRows.sort((a, b) => a.ym.localeCompare(b.ym) || a.rep.localeCompare(b.rep));
      const monthsCount = new Set(parsedCondensedRows.map(r => r.ym)).size;
      const repsCount = new Set(parsedCondensedRows.map(r => r.rep)).size;
      sumEl.textContent = `${parsedCondensedRows.length} ligne(s) détectée(s) (${monthsCount} mois • ${repsCount} représentant(s))`;

      tbody.innerHTML = parsedCondensedRows.map((r, idx) => `
        <tr class="hover:bg-slate-50">
          <td class="py-2 px-3 font-bold text-slate-800">${esc(r.ym)}</td>
          <td class="py-2 px-3 font-semibold text-indigo-700">${esc(r.rep)}</td>
          <td class="py-2 px-3 text-center">
            <input type="number" min="0" value="${esc(r.booke)}" onchange="parsedCondensedRows[${idx}].booke = parseFloat(this.value) || 0" class="w-16 px-1.5 py-0.5 text-center font-bold bg-slate-50 border border-slate-200 rounded-md tabular-nums" />
          </td>
          <td class="py-2 px-3 text-center">
            <input type="number" min="0" value="${esc(r.rdv)}" onchange="parsedCondensedRows[${idx}].rdv = parseFloat(this.value) || 0" class="w-16 px-1.5 py-0.5 text-center font-bold bg-slate-50 border border-slate-200 rounded-md tabular-nums" />
          </td>
          <td class="py-2 px-3 text-center">
            <input type="number" min="0" value="${esc(r.ots)}" onchange="parsedCondensedRows[${idx}].ots = parseFloat(this.value) || 0" class="w-16 px-1.5 py-0.5 text-center font-extrabold text-sky-700 bg-sky-50/50 border border-sky-200 rounded-md tabular-nums" />
          </td>
          <td class="py-2 px-3 text-center">
            <input type="number" min="0" value="${esc(r.suivi)}" onchange="parsedCondensedRows[${idx}].suivi = parseFloat(this.value) || 0" class="w-16 px-1.5 py-0.5 text-center font-extrabold text-purple-700 bg-purple-50/50 border border-purple-200 rounded-md tabular-nums" />
          </td>
          <td class="py-2 px-3 text-right">
            <input type="number" step="0.01" min="0" value="${esc(r.dollars)}" onchange="parsedCondensedRows[${idx}].dollars = parseFloat(this.value) || 0" class="w-28 px-2 py-0.5 text-right font-extrabold text-slate-900 bg-slate-50 border border-slate-200 rounded-md tabular-nums" />
          </td>
        </tr>
      `).join('');

      box.classList.remove('hidden');
      return true;
    }

    document.getElementById('kpi-import-file-input')?.addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      parsedCondensedRows = [];

      try {
        const ext = file.name.split('.').pop().toLowerCase();
        const selYear = document.getElementById('kpi-import-default-year')?.value || String(new Date().getFullYear());
        const fileYearMatch = file.name.match(/(20\d{2})/);
        const fallbackYear = fileYearMatch ? fileYearMatch[1] : selYear;

        const mergedMap = new Map();
        const mergeRows = (rows) => {
          rows.forEach(r => {
            const k = `${r.ym}__${r.rep}`;
            mergedMap.set(k, { ...r });
          });
        };

        if (ext === 'xlsx' || ext === 'xls') {
          await ensureXlsxLoaded();
          const buf = await file.arrayBuffer();
          const wb = XLSX.read(buf, { type: 'array' });
          wb.SheetNames.forEach(sName => {
            const aoa = XLSX.utils.sheet_to_json(wb.Sheets[sName], { header: 1, defval: '' });
            const sheetRecs = parseCondensedSheetToRecords(aoa, sName, fallbackYear);
            mergeRows(sheetRecs);
          });
        } else {
          const text = await file.text();
          const lines = text.split(/\r?\n/).filter(l => l.trim());
          const sep = lines[0]?.includes(';') ? ';' : ',';
          const aoa = lines.map(l => parseCsvLine(l, sep));
          const csvRecs = parseCondensedSheetToRecords(aoa, file.name, fallbackYear);
          mergeRows(csvRecs);
        }

        parsedCondensedRows = Array.from(mergedMap.values());
        if (!showCondensedImportPreview()) {
          return toast('Aucune donnée reconnue dans ce fichier condensé. Vérifiez que les noms des mois et des représentants sont lisibles.', 'error');
        }
        toast(`${parsedCondensedRows.length} ligne(s) du fichier condensé prêtes à enregistrer ✓`);
      } catch (err) {
        toast('Erreur de lecture du fichier : ' + err.message, 'error');
      } finally {
        e.target.value = '';
      }
    });

    document.getElementById('btn-confirm-kpi-import')?.addEventListener('click', async () => {
      if (currentProfile?.role !== 'admin') return toast('Action réservée aux administrateurs.', 'error');
      if (!parsedCondensedRows.length) return;
      const btn = document.getElementById('btn-confirm-kpi-import');
      btn.disabled = true;
      btn.textContent = 'Enregistrement en cours...';

      try {
        const replaceAll = document.getElementById('kpi-import-replace-all')?.checked;
        if (replaceAll) {
          condensedBaselineStore = {};
          if (sb && currentProfile) {
            try {
              await sb.from('kpi_hebdo').delete().eq('semaine_index', -9);
            } catch (e) {}
          }
        }

        const nowIso = new Date().toISOString();
        const impactedMonths = new Set();

        for (const r of parsedCondensedRows) {
          if (!isValidYearMonth(r.ym) || !r.rep) continue;
          impactedMonths.add(r.ym);
          if (!condensedBaselineStore[r.ym]) condensedBaselineStore[r.ym] = {};
          const entryObj = {
            booke: Number(r.booke || 0),
            rdv: Number(r.rdv || 0),
            ots: Number(r.ots || 0),
            suivi: Number(r.suivi || 0),
            dollars: Math.round(Number(r.dollars || 0) * 100) / 100,
            updatedAt: nowIso
          };
          condensedBaselineStore[r.ym][r.rep] = entryObj;
          await persistCondensedEntryToCloud(r.ym, r.rep, entryObj);
        }

        saveCondensedBaselineStore();
        rebuildKpiStore();
        kpiImportModal.classList.add('hidden');
        document.getElementById('kpi-import-preview-box').classList.add('hidden');
        korpoSafe('renderKpiDashboard', () => renderKpiDashboard());
        renderExecutiveForecast();
      renderFutureMonthsBreakdown();
        toast(`Fichier condensé enregistré sur ${impactedMonths.size} mois ! Vos futures ventes s'y ajouteront automatiquement ✓`);
      } catch (err) {
        toast('Erreur lors de l’enregistrement : ' + err.message, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = '✓ Enregistrer ce fichier condensé comme base KPI';
      }
    });

    window.switchKpiImportTab = (tabName) => {
      ['file', 'grid'].forEach(t => {
        const view = document.getElementById(`kpi-import-view-${t}`);
        const btn = document.getElementById(`kpi-modal-tab-${t}`);
        const active = t === tabName;
        if (view) view.classList.toggle('hidden', !active);
        if (btn) {
          btn.classList.toggle('border-indigo-600', active);
          btn.classList.toggle('text-indigo-700', active);
          btn.classList.toggle('bg-white', active);
          btn.classList.toggle('border-transparent', !active);
          btn.classList.toggle('text-slate-600', !active);
        }
      });
      if (tabName === 'grid') {
        populateKpiDirectGridMonths();
        renderKpiDirectGrid();
      }
    };

    function populateKpiDirectGridMonths() {
      const sel = document.getElementById('kpi-grid-month-select');
      if (!sel) return;
      const curMain = document.getElementById('kpi-select-month')?.value;
      const months = Object.keys(kpiStore).filter(isValidYearMonth).sort().reverse();
      sel.innerHTML = months.map(ym => `<option value="${ym}">${esc(kpiStore[ym].label)}</option>`).join('');
      if (curMain && !curMain.startsWith('YEAR_') && months.includes(curMain)) {
        sel.value = curMain;
      }
    }

    function renderKpiDirectGrid() {
      const ym = document.getElementById('kpi-grid-month-select')?.value || currentMonthStr;
      ensureKpiMonthStructure(ym);
      const tbody = document.getElementById('tbody-kpi-direct-grid');
      if (!tbody) return;

      tbody.innerHTML = ALL_KPI_REPS.map(rn => {
        const base = condensedBaselineStore[ym]?.[rn] || { booke: 0, rdv: 0, ots: 0, suivi: 0, dollars: 0 };
        const appSalesDol = (state.ventes || [])
          .filter(v => {
            if (getSaleStatsMonth(v) !== ym) return false;
            const rObj = state.representants.find(r => String(r.id) === String(v.representant_id));
            return resolveKpiRepName(rObj?.nom || v.rep_nom || '') === rn;
          })
          .reduce((s, v) => s + Number(v.valeur || 0), 0);

        return `
          <tr class="hover:bg-slate-50" data-rep="${esc(rn)}">
            <td class="py-2.5 px-4 font-bold text-slate-900">${esc(rn)}</td>
            <td class="py-2 px-3 text-center">
              <input type="number" min="0" data-field="booke" value="${Number(base.booke || 0)}" class="w-16 px-2 py-1 text-center font-bold bg-slate-50 border border-slate-200 rounded-lg tabular-nums" />
            </td>
            <td class="py-2 px-3 text-center">
              <input type="number" min="0" data-field="rdv" value="${Number(base.rdv || 0)}" class="w-16 px-2 py-1 text-center font-bold bg-slate-50 border border-slate-200 rounded-lg tabular-nums" />
            </td>
            <td class="py-2 px-3 text-center">
              <input type="number" min="0" data-field="ots" value="${Number(base.ots || 0)}" class="w-16 px-2 py-1 text-center font-extrabold text-sky-700 bg-sky-50/50 border border-sky-200 rounded-lg tabular-nums" />
            </td>
            <td class="py-2 px-3 text-center">
              <input type="number" min="0" data-field="suivi" value="${Number(base.suivi || 0)}" class="w-16 px-2 py-1 text-center font-extrabold text-purple-700 bg-purple-50/50 border border-purple-200 rounded-lg tabular-nums" />
            </td>
            <td class="py-2 px-3 text-right">
              <input type="number" step="0.01" min="0" data-field="dollars" value="${Number(base.dollars || 0)}" class="w-28 px-2 py-1 text-right font-extrabold text-slate-900 bg-slate-50 border border-slate-200 rounded-lg tabular-nums" />
            </td>
            <td class="py-2 px-3 text-right font-bold text-emerald-700 tabular-nums">+ ${fmtMoney0(appSalesDol)}</td>
          </tr>
        `;
      }).join('');
    }

    document.getElementById('kpi-grid-month-select')?.addEventListener('change', renderKpiDirectGrid);

    document.getElementById('btn-save-kpi-direct-grid')?.addEventListener('click', async () => {
      if (currentProfile?.role !== 'admin') return toast('Action réservée aux administrateurs.', 'error');
      const ym = document.getElementById('kpi-grid-month-select')?.value;
      if (!isValidYearMonth(ym)) return;
      const rows = document.querySelectorAll('#tbody-kpi-direct-grid tr[data-rep]');
      const nowIso = new Date().toISOString();
      if (!condensedBaselineStore[ym]) condensedBaselineStore[ym] = {};

      for (const tr of rows) {
        const rn = tr.getAttribute('data-rep');
        const entryObj = {
          booke: Math.max(0, parseFloat(tr.querySelector('input[data-field="booke"]').value) || 0),
          rdv: Math.max(0, parseFloat(tr.querySelector('input[data-field="rdv"]').value) || 0),
          ots: Math.max(0, parseFloat(tr.querySelector('input[data-field="ots"]').value) || 0),
          suivi: Math.max(0, parseFloat(tr.querySelector('input[data-field="suivi"]').value) || 0),
          dollars: Math.max(0, Math.round((parseFloat(tr.querySelector('input[data-field="dollars"]').value) || 0) * 100) / 100),
          updatedAt: nowIso
        };
        condensedBaselineStore[ym][rn] = entryObj;
        await persistCondensedEntryToCloud(ym, rn, entryObj);
      }

      saveCondensedBaselineStore();
      rebuildKpiStore();
      korpoSafe('renderKpiDashboard', () => renderKpiDashboard());
      renderExecutiveForecast();
      toast(`Base condensée mise à jour pour ${kpiStore[ym]?.label || ym} ✓`);
    });

    document.getElementById('btn-clear-condensed-baseline')?.addEventListener('click', async () => {
      if (currentProfile?.role !== 'admin') return toast('Action réservée aux administrateurs.', 'error');
      const ok = await askConfirm(
        'Effacer toute la base condensée ?',
        'Le Tableau KPI s’appuiera désormais uniquement sur les ventes enregistrées dans le fichier de ventes.'
      );
      if (!ok) return;
      condensedBaselineStore = {};
      saveCondensedBaselineStore();
      if (sb && currentProfile) {
        try {
          await sb.from('kpi_hebdo').delete().eq('semaine_index', -9);
        } catch (e) {}
      }
      rebuildKpiStore();
      renderKpiDirectGrid();
      korpoSafe('renderKpiDashboard', () => renderKpiDashboard());
      renderExecutiveForecast();
      toast('Base condensée effacée : mode 100 % fichier de ventes actif ✓');
    });

    document.getElementById('btn-export-editable-kpi-csv')?.addEventListener('click', () => {
      const rows = [['Periode', 'Representant', 'RDV_Bookes', 'RDV_Realises', 'Ventes_OTS', 'Ventes_Suivi', 'Ventes_Dollars']];
      Object.keys(kpiStore).filter(isValidYearMonth).sort().forEach(ym => {
        const mObj = kpiStore[ym];
        ALL_KPI_REPS.forEach(rep => {
          const r = mObj.reps?.[rep];
          if (!r) return;
          rows.push([
            ym,
            rep,
            r['Booké'].cumul,
            r['RDV Réalisé'].cumul,
            r['Ventes OTS'].cumul,
            r['Ventes SUIVI'].cumul,
            r['Vente $'].cumul
          ]);
        });
      });
      const csv = rows.map(r => r.join(',')).join('\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
      a.download = 'korpo-kpi-condense-export.csv';
      a.click();
      toast('Export CSV condensé téléchargé ✓');
    });

    // =========================================================================
    // CANAL DE CONVERSATION ÉQUIPE, MENTIONS @ & PUBLICATION AUTOMATIQUE DES VENTES
