// Documents d’un client, dans sa fiche (direction) : ses ententes signées et ses factures envoyées depuis Wave.
(function () {
  const STATUTS = { SAVED: 'Enregistrée', UNSENT: 'Non envoyée', SENT: 'Envoyée', VIEWED: 'Vue', PARTIAL: 'Payée en partie', PAID: 'Payée', OVERPAID: 'Payée en trop', OVERDUE: 'En retard', UNPAID: 'Non payée' };
  const PAS_ENVOYEES = ['DRAFT', 'SAVED', 'UNSENT'];
  const jour = (d) => (d ? new Date(String(d).slice(0, 10) + 'T12:00:00').toLocaleDateString('fr-CA', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  const vide = (texte) => `<li class="kx-doc-vide">${esc(texte)}</li>`;
  const ligne = (titre, detail, droite) => `<li><span><b>${esc(titre)}</b><small>${esc(detail)}</small></span><span class="kx-doc-droite">${droite}</span></li>`;
  const memeNom = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

  async function ententes(zone, ent) {
    const { data, error } = await sb.from('ententes').select('*').eq('statut', 'signee').order('signee_le', { ascending: false });
    if (error) { zone.innerHTML = vide('Les ententes n’ont pas pu être lues.'); return; }
    const liste = (data || []).filter((e) => String(e.entreprise_id) === String(ent.id) || (!e.entreprise_id && memeNom(e.entreprise_nom, ent.nom)));
    zone.innerHTML = liste.map((e) => ligne(e.entreprise_nom, `Signée le ${jour(e.signee_le)} · ${e.courriel}`, `<button type="button" data-entente="${esc(e.id)}">Voir / imprimer</button>`)).join('') || vide('Aucune entente signée.');
    zone.querySelectorAll('[data-entente]').forEach((b) => { b.onclick = () => { ententesCache = data; window.voirEntente(b.dataset.entente); }; });
  }

  async function factures(zone, ent) {
    const entreprise = localStorage.getItem('korpo_wave_business_id_v1') || '';
    const { data, error } = await sb.functions.invoke('wave-sync', { body: { action: 'sync_invoices', ...(entreprise ? { businessId: entreprise } : {}) } });
    if (error || !data?.ok) { zone.innerHTML = vide('Wave ne répond pas. Rouvrez la fiche pour réessayer.'); return; }
    const pourLui = (f) => String(f.customerName || '').toLowerCase().includes(String(ent.nom).trim().toLowerCase());
    zone.innerHTML = (data.invoices || []).filter((f) => !PAS_ENVOYEES.includes(f.status) && pourLui(f)).map((f) => ligne(
      `${f.invoiceNumber ? `Facture ${f.invoiceNumber} · ` : ''}${f.customerName}`,
      `${jour(f.invoiceDate)} · ${STATUTS[f.status] || f.status}`,
      `<strong>${fmtMoney(f.total)}</strong>${/^https:\/\//.test(f.viewUrl || '') ? `<a href="${esc(f.viewUrl)}" target="_blank" rel="noopener">Voir</a>` : ''}`)).join('') || vide('Aucune facture envoyée dans les 50 dernières de Wave.');
  }

  window.documentsEntreprise = (volet, ent) => {
    if (currentProfile?.role !== 'admin' || !ent) return;
    volet.innerHTML = `<h4>Ententes signées</h4><ul class="kx-doc">${vide('Lecture…')}</ul><h4>Factures envoyées</h4><ul class="kx-doc">${vide('Lecture…')}</ul>`;
    const [a, b] = volet.querySelectorAll('ul');
    return Promise.all([ententes(a, ent), factures(b, ent)]);
  };
})();
