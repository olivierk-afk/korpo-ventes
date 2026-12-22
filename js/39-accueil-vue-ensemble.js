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
  if (titleEl) titleEl.textContent = `Bonjour, ${firstName}`;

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

  if (typeof renderProfilePhoto === 'function') renderProfilePhoto();

  const totalComm = mySales.reduce((s, v) => s + Number(v.commission_rep || 0), 0);
  const setTxt = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  setTxt('ov-kpi-comm', fmtMoney(totalComm));
  setTxt('ov-kpi-pending', String(pendingSales.length));

  // RDV selon la période sélectionnée (Ce mois / Trimestre / Année)
  const repName = resolveKpiRepName(currentProfile.nom || '') || currentProfile.nom;
  const curMonthObj = kpiStore[currentMonthStr]?.reps?.[repName];
  const rdvBooke = Number(curMonthObj?.['Booké']?.cumul || 0);
  const rdvReaMonth = Number(curMonthObj?.['RDV Réalisé']?.cumul || 0);
  const periodRdvRea = Object.keys(kpiStore || {}).filter(ym => {
    if (!isValidYearMonth(ym)) return false;
    if (overviewPeriodMode === 'this_quarter') return getQuarterForMonth(ym) === curQ;
    if (overviewPeriodMode === 'this_year') return ym.startsWith(curY);
    return ym === currentMonthStr;
  }).reduce((s, ym) => s + Number(kpiStore[ym]?.reps?.[repName]?.['RDV Réalisé']?.cumul || 0), 0);

  // Objectifs du mois (barres épaisses)
  const salesGoal = getSalesTargetForRep(repName, currentMonthStr) || 150000;
  const salesMonthVol = myOwnSalesOnly.filter(v => getSaleStatsMonth(v) === currentMonthStr).reduce((s, v) => s + Number(v.valeur || 0), 0);
  const salesPct = salesGoal > 0 ? Math.round((salesMonthVol / salesGoal) * 100) : 0;

  // RDV du jour
  const todayRdv = getTodayDailyRdvEntry(repName);
  setTxt('ov-rdv-booke-val', String(todayRdv.booke));
  setTxt('ov-rdv-realise-val', String(todayRdv.rdv));
  setTxt('ov-rdv-month-pill', `Ce mois : ${rdvBooke} bookés · ${rdvReaMonth} réalisés`);

  renderOverviewHero({ repName, salesGoal, salesMonthVol, salesPct, mySales, pendingSales, periodRdvRea });
  renderOverviewAdmin(mySales, myOwnSalesOnly, (ym) => overviewPeriodMode === 'this_quarter' ? getQuarterForMonth(ym) === curQ : overviewPeriodMode === 'this_year' ? ym.startsWith(curY) : ym === currentMonthStr);
}

// Grands chiffres, bandeau, commissions et liste « À faire »
function renderOverviewHero(d) {
  const $ = (id) => document.getElementById(id);
  if (!$('kx-stack')) return;
  const set = (id, val) => { $(id).textContent = val; };
  const equipe = isEffectiveAdminView();

  set('kx-n-sales', String(d.mySales.length));
  set('kx-n-rdv', String(d.periodRdvRea));

  const liste = window._korpoRankMois || [];
  const moi = liste.findIndex(r => resolveKpiRepName(r.nom) === resolveKpiRepName(d.repName));
  renderOverviewMotivation(d, liste, moi, equipe);

  // Répartition des commissions de la période
  const somme = (liste) => liste.reduce((s, v) => s + Math.max(0, Number(v.commission_rep || 0)), 0);
  const parts = [
    ['Payé', somme(d.mySales.filter(v => v.statut_paiement === 'paye')), 's-sun'],
    ['À verser', somme(d.mySales.filter(v => v.statut_paiement !== 'paye' && v.statut_depot === 'depot_recu')), 's-ink'],
    ['En attente', somme(d.mySales.filter(v => v.statut_paiement !== 'paye' && v.statut_depot !== 'depot_recu')), 's-grey']
  ];
  const total = parts.reduce((s, p) => s + p[1], 0);
  const pct = (v) => total > 0 ? Math.round((v / total) * 100) : 0;
  $('kx-stack').innerHTML = parts.map(([l, v, c]) =>
    `<div style="flex:${Math.max(pct(v), 18)}"><span>${pct(v)} %</span><b class="${c}" title="${l} : ${fmtMoney(v)}">${l}</b></div>`).join('');

  const attente = d.pendingSales.slice(0, 5);
  set('kx-todo-count', String(d.pendingSales.length));
  $('kx-todo').innerHTML = attente.map(v => {
    const cli = v.client_nom || state.clients.find(c => String(c.id) === String(v.client_id))?.nom || 'Client';
    return `<button type="button" class="kx-task" onclick="switchTab('tab-mes-ventes')">
      <span class="ico">💵</span><span class="txt">${esc(cli)}<small>Dépôt à confirmer · ${fmtMoney0(v.valeur)}</small></span><span class="dot"></span></button>`;
  }).join('') + `<button type="button" class="kx-task" onclick="const r=document.getElementById('kx-rdv');r.open=true;r.scrollIntoView({behavior:'smooth',block:'center'})">
      <span class="ico">📞</span><span class="txt">Noter mes RDV du jour<small>Bookés et réalisés</small></span><span class="dot"></span></button>`;
}


// Série : jours ouvrables consécutifs avec au moins une vente (aujourd'hui sans vente ne la brise pas encore)
function serieDeVentes(dates) {
  const cle = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  const jour = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  let serie = 0;
  for (let i = 0; i < 90; i++, jour.setDate(jour.getDate() - 1)) {
    if (dates.has(cle(jour))) serie++;
    else if (i > 0 && jour.getDay() !== 0 && jour.getDay() !== 6) break;
  }
  return serie;
}

// Bandeau et classement
function renderOverviewMotivation(d, liste, moi, equipe) {
  const $ = (id) => document.getElementById(id);
  const mesVentes = (state.mesVentes || []).filter(v =>
    equipe || currentProfile.role !== 'admin' || String(v.representant_id) === String(currentProfile.id));

  $('kx-hype').classList.toggle('hidden', equipe);
  const serie = serieDeVentes(new Set(mesVentes.map(v => String(v.date_vente || '').slice(0, 10))));
  $('kx-streak-text').textContent = serie > 0 ? `${serie} jour${serie > 1 ? 's' : ''} de suite` : 'Lancez votre série';
  $('kx-streak-days').innerHTML = Array.from({ length: 7 }, (_, i) => `<i class="${i < serie ? '' : 'no'}"></i>`).join('');
  const reste = d.salesGoal - d.salesMonthVol;
  $('kx-quest-text').innerHTML = reste > 0
    ? `Plus que <b>${fmtMoney0(reste)}</b> pour atteindre votre objectif du mois 💰`
    : '<b>Objectif du mois atteint</b>, bravo ! 🎉';
  $('kx-quest-meter').style.width = `${Math.max(0, Math.min(100, d.salesPct))}%`;
  const devant = moi > 0 ? liste[moi - 1] : null;
  $('kx-rank').textContent = moi < 0 || !(liste[moi].total > 0) ? ''
    : devant ? `${moi + 1}ᵉ au classement · ${fmtMoney0(devant.total - liste[moi].total)} pour rejoindre ${String(devant.nom).split(/\s+/)[0]}`
    : 'En tête du classement ce mois-ci';

  // Les quatre premiers, et toujours la personne connectée
  const rangs = liste.map((r, i) => ({ ...r, rang: i })).filter(r => r.total > 0);
  const top = rangs.slice(0, 4);
  const mien = rangs.find(r => r.rang === moi);
  if (mien && !top.includes(mien)) top[top.length - 1] = mien;
  $('kx-board').innerHTML = top.length ? top.map(r => `
    <li class="${r.rang === moi ? 'me' : ''}"><span class="medal">${['🥇', '🥈', '🥉'][r.rang] || r.rang + 1}</span>
      <span class="nom">${r.rang === moi ? 'Vous' : esc(r.nom)}</span><b>${fmtMoney0(r.total)}</b></li>`).join('')
    : '<li><span class="nom">Aucune vente ce mois-ci : la première place est libre.</span></li>';

}

// Vue équipe de l'accueil, réservée au mode administrateur
function renderOverviewAdmin(sales, allSales, inPeriodYm) {
  const box = document.getElementById('kx-admin');
  if (!box) return;
  const equipe = isEffectiveAdminView();
  box.classList.toggle('hidden', !equipe);
  if (!equipe) return;
  const $ = (id) => document.getElementById(id);
  const sum = (list, key) => list.reduce((s, v) => s + Number(v[key] || 0), 0);
  const confirmed = sales.filter(v => v.statut_depot === 'depot_recu');
  const pending = sales.filter(v => v.statut_depot !== 'depot_recu');

  let rdv = 0, closed = 0;
  Object.keys(kpiStore || {}).filter(ym => isValidYearMonth(ym) && inPeriodYm(ym)).forEach(ym => {
    Object.values(kpiStore[ym]?.reps || {}).forEach(r => {
      rdv += Number(r['RDV Réalisé']?.cumul || 0);
      closed += Number(r['Ventes OTS']?.cumul || 0) + Number(r['Ventes SUIVI']?.cumul || 0);
    });
  });

  const tile = (label, value, sub) => `<div class="kx-kpi"><small>${label}</small><strong>${value}</strong><span>${sub}</span></div>`;
  $('kx-admin-kpis').innerHTML =
    tile('Volume de l’équipe', fmtMoney0(sum(sales, 'valeur')), `Confirmé : ${fmtMoney0(sum(confirmed, 'valeur'))}`)
    + tile('En attente de dépôt', fmtMoney0(sum(pending, 'valeur')), `${pending.length} dossier${pending.length > 1 ? 's' : ''}`)
    + tile('Commissions représentants', fmtMoney0(sum(sales, 'commission_rep')), `Confirmé : ${fmtMoney0(sum(confirmed, 'commission_rep'))}`)
    + tile('Commissions Olivier', fmtMoney0(sum(sales, 'commission_olivier')), `Confirmé : ${fmtMoney0(sum(confirmed, 'commission_olivier'))}`)
    + tile('Closing', rdv > 0 ? `${(closed / rdv * 100).toFixed(1).replace('.', ',')} %` : '—', `${closed} vente${closed > 1 ? 's' : ''} / ${rdv} RDV`);

  const short = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc'];
  const months = Array.from({ length: 6 }, (_, i) => {
    const m = new Date(today.getFullYear(), today.getMonth() - 5 + i, 1);
    const ym = `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`;
    return { label: short[m.getMonth()], total: sum(allSales.filter(v => getSaleStatsMonth(v) === ym), 'valeur') };
  });
  const max = Math.max(1, ...months.map(m => m.total));
  $('kx-admin-months').innerHTML = months.map(m => `<div title="${fmtMoney(m.total)}"><b>${m.total ? `${Math.round(m.total / 1000)} k` : ''}</b><i style="height:${Math.max(3, m.total / max * 100)}%"></i><small>${m.label}</small></div>`).join('');

  const nameOf = (v) => v.entreprise_nom || state.entreprises.find(e => String(e.id) === String(v.entreprise_id))?.nom || 'Autre';
  const partners = {};
  sales.forEach(v => { partners[nameOf(v)] = (partners[nameOf(v)] || 0) + Number(v.valeur || 0); });
  const best = Object.entries(partners).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const row = (name, small, amount) => `<div class="kx-row"><span>${esc(name)}${small ? `<small>${esc(small)}</small>` : ''}</span><b>${fmtMoney0(amount)}</b></div>`;
  const none = '<div class="kx-sub">Aucune vente sur cette période.</div>';
  $('kx-admin-partners').innerHTML = best.map(([n, t]) => row(n, '', t)).join('') || none;

  const recent = [...allSales].sort((a, b) => String(b.date_vente || '').localeCompare(String(a.date_vente || ''))).slice(0, 5);
  $('kx-admin-recent').innerHTML = recent.map(v => {
    const client = v.client_nom || state.clients.find(c => String(c.id) === String(v.client_id))?.nom || 'Client';
    const rep = state.representants?.find(r => String(r.id) === String(v.representant_id))?.nom || '';
    return row(client, [rep, nameOf(v), v.statut_depot === 'depot_recu' ? '' : 'à confirmer'].filter(Boolean).join(' · '), v.valeur);
  }).join('') || none;
}
