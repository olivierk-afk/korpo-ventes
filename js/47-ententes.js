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
    // Seul le ✕ (ou Échap) ferme : un glissement de souris hors de la fenêtre ne doit pas effacer la saisie.
    f.addEventListener('click', (e) => { if (e.target.closest('[data-fermer]')) f.close(); });
  }
  f.classList.remove('kx-large');
  f.innerHTML = `<div class="kx-entente"><div class="kx-entente-tete"><h3>${esc(titre)}</h3><button type="button" data-fermer aria-label="Fermer">✕</button></div>${html}</div>`;
  if (!f.open) f.showModal();
  return f;
}

const STATUTS_ENTENTE = { envoyee: 'Envoyée', consultee: 'Consultée', signee: 'Signée ✓', annulee: 'Annulée' };

// Les notifications passent derrière une fenêtre modale : le résultat s'affiche aussi dans la fenêtre.
function direEntente(message, erreur) {
  const el = document.getElementById('ent-statut');
  if (el) { el.textContent = message; el.className = erreur ? 'kx-envoi erreur' : 'kx-envoi'; el.scrollIntoView({ block: 'nearest' }); }
  toast(message, erreur ? 'error' : 'success');
}

function suiviEntente(e) {
  if (e.statut === 'annulee') return '';
  const quand = (d) => new Date(d).toLocaleString('fr-CA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const etapes = [['Envoyée', e.cree_le], ['Ouverte', e.vue_le], ['Lue', e.lue_le], ['Signée', e.signee_le]];
  return `<ol class="kx-suivi">${etapes.map(([nom, d]) => `<li class="${d ? 'fait' : ''}"><b>${nom}</b><small>${d ? esc(quand(d)) : '—'}</small></li>`).join('')}</ol>`;
}

// Vos conditions, avec leurs valeurs par défaut. Le client remplit lui-même son NEQ, son adresse, etc. à la signature.
const CHAMPS_ENTENTE = [
  ['services', 'Produits et services visés', 'Tous les travaux et produits offerts par le Client'], ['territoire', 'Territoire', 'Tous les secteurs desservis par le Client'], ['exclusions', 'Exclusions', 'Aucune'],
];

// Ce que le client remplit normalement à la signature, et que vous pouvez inscrire d’avance
const CHAMPS_CLIENT = [['neq', 'NEQ', 20], ['rbq', 'Licence RBQ', 30], ['adresse', 'Adresse', 200], ['contact', 'Nom de la personne qui signe', 200], ['titre', 'Son titre', 200]];
// Texte retouché pour un seul client : { id, blocs }. Il part avec l’envoi, le document enregistré ne change pas.
let pourClient = null;

// Sans entreprise (entId vide) : entente préparée pour un prospect, avant toute fiche partenaire.
window.openEntentes = async (entId, saisie) => {
  if (!saisie) pourClient = null;
  const ent = entId ? state.entreprises.find((e) => String(e.id) === String(entId)) : null;
  if (entId && !ent) return;
  entId = ent ? ent.id : '';
  const { data, error } = await sb.from('ententes').select('*').order('cree_le', { ascending: false });
  if (error) return toast('Les ententes ne sont pas encore activées dans la base de données.', 'error');
  const nomDe = (e) => String(e.nom || e.entreprise_nom || '').trim().toLowerCase();
  // Une entente signée par un prospect reste rattachée à sa fiche par le nom.
  ententesCache = (data || []).filter((e) => !ent || String(e.entreprise_id) === String(ent.id) || (!e.entreprise_id && nomDe(e) === nomDe(ent)));
  const courriel = ent ? getPartnerProfilesStore()[ent.nom]?.billingEmail || '' : '';
  // Un seul document part : le dernier modifié, à moins d’en choisir un autre
  const { data: docs } = await sb.from('entente_modeles').select('id, nom').eq('actif', true).order('modifie_le', { ascending: false });
  const choixDocument = (docs || []).length > 1 ? `<label for="ent-document">Document à envoyer</label><select id="ent-document">${docs.map((d) => `<option value="${esc(d.id)}">${esc(d.nom)}</option>`).join('')}</select>` : '';
  const aFiche = (e) => e.entreprise_id || state.entreprises.some((x) => nomDe(x) === nomDe(e));
  const liste = ententesCache.map((e) => `<li>
      <span><strong>${STATUTS_ENTENTE[e.statut] || esc(e.statut)}</strong>${ent ? '' : ` · ${esc(e.entreprise_nom)}`} · ${esc(e.courriel)} · ${esc(String(e.signee_le || e.cree_le || '').slice(0, 10))}${e.signature?.choix?.length ? `<br>Choix : ${esc(e.signature.choix.flatMap((c) => c.options).join(', '))}` : ''}</span>
      ${suiviEntente(e)}
      ${e.statut === 'signee' ? `<button type="button" onclick="voirEntente('${escJs(e.id)}')">Voir / imprimer</button>` : ''}
      ${!ent && e.statut === 'signee' && !aFiche(e) ? `<button type="button" onclick="creerPartenaireDepuisEntente('${escJs(e.id)}')">Créer l’entreprise partenaire</button>` : ''}
      ${e.statut === 'envoyee' || e.statut === 'consultee' ? `<button type="button" onclick="annulerEntente('${escJs(e.id)}','${escJs(entId)}')">Annuler</button>` : ''}
    </li>`).join('');
  fenetreEntentes(ent ? `Ententes · ${ent.nom}` : 'Nouvelle entente', `
    ${ent ? '' : '<p>La fiche partenaire se crée toute seule quand l’entente est signée.</p><label for="ent-nom">Nom de l’entreprise</label><input id="ent-nom" type="text" maxlength="120">'}
    ${choixDocument}
    <label for="ent-courriel">Courriel de la personne qui signe</label>
    <input id="ent-courriel" type="email" value="${esc(courriel)}" placeholder="direction@compagnie.ca">
    <details class="kx-details" open><summary>Informations du client</summary>
      <p>Une case laissée vide sera remplie par le client à la signature.</p>
      ${CHAMPS_CLIENT.map(([k, etiquette, max]) => `<label for="ent-${k}">${etiquette}</label><input id="ent-${k}" type="text" maxlength="${max}">`).join('')}
    </details>
    <label for="ent-commission">Commission (%)</label>
    <input id="ent-commission" type="number" min="0.1" max="100" step="0.1" placeholder="À inscrire" required>
    <label for="ent-frais">Frais de gestion par mois ($)</label>
    <input id="ent-frais" type="number" min="0" max="1000" step="1" value="395" placeholder="0, ou entre 395 et 1 000" required>
    <label for="ent-debut">Début de l’entente</label>
    <select id="ent-debut">${Array.from({ length: 13 }, (_, n) => {
      const d = new Date(new Date().getFullYear(), new Date().getMonth() + n, 15);
      return `<option value="${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}">${esc(d.toLocaleDateString('fr-CA', { month: 'long', year: 'numeric' }))}</option>`;
    }).join('')}</select>
    <label class="kx-coche"><input id="ent-caution" type="checkbox" checked> Demander une caution personnelle</label>
    <details class="kx-details"><summary>Services, territoire et exclusions</summary>
      ${CHAMPS_ENTENTE.map(([k, etiquette, defaut]) => `<label for="ent-${k}">${etiquette}</label><input id="ent-${k}" type="text" value="${esc(defaut)}">`).join('')}
    </details>
    <button type="button" class="kx-lien" onclick="modifierPourClient('${escJs(entId)}')">Modifier le texte pour ce client seulement</button>
    ${pourClient ? `<p class="kx-envoi">Texte modifié pour ce client. <button type="button" class="kx-lien" onclick="revenirAuModele('${escJs(entId)}')">Revenir à mon document</button></p>` : ''}
    <p id="ent-statut" role="status" aria-live="polite"></p>
    <button type="button" id="ent-apercu" class="kx-lien" onclick="apercuEntente('${escJs(entId)}')">Voir l’entente avant d’envoyer</button>
    <button type="button" id="ent-envoyer" class="kx-principal" onclick="envoyerEntente('${escJs(entId)}')">Envoyer les documents à signer</button>
    <button type="button" class="kx-lien" onclick="modifierDocumentsEntente('${escJs(entId)}')">Modifier mes documents</button>
    <ul class="kx-ententes">${liste || '<li>Aucun envoi pour le moment.</li>'}</ul>`);
  for (const [id, v] of Object.entries(saisie || {})) {
    const el = document.getElementById(id);
    if (el) el[el.type === 'checkbox' ? 'checked' : 'value'] = v;
  }
  // Le texte retouché appartient à un document : en choisir un autre l’abandonne
  const menu = document.getElementById('ent-document');
  if (menu) menu.onchange = () => { if (pourClient && menu.value !== pourClient.id) { const s = valeursSaisies(); pourClient = null; window.openEntentes(entId, s); } };
};

const valeursSaisies = () => Object.fromEntries([...document.querySelectorAll('#entente-modal input[id], #entente-modal select[id]')].map((el) => [el.id, el.type === 'checkbox' ? el.checked : el.value]));

window.modifierPourClient = async (entId) => {
  const saisie = valeursSaisies();
  const { data, error } = await sb.from('entente_modeles').select('*').eq('actif', true).order('modifie_le', { ascending: false });
  if (error) return toast(error.message, 'error');
  const m = (data || []).find((d) => String(d.id) === String(pourClient?.id || saisie['ent-document'] || d.id));
  if (!m) return direEntente('Enregistrez d’abord un document avec « Modifier mes documents ».', true);
  atelier = { entId, courant: 0, saisie, docs: [{ ...m, blocs: structuredClone(pourClient?.blocs || m.blocs || []) }] };
  await dessinerAtelier();
};

window.revenirAuModele = (entId) => { const saisie = valeursSaisies(); pourClient = null; window.openEntentes(entId, saisie); };

// La saisie de la fenêtre, commune à l’aperçu et à l’envoi ; null si un montant manque
function lireEntente(entId) {
  if (!(Number(document.getElementById('ent-commission').value) > 0)) { document.getElementById('ent-commission').focus(); return direEntente('Inscrivez le taux de commission.', true); }
  const saisieFrais = document.getElementById('ent-frais').value, frais = saisieFrais === '' ? NaN : Number(saisieFrais);
  if (!(frais === 0 || (frais >= 395 && frais <= 1000))) { document.getElementById('ent-frais').focus(); return direEntente('Inscrivez des frais de gestion de 0 $, ou entre 395 $ et 1 000 $.', true); }
  const choix = document.getElementById('ent-document');
  const infos = Object.fromEntries([...CHAMPS_CLIENT, ...CHAMPS_ENTENTE].map(([k]) => [k, document.getElementById('ent-' + k).value.trim()]));
  return { document: pourClient?.id || choix?.value || undefined, blocs: pourClient?.blocs, entrepriseId: entId || null, entrepriseNom: document.getElementById('ent-nom')?.value.trim(), infos, frais, debut: document.getElementById('ent-debut').value, courriel: document.getElementById('ent-courriel').value.trim(), commission: Number(document.getElementById('ent-commission').value), caution: document.getElementById('ent-caution').checked };
}

// L’entente telle que le client la recevra, dans une fenêtre par-dessus : la saisie reste en place
window.apercuEntente = async (entId) => {
  const saisie = lireEntente(entId);
  if (!saisie) return;
  const bouton = document.getElementById('ent-apercu');
  bouton.disabled = true;
  const r = await appelEntentes({ action: 'apercu', ...saisie });
  bouton.disabled = false;
  if (!r?.ok) return direEntente(r?.erreur || 'Aperçu impossible.', true);
  const { documentHtml, STYLE_DOC } = await moduleTexte();
  const f = document.createElement('dialog');
  f.id = 'entente-apercu';
  f.className = 'kx-large';
  f.innerHTML = `<div class="kx-entente"><div class="kx-entente-tete"><h3>Aperçu avant l’envoi</h3><button type="button" data-fermer aria-label="Fermer">✕</button></div>${r.restants.length ? `<p class="kx-envoi erreur">À compléter avant l’envoi : ${esc(r.restants.join(', '))}</p>` : ''}<button type="button" class="kx-principal" data-imprimer>Imprimer / PDF</button><iframe title="Aperçu de l’entente" sandbox="allow-same-origin allow-modals"></iframe></div>`;
  document.body.append(f);
  const cadre = f.querySelector('iframe');
  // Les cases que le client remplira à la signature restent des lignes vides
  cadre.srcdoc = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:15px/1.6 system-ui,sans-serif;margin:0;padding:14px}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}${STYLE_DOC}</style>${r.documents.map(documentHtml).join('').replace(/⟦\w+⟧/g, '__________')}`;
  // Comme à la signature : une condition liée à une offre n’apparaît que si l’offre est cochée
  cadre.onload = () => {
    const doc = cadre.contentDocument;
    const filtrer = () => {
      const noms = [...doc.querySelectorAll('.d-choix input:checked')].map((i) => i.dataset.nom);
      doc.querySelectorAll('[data-si]').forEach((s) => { s.hidden = !noms.includes(s.dataset.si); });
    };
    doc.addEventListener('change', filtrer);
    filtrer();
  };
  f.querySelector('[data-fermer]').onclick = () => f.close();
  f.querySelector('[data-imprimer]').onclick = () => cadre.contentWindow.print();
  f.onclose = () => f.remove();
  f.showModal();
};

window.envoyerEntente = async (entId) => {
  const saisie = lireEntente(entId);
  if (!saisie) return;
  const { courriel } = saisie;
  const bouton = document.getElementById('ent-envoyer');
  bouton.disabled = true;
  bouton.textContent = 'Envoi en cours…';
  const r = await appelEntentes({ action: 'envoyer', ...saisie });
  bouton.disabled = false;
  bouton.textContent = 'Envoyer les documents à signer';
  if (!r?.ok) return direEntente(r?.erreur || 'Envoi impossible.', true);
  window.dispatchEvent(new CustomEvent('entente-envoyee', { detail: { id: r.id, courriel } })); // le pipeline garde la trace
  await window.openEntentes(entId);
  direEntente(`✓ Envoyé à ${courriel}. Le suivi est affiché plus bas.`);
};

// Après la signature : remplit le formulaire de nouvelle entreprise, à confirmer par vous.
window.creerPartenaireDepuisEntente = (id) => {
  const e = ententesCache.find((x) => String(x.id) === String(id));
  if (!e) return;
  document.getElementById('entente-modal').close();
  const poser = (champ, v) => { const el = document.getElementById(champ); if (el) el.value = v; };
  poser('new-entreprise-nom', e.entreprise_nom);
  poser('new-entreprise-email', e.courriel);
  const coche = document.getElementById('new-entreprise-ententes');
  if (coche) coche.checked = false;
  document.getElementById('form-new-entreprise')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  toast('Vérifiez la fiche, puis enregistrez l’entreprise.');
};

window.annulerEntente = async (id, entId) => {
  const r = await appelEntentes({ action: 'annuler', id });
  if (!r?.ok) return toast(r?.erreur || 'Annulation impossible.', 'error');
  window.openEntentes(entId);
};

window.voirEntente = async (id) => {
  const e = ententesCache.find((x) => String(x.id) === String(id));
  if (!e) return;
  if (!e.signature) return toast('La copie signée de cette entente est introuvable.', 'error');
  const { copieSignee } = await import(new URL('supabase/functions/ententes/texte.js?v=20261223en16', document.baseURI));
  const f = fenetreEntentes(`Entente signée · ${e.entreprise_nom}`, '<button type="button" class="kx-principal" data-imprimer>Imprimer / PDF</button><iframe title="Entente signée" sandbox="allow-same-origin allow-modals"></iframe>');
  const cadre = f.querySelector('iframe');
  cadre.srcdoc = copieSignee(e, { preuve: true });
  f.querySelector('[data-imprimer]').onclick = () => cadre.contentWindow.print();
};

// ---- Constructeur de documents : des blocs à assembler, avec aperçu en direct ----
let atelier = null;
const moduleTexte = () => import(new URL('supabase/functions/ententes/texte.js?v=20261223en16', document.baseURI));
const moduleIllus = () => import(new URL('supabase/functions/ententes/illustrations.js', document.baseURI));

const NOMS_BLOCS = { couverture: 'Couverture', argument: 'Arguments à icônes', etapes: 'Étapes numérotées', chiffres: 'Chiffres clés', prix: 'Services et prix', infos: 'Informations importantes', texte: 'Texte', image: 'Image', choix: 'Choix du client' };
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
    { titre: '{{frais}} $', texte: 'de frais de gestion par mois' },
    { titre: '15 jours', texte: 'pour régler la facture' },
    { titre: '30 jours', texte: 'de préavis pour mettre fin' }] }),
  prix: () => ({ type: 'prix', titre: 'Services', accent: 'et tarifs.', taxes: false, note: '', lignes: [
    { desc: 'Prospection sur le terrain', qte: '1', prix: 'Inclus' },
    { desc: 'Suivi des ventes dans le portail', qte: '1', prix: 'Inclus' },
    { desc: 'Commission sur les ventes conclues', qte: '1', prix: '{{commission}} % avant taxes' }] }),
  infos: () => ({ type: 'infos', titre: 'Informations', accent: 'importantes.', texte: '### Facturation\nLes commissions sont facturées chaque mois et payables dans les 15 jours.\n### Paiement\nVirement bancaire ou chèque.\n### Extras\n[À préciser]' }),
  texte: () => ({ type: 'texte', texte: '## Titre\nVotre texte.' }),
  choix: () => ({ type: 'choix', titre: 'Votre', accent: 'offre de service.', plusieurs: true, options: [
    { nom: 'Représentation sur la route', prix: '{{commission}} % + {{frais}} $/mois', desc: 'Un représentant rencontre vos clients et conclut les ventes.' },
    { nom: 'Prise de rendez-vous', prix: '25 $ par rendez-vous', desc: 'Payé pour chaque rendez-vous réservé.' },
    { nom: 'Rendez-vous vendu', prix: '100 $ par rendez-vous vendu', desc: 'Payé seulement si le rendez-vous se vend.' }] }),
  image: () => ({ type: 'image', image: 'illu:toiture', legende: '' }),
};
const modeleKorpo = () => ({
  id: '', nom: 'Proposition de partenariat', actif: true,
  blocs: [...['couverture', 'argument', 'etapes', 'chiffres', 'prix', 'infos'].map((k) => NOUVEAUX_BLOCS[k]()), { type: 'texte', texte: '## Entente\n[Collez ici le texte de votre entente]' }],
});

const lignesEnTexte = (l) => (l || []).map((x) => [x.desc, x.qte, x.prix].join(' | ')).join('\n');
const texteEnLignes = (t) => String(t).split('\n').filter((x) => x.trim()).map((x) => { const [desc = '', qte = '1', ...prix] = x.split('|').map((y) => y.trim()); return { desc, qte, prix: prix.join(' | ') }; });
const optionsEnTexte = (l) => (l || []).map((x) => [x.nom, x.prix, x.desc].join(' | ')).join('\n');
const texteEnOptions = (t) => String(t).split('\n').filter((x) => x.trim()).map((x) => { const [nom = '', prix = '', ...desc] = x.split('|').map((y) => y.trim()); return { nom, prix, desc: desc.join(' | ') }; });
const itemsEnTexte = (l) => (l || []).map((x) => `${x.titre} | ${x.texte}`).join('\n');
const texteEnItems = (t) => String(t).split('\n').filter((x) => x.trim()).map((x) => { const [titre = '', ...texte] = x.split('|').map((y) => y.trim()); return { titre, texte: texte.join(' | ') }; });
// Chiffres clés : une 3e colonne peut lier le chiffre à une option (« Si le client choisit »).
const chiffresEnTexte = (l) => (l || []).map((x) => [x.titre, x.texte, x.siOption].filter((y) => y !== undefined && y !== '').join(' | ')).join('\n');
const texteEnChiffres = (t) => String(t).split('\n').filter((x) => x.trim()).map((x) => { const [titre = '', texte = '', siOption] = x.split('|').map((y) => y.trim()); return siOption ? { titre, texte, siOption } : { titre, texte }; });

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
  if (b.type === 'argument' || b.type === 'chiffres') return titres() + zone('texte', 'Introduction', 2) + zone('items', b.type === 'chiffres' ? 'Une ligne par chiffre : chiffre | libellé | option liée (facultatif)' : 'Une ligne par argument : titre | description', 6, b.type === 'chiffres' ? chiffresEnTexte(b.items) : itemsEnTexte(b.items));
  if (b.type === 'etapes') return titres() + zone('items', 'Une ligne par étape : titre | description', 5, itemsEnTexte(b.items));
  if (b.type === 'infos') return titres() + zone('texte', 'Texte en colonnes (### sous-titre)', 8);
  if (b.type === 'choix') return titres() + zone('options', 'Une ligne par option : nom | prix | description', 5, optionsEnTexte(b.options))
    + `<label class="kx-coche"><input type="checkbox" data-cle="plusieurs" ${b.plusieurs ? 'checked' : ''}> Le client peut en choisir plusieurs</label>`;
  if (b.type === 'prix') return titres() + zone('lignes', 'Une ligne par service : description | quantité | prix', 4, lignesEnTexte(b.lignes))
    + `<label class="kx-coche"><input type="checkbox" data-cle="taxes" ${b.taxes ? 'checked' : ''}> Ajouter la TPS et la TVQ</label>` + zone('note', 'Note sous les prix', 2);
  return zone('texte', 'Texte (# titre, - puce, **gras**)', 8) + `<label class="kx-coche"><input type="checkbox" data-cle="siCaution" ${b.siCaution ? 'checked' : ''}> Envoyer ce bloc seulement si une caution est demandée</label>`;
}

// « Ce bloc seulement si le client choisit… » : offert dès que le document contient des choix.
function champCondition(d, b) {
  const noms = d.blocs.filter((x) => x.type === 'choix').flatMap((x) => (x.options || []).map((o) => o.nom));
  if (b.type === 'choix' || (!noms.length && !b.siOption)) return '';
  if (b.siOption && !noms.includes(b.siOption)) noms.push(b.siOption);
  return `<label>Afficher ce bloc<select data-cle="siOption"><option value="">Toujours</option>${noms.map((n) => `<option value="${esc(n)}" ${b.siOption === n ? 'selected' : ''}>Si le client choisit : ${esc(n)}</option>`).join('')}</select></label>`;
}

async function apercuAtelier() {
  const cadre = document.querySelector('#entente-modal iframe[data-apercu]');
  if (!cadre || !atelier) return;
  const { documentHtml, STYLE_DOC } = await moduleTexte();
  const position = cadre.contentWindow?.scrollY || 0;
  cadre.onload = () => cadre.contentWindow.scrollTo(0, position);
  cadre.srcdoc = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link href="https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700;800&display=swap" rel="stylesheet"><style>body{margin:0;padding:14px}${STYLE_DOC}</style>${documentHtml(atelier.docs[atelier.courant])}`;
}

async function dessinerAtelier() {
  const { ILLUSTRATIONS } = await moduleIllus();
  const d = atelier.docs[atelier.courant];
  const client = !!atelier.saisie;
  const f = fenetreEntentes(client ? 'Texte pour ce client seulement' : 'Mes documents à signer', `
    <div class="kx-atelier">
      <div class="kx-blocs">
        ${client ? '<p>Votre document enregistré ne change pas.</p>' : ''}
        <label ${client ? 'hidden' : ''}>Document<select id="at-doc">${atelier.docs.map((x, i) => `<option value="${i}" ${i === atelier.courant ? 'selected' : ''}>${esc(x.nom || 'Sans nom')}</option>`).join('')}<option value="nouveau">+ Nouveau document</option></select></label>
        <label ${client ? 'hidden' : ''}>Nom du document<input type="text" id="at-nom" value="${esc(d.nom)}"></label>
        ${d.blocs.map((b, i) => `<fieldset data-i="${i}"><div class="kx-bloc-tete"><strong>${NOMS_BLOCS[b.type] || 'Bloc'}</strong><span>
            <button type="button" data-monter aria-label="Monter">↑</button><button type="button" data-descendre aria-label="Descendre">↓</button><button type="button" data-retirer aria-label="Retirer">✕</button></span></div>
          ${champsBloc(b, i, ILLUSTRATIONS)}${champCondition(d, b)}</fieldset>`).join('')}
        <div class="kx-ajouts">${Object.entries(NOMS_BLOCS).map(([k, v]) => `<button type="button" data-ajouter="${k}">+ ${v}</button>`).join('')}</div>
        <p>Champs remplis à l'envoi : {{entreprise}}, {{date}}, {{commission}}, {{frais}}, {{courriel}}, {{neq}}, {{rbq}}, {{adresse}}, {{contact}}, {{titre}}, {{services}}, {{territoire}}, {{exclusions}}. Un texte entre [crochets] bloque l'envoi.</p>
        <button type="button" class="kx-principal" id="at-enregistrer">${client ? 'Utiliser pour ce client' : 'Enregistrer'}</button>
        <button type="button" class="kx-lien" id="at-supprimer">${client ? 'Annuler' : 'Supprimer ce document'}</button>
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
        bloc[cle] = cle === 'taxes' || cle === 'siCaution' || cle === 'plusieurs' ? champ.checked : cle === 'lignes' ? texteEnLignes(champ.value) : cle === 'items' ? (bloc.type === 'chiffres' ? texteEnChiffres : texteEnItems)(champ.value) : cle === 'options' ? texteEnOptions(champ.value) : champ.value;
        clearTimeout(atelier.minuterie);
        atelier.minuterie = setTimeout(apercuAtelier, 300);
      };
    });
    const photo = zone.querySelector('[data-photo]');
    if (photo) photo.onchange = async () => {
      try { bloc.image = await reduirePhoto(photo.files[0]); redessiner(); } catch (_e) { toast('Cette image ne peut pas être lue.', 'error'); }
    };
  });
  const { entId, saisie } = atelier;
  f.querySelector('#at-enregistrer').onclick = !client ? enregistrerDocumentEntente : () => {
    if (!d.blocs.length) return toast('Gardez au moins un bloc.', 'error');
    pourClient = { id: String(d.id), blocs: d.blocs };
    window.openEntentes(entId, { ...saisie, 'ent-document': String(d.id) });
  };
  f.querySelector('#at-supprimer').onclick = !client ? supprimerDocumentEntente : () => window.openEntentes(entId, saisie);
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
