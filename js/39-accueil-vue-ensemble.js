// =========================================================================
// COMMANDE 4 : VUE D'ENSEMBLE (BENTO GRID — 100 % MÉTRIQUES KORPO)
// =========================================================================
// La période de l'accueil vient du même sélecteur que les autres pages
const ovPeriode = () => ({ ...readPeriodFilterState('ov-filter'), mode: document.getElementById('ov-filter-period')?.value || 'this_month' });
// Ces périodes ne correspondent pas à des mois entiers : pas d'objectif mensuel à comparer
const ovSousMois = () => ['this_week', 'custom_range'].includes(ovPeriode().mode);

window.setOverviewPeriod = (mode) => {
  const sel = document.getElementById('ov-filter-period');
  if (sel) sel.value = mode || 'this_month';
  syncPeriodInputsVisibility('ov-filter', false);
  korpoSafe('renderOverviewDashboard', () => renderOverviewDashboard());
};

// RDV notés au jour le jour, pour la semaine ou des dates précises
function ovRdvDesJours(repName) {
  const p = ovPeriode();
  const [de, a] = p.mode === 'this_week' ? [p.weekBounds.start, p.weekBounds.end] : [p.startVal, p.endVal].sort();
  let booke = 0, fait = 0;
  Object.entries(dailyRdvLogsStore || {}).forEach(([cle, e]) => {
    const [jour, nom] = cle.split('__');
    if (!e || jour < de || jour > a) return;
    if (repName && resolveKpiRepName(e.rep || nom || '') !== resolveKpiRepName(repName)) return;
    booke += Number(e.booke || 0);
    fait += Number(e.rdv || 0);
  });
  return { booke, fait };
}

function renderOverviewDashboard() {
  if (!currentProfile) return;
  const firstName = String(currentProfile.nom || '').trim().split(/\s+/)[0] || 'équipe';
  const titleEl = document.getElementById('ov-greeting-title');
  if (titleEl) titleEl.textContent = `Bonjour, ${firstName}`;

  const periode = ovPeriode();
  const inPeriod = (v) => matchesSalePeriod(v, periode, true);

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
  if (typeof loadTeamPhotos === 'function') korpoSafe('loadTeamPhotos', () => loadTeamPhotos());

  const totalComm = mySales.reduce((s, v) => s + Number(v.commission_rep || 0), 0);
  const setTxt = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  setTxt('ov-kpi-comm', fmtMoney(totalComm));

  // RDV selon la période sélectionnée
  const repName = resolveKpiRepName(currentProfile.nom || '') || currentProfile.nom;
  const rdvDePeriode = (champ) => overviewPeriodMonths().reduce((s, ym) => s + Number(kpiStore[ym]?.reps?.[repName]?.[champ]?.cumul || 0), 0);
  // Objectifs du mois (barres épaisses)
  const moisPeriode = overviewPeriodMonths();
  const salesGoal = ovSousMois() || periode.mode === 'all' ? 0 : moisPeriode.reduce((s, ym) => s + (getSalesTargetForRep(repName, ym) || 150000), 0);
  const salesMonthVol = mySales.reduce((s, v) => s + Number(v.valeur || 0), 0);
  const salesPct = salesGoal > 0 ? Math.round((salesMonthVol / salesGoal) * 100) : 0;

  // RDV du jour
  const todayRdv = getTodayDailyRdvEntry(repName);
  setTxt('ov-rdv-booke-val', String(todayRdv.booke));
  setTxt('ov-rdv-realise-val', String(todayRdv.rdv));
  const rdvJours = ovSousMois() ? ovRdvDesJours(repName) : null;
  setTxt('ov-rdv-month-pill', `${overviewPeriodText().titre} : ${rdvJours ? rdvJours.booke : rdvDePeriode('Booké')} bookés · ${rdvJours ? rdvJours.fait : rdvDePeriode('RDV Réalisé')} réalisés`);

  korpoSafe('renderOverviewCalendar', () => renderOverviewCalendar());
  renderOverviewHero({ repName, salesGoal, salesMonthVol, salesPct, mySales, pendingSales });
  const mois = new Set(overviewPeriodMonths());
  renderOverviewAdmin(mySales, myOwnSalesOnly, (ym) => mois.has(ym));
}

// Grands chiffres, bandeau, commissions et liste « À faire »
function renderOverviewHero(d) {
  const $ = (id) => document.getElementById(id);
  if (!$('kx-stack')) return;
  const set = (id, val) => { $(id).textContent = val; };
  const equipe = isEffectiveAdminView();


  const liste = computeRanking(overviewRankPeriod());
  const moi = liste.findIndex(r => resolveKpiRepName(r.nom) === resolveKpiRepName(d.repName));
  renderOverviewMotivation(d, liste, moi, equipe);

  // D'où viennent les commissions de la période : les trois plus grosses compagnies, puis le reste
  const parCompagnie = {};
  d.mySales.forEach(v => {
    const nom = v.entreprise_nom || state.entreprises.find(e => String(e.id) === String(v.entreprise_id))?.nom || 'Autre';
    parCompagnie[nom] = (parCompagnie[nom] || 0) + Math.max(0, Number(v.commission_rep || 0));
  });
  const classees = Object.entries(parCompagnie).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const parts = classees.length > 4 ? [...classees.slice(0, 3), ['Autres', classees.slice(3).reduce((s, p) => s + p[1], 0)]] : classees;
  const total = parts.reduce((s, p) => s + p[1], 0);
  $('kx-stack').innerHTML = parts.map(([nom, v], i) =>
    `<div style="flex:${Math.max(Math.round(v / total * 100), 18)}"><span>${fmtMoney0(v)}</span><b class="${['s-sun', 's-ink', 's-grey', 's-sun'][i]}" title="${esc(nom)} : ${fmtMoney(v)} (${Math.round(v / total * 100)} %)">${esc(nom)}</b></div>`).join('')
    || '<div style="flex:1">Aucune commission sur cette période.</div>';

  const attente = d.pendingSales.slice(0, 5);
  $('kx-todo-count').dataset.depots = String(d.pendingSales.length);
  if (typeof renderTasks === 'function') renderTasks();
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
  $('kx-quest-meter').parentElement.classList.toggle('hidden', !d.salesGoal);
  $('kx-quest-text').innerHTML = !d.salesGoal
    ? `<b>${fmtMoney0(d.salesMonthVol)}</b> vendus ${overviewPeriodText().sur} 💰`
    : reste > 0
    ? `Plus que <b>${fmtMoney0(reste)}</b> pour atteindre votre objectif ${overviewPeriodText().de} 💰`
    : `<b>Objectif ${overviewPeriodText().de} atteint</b>, bravo ! 🎉`;
  $('kx-quest-meter').style.transform = `translateX(${Math.max(0, Math.min(100, d.salesPct)) - 100}%)`;
  const devant = moi > 0 ? liste[moi - 1] : null;
  $('kx-rank').textContent = moi < 0 || !(liste[moi].total > 0) ? ''
    : devant ? `${moi + 1}ᵉ au classement · ${fmtMoney0(devant.total - liste[moi].total)} pour rejoindre ${String(devant.nom).split(/\s+/)[0]}`
    : `En tête du classement ${overviewPeriodText().sur}`;

  // Les quatre premiers, et toujours la personne connectée
  const rangs = liste.map((r, i) => ({ ...r, rang: i })).filter(r => r.total > 0);
  const top = rangs.slice(0, 4);
  const mien = rangs.find(r => r.rang === moi);
  if (mien && !top.includes(mien)) top[top.length - 1] = mien;
  $('kx-board').innerHTML = top.length ? top.map(r => `
    <li class="${r.rang === moi ? 'me' : ''}"><span class="medal">${['🥇', '🥈', '🥉'][r.rang] || r.rang + 1}</span>
      <span class="nom">${r.rang === moi ? 'Vous' : esc(r.nom)}</span><b>${fmtMoney0(r.total)}</b></li>`).join('')
    : `<li><span class="nom">Aucune vente ${overviewPeriodText().sur} : la première place est libre.</span></li>`;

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
  Object.keys(ovSousMois() ? {} : kpiStore || {}).filter(ym => isValidYearMonth(ym) && inPeriodYm(ym)).forEach(ym => {
    Object.values(kpiStore[ym]?.reps || {}).forEach(r => {
      rdv += Number(r['RDV Réalisé']?.cumul || 0);
      closed += Number(r['Ventes OTS']?.cumul || 0) + Number(r['Ventes SUIVI']?.cumul || 0);
    });
  });

  if (ovSousMois()) { rdv = ovRdvDesJours('').fait; closed = sales.length; }

  // En vue directeur, « commission_rep » de ces lignes contient VOTRE part : celle du représentant est dans _repCommAmount
  const partRep = (list) => list.reduce((s, v) => s + Number(v._repCommAmount ?? v.commission_rep ?? 0), 0);

  const tile = (label, value, sub) => `<div class="kx-kpi"><small>${label}</small><strong>${value}</strong><span>${sub}</span></div>`;
  $('kx-admin-kpis').innerHTML =
    tile('Volume de l’équipe', fmtMoney0(sum(sales, 'valeur')), `${sales.length} vente${sales.length > 1 ? 's' : ''} · confirmé : ${fmtMoney0(sum(confirmed, 'valeur'))}`)
    + tile('En attente de dépôt', fmtMoney0(sum(pending, 'valeur')), `${pending.length} dossier${pending.length > 1 ? 's' : ''}`)
    + tile('Commissions représentants', fmtMoney0(partRep(sales)), `Confirmé : ${fmtMoney0(partRep(confirmed))}`)
    + tile('Commissions Olivier', fmtMoney0(sum(sales, 'commission_olivier')), `Confirmé : ${fmtMoney0(sum(confirmed, 'commission_olivier'))}`)
    + tile('Closing', rdv > 0 ? `${(closed / rdv * 100).toFixed(1).replace('.', ',')} %` : '—', `${closed} vente${closed > 1 ? 's' : ''} / ${rdv} RDV`);

  const short = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc'];
  // Trimestre et année : leurs mois. Sinon les 6 mois jusqu'à la période choisie (12 pour « Tout »)
  const p = ovPeriode();
  const enMois = p.mode === 'this_quarter' || p.mode === 'this_year';
  const dernier = p.mode === 'specific_month' ? p.monthVal : p.mode === 'custom_range' ? [p.startVal, p.endVal].sort()[1].slice(0, 7) : currentMonthStr;
  const [an, mm] = dernier.split('-').map(Number);
  const n = p.mode === 'all' ? 12 : 6;
  const fenetre = enMois ? overviewPeriodMonths() : Array.from({ length: n }, (_, i) => localYmd(new Date(an, mm - n + i, 1)).slice(0, 7));
  const companyOf = (v) => v.entreprise_nom || state.entreprises.find(e => String(e.id) === String(v.entreprise_id))?.nom || 'Autre';
  const months = fenetre.map(ym => {
    const duMois = allSales.filter(v => getSaleStatsMonth(v) === ym);
    const parEntreprise = {};
    duMois.forEach(v => { parEntreprise[companyOf(v)] = (parEntreprise[companyOf(v)] || 0) + Number(v.valeur || 0); });
    return { label: short[Number(ym.slice(5)) - 1], total: sum(duMois, 'valeur'), parts: Object.entries(parEntreprise).sort((a, b) => b[1] - a[1]) };
  });
  const titre = document.getElementById('kx-admin-months-title');
  if (titre) titre.textContent = enMois ? overviewPeriodText().titre : `${n} derniers mois`;
  if (titre && p.mode === 'specific_month') titre.textContent = `6 mois jusqu’à ${formatYearMonthLabelFr(dernier)}`;
  drawMonthsCurve($('kx-admin-months'), months);

  const nameOf = (v) => v.entreprise_nom || state.entreprises.find(e => String(e.id) === String(v.entreprise_id))?.nom || 'Autre';
  const partners = {};
  sales.forEach(v => { partners[nameOf(v)] = (partners[nameOf(v)] || 0) + Number(v.valeur || 0); });
  const best = Object.entries(partners).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const row = (name, small, amount) => `<div class="kx-row"><span>${esc(name)}${small ? `<small>${esc(small)}</small>` : ''}</span><b>${fmtMoney0(amount)}</b></div>`;
  const none = '<div class="kx-sub">Aucune vente sur cette période.</div>';
  $('kx-admin-partners').innerHTML = best.map(([n, t]) => row(n, '', t)).join('') || none;

  const recent = [...sales].sort((a, b) => String(b.date_vente || '').localeCompare(String(a.date_vente || ''))).slice(0, 5);
  $('kx-admin-recent').innerHTML = recent.map(v => {
    const client = v.client_nom || state.clients.find(c => String(c.id) === String(v.client_id))?.nom || 'Client';
    const rep = state.representants?.find(r => String(r.id) === String(v.representant_id))?.nom || '';
    return row(client, [rep, nameOf(v), v.statut_depot === 'depot_recu' ? '' : 'à confirmer'].filter(Boolean).join(' · '), v.valeur);
  }).join('') || none;
}

// Courbe des 6 derniers mois : la ligne se trace de gauche à droite
function drawMonthsCurve(box, months) {
  const signature = JSON.stringify(months);
  if (box.dataset.courbe === signature) return; // mêmes chiffres : ne pas rejouer l'animation
  box.dataset.courbe = signature;
  const max = Math.max(1, ...months.map(m => m.total));
  const pts = months.map((m, i) => ({
    ...m,
    x: (i + 0.5) / months.length * 100,
    y: 86 - (Math.max(0, m.total) / max) * 68 // place pour le montant au-dessus du point le plus haut
  }));
  const ligne = pts.map((p, i) => {
    if (!i) return `M${p.x} ${p.y}`;
    const a = pts[i - 1], mx = (a.x + p.x) / 2;
    return `C${mx} ${a.y} ${mx} ${p.y} ${p.x} ${p.y}`;
  }).join(' ');
  box.innerHTML =
    `<div class="kx-curve-plot">
       <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
         <path class="aire" d="${ligne} L${pts[pts.length - 1].x} 100 L${pts[0].x} 100 Z"/>
         <path class="trait" d="${ligne}"/>
       </svg>
       ${pts.map((p, i) => `<span class="point" style="left:${p.x}%;top:${p.y}%;--i:${i}">${p.total ? `<b>${Math.round(p.total / 1000)} k</b>` : ''}</span>`).join('')}
     </div>
     <div class="kx-curve-zones">${pts.map((p, i) => curveTip(p, i, pts.length)).join('')}</div>
     <div class="kx-curve-axe">${pts.map(p => `<small>${p.label}</small>`).join('')}</div>`;
}

// Mois couverts par la période choisie sur l'accueil (trimestre et année complets)
function overviewPeriodMonths() {
  const p = ovPeriode();
  const annee = currentMonthStr.slice(0, 4);
  const nums = Array.from({ length: 12 }, (_, i) => `${annee}-${String(i + 1).padStart(2, '0')}`);
  if (p.mode === 'this_year') return nums;
  if (p.mode === 'this_quarter') return nums.filter(ym => getQuarterForMonth(ym) === p.currentQuarter);
  if (p.mode === 'specific_month') return [p.monthVal];
  if (p.mode === 'all') {
    const tous = new Set([currentMonthStr, ...Object.keys(kpiStore || {}).filter(isValidYearMonth)]);
    (state.mesVentes || []).forEach(v => { const ym = getSaleStatsMonth(v); if (ym) tous.add(ym); });
    return [...tous].sort();
  }
  return [currentMonthStr];
}

function overviewPeriodText() {
  const p = ovPeriode();
  return {
    this_week: { titre: 'Semaine', de: 'de la semaine', sur: 'cette semaine' },
    this_month: { titre: 'Ce mois', de: 'du mois', sur: 'ce mois-ci' },
    this_quarter: { titre: 'Trimestre', de: 'du trimestre', sur: 'ce trimestre' },
    this_year: { titre: 'Année', de: 'de l’année', sur: 'cette année' },
    all: { titre: 'Tout', de: 'global', sur: 'depuis le début' },
    specific_month: { titre: p.label, de: `de ${p.label}`, sur: `en ${p.label}` },
    custom_range: { titre: 'Dates précises', de: 'de la période', sur: 'sur ces dates' }
  }[p.mode];
}

function overviewRankPeriod() {
  return ovPeriode();
}

// Détail d'un mois au survol (ou au toucher) : montant total et part de chaque entreprise
function curveTip(p, i, n) {
  const bord = i < n / 3 ? 'gauche' : i >= n * 2 / 3 ? 'droite' : '';
  const lignes = p.parts.map(([nom, montant]) =>
    `<span class="ligne"><span>${esc(nom)}</span><b>${fmtMoney0(montant)}</b><small>${p.total > 0 ? Math.round(montant / p.total * 100) : 0} %</small></span>`).join('');
  return `<span class="kx-curve-zone ${bord}" tabindex="0">
    <span class="bulle" role="tooltip">
      <span class="total">${p.label} · ${fmtMoney0(p.total)}</span>
      ${lignes || '<span class="ligne"><span>Aucune vente</span></span>'}
    </span></span>`;
}
