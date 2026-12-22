    // =========================================================================
    function countBusinessDaysInMonth(ym, maxDay = null) {
      const [yStr, mStr] = ym.split('-');
      const y = parseInt(yStr, 10);
      const m = parseInt(mStr, 10) - 1;
      const daysInMonth = new Date(y, m + 1, 0).getDate();
      const limitDay = maxDay !== null ? Math.min(Math.max(1, maxDay), daysInMonth) : daysInMonth;
      let count = 0;
      for (let d = 1; d <= limitDay; d++) {
        const dow = new Date(y, m, d).getDay();
        if (dow !== 0 && dow !== 6) count++;
      }
      return count;
    }

    function getPreviousYearMonth(ym) {
      const [yStr, mStr] = ym.split('-');
      let y = parseInt(yStr, 10);
      let m = parseInt(mStr, 10) - 1;
      if (m < 1) { m = 12; y -= 1; }
      return `${y}-${String(m).padStart(2, '0')}`;
    }

    function formatYearMonthLabelFr(ym, shortMonth = false) {
      if (!ym || typeof ym !== 'string' || !ym.includes('-')) return String(ym || '');
      const [yStr, mStr] = ym.split('-');
      const shortNames = {
        '01': 'Janv.', '02': 'Févr.', '03': 'Mars', '04': 'Avr.',
        '05': 'Mai', '06': 'Juin', '07': 'Juill.', '08': 'Août',
        '09': 'Sept.', '10': 'Oct.', '11': 'Nov.', '12': 'Déc.'
      };
      if (shortMonth) {
        return `${shortNames[mStr] || mStr} ${yStr.slice(2)}`;
      }
      return `${MONTH_NAMES_FR[mStr] || mStr} ${yStr}`;
    }

    function formatDateLabelFr(ymdStr) {
      if (!ymdStr || typeof ymdStr !== 'string' || ymdStr.length < 10) return String(ymdStr || '');
      const y = ymdStr.slice(0, 4);
      const m = ymdStr.slice(5, 7);
      const d = parseInt(ymdStr.slice(8, 10), 10);
      const monthName = (MONTH_NAMES_FR[m] || m).toLowerCase();
      return `${d} ${monthName} ${y}`;
    }

    function renderExecutiveForecast() {
      const dashPeriod = readPeriodFilterState('dash-filter');
      const isSingleMonthMode = dashPeriod.mode === 'this_month' || dashPeriod.mode === 'specific_month';
      let targetYm = dashPeriod.singleMonth || currentMonthStr;
      const mObj = ensureKpiMonthStructure(targetYm);
      const isCurrentMonth = isSingleMonthMode && targetYm === currentMonthStr;

      // Déterminer les mois couverts par le filtre actif du tableau de bord
      let coveredMonths = [targetYm];
      if (!isSingleMonthMode) {
        const allKnownMonths = new Set([
          ...Object.keys(kpiStore).filter(isValidYearMonth),
          ...(state.ventes || []).map(v => getSaleStatsMonth(v)).filter(isValidYearMonth)
        ]);
        if (dashPeriod.mode === 'this_quarter') {
          coveredMonths = Array.from(allKnownMonths).filter(ym => getQuarterForMonth(ym) === dashPeriod.currentQuarter).sort();
        } else if (dashPeriod.mode === 'this_year') {
          coveredMonths = Array.from(allKnownMonths).filter(ym => ym.startsWith(dashPeriod.currentYear)).sort();
        } else if (dashPeriod.mode === 'future') {
          const futureSaleMonths = Array.from(new Set(
            (state.ventes || [])
              .map(v => getSaleTargetFutureMonth(v))
              .filter(isValidYearMonth)
          )).sort();
          coveredMonths = futureSaleMonths.length ? futureSaleMonths : [currentMonthStr];
          targetYm = coveredMonths[0];
        } else if (dashPeriod.mode === 'all') {
          coveredMonths = Array.from(allKnownMonths).sort();
        } else {
          coveredMonths = [targetYm];
        }
        if (!coveredMonths.length) coveredMonths = [targetYm];
      }

      const periodDisplayTitle = isSingleMonthMode
        ? formatYearMonthLabelFr(targetYm)
        : dashPeriod.label;

      const titleEl = document.getElementById('forecast-title');
      if (titleEl) titleEl.textContent = `Rythme quotidien & Suivi des bonus — ${periodDisplayTitle}`;

      const [yStr, mStr] = targetYm.split('-');
      const totalDaysInMonth = new Date(parseInt(yStr, 10), parseInt(mStr, 10), 0).getDate();
      const currentDayOfMonth = isCurrentMonth
        ? Math.min(today.getDate(), totalDaysInMonth)
        : (dashPeriod.mode === 'specific_date' && dashPeriod.dateVal
          ? Math.min(parseInt(dashPeriod.dateVal.slice(8, 10), 10) || 1, totalDaysInMonth)
          : totalDaysInMonth);

      let totalBizDays = 1;
      let elapsedBizDays = 1;
      let remainingBizDays = 0;

      if (isSingleMonthMode) {
        totalBizDays = Math.max(1, countBusinessDaysInMonth(targetYm));
        elapsedBizDays = Math.max(1, countBusinessDaysInMonth(targetYm, currentDayOfMonth));
        remainingBizDays = isCurrentMonth ? Math.max(0, totalBizDays - elapsedBizDays) : 0;
      } else if (dashPeriod.mode === 'specific_date') {
        totalBizDays = 1;
        elapsedBizDays = 1;
        remainingBizDays = 0;
      } else if (dashPeriod.mode === 'custom_range') {
        const sR = dashPeriod.startVal <= dashPeriod.endVal ? dashPeriod.startVal : dashPeriod.endVal;
        const eR = dashPeriod.startVal <= dashPeriod.endVal ? dashPeriod.endVal : dashPeriod.startVal;
        let rangeBiz = 0;
        if (sR && eR) {
          const cD = new Date(sR + 'T00:00:00');
          const eD = new Date(eR + 'T00:00:00');
          while (!isNaN(cD.getTime()) && !isNaN(eD.getTime()) && cD <= eD) {
            if (cD.getDay() !== 0 && cD.getDay() !== 6) rangeBiz++;
            cD.setDate(cD.getDate() + 1);
          }
        }
        totalBizDays = Math.max(1, rangeBiz);
        elapsedBizDays = totalBizDays;
        remainingBizDays = 0;
      } else if (dashPeriod.mode === 'this_week') {
        totalBizDays = 5;
        const dow = today.getDay();
        elapsedBizDays = dow === 0 ? 5 : Math.min(5, Math.max(1, dow));
        remainingBizDays = Math.max(0, 5 - elapsedBizDays);
      } else {
        totalBizDays = Math.max(1, coveredMonths.reduce((s, ym) => s + countBusinessDaysInMonth(ym), 0));
        elapsedBizDays = Math.max(1, coveredMonths.reduce((s, ym) => {
          if (ym === currentMonthStr) return s + countBusinessDaysInMonth(ym, today.getDate());
          if (ym < currentMonthStr) return s + countBusinessDaysInMonth(ym);
          return s;
        }, 0));
        remainingBizDays = Math.max(0, totalBizDays - elapsedBizDays);
      }

      // Ventes filtrées selon la période choisie dans le tableau de bord (exactement synchronisées avec les cartes du haut)
      const periodSales = (state.ventes || []).filter(v => matchesSalePeriod(v, dashPeriod, true));
      const rawSalesSigned = periodSales.reduce((s, v) => s + Number(v.valeur || 0), 0);
      const condensedBaselineSum = (dashPeriod.mode === 'this_week' || dashPeriod.mode === 'specific_date' || dashPeriod.mode === 'future')
        ? 0
        : coveredMonths.reduce((s, ym) => {
            const mBase = condensedBaselineStore?.[ym];
            if (!mBase || typeof mBase !== 'object') return s;
            return s + ALL_KPI_REPS.reduce((acc, rn) => acc + Number(mBase[rn]?.dollars || 0), 0);
          }, 0);
      const totSigned = Math.round((rawSalesSigned + condensedBaselineSum) * 100) / 100;

      // Objectif global proportionnel à la période sélectionnée
      if (dashPeriod.mode === 'custom_range' && dashPeriod.startVal) {
        targetYm = dashPeriod.startVal.slice(0, 7);
      }
      const monthMultiplier = dashPeriod.mode === 'custom_range'
        ? computeCustomRangeMonthFactor(dashPeriod.startVal, dashPeriod.endVal)
        : (dashPeriod.mode === 'specific_date'
          ? (1 / Math.max(1, countBusinessDaysInMonth(targetYm)))
          : (dashPeriod.mode === 'this_week' ? (5 / Math.max(1, countBusinessDaysInMonth(targetYm))) : coveredMonths.length));

      const activeForecastReps = getActiveKpiReps();
      const repTargetsMap = {};
      ALL_KPI_REPS.forEach(rn => {
        if (isSingleMonthMode) {
          repTargetsMap[rn] = getSalesTargetForRep(rn, targetYm);
        } else if (dashPeriod.mode === 'specific_date' || dashPeriod.mode === 'this_week' || dashPeriod.mode === 'custom_range') {
          repTargetsMap[rn] = Math.round(getSalesTargetForRep(rn, targetYm) * monthMultiplier);
        } else {
          repTargetsMap[rn] = coveredMonths.reduce((s, ym) => s + getSalesTargetForRep(rn, ym), 0);
        }
      });
      const totObjective = ALL_KPI_REPS.reduce((s, rn) => s + (repTargetsMap[rn] || 0), 0);

      // Cadence par jour ouvrable
      const dailyPace = Math.round(totSigned / elapsedBizDays);
      const remainingToTarget = Math.max(0, totObjective - totSigned);
      const requiredPace = remainingBizDays > 0
        ? Math.round(remainingToTarget / remainingBizDays)
        : (remainingToTarget > 0 ? remainingToTarget : 0);

      // Comparatif période précédente
      const prevYm = getPreviousYearMonth(targetYm);
      const prevLabelFr = formatYearMonthLabelFr(prevYm);
      const prevMonthObj = kpiStore[prevYm];
      const prevSalesSameCutoff = (state.ventes || [])
        .filter(v => {
          if (getSaleStatsMonth(v) !== prevYm) return false;
          if (!isCurrentMonth) return true;
          const dayNum = v.date_vente && v.date_vente.length >= 10 ? parseInt(v.date_vente.slice(8, 10), 10) : 1;
          return dayNum <= currentDayOfMonth;
        })
        .reduce((s, v) => s + Number(v.valeur || 0), 0);
      const prevTotalFallback = !isCurrentMonth ? Number(prevMonthObj?.team?.['VENTE $']?.cumul || 0) : 0;
      const prevComparable = Math.max(prevSalesSameCutoff, prevTotalFallback);
      const diffVsPrev = totSigned - prevComparable;
      const diffVsPrevPct = prevComparable > 0 ? Math.round((diffVsPrev / prevComparable) * 100) : null;

      // Construction des lignes par représentant (Targets & Bonus)
      let unlockedCount = 0;
      const repRowsData = ALL_KPI_REPS.map(rn => {
        const repObj = state.representants.find(r => r.nom === rn);
        const repSalesList = periodSales.filter(v => {
          if (repObj && String(v.representant_id) === String(repObj.id)) return true;
          const rN = state.representants.find(r => String(r.id) === String(v.representant_id))?.nom || resolveSaleArchivedRepName(v) || v.rep_nom || '';
          return resolveKpiRepName(rN) === rn;
        });
        const signedFromSales = repSalesList.reduce((s, v) => s + Number(v.valeur || 0), 0);
        const signedFromCondensed = (dashPeriod.mode === 'this_week' || dashPeriod.mode === 'specific_date' || dashPeriod.mode === 'future')
          ? 0
          : coveredMonths.reduce((s, ym) => s + Number(condensedBaselineStore?.[ym]?.[rn]?.dollars || 0), 0);
        const signed = Math.round((signedFromSales + signedFromCondensed) * 100) / 100;

        const target = repTargetsMap[rn] || 150000;
        const pct = target > 0 ? Math.round((signed / target) * 100) : 0;
        const gap = Math.max(0, target - signed);
        const bonusDec = getBonusPctForRep(rn, targetYm);
        const bonusStr = formatBonusPctShort(bonusDec);
        const isAdminRep = repObj?.role === 'admin';
        const unlocked = !isAdminRep && target > 0 && signed >= target;
        if (unlocked) unlockedCount++;

        const commEarned = isAdminRep
          ? periodSales.reduce((s, v) => s + Number(v.commission_olivier || 0), 0)
          : repSalesList.reduce((s, v) => s + Number(v.commission_rep || 0), 0);

        return { rn, signed, target, pct, gap, bonusStr, isAdminRep, unlocked, commEarned };
      }).filter(item => !isRepArchived(item.rn) || item.signed > 0 || item.target > 0).sort((a, b) => b.pct - a.pct);

      const topBadgeLabel = document.getElementById('forecast-cadence-badge-label');
      if (topBadgeLabel) {
        topBadgeLabel.textContent = (isCurrentMonth || remainingBizDays > 0)
          ? `Cadence (${elapsedBizDays}j / ${totalBizDays}j ouvrables)`
          : `Cadence moyenne (${totalBizDays}j ouvrable${totalBizDays > 1 ? 's' : ''})`;
      }
      const projEl = document.getElementById('forecast-total-projected');
      if (projEl) projEl.textContent = `${fmtMoney0(dailyPace)} / jour`;

      const progLbl = document.getElementById('forecast-month-progress-label');
      if (progLbl) {
        if (isCurrentMonth) {
          progLbl.textContent = `${formatDateLabelFr(currentDateStr)} • ${remainingBizDays} jour(s) ouvrable(s) restant(s)`;
        } else if (dashPeriod.mode === 'specific_date') {
          progLbl.textContent = `Journée du ${formatDateLabelFr(dashPeriod.dateVal)}`;
        } else if (isSingleMonthMode) {
          progLbl.textContent = `${formatYearMonthLabelFr(targetYm)} (${totalBizDays} jours ouvrables)`;
        } else {
          progLbl.textContent = `${periodDisplayTitle} (${coveredMonths.length} mois • ${elapsedBizDays}j ouvrables)`;
        }
      }

      const cardsEl = document.getElementById('forecast-kpi-cards');
      if (cardsEl) {
        const diffSign = diffVsPrev >= 0 ? '+' : '';
        const diffColor = diffVsPrev >= 0 ? 'text-emerald-300' : 'text-rose-300';
        cardsEl.innerHTML = `
          <div class="bg-white/10 rounded-xl p-3.5 border border-white/10 space-y-1">
            <div class="text-[11px] text-indigo-200 font-semibold">Cadence</div>
            <div class="text-xl font-extrabold text-white tabular-nums">${fmtMoney0(dailyPace)} <span class="text-xs font-normal text-slate-300">/ jour</span></div>
            <div class="text-[11px] text-slate-300 tabular-nums">${fmtMoney0(totSigned)} sur ${elapsedBizDays}j ouvrable(s)</div>
          </div>
          <div class="bg-white/10 rounded-xl p-3.5 border border-white/10 space-y-1">
            <div class="text-[11px] text-indigo-200 font-semibold">Requise</div>
            <div class="text-xl font-extrabold ${remainingToTarget === 0 ? 'text-emerald-400' : 'text-amber-300'} tabular-nums">
              ${remainingToTarget === 0 ? 'Objectif atteint !' : `${fmtMoney0(requiredPace)} / jour`}
            </div>
            <div class="text-[11px] text-slate-300 tabular-nums">
              ${remainingToTarget === 0 ? `Surplus : + ${fmtMoney0(totSigned - totObjective)}` : `Reste ${fmtMoney0(remainingToTarget)}${remainingBizDays > 0 ? ` (${remainingBizDays}j rest.)` : ''}`}
            </div>
          </div>
          <div class="bg-white/10 rounded-xl p-3.5 border border-white/10 space-y-1">
            <div class="text-[11px] text-indigo-200 font-semibold">3. Vs ${esc(prevLabelFr)}</div>
            <div class="text-xl font-extrabold ${diffColor} tabular-nums">${diffSign}${fmtMoney0(diffVsPrev)}</div>
            <div class="text-[11px] text-slate-300 tabular-nums">
              ${prevComparable > 0 ? `${diffSign}${diffVsPrevPct}% (${esc(prevLabelFr)} : ${fmtMoney0(prevComparable)})` : `Aucune donnée en ${esc(prevLabelFr)}`}
            </div>
          </div>
          <div class="bg-white/10 rounded-xl p-3.5 border border-white/10 space-y-1">
            <div class="text-[11px] text-indigo-200 font-semibold">Bonus</div>
            <div class="text-xl font-extrabold text-emerald-400 tabular-nums">${unlockedCount} / ${activeForecastReps.filter(n => n !== 'Olivier').length} reps</div>
            <div class="text-[11px] text-slate-300">Bonus actif dès 100 % du target</div>
          </div>
        `;
      }

      const tbodyEl = document.getElementById('tbody-forecast-reps');
      if (tbodyEl) {
        tbodyEl.innerHTML = repRowsData.map(r => {
          const statusBadgeHtml = r.isAdminRep
            ? `<span class="px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-200 font-bold text-[10px]">Direction</span>`
            : (r.unlocked
              ? `<span class="px-2.5 py-0.5 rounded-full bg-emerald-500/25 text-emerald-300 border border-emerald-400/40 font-extrabold text-[10px]">🔥 +${esc(r.bonusStr)} ACTIF</span>`
              : `<span class="px-2 py-0.5 rounded-full bg-white/10 text-slate-300 font-semibold text-[10px]">+${esc(r.bonusStr)} à débloquer</span>`);

          return `
            <tr class="hover:bg-white/5 transition">
              <td class="py-2.5 px-4 font-bold text-white">${esc(r.rn)}</td>
              <td class="py-2.5 px-3 text-right tabular-nums font-bold text-slate-100">${fmtMoney0(r.signed)}</td>
              <td class="py-2.5 px-3 text-right tabular-nums text-slate-300">${fmtMoney0(r.target)}</td>
              <td class="py-2.5 px-3 text-center tabular-nums">
                <span class="font-extrabold ${r.pct >= 100 ? 'text-emerald-400' : (r.pct >= 65 ? 'text-amber-300' : 'text-slate-200')}">${r.pct} %</span>
              </td>
              <td class="py-2.5 px-3 text-right tabular-nums ${r.gap === 0 ? 'text-emerald-300 font-bold' : 'text-slate-300'}">
                ${r.gap === 0 ? '✓ Atteint' : fmtMoney0(r.gap)}
              </td>
              <td class="py-2.5 px-3 text-center">${statusBadgeHtml}</td>
              <td class="py-2.5 px-4 text-right tabular-nums font-extrabold text-emerald-300">${fmtMoney(r.commEarned)}</td>
            </tr>
          `;
        }).join('');
      }

      const mobileBox = document.getElementById('mobile-forecast-reps');
      if (mobileBox) {
        mobileBox.innerHTML = repRowsData.map(r => {
          const statusTag = r.isAdminRep
            ? `<span class="px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-200 font-bold text-[10px]">Direction</span>`
            : (r.unlocked
              ? `<span class="px-2 py-0.5 rounded-full bg-emerald-500/25 text-emerald-300 border border-emerald-400/40 font-extrabold text-[10px]">🔥 +${esc(r.bonusStr)} ACTIF</span>`
              : `<span class="px-2 py-0.5 rounded-full bg-white/10 text-slate-300 font-semibold text-[10px]">Reste ${fmtMoney0(r.gap)}</span>`);

          return `
            <div class="bg-white/10 rounded-xl border border-white/10 p-3.5 space-y-2">
              <div class="flex items-center justify-between gap-2">
                <div class="font-extrabold text-sm text-white">${esc(r.rn)}</div>
                ${statusTag}
              </div>
              <div class="flex items-center justify-between text-xs tabular-nums">
                <span class="text-slate-300">${fmtMoney0(r.signed)} / ${fmtMoney0(r.target)}</span>
                <span class="font-extrabold ${r.pct >= 100 ? 'text-emerald-400' : 'text-amber-300'}">${r.pct} %</span>
              </div>
              <div class="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
                <div class="h-full ${r.pct >= 100 ? 'bg-emerald-400' : 'bg-indigo-400'} rounded-full" style="width: ${Math.min(100, r.pct)}%"></div>
              </div>
              <div class="flex items-center justify-between text-[11px] text-slate-300 pt-0.5 tabular-nums">
                <span>Commission cumulée :</span>
                <strong class="text-emerald-300">${fmtMoney(r.commEarned)}</strong>
              </div>
            </div>
          `;
        }).join('');
      }
    }

    function initKpiControls() {
      initProofUploadControls();
      initAdminNotificationControls();
      initClientTargetsControls();
      rebuildKpiStore();
      populateKpiMonthSelect(false);
      const selMonth = document.getElementById('kpi-select-month');

      selMonth.addEventListener('change', () => {
        const v = selMonth.value || '';
        const modeEl = document.getElementById('kpi-period-mode');
        if (modeEl) {
          if (v === currentMonthStr) modeEl.value = 'this_month';
          else if (v === `QUARTER_${getQuarterForMonth(currentMonthStr)}`) modeEl.value = 'this_quarter';
          else if (v === `YEAR_${today.getFullYear()}`) modeEl.value = 'this_year';
          else modeEl.value = 'select_dropdown';
        }
        document.getElementById('kpi-custom-range-box')?.classList.add('hidden');
        if (v.startsWith('YEAR_') || v.startsWith('QUARTER_')) {
          document.getElementById('kpi-editor-panel').classList.add('hidden');
        } else {
          syncKpiEditorInputs();
        }
        korpoSafe('renderKpiDashboard', () => renderKpiDashboard());
      });
      document.getElementById('kpi-select-ent')?.addEventListener('change', (ev) => renderKpiDashboard(ev));
      document.getElementById('kpi-select-rep')?.addEventListener('change', (ev) => renderKpiDashboard(ev));
      ['kpi-custom-start', 'kpi-custom-end'].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
          ['input', 'change'].forEach(evt => {
            el.addEventListener(evt, () => {
              const modeEl = document.getElementById('kpi-period-mode');
              if (modeEl) modeEl.value = 'custom_range';
              korpoSafe('renderKpiDashboard', () => renderKpiDashboard());
            });
          });
        }
      });

      document.getElementById('btn-kpi-edit-toggle')?.addEventListener('click', () => {
        if (currentProfile?.role !== 'admin') return;
        const selM = document.getElementById('kpi-select-month');
        if (selM.value.startsWith('YEAR_')) {
          const months = Object.keys(kpiStore).filter(isValidYearMonth).sort().reverse();
          if (months.length) {
            selM.value = months[0];
            korpoSafe('renderKpiDashboard', () => renderKpiDashboard());
            toast(`Basculé sur ${kpiStore[months[0]].label} pour modifier les RDV`);
          }
        }
        const panel = document.getElementById('kpi-editor-panel');
        const wasHidden = panel.classList.contains('hidden');
        panel.classList.toggle('hidden');
        if (wasHidden) {
          const activeFilterRep = document.getElementById('kpi-select-rep')?.value;
          const editRepSel = document.getElementById('kpi-edit-rep');
          if (activeFilterRep && activeFilterRep !== 'ALL' && ALL_KPI_REPS.includes(activeFilterRep)) {
            editRepSel.value = activeFilterRep;
          }
        }
        syncKpiEditorInputs();
      });
      document.getElementById('btn-kpi-close-editor')?.addEventListener('click', () => {
        document.getElementById('kpi-editor-panel').classList.add('hidden');
      });

      document.getElementById('kpi-edit-rep')?.addEventListener('change', syncKpiEditorInputs);

      document.getElementById('form-kpi-edit')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (currentProfile?.role !== 'admin') return toast('Action réservée aux administrateurs.', 'error');
        const ym = document.getElementById('kpi-select-month').value;
        if (!isValidYearMonth(ym)) return toast('Sélectionnez un mois précis.', 'error');
        const rep = document.getElementById('kpi-edit-rep').value;
        const totalBooke = Math.max(0, parseFloat(document.getElementById('kpi-in-booke').value) || 0);
        const totalRdv = Math.max(0, parseFloat(document.getElementById('kpi-in-rdv').value) || 0);

        const baseEntry = condensedBaselineStore[ym]?.[rep] || { booke: 0, rdv: 0, ots: 0, suivi: 0, dollars: 0 };
        const repNorm = resolveKpiRepName(rep) || rep;
        let dailyMonthBooke = 0;
        let dailyMonthRdv = 0;
        Object.entries(dailyRdvLogsStore || {}).forEach(([k, dEntry]) => {
          if (!dEntry || typeof dEntry !== 'object') return;
          const parts = k.split('__');
          const dStr = String(dEntry.date || parts[0] || '').trim().slice(0, 10);
          const entryRep = resolveKpiRepName(dEntry.rep || parts[1] || '');
          if (dStr.slice(0, 7) === ym && entryRep === repNorm) {
            dailyMonthBooke += Number(dEntry.booke || 0);
            dailyMonthRdv += Number(dEntry.rdv || 0);
          }
        });
        const extraBooke = totalBooke - Number(baseEntry.booke || 0) - dailyMonthBooke;
        const extraRdv = totalRdv - Number(baseEntry.rdv || 0) - dailyMonthRdv;
        const nowIso = new Date().toISOString();

        const rdvPayload = { booke: extraBooke, rdv: extraRdv, updatedAt: nowIso };
        monthlyRdvOverrides[`${ym}_${rep}`] = rdvPayload;
        saveMonthlyRdvOverrides();
        await persistMonthlyRdvToCloud(ym, rep, rdvPayload);

        rebuildKpiStore();
        korpoSafe('renderKpiDashboard', () => renderKpiDashboard());
        toast(`RDV mis à jour pour ${rep} (${kpiStore[ym]?.label || ym}) ✓`);
      });

      document.getElementById('btn-kpi-export-csv')?.addEventListener('click', (ev) => exportKpiCsv(ev));
    }

    function syncKpiEditorInputs() {
      const ym = document.getElementById('kpi-select-month').value;
      const mObj = ensureKpiMonthStructure(ym);
      if (!mObj) return;

      const editRepSel = document.getElementById('kpi-edit-rep');
      if (currentProfile && currentProfile.role !== 'admin' && ALL_KPI_REPS.includes(currentProfile.nom)) {
        editRepSel.value = currentProfile.nom;
        editRepSel.disabled = true;
      } else {
        editRepSel.disabled = false;
      }

      const rep = editRepSel.value;
      const rObj = mObj.reps[rep];
      if (!rObj) return;

      document.getElementById('kpi-in-booke').value = rObj['Booké'].cumul || 0;
      document.getElementById('kpi-in-rdv').value = rObj['RDV Réalisé'].cumul || 0;
    }

    function statusBadge(cumul, obj, isPct = false) {
      if (!obj || obj <= 0) {
        return `<span class="px-2 py-0.5 text-[11px] font-semibold rounded-full bg-slate-100 text-slate-500">—</span>`;
      }
      const ratio = cumul / obj;
      if (ratio >= 0.999) {
        return `<span class="px-2.5 py-0.5 text-[11px] font-bold rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">Réussi</span>`;
      }
      if (ratio >= 0.65) {
        return `<span class="px-2.5 py-0.5 text-[11px] font-bold rounded-full bg-amber-50 text-amber-700 border border-amber-200">En progression</span>`;
      }
      return `<span class="px-2.5 py-0.5 text-[11px] font-bold rounded-full bg-rose-50 text-rose-700 border border-rose-200">Non réussi</span>`;
    }

    // =========================================================================
    // MOTEUR DÉTERMINISTE DU TABLEAU KPI (BASE CONDENSÉE + FICHIER DE VENTES)
