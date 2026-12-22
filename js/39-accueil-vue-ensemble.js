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

  const totalVol = mySales.reduce((s, v) => s + Number(v.valeur || 0), 0);
  const confirmedVol = confirmedSales.reduce((s, v) => s + Number(v.valeur || 0), 0);
  const pendingVol = pendingSales.reduce((s, v) => s + Number(v.valeur || 0), 0);
  const totalComm = mySales.reduce((s, v) => s + Number(v.commission_rep || 0), 0);
  const paidComm = mySales.filter(v => v.statut_paiement === 'paye').reduce((s, v) => s + Number(v.commission_rep || 0), 0);

  const setTxt = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  korpoCountUp('ov-total-volume', totalVol, fmtMoney);
  setTxt('ov-volume-sub', `Confirmé : ${fmtMoney(confirmedVol)}`);
  korpoCountUp('ov-kpi-comm', totalComm, fmtMoney);
  setTxt('ov-kpi-comm-sub', fmtMoney0(paidComm));
  setTxt('ov-kpi-confirmed', fmtMoney0(confirmedVol));
  setTxt('ov-kpi-confirmed-sub', `En attente (${pendingSales.length})`);
  setTxt('ov-kpi-pending', String(pendingSales.length));
  setTxt('ov-kpi-pending-sub', fmtMoney0(pendingVol));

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
  setTxt('ov-kpi-closing', `${Math.round(closingPct)} %`);
  setTxt('ov-kpi-closing-sub', 'RDV réalisés');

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
    partnersBox.innerHTML = topPartners.length
      ? topPartners.map(([name, val]) => `<div class="kx-line"><span>${esc(name)}</span><b>${fmtMoney0(val)}</b></div>`).join('')
      : `<div class="kx-line"><span>Aucune vente sur cette période</span></div>`;
  }

  // Objectifs du mois (barres épaisses)
  const salesGoal = getSalesTargetForRep(repName, currentMonthStr) || 150000;
  const commGoal = getCommissionTargetForRep(repName, currentMonthStr) || 8000;
  const salesMonthVol = myOwnSalesOnly.filter(v => getSaleStatsMonth(v) === currentMonthStr).reduce((s, v) => s + Number(v.valeur || 0), 0);
  const commMonthVol = myOwnSalesOnly.filter(v => getSaleStatsMonth(v) === currentMonthStr).reduce((s, v) => s + Number(v.commission_rep || 0), 0);
  const salesPct = salesGoal > 0 ? Math.round((salesMonthVol / salesGoal) * 100) : 0;
  const commPct = commGoal > 0 ? Math.round((commMonthVol / commGoal) * 100) : 0;

  // RDV du jour
  const todayRdv = getTodayDailyRdvEntry(repName);
  setTxt('ov-rdv-booke-val', String(todayRdv.booke));
  setTxt('ov-rdv-realise-val', String(todayRdv.rdv));
  setTxt('ov-rdv-month-pill', `${rdvBooke} bookés · ${rdvReaMonth} réa.`);

  renderOverviewHero({ repName, salesGoal, salesMonthVol, salesPct, commPct, closingPct, mySales, pendingSales, periodRdvRea });

  // Six derniers mois de commissions : une barre fine par mois, le mois courant en évidence
  const chartBox = document.getElementById('ov-monthly-chart');
  if (chartBox) {
    const shortM = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc'];
    const buckets = [];
    for (let i = 5; i >= 0; i--) {
      const m = new Date(today.getFullYear(), today.getMonth() - i, 1);
      const ym = `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`;
      const tot = myOwnSalesOnly.filter(v => getSaleStatsMonth(v) === ym).reduce((s, v) => s + Number(v.commission_rep || 0), 0);
      buckets.push({ lbl: shortM[m.getMonth()], tot, now: i === 0 });
    }
    const max = Math.max(1, ...buckets.map(b => b.tot));
    chartBox.innerHTML = buckets.map(b => `
      <div class="${b.now ? 'now' : ''}" title="${esc(b.lbl)} : ${fmtMoney(b.tot)}">
        ${b.now ? `<em>${fmtMoney0(b.tot)}</em>` : ''}
        <i style="height:${Math.max(6, Math.round((Math.max(0, b.tot) / max) * 100))}%"></i>
        <span>${b.lbl}</span>
      </div>`).join('');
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




// Barres d'objectifs, grands chiffres, profil, anneau, commissions et liste « À faire »
function renderOverviewHero(d) {
  const $ = (id) => document.getElementById(id);
  if (!$('kx-ring-val')) return;
  const set = (id, val) => { $(id).textContent = val; };
  const equipe = isEffectiveAdminView();

  set('kx-g-sales', `${d.salesPct} %`);
  set('kx-g-comm', `${d.commPct} %`);
  const jours = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  set('kx-g-time', `${Math.round((today.getDate() / jours) * 100)} %`);
  set('kx-n-sales', String(d.mySales.length));
  set('kx-n-rdv', String(d.periodRdvRea));

  const nom = String(currentProfile.nom || '').trim();
  set('kx-initials', nom.split(/\s+/).map(p => p[0]).slice(0, 2).join('').toUpperCase());
  set('kx-name', nom);
  const liste = window._korpoRankMois || [];
  const moi = liste.findIndex(r => resolveKpiRepName(r.nom) === resolveKpiRepName(d.repName));
  const devant = moi > 0 ? liste[moi - 1] : null;
  let role = equipe ? 'Vue équipe' : (currentProfile.role === 'admin' ? 'Direction' : 'Représentant');
  if (!equipe && moi >= 0 && liste[moi].total > 0) {
    role = devant
      ? `${moi + 1}ᵉ au classement · ${fmtMoney0(devant.total - liste[moi].total)} pour rejoindre ${String(devant.nom).split(/\s+/)[0]}`
      : '🥇 En tête du classement ce mois-ci';
  }
  set('kx-role', role);

  set('kx-ring-pct', `${d.salesPct} %`);
  set('kx-ring-label', `${fmtMoney0(d.salesMonthVol)} / ${fmtMoney0(d.salesGoal)}`);
  $('kx-ring-val').style.strokeDashoffset = 100 - Math.max(0, Math.min(100, d.salesPct));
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
  set('kx-comm-pct', `${pct(parts[0][1])} %`);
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

// Affiche un montant; l’animation des chiffres est dans 42-chiffres-animes.js
function korpoCountUp(id, value, format) {
  const el = document.getElementById(id);
  if (el) el.textContent = format(value);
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

// Bandeau, classement et semaine en cours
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

  // Les quatre premiers, et toujours la personne connectée
  const rangs = liste.map((r, i) => ({ ...r, rang: i })).filter(r => r.total > 0);
  const top = rangs.slice(0, 4);
  const mien = rangs.find(r => r.rang === moi);
  if (mien && !top.includes(mien)) top[top.length - 1] = mien;
  $('kx-board').innerHTML = top.length ? top.map(r => `
    <li class="${r.rang === moi ? 'me' : ''}"><span class="medal">${['🥇', '🥈', '🥉'][r.rang] || r.rang + 1}</span>
      <span class="nom">${r.rang === moi ? 'Vous' : esc(r.nom)}</span><b>${fmtMoney0(r.total)}</b></li>`).join('')
    : '<li><span class="nom">Aucune vente ce mois-ci : la première place est libre.</span></li>';

  const lundi = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ((today.getDay() + 6) % 7));
  const semaine = Array.from({ length: 7 }, (_, i) => {
    const x = new Date(lundi.getFullYear(), lundi.getMonth(), lundi.getDate() + i);
    return { num: x.getDate(), cle: `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`, auj: x.toDateString() === today.toDateString() };
  });
  $('kx-week').innerHTML = semaine.map((j, i) =>
    `<span class="${j.auj ? 'auj' : ''}">${['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'][i]}<b>${j.num}</b></span>`).join('');
  const jours = new Set(semaine.map(j => j.cle));
  const evts = mesVentes.filter(v => jours.has(String(v.date_vente || '').slice(0, 10)))
    .sort((a, b) => String(b.date_vente).localeCompare(String(a.date_vente))).slice(0, 3);
  $('kx-week-events').innerHTML = evts.length ? evts.map((v, i) => {
    const cli = v.client_nom || state.clients.find(c => String(c.id) === String(v.client_id))?.nom || 'Client';
    const ent = v.entreprise_nom || state.entreprises.find(e => String(e.id) === String(v.entreprise_id))?.nom || '';
    return `<button type="button" class="kx-ev ${i % 2 ? 'clair' : 'fonce'}" onclick="switchTab('tab-mes-ventes')">${esc(cli)} · ${fmtMoney0(v.valeur)}<small>${esc(ent)} · ${v.statut_depot === 'depot_recu' ? 'dépôt confirmé' : 'à confirmer'}</small></button>`;
  }).join('') : '<button type="button" class="kx-ev clair" onclick="openNewSaleDrawer()">Aucune vente cette semaine<small>Déclarez la première</small></button>';
}
