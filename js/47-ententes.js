// Ententes : envoi en un clic aux entreprises, suivi des signatures et rédaction des documents.
let ententesCache = [];

async function appelEntentes(corps) {
  const { data, error } = await sb.functions.invoke('ententes', { body: corps });
  if (error) {
    let message = 'La fonction « ententes » ne répond pas.';
    try { message = (await error.context.json()).erreur || message; } catch (_e) { /* réponse illisible */ }
    return { ok: false, erreur: message };
  }
  return data;
}

function fenetreEntentes(titre, html) {
  let f = document.getElementById('entente-modal');
  if (!f) {
    f = document.createElement('dialog');
    f.id = 'entente-modal';
    document.body.append(f);
    f.addEventListener('click', (e) => { if (e.target === f || e.target.closest('[data-fermer]')) f.close(); });
  }
  f.classList.remove('kx-large');
  f.innerHTML = `<div class="kx-entente"><div class="kx-entente-tete"><h3>${esc(titre)}</h3><button type="button" data-fermer aria-label="Fermer">✕</button></div>${html}</div>`;
  if (!f.open) f.showModal();
  return f;
}

const STATUTS_ENTENTE = { envoyee: 'Envoyée', consultee: 'Consultée', signee: 'Signée ✓', annulee: 'Annulée' };

window.openEntentes = async (entId) => {
  const ent = state.entreprises.find((e) => String(e.id) === String(entId));
  if (!ent) return;
  const { data, error } = await sb.from('ententes').select('*').eq('entreprise_id', ent.id).order('cree_le', { ascending: false });
  if (error) return toast('Les ententes ne sont pas encore activées dans la base de données.', 'error');
  ententesCache = data || [];
  const courriel = getPartnerProfilesStore()[ent.nom]?.billingEmail || '';
  const liste = ententesCache.map((e) => `<li>
      <span><strong>${STATUTS_ENTENTE[e.statut] || esc(e.statut)}</strong> · ${esc(e.courriel)} · ${esc(String(e.signee_le || e.cree_le || '').slice(0, 10))}</span>
      ${e.statut === 'signee' ? `<button type="button" onclick="voirEntente('${escJs(e.id)}')">Voir / imprimer</button>` : ''}
      ${e.statut === 'envoyee' || e.statut === 'consultee' ? `<button type="button" onclick="annulerEntente('${escJs(e.id)}','${escJs(entId)}')">Annuler</button>` : ''}
    </li>`).join('');
  fenetreEntentes(`Ententes · ${ent.nom}`, `
    <label for="ent-courriel">Courriel de la personne qui signe</label>
    <input id="ent-courriel" type="email" value="${esc(courriel)}" placeholder="direction@compagnie.ca">
    <label for="ent-commission">Commission (%)</label>
    <input id="ent-commission" type="number" min="0.1" max="100" step="0.1" value="10">
    <label class="kx-coche"><input id="ent-caution" type="checkbox"> Demander une caution personnelle</label>
    <button type="button" id="ent-envoyer" class="kx-principal" onclick="envoyerEntente('${escJs(entId)}')">Envoyer les documents à signer</button>
    <button type="button" class="kx-lien" onclick="modifierDocumentsEntente('${escJs(entId)}')">Modifier mes documents</button>
    <ul class="kx-ententes">${liste || '<li>Aucun envoi pour cette entreprise.</li>'}</ul>`);
};

window.envoyerEntente = async (entId) => {
  const bouton = document.getElementById('ent-envoyer');
  const courriel = document.getElementById('ent-courriel').value.trim();
  bouton.disabled = true;
  const r = await appelEntentes({ action: 'envoyer', entrepriseId: entId, courriel, commission: Number(document.getElementById('ent-commission').value), caution: document.getElementById('ent-caution').checked });
  bouton.disabled = false;
  if (!r?.ok) return toast(r?.erreur || 'Envoi impossible.', 'error');
  toast(`Documents envoyés à ${courriel} ✓`);
  window.openEntentes(entId);
};

window.annulerEntente = async (id, entId) => {
  const r = await appelEntentes({ action: 'annuler', id });
  if (!r?.ok) return toast(r?.erreur || 'Annulation impossible.', 'error');
  window.openEntentes(entId);
};

window.voirEntente = async (id) => {
  const e = ententesCache.find((x) => String(x.id) === String(id));
  if (!e) return;
  const { copieSignee } = await import(new URL('supabase/functions/ententes/texte.js?v=20261222en2', document.baseURI));
  const f = fenetreEntentes(`Entente signée · ${e.entreprise_nom}`, '<button type="button" class="kx-principal" data-imprimer>Imprimer / PDF</button><iframe title="Entente signée" sandbox="allow-same-origin allow-modals"></iframe>');
  const cadre = f.querySelector('iframe');
  cadre.srcdoc = copieSignee(e);
  f.querySelector('[data-imprimer]').onclick = () => cadre.contentWindow.print();
};

// ---- Constructeur de documents : des blocs à assembler, avec aperçu en direct ----
let atelier = null;
const moduleTexte = () => import(new URL('supabase/functions/ententes/texte.js?v=20261222en2', document.baseURI));
const moduleIllus = () => import(new URL('supabase/functions/ententes/illustrations.js', document.baseURI));

const NOMS_BLOCS = { couverture: 'Couverture', argument: 'Arguments à icônes', etapes: 'Étapes numérotées', chiffres: 'Chiffres clés', prix: 'Services et prix', infos: 'Informations importantes', texte: 'Texte', image: 'Image' };
const NOUVEAUX_BLOCS = {
  couverture: () => ({ type: 'couverture', titre: 'Vos ventes,', accent: 'sur la route.', sousTitre: 'Partenariat de vente', pour: 'Préparé pour : {{entreprise}}', contact: 'korposolutions.com\n{{date}}', image: 'illu:equipe' }),
  argument: () => ({ type: 'argument', titre: 'Une équipe terrain', accent: 'pour vos projets.', texte: 'Nous rencontrons vos futurs clients, directement chez eux et sur vos chantiers.', items: [
    { titre: 'Prise de contact', texte: 'Votre représentant se charge du premier contact avec le client.' },
    { titre: 'Visite sur place', texte: 'Il se rend sur le chantier, évalue le besoin et conseille le client.' },
    { titre: 'Devis détaillé', texte: 'Le devis est envoyé par courriel et suivi dans le portail.' },
    { titre: 'Confirmation de vente', texte: 'Un dépôt confirme l’entente avec le client.' }] }),
  etapes: () => ({ type: 'etapes', titre: 'Un départ', accent: 'sans détour.', items: [
    { titre: 'Entente signée', texte: 'En ligne, en quelques minutes.' },
    { titre: 'Vos informations', texte: 'Produits, prix, garanties et secteur desservi.' },
    { titre: 'Préparation', texte: 'Le représentant apprend votre offre.' },
    { titre: 'Sur la route', texte: 'Les rencontres commencent et vous suivez les ventes.' }] }),
  chiffres: () => ({ type: 'chiffres', titre: 'Des conditions', accent: 'claires.', texte: 'L’essentiel de l’entente en un coup d’œil.', items: [
    { titre: '{{commission}} %', texte: 'de commission sur les ventes' },
    { titre: '15 jours', texte: 'pour régler la facture' },
    { titre: '30 jours', texte: 'de préavis pour mettre fin' }] }),
  prix: () => ({ type: 'prix', titre: 'Services', accent: 'et tarifs.', taxes: false, note: '', lignes: [
    { desc: 'Prospection sur le terrain', qte: '1', prix: 'Inclus' },
    { desc: 'Suivi des ventes dans le portail', qte: '1', prix: 'Inclus' },
    { desc: 'Commission sur les ventes conclues', qte: '1', prix: '{{commission}} % avant taxes' }] }),
  infos: () => ({ type: 'infos', titre: 'Informations', accent: 'importantes.', texte: '### Facturation\nLes commissions sont facturées chaque mois et payables dans les 15 jours.\n### Paiement\nVirement bancaire ou chèque.\n### Extras\n[À préciser]' }),
  texte: () => ({ type: 'texte', texte: '## Titre\nVotre texte.' }),
  image: () => ({ type: 'image', image: 'illu:toiture', legende: '' }),
};
const modeleKorpo = () => ({
  id: '', nom: 'Proposition de partenariat', actif: true,
  blocs: [...['couverture', 'argument', 'etapes', 'chiffres', 'prix', 'infos'].map((k) => NOUVEAUX_BLOCS[k]()), { type: 'texte', texte: '## Entente\n[Collez ici le texte de votre entente]' }],
});

const lignesEnTexte = (l) => (l || []).map((x) => [x.desc, x.qte, x.prix].join(' | ')).join('\n');
const texteEnLignes = (t) => String(t).split('\n').filter((x) => x.trim()).map((x) => { const [desc = '', qte = '1', ...prix] = x.split('|').map((y) => y.trim()); return { desc, qte, prix: prix.join(' | ') }; });
const itemsEnTexte = (l) => (l || []).map((x) => `${x.titre} | ${x.texte}`).join('\n');
const texteEnItems = (t) => String(t).split('\n').filter((x) => x.trim()).map((x) => { const [titre = '', ...texte] = x.split('|').map((y) => y.trim()); return { titre, texte: texte.join(' | ') }; });

function champsBloc(b, i, illus) {
  const zone = (cle, etiquette, lignes, valeur = b[cle]) => `<label>${etiquette}<textarea rows="${lignes}" data-cle="${cle}">${esc(valeur || '')}</textarea></label>`;
  const court = (cle, etiquette) => `<label>${etiquette}<input type="text" data-cle="${cle}" value="${esc(b[cle] || '')}"></label>`;
  const titres = () => court('titre', 'Titre') + court('accent', 'Suite du titre, en couleur');
  const image = () => `<label>Image<select data-cle="image">
      ${String(b.image).startsWith('data:') ? '<option value="photo" selected>Ma photo</option>' : ''}
      ${Object.entries(illus).map(([k, v]) => `<option value="illu:${k}" ${b.image === 'illu:' + k ? 'selected' : ''}>Illustration : ${esc(v[0])}</option>`).join('')}
      <option value="" ${b.image ? '' : 'selected'}>Aucune</option></select></label>
    <label class="kx-lien">Mettre ma propre photo<input type="file" accept="image/*" data-photo hidden></label>`;
  if (b.type === 'couverture') return titres() + court('sousTitre', 'Étiquette') + court('pour', 'Préparé pour') + zone('contact', 'Coordonnées', 2) + image();
  if (b.type === 'image') return image() + court('legende', 'Légende');
  if (b.type === 'argument' || b.type === 'chiffres') return titres() + zone('texte', 'Introduction', 2) + zone('items', b.type === 'chiffres' ? 'Une ligne par chiffre : chiffre | libellé' : 'Une ligne par argument : titre | description', 5, itemsEnTexte(b.items));
  if (b.type === 'etapes') return titres() + zone('items', 'Une ligne par étape : titre | description', 5, itemsEnTexte(b.items));
  if (b.type === 'infos') return titres() + zone('texte', 'Texte en colonnes (### sous-titre)', 8);
  if (b.type === 'prix') return titres() + zone('lignes', 'Une ligne par service : description | quantité | prix', 4, lignesEnTexte(b.lignes))
    + `<label class="kx-coche"><input type="checkbox" data-cle="taxes" ${b.taxes ? 'checked' : ''}> Ajouter la TPS et la TVQ</label>` + zone('note', 'Note sous les prix', 2);
  return zone('texte', 'Texte (# titre, - puce, **gras**)', 8);
}

async function apercuAtelier() {
  const cadre = document.querySelector('#entente-modal iframe[data-apercu]');
  if (!cadre || !atelier) return;
  const { documentHtml, STYLE_DOC } = await moduleTexte();
  const position = cadre.contentWindow?.scrollY || 0;
  cadre.onload = () => cadre.contentWindow.scrollTo(0, position);
  cadre.srcdoc = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;padding:14px}${STYLE_DOC}</style>${documentHtml(atelier.docs[atelier.courant])}`;
}

async function dessinerAtelier() {
  const { ILLUSTRATIONS } = await moduleIllus();
  const d = atelier.docs[atelier.courant];
  const f = fenetreEntentes('Mes documents à signer', `
    <div class="kx-atelier">
      <div class="kx-blocs">
        <label>Document<select id="at-doc">${atelier.docs.map((x, i) => `<option value="${i}" ${i === atelier.courant ? 'selected' : ''}>${esc(x.nom || 'Sans nom')}</option>`).join('')}<option value="nouveau">+ Nouveau document</option></select></label>
        <label>Nom du document<input type="text" id="at-nom" value="${esc(d.nom)}"></label>
        ${d.blocs.map((b, i) => `<fieldset data-i="${i}"><div class="kx-bloc-tete"><strong>${NOMS_BLOCS[b.type] || 'Bloc'}</strong><span>
            <button type="button" data-monter aria-label="Monter">↑</button><button type="button" data-descendre aria-label="Descendre">↓</button><button type="button" data-retirer aria-label="Retirer">✕</button></span></div>
          ${champsBloc(b, i, ILLUSTRATIONS)}</fieldset>`).join('')}
        <div class="kx-ajouts">${Object.entries(NOMS_BLOCS).map(([k, v]) => `<button type="button" data-ajouter="${k}">+ ${v}</button>`).join('')}</div>
        <p>Champs remplis à l'envoi : {{entreprise}}, {{date}}, {{commission}}, {{courriel}}. Un texte entre [crochets] bloque l'envoi.</p>
        <button type="button" class="kx-principal" id="at-enregistrer">Enregistrer</button>
        <button type="button" class="kx-lien" id="at-supprimer">Supprimer ce document</button>
      </div>
      <iframe data-apercu title="Aperçu du document" sandbox="allow-same-origin"></iframe>
    </div>`);
  f.classList.add('kx-large');
  const redessiner = () => { const y = f.querySelector('.kx-blocs').scrollTop; dessinerAtelier().then(() => { f.querySelector('.kx-blocs').scrollTop = y; }); };
  f.querySelector('#at-nom').oninput = (e) => { d.nom = e.target.value; };
  f.querySelector('#at-doc').onchange = (e) => {
    if (e.target.value === 'nouveau') { atelier.docs.push({ id: '', nom: 'Nouveau document', actif: true, blocs: [NOUVEAUX_BLOCS.texte()] }); atelier.courant = atelier.docs.length - 1; }
    else atelier.courant = Number(e.target.value);
    redessiner();
  };
  f.querySelectorAll('[data-ajouter]').forEach((b) => { b.onclick = () => { d.blocs.push(NOUVEAUX_BLOCS[b.dataset.ajouter]()); redessiner(); }; });
  f.querySelectorAll('.kx-blocs fieldset').forEach((zone) => {
    const i = Number(zone.dataset.i), bloc = d.blocs[i];
    const deplacer = (j) => { if (j < 0 || j >= d.blocs.length) return; [d.blocs[i], d.blocs[j]] = [d.blocs[j], d.blocs[i]]; redessiner(); };
    zone.querySelector('[data-monter]').onclick = () => deplacer(i - 1);
    zone.querySelector('[data-descendre]').onclick = () => deplacer(i + 1);
    zone.querySelector('[data-retirer]').onclick = () => { d.blocs.splice(i, 1); redessiner(); };
    zone.querySelectorAll('[data-cle]').forEach((champ) => {
      champ.oninput = () => {
        const cle = champ.dataset.cle;
        if (cle === 'image' && champ.value === 'photo') return;
        bloc[cle] = cle === 'taxes' ? champ.checked : cle === 'lignes' ? texteEnLignes(champ.value) : cle === 'items' ? texteEnItems(champ.value) : champ.value;
        clearTimeout(atelier.minuterie);
        atelier.minuterie = setTimeout(apercuAtelier, 300);
      };
    });
    const photo = zone.querySelector('[data-photo]');
    if (photo) photo.onchange = async () => {
      try { bloc.image = await reduirePhoto(photo.files[0]); redessiner(); } catch (_e) { toast('Cette image ne peut pas être lue.', 'error'); }
    };
  });
  f.querySelector('#at-enregistrer').onclick = enregistrerDocumentEntente;
  f.querySelector('#at-supprimer').onclick = supprimerDocumentEntente;
  apercuAtelier();
}

// Photo ramenée à 1200 px et compressée, pour que les documents et les courriels restent légers.
function reduirePhoto(fichier) {
  return new Promise((ok, non) => {
    const url = URL.createObjectURL(fichier), img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1200 / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      ok(c.toDataURL('image/jpeg', 0.75));
    };
    img.onerror = non;
    img.src = url;
  });
}

async function enregistrerDocumentEntente() {
  const d = atelier.docs[atelier.courant];
  if (!d.nom.trim() || !d.blocs.length) return toast('Le document a besoin d’un nom et d’au moins un bloc.', 'error');
  const ligne = { nom: d.nom.trim(), blocs: d.blocs, ordre: atelier.courant, actif: true, modifie_le: new Date().toISOString() };
  const res = d.id ? await sb.from('entente_modeles').update(ligne).eq('id', d.id) : await sb.from('entente_modeles').insert(ligne).select().single();
  if (res.error) return toast(res.error.message, 'error');
  if (!d.id) d.id = res.data?.id || '';
  toast('Document enregistré ✓');
  window.openEntentes(atelier.entId);
}

async function supprimerDocumentEntente() {
  const d = atelier.docs[atelier.courant];
  if (!confirm(`Supprimer le document « ${d.nom} » ? Les ententes déjà envoyées ne changent pas.`)) return;
  if (d.id) {
    const { error } = await sb.from('entente_modeles').delete().eq('id', d.id);
    if (error) return toast(error.message, 'error');
  }
  window.openEntentes(atelier.entId);
}

window.modifierDocumentsEntente = async (entId) => {
  const { data, error } = await sb.from('entente_modeles').select('*').order('ordre');
  if (error) return toast(error.message, 'error');
  atelier = { entId, courant: 0, docs: data?.length ? data.map((d) => ({ ...d, blocs: d.blocs || [] })) : [modeleKorpo()] };
  await dessinerAtelier();
};
