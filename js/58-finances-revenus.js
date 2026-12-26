// Revenus de Korpo hors ventes : frais de gestion des ententes signées et rendez-vous des setters.
// Frais : le plein montant par mois, à partir du mois de début, jusqu'au mois d'arrêt.
// Rendez-vous : offre « rdv » au mois de la réservation (sauf annulé), offre « vente » au mois de la vente.
(function () {
  const CLE_FINS = 'korpo_fin_entente_fin_v1';
  let ententes = [], rdvs = [], verses = new Set(), lu = 0, enCours = false;

  const moisDe = (d) => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`; };
  const cent = (n) => Math.round(n * 100) / 100;
  const fins = () => lsGetJson(CLE_FINS, '{}');
  const nomEntreprise = (id) => state.entreprises.find((e) => String(e.id) === String(id))?.nom || 'Entreprise retirée';

  // Même lecture que la fonction des ententes : les frais ne valent que si la représentation est retenue
  function modalites(e) {
    const options = (e.choix || []).flatMap((c) => c.options);
    const route = options.find((o) => /repr[ée]sentation/i.test(o));
    const m = e.modalites || {};
    const frais = m.frais ?? (Number(String(route?.match(/(\d+)\s*\$\s*\/\s*mois/)?.[1] || '')) || 0);
    return { frais: !options.length || route ? Number(frais) : 0, debut: m.debut || moisDe(e.signee_le) };
  }

  // Une seule entente compte par entreprise et par mois : la dernière signée qui a commencé
  function ententesDuMois(ym) {
    const arrets = fins(), parNom = new Map();
    for (const e of [...ententes].sort((a, b) => String(b.signee_le).localeCompare(String(a.signee_le)))) {
      const cle = String(e.entreprise_nom).trim().toLowerCase(), m = modalites(e);
      if (arrets[e.id]?.jamais || m.debut > ym || parNom.has(cle)) continue;
      parNom.set(cle, { e, m });
    }
    return [...parNom.values()].filter(({ e, m }) => m.frais > 0 && !(arrets[e.id]?.fin < ym));
  }

  const rdvDuMois = (ym) => rdvs.filter((r) => (r.offre === 'rdv'
    ? r.statut !== 'annule' && moisDe(r.booke_le) === ym
    : r.statut === 'vendu' && moisDe(r.vendu_le) === ym));

  // Lignes de revenu des mois demandés. Un mois à venir n'est pas un revenu, sauf pour les prévisions.
  function revenus(mois, avecAVenir) {
    const out = [];
    for (const ym of mois) {
      if (!avecAVenir && ym > currentMonthStr) continue;
      for (const { e, m } of ententesDuMois(ym)) out.push({ ym, nom: e.entreprise_nom, type: 'frais', montant: m.frais });
      for (const r of rdvDuMois(ym)) out.push({ ym, nom: nomEntreprise(r.entreprise_id), type: 'rdv', montant: Number(r.prix) });
    }
    return out;
  }

  // Ce que Korpo doit aux setters pour ces rendez-vous
  function primes(mois) {
    let total = 0, du = 0;
    for (const ym of mois) for (const r of rdvDuMois(ym)) {
      total += Number(r.prime);
      if (!verses.has(String(r.id))) du += Number(r.prime);
    }
    return { total: cent(total), du: cent(du) };
  }

  // Les mois qui ont des revenus, pour que « Année » et « Tout » ne les oublient pas
  function moisAvecRevenus() {
    const out = new Set(rdvs.flatMap((r) => [r.booke_le, r.vendu_le].filter(Boolean).map(moisDe)));
    for (const e of ententes) {
      for (let ym = modalites(e).debut, n = 0; ym <= currentMonthStr && n < 120; n++) {
        out.add(ym);
        const [a, m] = ym.split('-').map(Number);
        ym = moisDe(new Date(a, m, 15));
      }
    }
    return [...out].filter((ym) => ym <= currentMonthStr);
  }

  async function charger() {
    if (enCours || Date.now() - lu < 20000 || currentProfile?.role !== 'admin') return;
    enCours = true;
    const [a, b, c] = await Promise.all([
      sb.from('ententes').select('id,entreprise_nom,statut,signee_le,modalites:documents->0->modalites,choix:signature->choix').eq('statut', 'signee'),
      sb.from('rdv_setter').select('id,entreprise_id,statut,offre,prix,prime,booke_le,vendu_le'),
      sb.from('korpo_store').select('item_key').eq('store', 'setter_paie'),
    ]);
    enCours = false;
    lu = Date.now();
    const erreur = a.error || b.error || c.error;
    if (erreur) return toast('Frais de gestion et rendez-vous non lus : les revenus affichés sont incomplets.', 'error');
    ententes = a.data || [];
    rdvs = b.data || [];
    verses = new Set((c.data || []).map((l) => String(l.item_key)));
    renderAdminFinances();
  }

  // Liste des ententes facturées, avec le dernier mois à compter
  function listeEntentes() {
    const arrets = fins();
    return ententes.filter((e) => modalites(e).frais > 0).map((e) => {
      const m = modalites(e), a = arrets[e.id] || {};
      const choix = [['', 'En cours'], ['jamais', 'Ne jamais compter']];
      const fin = new Date(); fin.setDate(15); fin.setMonth(fin.getMonth() + 1);
      for (let d = new Date(fin); moisDe(d) >= m.debut; d.setMonth(d.getMonth() - 1)) choix.push([moisDe(d), `Arrêtée après ${formatYearMonthLabelFr(moisDe(d))}`]);
      const actuel = a.jamais ? 'jamais' : a.fin || '';
      if (actuel && !choix.some(([v]) => v === actuel)) choix.push([actuel, `Arrêtée après ${formatYearMonthLabelFr(actuel)}`]);
      return `<label class="kx-fin-entente"><span><b>${esc(e.entreprise_nom)}</b><small>${fmtMoney(m.frais)} par mois depuis ${esc(formatYearMonthLabelFr(m.debut))}</small></span>
        <select data-fin-entente="${esc(e.id)}">${choix.map(([v, t]) => `<option value="${v}"${v === actuel ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
    }).join('') || '<p class="text-xs text-slate-500">Aucune entente signée avec frais de gestion.</p>';
  }

  document.addEventListener('change', (ev) => {
    const id = ev.target.dataset?.finEntente;
    if (!id || !ev.target.closest('.kx-fin-entente') || currentProfile?.role !== 'admin') return;
    const store = fins(), v = ev.target.value;
    if (!v) delete store[id];
    else store[id] = v === 'jamais' ? { jamais: true } : { fin: v };
    lsSet(CLE_FINS, JSON.stringify(store));
    renderAdminFinances();
    toast('Entente mise à jour ✓');
  });

  // « Encaisser » couvre les ventes, les frais et les rendez-vous d'un partenaire pour le mois
  window.encaisserLigneFin = (clesCodees) => {
    if (currentProfile?.role !== 'admin') return;
    const cles = JSON.parse(decodeURIComponent(clesCodees)), store = getFinPartnerPaidStore();
    const tout = cles.every((k) => store[k]?.paid);
    for (const k of cles) {
      if (tout) delete store[k];
      else if (!store[k]?.paid) store[k] = { paid: true, paidAt: localYmd(), by: currentProfile.nom || 'Admin' };
    }
    saveFinPartnerPaidStore(store);
    renderAdminFinances();
    toast(tout ? 'Remis en attente d’encaissement' : 'Encaissement enregistré ✓');
  };

  window.KorpoRevenus = { charger, revenus, primes, moisAvecRevenus, listeEntentes, relire: () => { lu = 0; } };
})();

// Les trois onglets de la page Finances
document.addEventListener('click', (ev) => {
  const choisi = ev.target.closest?.('[data-fin-onglet]');
  if (!choisi) return;
  document.querySelectorAll('[data-fin-onglet]').forEach((b) => b.setAttribute('aria-selected', b === choisi));
  document.querySelectorAll('[data-fin-volet]').forEach((v) => { v.hidden = v.dataset.finVolet !== choisi.dataset.finOnglet; });
});
