// =========================================================================
// FORMATION : trousses gratuites (PDF dans l'espace privé « trousses »),
// calculateur et textes prêts à copier. Direction et représentants.
// Seule la direction dépose ou remplace un PDF.
// =========================================================================
(function () {
  const $ = (id) => document.getElementById(id);
  const TROUSSES = [
    ['suivi-des-soumissions', 'CRM', 'Le suivi des soumissions', 'Calendrier de relances, messages et tableau à imprimer.'],
    ['de-la-visite-au-depot', 'Formation en vente', 'De la visite au dépôt', 'Aide-mémoire de rencontre, réponses aux objections et relances.'],
    ['des-ventes-sur-la-route', 'Représentant', 'Des ventes sur la route', 'Liste de vérification, modèle de soumission et coût des ventes perdues.']
  ];
  const TEXTES = [
    ['Après la visite', 'Bonjour [prénom], merci pour la visite. Comme convenu, je vous présente la soumission [jour] à [heure].'],
    ['Sans réponse', 'Bonjour [prénom], je reviens sur votre projet de [travaux]. Préférez-vous un appel [jour] ou [jour] ?'],
    ['Objection : le prix', 'Je comprends. Regardons ce qui est inclus. Vous comparez avec quoi ?'],
    ['Pour le dépôt', 'Bonjour [prénom], pour réserver vos travaux à la période prévue, il reste le dépôt de [montant]. Voulez-vous que je vous envoie la marche à suivre ?']
  ];
  const VUES = [['trousses', 'Trousses gratuites'], ['outils', 'Outils'], ['textes', 'Textes prêts']];
  const SEMAINE = 7 * 24 * 3600;
  let vue = 'trousses';
  let liens = {};
  let lecture = 'attente'; // attente | ok | erreur

  const direction = () => currentProfile?.role === 'admin';
  const fichier = (cle) => `${cle}.pdf`;

  function carteTrousse([cle, service, titre, resume]) {
    const lien = liens[fichier(cle)];
    const etat = lecture === 'attente' ? 'Chargement…' : lecture === 'erreur' ? 'Lecture impossible. Vérifiez la connexion.' : 'Pas encore déposée.';
    return `<article class="kx-form-carte"><span class="kx-form-etiquette">${service}</span><h3>${titre}</h3><p>${resume}</p>
      <div class="kx-form-actions">
        ${lien ? `<a class="ui-btn ui-btn-primary" href="${esc(lien)}" target="_blank" rel="noopener">Ouvrir</a>
        <button type="button" class="ui-btn ui-btn-outline" data-envoyer="${cle}">Envoyer à un client</button>` : `<em>${etat}</em>`}
        ${direction() && lecture === 'ok' ? `<label class="ui-btn ui-btn-outline">${lien ? 'Remplacer' : 'Déposer le PDF'}<input type="file" accept="application/pdf" data-depot="${cle}" hidden></label>` : ''}
      </div></article>`;
  }

  function dessiner() {
    const zone = $('formation-contenu');
    if (!zone) return;
    const pages = {
      trousses: () => TROUSSES.map(carteTrousse).join(''),
      outils: () => `<article class="kx-form-carte"><h3>Calculateur 40 %</h3><p>Comparez avec le client ses ventes d’aujourd’hui à un taux de conversion de 40 %.</p>
        <div class="kx-form-actions"><a class="ui-btn ui-btn-primary" href="calculateur.html" target="_blank" rel="noopener">Ouvrir</a></div></article>`,
      textes: () => TEXTES.map(([titre, texte], i) => `<article class="kx-form-carte"><span class="kx-form-etiquette">${titre}</span><p>${texte}</p>
        <div class="kx-form-actions"><button type="button" class="ui-btn ui-btn-primary" data-copier="${i}">Copier</button></div></article>`).join('')
    };
    $('formation-onglets').innerHTML = VUES.map(([cle, nom]) => `<button type="button" role="tab" data-vue="${cle}" aria-selected="${cle === vue}">${nom}</button>`).join('');
    zone.innerHTML = pages[vue]();
  }

  // Les liens durent une semaine : ils sont prêts d'avance, pour que « Ouvrir » et « Envoyer » répondent au premier toucher
  async function lireLiens() {
    const { data, error } = await sb.storage.from('trousses').createSignedUrls(TROUSSES.map(([cle]) => fichier(cle)), SEMAINE);
    lecture = error ? 'erreur' : 'ok';
    liens = Object.fromEntries((data || []).filter((f) => f.signedUrl && !f.error).map((f) => [f.path, f.signedUrl]));
  }

  async function copier(texte, message) {
    try {
      await navigator.clipboard.writeText(texte);
      toast(message, 'success');
    } catch (e) {
      toast('Copie impossible sur cet appareil.', 'error');
    }
  }

  async function envoyer(cle) {
    const [, , titre] = TROUSSES.find((t) => t[0] === cle);
    const url = liens[fichier(cle)];
    const texte = `Voici la trousse « ${titre} » de Korpo Solutions (lien valide 7 jours) :`;
    if (navigator.share) {
      try { await navigator.share({ title: titre, text: texte, url }); return; }
      catch (e) { if (e.name === 'AbortError') return; }
    }
    await copier(`${texte} ${url}`, 'Message et lien copiés : collez-les dans votre texto ou courriel.');
  }

  async function deposer(cle, pdf) {
    if (pdf.type !== 'application/pdf') return toast('Choisissez un fichier PDF.', 'error');
    if (pdf.size > 5 * 1024 * 1024) return toast('Ce PDF dépasse 5 Mo.', 'error');
    const { error } = await sb.storage.from('trousses').upload(fichier(cle), pdf, { upsert: true, contentType: 'application/pdf' });
    if (error) return toast(error.message, 'error');
    await lireLiens();
    dessiner();
    toast('Trousse déposée.', 'success');
  }

  function brancher() {
    const page = $('tab-formation');
    if (!page || page.dataset.pret) return;
    page.dataset.pret = '1';
    page.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.vue) { vue = b.dataset.vue; dessiner(); }
      else if (b.dataset.envoyer) envoyer(b.dataset.envoyer);
      else if (b.dataset.copier) copier(TEXTES[Number(b.dataset.copier)][1], 'Texte copié.');
    });
    page.addEventListener('change', (e) => {
      const cle = e.target.dataset.depot;
      if (cle && e.target.files[0]) deposer(cle, e.target.files[0]);
    });
  }

  window.renderFormation = async function () {
    brancher();
    dessiner();
    await lireLiens();
    dessiner();
  };
})();
