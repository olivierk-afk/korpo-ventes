// =========================================================================
// COMMANDE 4 : VUE D'ENSEMBLE (BENTO GRID — 100 % MÉTRIQUES KORPO)
// =========================================================================
let overviewPeriodMode = 'this_month';

window.setOverviewPeriod = (mode) => {
  overviewPeriodMode = mode || 'this_month';
  document.querySelectorAll('[data-ov-period]').forEach(btn => {
    btn.classList.toggle('is-active', btn.dataset.ovPeriod === overviewPeriodMode);
  });
  korpoSafe('renderOverviewDashboard', () => renderOverviewDashboard());
};

function renderOverviewDashboard() {
  if (!currentProfile) return;
  const firstName = String(currentProfile.nom || '').trim().split(/\s+/)[0] || 'équipe';
  const titleEl = document.getElementById('ov-greeting-title');
  if (titleEl) titleEl.textContent = `Bonjour, ${firstName} 👋`;

  const periodLabels = {
    this_month: 'Ce mois',
    this_quarter: 'Trimestre',
    this_year: 'Année'
  };
  const pillEl = document.getElementById('ov-volume-period-pill');
  if (pillEl) pillEl.textContent = periodLabels[overviewPeriodMode] || 'Ce mois';

  const curQ = getQuarterForMonth(currentMonthStr);
  const curY = currentMonthStr.slice(0, 4);
  const inPeriod = (v) => {
    const ym = getSaleStatsMonth(v);
    if (overviewPeriodMode === 'this_quarter') return getQuarterForMonth(ym) === curQ;
    if (overviewPeriodMode === 'this_year') return ym.startsWith(curY);
    return ym === currentMonthStr;
  };

  // En mode Admin, afficher l'ensemble de la vue ; en mode Vendeur (ou Rep), filtrer STRICTEMENT sur ses propres ventes
  const isAdminUser = currentProfile?.role === 'admin';
  const myOwnSalesOnly = (state.mesVentes || []).filter(v => {
    if (isEffectiveAdminView()) return true;
    if (!isAdminUser) return true;
    return String(v.representant_id) === String(currentProfile.id);
  });
  const mySales = myOwnSalesOnly.filter(inPeriod);
  const confirmedSales = mySales.filter(v => v.statut_depot === 'depot_recu');
  const pendingSales = mySales.filter(v => v.statut_depot !== 'depot_recu');

  const totalVol = mySales.reduce((s, v) => s + Number(v.valeur || 0), 0);
  const confirmedVol = confirmedSales.reduce((s, v) => s + Number(v.valeur || 0), 0);
  const pendingVol = pendingSales.reduce((s, v) => s + Number(v.valeur || 0), 0);
  const totalComm = mySales.reduce((s, v) => s + Number(v.commission_rep || 0), 0);
  const paidComm = mySales.filter(v => v.statut_paiement === 'paye').reduce((s, v) => s + Number(v.commission_rep || 0), 0);

  const setTxt = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  setTxt('ov-total-volume', fmtMoney(totalVol));
  setTxt('ov-volume-sub', `Confirmé : ${fmtMoney(confirmedVol)}`);
  setTxt('ov-kpi-comm', fmtMoney(totalComm));
  setTxt('ov-kpi-comm-sub', `Payé : ${fmtMoney0(paidComm)}`);
  setTxt('ov-kpi-confirmed', fmtMoney(confirmedVol));
  setTxt('ov-kpi-confirmed-sub', `${confirmedSales.length} dossier${confirmedSales.length > 1 ? 's' : ''}`);
  setTxt('ov-kpi-pending', String(pendingSales.length));
  setTxt('ov-kpi-pending-sub', fmtMoney(pendingVol));

  // Closing % depuis kpiStore selon la période sélectionnée (Ce mois / Trimestre / Année)
  const repName = resolveKpiRepName(currentProfile.nom || '') || currentProfile.nom;
  const curMonthObj = kpiStore[currentMonthStr]?.reps?.[repName];
  const rdvBooke = Number(curMonthObj?.['Booké']?.cumul || 0);
  const rdvReaMonth = Number(curMonthObj?.['RDV Réalisé']?.cumul || 0);

  const periodMonths = Object.keys(kpiStore || {}).filter(ym => {
    if (!isValidYearMonth(ym)) return false;
    if (overviewPeriodMode === 'this_quarter') return getQuarterForMonth(ym) === curQ;
    if (overviewPeriodMode === 'this_year') return ym.startsWith(curY);
    return ym === currentMonthStr;
  });
  let periodRdvRea = 0;
  let periodCntVentes = 0;
  periodMonths.forEach(ym => {
    const rk = kpiStore[ym]?.reps?.[repName];
    if (!rk) return;
    periodRdvRea += Number(rk['RDV Réalisé']?.cumul || 0);
    periodCntVentes += Number(rk['Ventes OTS']?.cumul || 0) + Number(rk['Ventes SUIVI']?.cumul || 0);
  });
  const closingPct = periodRdvRea > 0 ? (periodCntVentes / periodRdvRea) * 100 : 0;
  setTxt('ov-kpi-closing', `${closingPct.toFixed(1)} %`);
  setTxt('ov-kpi-closing-sub', `${periodCntVentes} / ${periodRdvRea} RDV`);

  // Top 3 partenaires
  const partnerTotals = {};
  mySales.forEach(v => {
    const en = v.entreprise_nom || state.entreprises.find(e => String(e.id) === String(v.entreprise_id))?.nom || 'Autre';
    partnerTotals[en] = (partnerTotals[en] || 0) + Number(v.valeur || 0);
  });
  const topPartners = Object.entries(partnerTotals).sort((a, b) => b[1] - a[1]).slice(0, 3);
  setTxt('ov-partners-count', `${Object.keys(partnerTotals).length} actif(s)`);
  const partnersBox = document.getElementById('ov-top-partners');
  if (partnersBox) {
    if (!topPartners.length) {
      partnersBox.innerHTML = `<div class="col-span-3 text-[11px] text-slate-400">Aucune vente sur cette période</div>`;
    } else {
      partnersBox.innerHTML = topPartners.map(([name, val]) => `
        <div class="bg-white rounded-lg border border-slate-200/80 p-2 min-w-0">
          <div class="text-[10px] font-bold text-slate-500 truncate">${esc(name)}</div>
          <div class="text-xs font-extrabold text-slate-900 tabular-nums mt-0.5 truncate">${fmtMoney0(val)}</div>
        </div>
      `).join('');
    }
  }

  // Objectifs du mois (barres épaisses)
  const salesGoal = getSalesTargetForRep(repName, currentMonthStr) || 150000;
  const commGoal = getCommissionTargetForRep(repName, currentMonthStr) || 8000;
  const salesMonthVol = myOwnSalesOnly.filter(v => getSaleStatsMonth(v) === currentMonthStr).reduce((s, v) => s + Number(v.valeur || 0), 0);
  const commMonthVol = myOwnSalesOnly.filter(v => getSaleStatsMonth(v) === currentMonthStr).reduce((s, v) => s + Number(v.commission_rep || 0), 0);
  const salesPct = salesGoal > 0 ? Math.round((salesMonthVol / salesGoal) * 100) : 0;
  const commPct = commGoal > 0 ? Math.round((commMonthVol / commGoal) * 100) : 0;

  setTxt('ov-goal-sales-pct', `${salesPct} %`);
  setTxt('ov-goal-sales-label', `${fmtMoney0(salesMonthVol)} / ${fmtMoney0(salesGoal)}`);
  const sbBar = document.getElementById('ov-goal-sales-bar');
  if (sbBar) sbBar.style.width = `${Math.min(100, salesPct)}%`;

  setTxt('ov-goal-comm-pct', `${commPct} %`);
  setTxt('ov-goal-comm-label', `${fmtMoney0(commMonthVol)} / ${fmtMoney0(commGoal)}`);
  const cbBar = document.getElementById('ov-goal-comm-bar');
  if (cbBar) cbBar.style.width = `${Math.min(100, commPct)}%`;

  // RDV du jour
  const todayRdv = getTodayDailyRdvEntry(repName);
  setTxt('ov-rdv-booke-val', String(todayRdv.booke));
  setTxt('ov-rdv-realise-val', String(todayRdv.rdv));
  setTxt('ov-rdv-month-pill', `${rdvBooke} bookés • ${rdvReaMonth} réa.`);

  // Graphique 6 derniers mois (COMMISSIONS : confirmées vs à confirmer, avec montant affiché)
  const chartBox = document.getElementById('ov-monthly-chart');
  if (chartBox) {
    const months = [];
    const d = new Date(today.getFullYear(), today.getMonth(), 1);
    for (let i = 5; i >= 0; i--) {
      const m = new Date(d.getFullYear(), d.getMonth() - i, 1);
      months.push(`${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`);
    }
    const shortM = { '01': 'Jan', '02': 'Fév', '03': 'Mar', '04': 'Avr', '05': 'Mai', '06': 'Juin', '07': 'Juil', '08': 'Août', '09': 'Sep', '10': 'Oct', '11': 'Nov', '12': 'Déc' };
    const buckets = months.map(ym => {
      const list = myOwnSalesOnly.filter(v => getSaleStatsMonth(v) === ym);
      const conf = list.filter(v => v.statut_depot === 'depot_recu').reduce((s, v) => s + Number(v.commission_rep || 0), 0);
      const pend = list.filter(v => v.statut_depot !== 'depot_recu').reduce((s, v) => s + Number(v.commission_rep || 0), 0);
      return { ym, lbl: shortM[ym.slice(5, 7)] || ym.slice(5, 7), conf, pend, tot: conf + pend };
    });
    const maxVal = Math.max(1, ...buckets.map(b => Math.max(0, b.tot)));
    chartBox.innerHTML = buckets.map(b => {
      const confPct = Math.max(0, Math.round((Math.max(0, b.conf) / maxVal) * 100));
      const pendPct = Math.max(0, Math.round((Math.max(0, b.pend) / maxVal) * 100));
      return `
        <div class="ov-bar-col" title="${esc(b.ym)} : ${fmtMoney(b.conf)} confirmé / ${fmtMoney(b.pend)} à confirmer (Total : ${fmtMoney(b.tot)})">
          <span class="text-[10px] font-extrabold text-slate-900 dark:text-white tabular-nums leading-none whitespace-nowrap">${b.tot > 0 ? fmtMoney0(b.tot) : '0 $'}</span>
          <div class="ov-bar-stack">
            ${pendPct > 0 ? `<div class="w-full bg-amber-400 rounded-t-sm" style="height:${pendPct}%"></div>` : ''}
            ${confPct > 0 ? `<div class="w-full bg-indigo-600" style="height:${confPct}%"></div>` : ''}
          </div>
          <span class="text-[10px] font-bold text-slate-500">${esc(b.lbl)}</span>
        </div>
      `;
    }).join('');
  }

  renderOverviewRecentSales();
}

function renderOverviewRecentSales() {
  const q = String(document.getElementById('ov-recent-search')?.value || '').trim().toLowerCase();
  const isAdminUser = currentProfile?.role === 'admin';
  const rows = [...(state.mesVentes || [])]
    .filter(v => isEffectiveAdminView() || !isAdminUser || String(v.representant_id) === String(currentProfile.id))
    .sort((a, b) => String(b.date_vente || '').localeCompare(String(a.date_vente || '')))
    .filter(v => {
      if (!q) return true;
      const cli = String(v.client_nom || '').toLowerCase();
      const ent = String(v.entreprise_nom || '').toLowerCase();
      return cli.includes(q) || ent.includes(q);
    })
    .slice(0, 6);

  const tbody = document.getElementById('ov-recent-tbody');
  const mob = document.getElementById('ov-recent-mobile');

  if (!rows.length) {
    if (tbody) tbody.innerHTML = `<tr><td colspan="5" class="py-8 text-center text-xs text-slate-400">Aucune vente trouvée.</td></tr>`;
    if (mob) mob.innerHTML = `<div class="p-6 text-center text-xs text-slate-400">Aucune vente trouvée.</div>`;
    return;
  }

  if (tbody) {
    tbody.innerHTML = rows.map(v => {
      const cli = v.client_nom || state.clients.find(c => String(c.id) === String(v.client_id))?.nom || '—';
      const ent = v.entreprise_nom || state.entreprises.find(e => String(e.id) === String(v.entreprise_id))?.nom || '—';
      const ok = v.statut_depot === 'depot_recu';
      return `
        <tr class="hover:bg-slate-50/80 transition cursor-pointer" onclick="switchTab('tab-mes-ventes')">
          <td class="py-3 px-4 font-bold text-slate-900">${esc(cli)}</td>
          <td class="py-3 px-4">${entBadge(ent)}</td>
          <td class="py-3 px-4 text-right font-extrabold text-slate-900 tabular-nums">${fmtMoney(v.valeur)}</td>
          <td class="py-3 px-4">
            <span class="px-2 py-0.5 text-[10px] font-extrabold rounded-full ${ok ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-800 border border-amber-200'}">${ok ? 'Confirmé' : 'À confirmer'}</span>
          </td>
          <td class="py-3 px-4 text-slate-500 tabular-nums">${esc(v.date_vente || '')}</td>
        </tr>
      `;
    }).join('');
  }

  if (mob) {
    mob.innerHTML = rows.map(v => {
      const cli = v.client_nom || state.clients.find(c => String(c.id) === String(v.client_id))?.nom || '—';
      const ent = v.entreprise_nom || state.entreprises.find(e => String(e.id) === String(v.entreprise_id))?.nom || '—';
      const ok = v.statut_depot === 'depot_recu';
      return `
        <div class="p-4 flex items-center justify-between gap-3" onclick="switchTab('tab-mes-ventes')">
          <div class="min-w-0 space-y-1">
            <div class="text-xs font-extrabold text-slate-900 truncate">${esc(cli)}</div>
            <div class="flex items-center gap-1.5 flex-wrap">
              ${entBadge(ent)}
              <span class="px-1.5 py-0.5 text-[10px] font-bold rounded-md ${ok ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}">${ok ? 'Confirmé' : 'À confirmer'}</span>
            </div>
          </div>
          <div class="text-right shrink-0">
            <div class="text-xs font-extrabold text-slate-900 tabular-nums">${fmtMoney(v.valeur)}</div>
            <div class="text-[10px] text-slate-400 tabular-nums">${esc(v.date_vente || '')}</div>
          </div>
        </div>
      `;
    }).join('');
  }
}


