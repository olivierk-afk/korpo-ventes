    // =========================================================================
    // LOGIQUE DU TABLEAU KPI (RDV, OTS, SUIVI, % CLOSE & ENTREPRISES)
    // =========================================================================
    function populateKpiMonthSelect(keepSelection = true) {
      const selMonth = document.getElementById('kpi-select-month');
      if (!selMonth) return;
      const curSel = selMonth.value;
      normalizeKpiStoreReps();
      const months = Object.keys(kpiStore).filter(isValidYearMonth).sort().reverse();
      const years = Array.from(new Set(months.map(m => m.slice(0, 4)))).sort().reverse();
      const quarters = Array.from(new Set(months.map(m => getQuarterForMonth(m)).filter(Boolean))).sort().reverse();
      const curQ = getQuarterForMonth(currentMonthStr);
      const yearOptions = years.map(y => `<option value="YEAR_${y}">🗓️ ${y === String(today.getFullYear()) ? `Cette année (${y})` : `Toute l'année ${y}`}</option>`).join('');
      const quarterOptions = quarters.map(q => {
        const [qy, qn] = q.split('-Q');
        const isCurQ = q === curQ;
        return `<option value="QUARTER_${q}">📊 ${isCurQ ? `Ce trimestre (T${qn} ${qy})` : `Trimestre T${qn} ${qy}`}</option>`;
      }).join('');
      const monthOptions = months.map(ym => `<option value="${ym}">${ym === currentMonthStr ? `📅 Ce mois-ci (${esc(kpiStore[ym].label)})` : esc(kpiStore[ym].label)}</option>`).join('');
      selMonth.innerHTML = yearOptions + quarterOptions + monthOptions;
      if (keepSelection && curSel && (curSel.startsWith('YEAR_') || curSel.startsWith('QUARTER_') || months.includes(curSel))) {
        selMonth.value = curSel;
      } else if (typeof currentMonthStr !== 'undefined' && months.includes(currentMonthStr)) {
        selMonth.value = currentMonthStr;
      } else if (months.length) {
        selMonth.value = months[0];
      }
    }

    // =========================================================================
    // GESTION DES OBJECTIFS PAR CLIENT & COMPAGNIE (ACTIVABLES)
