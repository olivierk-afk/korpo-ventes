    function matchesSalePeriod(v, periodState, useStatsMonth = true) {
      if (!periodState || periodState.mode === 'all') return true;
      const { mode, monthVal, dateVal, weekBounds, currentQuarter, currentYear } = periodState;
      const dStr = (v.date_vente || '').trim().slice(0, 10);
      const saleDateYm = dStr.length >= 7 ? dStr.slice(0, 7) : '';
      const commYm = (v.mois_commission || '').trim().slice(0, 7);
      const futureYm = getSaleTargetFutureMonth(v);
      const ym = useStatsMonth
        ? (getSaleStatsMonth(v) || saleDateYm || commYm)
        : (saleDateYm || commYm);

      if (mode === 'this_week') {
        if (futureYm && futureYm > currentMonthStr) return false;
        return Boolean(dStr && dStr >= weekBounds.start && dStr <= weekBounds.end);
      }
      if (mode === 'this_month') {
        return ym === currentMonthStr;
      }
      if (mode === 'this_quarter') {
        return getQuarterForMonth(ym) === currentQuarter;
      }
      if (mode === 'this_year') {
        return (ym || '').startsWith(currentYear);
      }
      if (mode === 'future') {
        return Boolean(getSaleTargetFutureMonth(v));
      }
      if (mode === 'specific_month') {
        if (!monthVal) return true;
        if (monthVal > currentMonthStr) {
          return getSaleTargetFutureMonth(v) === monthVal || commYm === monthVal || saleDateYm === monthVal;
        }
        return ym === monthVal;
      }
      if (mode === 'specific_date') {
        return !dateVal || dStr === dateVal;
      }
      if (mode === 'custom_range') {
        const rawS = periodState.startVal || '';
        const rawE = periodState.endVal || '';
        const s = (rawS && rawE && rawS > rawE) ? rawE : rawS;
        const e = (rawS && rawE && rawS > rawE) ? rawS : rawE;
        if (s && dStr && dStr < s) return false;
        if (e && dStr && dStr > e) return false;
        return Boolean(dStr);
      }
      return true;
    }

    function syncPeriodInputsVisibility(prefix, autoOpenPicker = false) {
      const mode = document.getElementById(`${prefix}-period`)?.value || 'all';
      const monthInp = document.getElementById(`${prefix}-month`);
      const dateInp = document.getElementById(`${prefix}-date`);
      const customBox = document.getElementById(`${prefix}-custom-box`);
      const startInp = document.getElementById(`${prefix}-start`);
      const endInp = document.getElementById(`${prefix}-end`);
      if (monthInp) {
        const showM = mode === 'specific_month';
        monthInp.classList.toggle('hidden', !showM);
        if (showM && !monthInp.value) monthInp.value = currentMonthStr;
        if (showM && autoOpenPicker && typeof monthInp.showPicker === 'function') {
          try { monthInp.showPicker(); } catch (e) {}
        }
      }
      if (dateInp) {
        const showD = mode === 'specific_date';
        dateInp.classList.toggle('hidden', !showD);
        if (showD && !dateInp.value) dateInp.value = currentDateStr;
        if (showD && autoOpenPicker && typeof dateInp.showPicker === 'function') {
          try { dateInp.showPicker(); } catch (e) {}
        }
      }
      if (customBox) {
        const showC = mode === 'custom_range';
        customBox.classList.toggle('hidden', !showC);
        if (showC) {
          if (startInp && !startInp.value) startInp.value = `${currentMonthStr}-01`;
          if (endInp && !endInp.value) endInp.value = currentDateStr;
        }
      }
    }

    function syncAllMonthPickers() {
      ['filter-rep', 'filter-rank', 'admin-filter', 'dash-filter'].forEach(p => syncPeriodInputsVisibility(p, false));
      const kpiMode = document.getElementById('kpi-period-mode')?.value || 'this_month';
      document.getElementById('kpi-custom-range-box')?.classList.toggle('hidden', kpiMode !== 'custom_range');
    }

    function bindPeriodSelectorGroup(prefix, renderFn) {
      const sel = document.getElementById(`${prefix}-period`);
      const mInp = document.getElementById(`${prefix}-month`);
      const dInp = document.getElementById(`${prefix}-date`);
      const sInp = document.getElementById(`${prefix}-start`);
      const eInp = document.getElementById(`${prefix}-end`);
      sel?.addEventListener('change', () => {
        syncPeriodInputsVisibility(prefix, true);
        renderFn();
      });
      mInp?.addEventListener('change', renderFn);
      mInp?.addEventListener('input', renderFn);
      dInp?.addEventListener('change', renderFn);
      dInp?.addEventListener('input', renderFn);
      sInp?.addEventListener('change', renderFn);
      sInp?.addEventListener('input', renderFn);
      eInp?.addEventListener('change', renderFn);
      eInp?.addEventListener('input', renderFn);
    }

    bindPeriodSelectorGroup('filter-rep', renderMesVentes);
    bindPeriodSelectorGroup('filter-rank', renderClassement);
    bindPeriodSelectorGroup('admin-filter', renderAdminVentes);
    bindPeriodSelectorGroup('dash-filter', renderAdminDashboard);

    document.getElementById('filter-rep-statut')?.addEventListener('change', renderMesVentes);
