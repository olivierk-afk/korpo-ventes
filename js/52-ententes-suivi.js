// Ententes pour l'administrateur : la liste de celles qui attendent une signature,
// et une alerte (cloche, message à l'écran) quand une entente est signée.
(function () {
  const VUES = 'korpo_ententes_vues_v1';           // signatures déjà consultées
  const ANNONCEES = 'korpo_ententes_annoncees_v1'; // signatures déjà annoncées à l'écran
  const RECENT = 14 * 86400000;
  let ententes = [], minuterie = null, lecture = false;

  const admin = () => currentProfile?.role === 'admin';
  const liste = (cle) => { const v = lsGetJson(cle, '[]'); return Array.isArray(v) ? v : []; };
  const ajouter = (cle, ids) => lsSet(cle, JSON.stringify([...new Set([...liste(cle), ...ids])].slice(-200)));
  const jour = (d) => new Date(d).toLocaleDateString('fr-CA', { day: 'numeric', month: 'short' });

  const signees = () => ententes.filter((e) => e.statut === 'signee' && Date.now() - new Date(e.signee_le) < RECENT);
  const nouvelles = () => signees().filter((e) => !liste(VUES).includes(String(e.id)));
  const attente = () => ententes.filter((e) => e.statut === 'envoyee' || e.statut === 'consultee');
  const etape = (e) => (new Date(e.expire_le) < new Date() ? ['Expirée', e.expire_le]
    : e.lue_le ? ['Lue, pas signée', e.lue_le] : e.vue_le ? ['Ouverte', e.vue_le] : ['Envoyée, pas ouverte', e.cree_le]);

  // ---------- Liste en haut de la page Entreprises ----------
  function panneau() {
    const grille = document.getElementById('admin-entreprises-cards-grid');
    if (!grille) return;
    let bloc = document.getElementById('ent-attente');
    if (!bloc) {
      bloc = document.createElement('div');
      bloc.id = 'ent-attente';
      grille.before(bloc);
      bloc.onclick = async (e) => {
        const b = e.target.closest('button[data-a]');
        if (!b) return;
        if (b.dataset.a === 'annuler') {
          if (!confirm(`Annuler l’entente envoyée à ${b.dataset.nom} ? Son lien ne fonctionnera plus.`)) return;
          const r = await appelEntentes({ action: 'annuler', id: b.dataset.id });
          if (!r?.ok) return toast(r?.erreur || 'Annulation impossible.', 'error');
          return lire();
        }
        window.openEntentes();
      };
    }
    const rangs = attente();
    bloc.hidden = !admin() || !rangs.length;
    bloc.innerHTML = `<h3>Ententes en attente <span>${rangs.length}</span></h3><ul>${rangs.map((e) => {
      const [nom, date] = etape(e);
      return `<li><span><b>${esc(e.entreprise_nom)}</b><small>${esc(e.courriel)}</small></span>
        <span class="ent-etape">${nom}<small>${esc(jour(date))}</small></span>
        <button type="button" data-a="suivi">Suivi</button>
        <button type="button" data-a="annuler" data-id="${esc(e.id)}" data-nom="${esc(e.entreprise_nom)}">Annuler</button></li>`;
    }).join('')}</ul>`;
  }

  // ---------- Cloche ----------
  const clocheDorigine = renderUnifiedBellNotifications;
  renderUnifiedBellNotifications = function () {
    clocheDorigine();
    const zone = document.getElementById('admin-notif-list'), pastille = document.getElementById('admin-notif-badge');
    if (!admin() || !zone || !pastille) return;
    const toutes = signees(), neuves = nouvelles();
    if (!toutes.length) return;
    const html = `<div class="ent-cloche"><div>✍️ Ententes signées</div>${toutes.slice(0, 6).map((e) => `
      <button type="button" data-entente="${esc(e.id)}" class="${neuves.includes(e) ? 'neuve' : ''}">
        <span><b>${esc(e.entreprise_nom)}</b><small>Signée le ${esc(jour(e.signee_le))}</small></span><span>Voir →</span></button>`).join('')}</div>`;
    const vide = /Aucune notification/.test(zone.textContent);
    zone.innerHTML = html + (vide ? '' : zone.innerHTML);
    if (!neuves.length) return;
    const total = neuves.length + (pastille.classList.contains('hidden') ? 0 : parseInt(pastille.textContent, 10) || 0);
    pastille.textContent = total > 99 ? '99+' : String(total);
    pastille.classList.remove('hidden');
    const sous = document.getElementById('admin-notif-subtitle');
    const texte = `${neuves.length} entente(s) signée(s)`;
    if (sous) sous.textContent = /Aucune/.test(sous.textContent) ? texte : `${texte} • ${sous.textContent}`;
  };
  document.getElementById('admin-notif-list')?.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-entente]');
    if (!b) return;
    ajouter(VUES, [b.dataset.entente]);
    document.getElementById('admin-notif-dropdown')?.classList.add('hidden');
    renderUnifiedBellNotifications();
    await window.openEntentes();
    window.voirEntente(b.dataset.entente);
  });

  // ---------- Lecture ----------
  async function lire() {
    if (!admin() || lecture) return;
    lecture = true;
    try {
      const { data, error } = await sb.from('ententes')
        .select('id, entreprise_nom, courriel, statut, cree_le, vue_le, lue_le, signee_le, expire_le')
        .order('cree_le', { ascending: false });
      if (error) return;
      ententes = data || [];
      const aAnnoncer = nouvelles().filter((e) => !liste(ANNONCEES).includes(String(e.id)));
      if (aAnnoncer.length) {
        ajouter(ANNONCEES, aAnnoncer.map((e) => String(e.id)));
        for (const e of aAnnoncer.slice(0, 3)) toast(`✍️ ${e.entreprise_nom} a signé l’entente.`, 'success');
        // La signature a pu créer la fiche partenaire : on recharge pour l'afficher
        korpoSafe('loadAllData', () => loadAllData());
      }
      panneau();
      renderUnifiedBellNotifications();
    } finally { lecture = false; }
  }
  window.lireEntentesSuivi = lire;

  // Après un envoi ou une annulation depuis la fenêtre, la liste suit tout de suite
  document.addEventListener('close', (e) => { if (e.target.id === 'entente-modal') lire(); }, true);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) lire(); });
  const redessin = renderAdminEntreprises;
  renderAdminEntreprises = function () { redessin(); panneau(); };
  const demarrer = setInterval(() => {
    if (!window._initialDataSynced) return;
    clearInterval(demarrer);
    if (!admin()) return;
    lire();
    minuterie = setInterval(() => { if (!document.hidden) lire(); }, 60000);
  }, 500);
})();
