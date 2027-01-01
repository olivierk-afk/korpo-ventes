// Mes documents (direction) : les ententes signées et les factures envoyées depuis Wave, au même endroit.
(function () {
  const STATUTS = { SAVED: 'Enregistrée', UNSENT: 'Non envoyée', SENT: 'Envoyée', VIEWED: 'Vue', PARTIAL: 'Payée en partie', PAID: 'Payée', OVERPAID: 'Payée en trop', OVERDUE: 'En retard', UNPAID: 'Non payée' };
  const PAS_ENVOYEES = ['DRAFT', 'SAVED', 'UNSENT'];
  const $ = (id) => document.getElementById(id);
  const jour = (d) => (d ? new Date(String(d).slice(0, 10) + 'T12:00:00').toLocaleDateString('fr-CA', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  const vide = (texte) => `<li class="kx-doc-vide">${esc(texte)}</li>`;
  const ligne = (titre, detail, droite) => `<li><span><b>${esc(titre)}</b><small>${esc(detail)}</small></span><span class="kx-doc-droite">${droite}</span></li>`;

  async function ententes() {
    const zone = $('doc-ententes');
    const { data, error } = await sb.from('ententes').select('*').eq('statut', 'signee').order('signee_le', { ascending: false });
    if (error) { zone.innerHTML = vide('Les ententes n’ont pas pu être lues.'); return; }
    zone.innerHTML = (data || []).map((e) => ligne(e.entreprise_nom, `Signée le ${jour(e.signee_le)} · ${e.courriel}`, `<button type="button" data-entente="${esc(e.id)}">Voir / imprimer</button>`)).join('') || vide('Aucune entente signée.');
    zone.querySelectorAll('[data-entente]').forEach((b) => { b.onclick = () => { ententesCache = data; window.voirEntente(b.dataset.entente); }; });
  }

  async function factures() {
    const zone = $('doc-factures');
    const entreprise = localStorage.getItem('korpo_wave_business_id_v1') || '';
    const { data, error } = await sb.functions.invoke('wave-sync', { body: { action: 'sync_invoices', ...(entreprise ? { businessId: entreprise } : {}) } });
    if (error || !data?.ok) { zone.innerHTML = vide('Wave ne répond pas. Touchez « Actualiser » pour réessayer.'); return; }
    zone.innerHTML = (data.invoices || []).filter((f) => !PAS_ENVOYEES.includes(f.status)).map((f) => ligne(
      `${f.invoiceNumber ? `Facture ${f.invoiceNumber} · ` : ''}${f.customerName}`,
      `${jour(f.invoiceDate)} · ${STATUTS[f.status] || f.status}`,
      `<strong>${fmtMoney(f.total)}</strong>${/^https:\/\//.test(f.viewUrl || '') ? `<a href="${esc(f.viewUrl)}" target="_blank" rel="noopener">Voir</a>` : ''}`)).join('') || vide('Aucune facture envoyée dans Wave.');
  }

  let lecture = null;
  window.renderDocuments = () => {
    if (currentProfile?.role !== 'admin' || lecture) return lecture;
    $('doc-ententes').innerHTML = $('doc-factures').innerHTML = vide('Lecture…');
    lecture = Promise.all([ententes(), factures()]).finally(() => { lecture = null; });
    return lecture;
  };
  $('doc-actualiser')?.addEventListener('click', () => window.renderDocuments());
})();
