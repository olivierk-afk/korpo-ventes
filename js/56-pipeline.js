// =========================================================================
// PIPELINE : les entreprises partenaires possibles de Korpo. Direction seulement.
// À la manière de Pipedrive : valeur par colonne, prochaine activité sur chaque
// carte, ancienneté, barre d'étapes dans la fiche, « Perdu » avec sa raison.
// Table pipeline_leads (supabase/sql/2026-12-23_pipeline.sql).
// =========================================================================
(function () {
  const BASE = [['nouveau', 'Nouveau'], ['appele', 'Appelé'], ['rendez_vous', 'Rendez-vous'], ['formation', 'Proposition'], ['service', 'Client'], ['perdu', 'Perdu']];
  let ETAPES = BASE, COLONNES = BASE.slice(0, -1); // les perdus ont leur propre vue
  const ajoutee = (cle) => cle.startsWith('x_'); // colonne créée par la direction
  // La direction peut renommer les colonnes (la clé de l’étape ne change pas) et en ajouter avant « Client »
  let renommage = false;
  async function lireTitres() {
    const { data, error } = await sb.from('pipeline_etapes').select('etape, nom, rang');
    if (error) return;
    const lignes = data || [];
    ETAPES = BASE.map(([c, n]) => [c, lignes.find((t) => t.etape === c)?.nom || n]);
    const plus = lignes.filter((t) => ajoutee(t.etape)).sort((a, b) => a.rang - b.rang).map((t) => [t.etape, t.nom]);
    ETAPES.splice(ETAPES.findIndex(([c]) => c === 'service'), 0, ...plus);
    COLONNES = ETAPES.slice(0, -1);
  }

  async function ajouterColonne() {
    const cle = `x_${Date.now().toString(36)}`;
    const { error } = await sb.from('pipeline_etapes').insert({ organisation: 'korpo', etape: cle, nom: 'Nouvelle colonne', rang: Date.now() });
    if (error) return toast('La colonne n’a pas été ajoutée.', 'error');
    await renderPipeline();
    const titre = $('pipe-kanban').querySelector(`[data-renommer="${cle}"]`); // le titre se tape tout de suite
    if (titre) { titre.scrollIntoView({ block: 'nearest', inline: 'center' }); renommer(titre); }
  }

  async function retirerColonne(cle) {
    // On relit la base : un lead a pu y entrer depuis l’affichage
    const { data, error } = await sb.from('pipeline_leads').select('id').eq('etape', cle);
    if (error || data.length) return toast('Déplacez d’abord les leads de cette colonne.', 'error');
    const retrait = await sb.from('pipeline_etapes').delete().eq('etape', cle);
    if (retrait.error) return toast('La colonne n’a pas été retirée.', 'error');
    toast('Colonne retirée ✓');
    await renderPipeline();
  }

  function renommer(bouton) {
    const cle = bouton.dataset.renommer, avant = ETAPES.find(([c]) => c === cle)[1];
    const champ = Object.assign(document.createElement('input'), { value: avant, maxLength: 30, className: 'kx-pipe-renommer' });
    champ.setAttribute('aria-label', 'Titre de la colonne');
    renommage = true;
    bouton.replaceWith(champ);
    champ.select();
    let fini = false;
    const finir = async (garder) => {
      if (fini) return;
      fini = true;
      renommage = false;
      const nom = champ.value.trim();
      if (garder && nom && nom !== avant) {
        const { error } = await sb.from('pipeline_etapes').upsert({ organisation: 'korpo', etape: cle, nom });
        if (error) toast('Le titre n’a pas été enregistré.', 'error');
        else toast('Titre enregistré ✓');
      }
      await renderPipeline();
    };
    champ.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') finir(true);
      if (ev.key === 'Escape') { ev.stopPropagation(); finir(false); }
    });
    champ.addEventListener('blur', () => finir(true));
  }
  const ACTIVITES = ['Appel', 'Rencontre', 'Courriel', 'Relance'];
  const SOURCES = ['Publicité Meta', 'Facebook', 'Référence', 'Site web', 'Essai du CRM', 'Appel direct', 'Autre'];
  const INACTIF = 14; // jours sans modification avant de signaler la carte
  const $ = (id) => document.getElementById(id);
  const e = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const jour = (d) => new Date(d).toLocaleDateString('fr-CA', { day: 'numeric', month: 'short' });
  const argent = (n) => `${Number(n || 0).toLocaleString('fr-CA', { maximumFractionDigits: 0 })} $`;
  const jours = (d) => Math.max(0, Math.floor((Date.now() - new Date(d || Date.now())) / 864e5));
  // Deux montants qu'on n'additionne jamais : ce qui se paie une fois (valeur) et ce qui revient chaque mois (mensuel)
  const somme = (liste, champ = 'valeur') => liste.reduce((t, l) => t + Number(l[champ] || 0), 0);
  const montants = (unique, mensuel) => [Number(unique) || !Number(mensuel) ? argent(unique) : '', Number(mensuel) ? `${argent(mensuel)}/mois` : ''].filter(Boolean).join(' · ');
  const nomEtape = (c) => ETAPES.find(([x]) => x === c)?.[1] || 'Étape retirée';
  const permis = () => currentProfile?.role === 'admin';
  let leads = [], glisse = null, vue = 'cours';
  let ouvert = null, perte = false, filtre = 'tout', onglet = 'note', occupe = false; // page d’un client
  const brouillons = {}; // note commencée, gardée quand la page se redessine
  const enRecherche = new Set(); // leads dont la recherche en ligne est en cours
  let ententes = [], pourLead = null; // pourLead : le lead dont on prépare l'entente
  let toutLire = false;
  const messages = {}; // texto ou courriel commencé, gardé si la fenêtre se ferme
  const conseils = new Map(); // suggestion de l'assistant par lead, le temps de la visite (null : en cours)

  // La prochaine activité : en retard, aujourd'hui, plus tard, ou aucune (à corriger)
  function activite(l) {
    if (l.etape === 'perdu') return ['aucune', l.perdu_raison || 'Raison non précisée'];
    if (!l.relance_le) return l.etape === 'service' ? ['faite', 'Client en service'] : ['manque', 'Aucune activité prévue'];
    const aujourdhui = localYmd(new Date()), quoi = l.activite || 'Relance';
    if (l.relance_le < aujourdhui) return ['retard', `${quoi} en retard · ${jour(l.relance_le + 'T12:00:00')}`];
    if (l.relance_le === aujourdhui) return ['jour', `${quoi} aujourd’hui${heureDite(l.relance_heure)}${jusqua(l)}`];
    return ['prevue', `${quoi} · ${jour(l.relance_le + 'T12:00:00')}${heureDite(l.relance_heure)}${jusqua(l)}`];
  }
  const aFaire = (l) => !['service', 'perdu'].includes(l.etape) && ['retard', 'jour'].includes(activite(l)[0]);
  const stagne = (l) => !['service', 'perdu'].includes(l.etape) && jours(l.maj_le) >= INACTIF;

  const options = (choisie) => ETAPES.map(([c, n]) => `<option value="${c}"${c === choisie ? ' selected' : ''}>${e(n)}</option>`).join('');

  function carte(l) {
    const [etat, texte] = activite(l);
    return `<article class="kx-pipe-carte${stagne(l) ? ' stagne' : ''}" draggable="true" data-id="${e(l.id)}">
      <button type="button" data-ouvrir><b>${e(l.entreprise)}</b>
        <small>${e([l.contact, l.telephone].filter(Boolean).join(' · ') || 'Aucune coordonnée')}</small>
        <span class="bas"><strong>${montants(l.valeur, l.mensuel)}</strong><small>${stagne(l) ? `Inactif ${jours(l.maj_le)} j` : `${jours(l.etape_depuis)} j à cette étape`}</small></span>
        ${OFFRE.some(([c]) => interesse(l, c)) ? `<span class="offre">${OFFRE.filter(([c]) => interesse(l, c)).map(([c, n]) => `<i${vendu(l, c) ? ' class="vendu"' : ''}>${vendu(l, c) ? '✓ ' : ''}${n}</i>`).join('')}</span>` : ''}
        <em class="${etat}">${e(texte)}</em>${ententesDe(l).length ? `<small class="ent">Entente : ${etatEntente(ententesDe(l)[0])}</small>` : ''}${l.ne_pas_appeler ? '<small class="stop">Ne plus appeler</small>' : ''}</button>
      <select aria-label="Déplacer ${e(l.entreprise)}">${options(l.etape)}</select>
    </article>`;
  }

  // ---------- La page d'un client : tout ce qui s'est passé depuis le début ----------
  const quand = (d) => new Date(d).toLocaleString('fr-CA', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const ONGLETS = [['note', 'Note'], ['appel', 'Appel'], ['rdv', 'Rendez-vous']];
  const FILTRES = [['tout', 'Tout'], ['entente', 'Ententes'], ['activite', 'Activités'], ['appel', 'Appels'], ['courriel', 'Courriels'], ['note', 'Notes'], ['changement', 'Changements']];
  const TITRES = { note: 'Note', courriel: 'Courriel', texto: 'Texto', recherche: 'Recherche en ligne sur l’entreprise' };
  const lier = (t) => e(t).replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);

  const famille = (h) => (['etape', 'creation', 'modif'].includes(h.type) ? 'changement' : h.type === 'recherche' ? 'note' : h.type === 'texto' ? 'courriel' : h.type || 'note');

  // Ce qui a été trouvé sur l'entreprise : la recherche la plus récente, en tête de la page
  // L'IA (suggestion et recherche) coûte des frais à part : éteinte tant que la direction ne l'active pas
  const avecIA = () => window.korpoPipeIA === true;

  function entreprise(l) {
    const r = [...(l.historique || [])].reverse().find((h) => h.type === 'recherche');
    const cours = enRecherche.has(String(l.id));
    if (!r && !avecIA()) return '';
    return `<section class="kx-pipe-bloc kx-pipe-recherche"><h3>L’entreprise${avecIA() ? `<button type="button" data-chercher${cours ? ' disabled' : ''}>${cours ? 'Recherche en cours…' : r ? 'Relancer la recherche' : 'Rechercher en ligne'}</button>` : ''}</h3>
      ${r ? `<p${toutLire ? '' : ' class="court"'}>${lier(r.texte)}</p>${r.texte.length > 180 ? `<button type="button" data-lire>${toutLire ? 'Réduire' : 'Lire tout'}</button>` : ''}<small>Trouvé automatiquement le ${quand(r.le)} · à vérifier avant de s’y fier</small>` : '<p>Aucune recherche pour le moment.</p>'}</section>`;
  }

  async function rechercher(id) {
    id = String(id);
    if (enRecherche.has(id)) return;
    enRecherche.add(id);
    dessiner();
    const { error } = await sb.functions.invoke('recherche-lead', { body: { id } });
    enRecherche.delete(id);
    if (error) toast('La recherche en ligne n’a pas pu se faire.', 'error');
    await renderPipeline();
  }

  // Jours passés à chaque étape, d'après les changements inscrits à l'historique
  function dureeEtapes(l) {
    const passages = (l.historique || []).filter((h) => h.etape);
    if (!passages.length) return { [l.etape]: jours(l.etape_depuis) };
    const total = {};
    passages.forEach((h, i) => {
      const fin = passages[i + 1] ? new Date(passages[i + 1].le) : new Date();
      total[h.etape] = (total[h.etape] || 0) + Math.max(0, Math.floor((fin - new Date(h.le)) / 864e5));
    });
    return total;
  }

  // ---------- L'entente : préparée d'ici, suivie d'ici, gérée dans Entreprises partenaires ----------
  const nom = (t) => String(t || '').trim().toLowerCase();
  // Les ententes du client : celles envoyées d'ici, et celles au même nom envoyées d'ailleurs. La plus récente d'abord.
  const ententesDe = (l) => ententes.filter((x) => (l.entente_ids || []).includes(String(x.id)) || nom(x.entreprise_nom) === nom(l.entreprise))
    .sort((a, b) => String(b.cree_le).localeCompare(String(a.cree_le)));
  function etatEntente(x) {
    if (x.statut === 'signee') return 'Signée';
    if (x.statut === 'annulee') return 'Annulée';
    if (x.expire_le && new Date(x.expire_le) < new Date()) return 'Expirée';
    return x.lue_le ? 'Lue, pas signée' : x.vue_le ? 'Ouverte' : 'Envoyée, pas ouverte';
  }
  // La trace dans l'historique vient directement de l'entente : elle ne peut pas diverger
  const tracesEntente = (l) => ententesDe(l).flatMap((x) => [
    ['cree_le', `Entente envoyée à ${x.courriel}`], ['vue_le', 'Entente ouverte par le client'], ['lue_le', 'Entente lue par le client'], ['signee_le', 'Entente signée']
  ].filter(([c]) => x[c]).map(([c, texte]) => ({ le: x[c], par: c === 'cree_le' ? 'Korpo' : 'Client', type: 'entente', texte })));

  // Trois services, un seul pipeline : seul le service de représentant passe par une entente
  const OFFRE = [['crm', 'CRM'], ['formation', 'Formation en vente'], ['representant', 'Représentant']];
  const veut = (l, s) => (l.services || []).includes(s);
  const vendu = (l, s) => (l.services_vendus || []).includes(s) || (s === 'representant' && ententesDe(l).some((x) => x.statut === 'signee'));
  const interesse = (l, s) => veut(l, s) || vendu(l, s) || (s === 'representant' && avecRep(l));
  const avecRep = (l) => veut(l, 'representant') || ententesDe(l).some((x) => x.statut !== 'annulee');
  // Le détail du représentant vient des choix cochés par le client dans son entente signée : rien à retaper
  function services(l) {
    const toutes = ententesDe(l), x = toutes.find((y) => y.statut === 'signee');
    const choisis = ((x && (x.choix || x.signature?.choix)) || []).flatMap((c) => c.options || []);
    const liste = choisis.map((o) => {
      const [, service = o, tarif = ''] = String(o).match(/^(.*) \(([^()]*)\)$/) || [];
      return `<li><b>${e(service)}</b>${tarif ? `<small>${e(tarif)}</small>` : ''}</li>`;
    }).join('');
    const boutons = OFFRE.map(([c, n]) => {
      const etat = (quoi, titre, oui) => `<button type="button" data-service="${c}" data-etat="${quoi}" aria-pressed="${oui}">${titre}</button>`;
      return `<div class="ligne"><span>${n}</span>${etat('interesse', 'Intéressé', interesse(l, c) && !vendu(l, c))}${etat('vendu', 'Vendu', vendu(l, c))}</div>`;
    }).join('');
    const detail = !avecRep(l) ? '' : liste ? `<ul>${liste}</ul>` : `<p>${x ? 'Aucun choix dans l’entente signée.' : 'Le détail du représentant apparaîtra à la signature de l’entente.'}</p>`;
    return `<div class="kx-pipe-services"><h4>Services</h4><div class="choix">${boutons}</div>${detail}</div>`;
  }

  // Une seule ligne par sujet (un service, un montant) : le nouveau changement remplace l'ancien
  const sansSujet = (l, sujet) => ({ ...l, historique: (l.historique || []).filter((h) => h.sujet !== sujet) });

  function basculerService(cle, etat, l) {
    const nomDe = OFFRE.find(([c]) => c === cle)[1];
    // Une entente en cours ou signée suppose le représentant : elle se gère dans le suivi des ententes
    const liee = cle === 'representant' && ententesDe(l).some((x) => x.statut !== 'annulee');
    if (liee && ententesDe(l).some((x) => x.statut === 'signee')) return toast('L’entente signée confirme déjà ce service.', 'error');
    const avant = l.services || [], ventes = l.services_vendus || [], sans = (liste) => liste.filter((s) => s !== cle);
    let services, vendus, texte;
    if (etat === 'vendu') {
      const oui = !ventes.includes(cle);
      vendus = oui ? [...ventes, cle] : sans(ventes);
      services = [...sans(avant), cle];
      texte = oui ? `Service vendu : ${nomDe}` : `Vente retirée : ${nomDe}`;
    } else {
      // « Intéressé » sur un service vendu le ramène à intéressé ; un second clic le retire
      const retire = avant.includes(cle) && !ventes.includes(cle);
      if (retire && liee) return toast('Une entente existe déjà pour ce service.', 'error');
      services = retire ? sans(avant) : [...sans(avant), cle];
      vendus = sans(ventes);
      texte = `Service ${retire ? 'retiré' : 'en intérêt'} : ${nomDe}`;
    }
    const champs = { services, services_vendus: vendus };
    let historique = trace(sansSujet(l, `service:${cle}`), texte, 'modif', { sujet: `service:${cle}` });
    // Un service vendu fait du lead un client
    if (vendus.includes(cle) && !ventes.includes(cle) && l.etape !== 'service') {
      Object.assign(champs, { etape: 'service', etape_depuis: new Date().toISOString(), perdu_raison: '' });
      historique = trace({ ...l, historique }, `Déplacé vers « ${nomEtape('service')} »`, 'etape', { etape: 'service' });
    }
    return uneFois(() => enregistrer(l.id, { ...champs, historique }));
  }

  function blocEntente(l) {
    const toutes = ententesDe(l), x = toutes[0], etat = x && etatEntente(x);
    const relancer = !x || etat === 'Annulée' || etat === 'Expirée';
    return `<section class="kx-pipe-bloc kx-pipe-entente"><h3>Entente${x ? `<em>${etat}</em>` : ''}</h3>
      ${x ? `<div class="kx-entente">${suiviEntente(x) || '<p>Cette entente a été annulée.</p>'}</div>` : '<p>Aucune entente envoyée à ce client.</p>'}
      <div class="kx-pipe-avenir">${relancer ? '<button type="button" data-entente="preparer">Préparer l’entente</button>' : ''}
        ${x?.statut === 'signee' ? `<button type="button" data-entente="voir">Voir / imprimer</button>` : ''}
        ${x ? '<button type="button" data-entente="gerer">Ouvrir le suivi des ententes</button>' : ''}</div></section>`;
  }

  async function actionEntente(quoi, l) {
    if (quoi === 'voir') { await window.openEntentes(); return window.voirEntente(ententesDe(l)[0].id); }
    pourLead = String(l.id);
    await window.openEntentes();
    if (quoi !== 'preparer') return;
    const champ = (id, v) => { const c = $(id); if (c) c.value = v || ''; };
    champ('ent-nom', l.entreprise);
    champ('ent-courriel', l.courriel);
  }

  async function lireEntentes() {
    const { data, error } = await sb.from('ententes').select('id, entreprise_nom, courriel, statut, cree_le, vue_le, lue_le, signee_le, expire_le, choix:signature->choix');
    if (!error) ententes = data || [];
  }

  // Une entente signée fait passer le lead à « Client », une seule fois : on peut ensuite le déplacer à la main
  async function suivreSignatures() {
    let change = false;
    for (const l of leads) {
      const x = ententesDe(l).find((y) => y.statut === 'signee' && (l.entente_ids || []).includes(String(y.id)));
      if (!x || (l.historique || []).some((h) => h.entente === String(x.id))) continue;
      const champs = { historique: trace(l, 'Entente signée : passé à « Client »', 'etape', { etape: 'service', entente: String(x.id) }), maj_le: new Date().toISOString() };
      if (l.etape !== 'service') Object.assign(champs, { etape: 'service', etape_depuis: new Date().toISOString() });
      const { error } = await sb.from('pipeline_leads').update(champs).eq('id', l.id);
      if (!error) { Object.assign(l, champs); change = true; }
    }
    return change;
  }

  // ---------- Modèles de relance, adaptés des courriels de la direction ----------
  // Champs remplis avec la fiche : {prenom}, {entreprise}, {moi}, {numero}, {courriel}, {date}.
  const SIGNATURE = '\n\n{moi}\nKorpo Solutions\n{numero}\n{courriel}\n\nPour ne plus recevoir nos courriels, répondez simplement STOP.';
  const MODELES = [
    { cle: 'c1', nom: 'Courriel 1 · premier contact (jour 1)', objet: 'Korpo Solutions : vos ventes sur la route', texte: 'Bonjour {prenom},\n\nJ’espère que vous allez bien !\n\nJe me présente : {moi}, de Korpo Solutions. Nous avons récemment reçu une demande de votre part et il me fera plaisir de vous aider dans vos démarches.\n\nPour commencer, j’aurais quelques questions :\n\n- Quel secteur desservez-vous ?\n- Quel type de travaux offrez-vous ?\n- Qui s’occupe présentement de vos soumissions et de leur suivi ?\n\nChez Korpo Solutions, on mise sur le meilleur service possible. Acceptez-vous qu’on vous téléphone ? Si oui, préférez-vous en journée ou en soirée ?\n\nMerci pour votre intérêt, au plaisir de vous parler !' },
    { cle: 'c2', nom: 'Courriel 2 · petit suivi (jour 6)', objet: 'Petit suivi pour {entreprise}', texte: 'Bonjour {prenom},\n\nIci {moi}, de Korpo Solutions. J’aimerais faire un petit suivi avec vous, puisque nous n’avons pas encore eu la chance de nous parler.\n\nEst-ce que votre projet est toujours d’actualité ? Si oui, quel est le meilleur moyen de vous joindre : téléphone, texto ou courriel ?\n\nN’hésitez pas à m’écrire ici même ou par texto au {numero}.' },
    { cle: 'c3', nom: 'Courriel 3 · êtes-vous là ? (jour 11)', objet: 'Êtes-vous là ?', texte: 'Bonjour {prenom},\n\nNous avons tenté de vous joindre à quelques reprises par courriel, texto et téléphone. J’espère avoir la chance de vous parler bientôt.\n\nSinon, je vous invite à communiquer avec moi directement par courriel ou au {numero}.\n\nEn attente de vos nouvelles, afin de bien vous conseiller pour {entreprise}.' },
    { cle: 'c4', nom: 'Courriel 4 · prochaine étape (jour 14)', objet: 'À partir de maintenant, quelle est la prochaine étape ?', texte: 'Bonjour {prenom},\n\nMalheureusement, depuis plus d’une semaine, je n’arrive pas à vous joindre au sujet de {entreprise}.\n\nSi le projet est toujours en vigueur, n’hésitez pas à me contacter.' },
    { cle: 'c5', nom: 'Courriel 5 · à la prochaine (jour 28)', objet: 'À la prochaine !', texte: 'Bonjour {prenom},\n\nJe suis sûr que nous aurons l’occasion de nous parler un jour, mais pour le moment nous allons fermer votre demande.\n\nCe n’est pas un au revoir, mais un à la prochaine. Que ce soit aujourd’hui ou demain, il nous fera plaisir de vous rencontrer.' },
    { cle: 'rv', nom: 'Texto · confirmation de rendez-vous', texto: true, objet: '', texte: 'Korpo Solutions : rappel de votre rendez-vous avec {moi} le {date}.\n\nPour confirmer, répondez CONFIRMER. Pour annuler ou déplacer, répondez ANNULER.\n\nAu plaisir de vous rencontrer !' }
  ];
  const numero = () => localStorage.getItem('korpo_pipe_numero') || '';

  function remplir(gabarit, l) {
    const champs = {
      prenom: String(l.contact || '').trim().split(/\s+/)[0] || '[prénom]', entreprise: l.entreprise, moi: currentProfile?.nom || '[votre nom]',
      numero: numero() || '[votre numéro]', courriel: currentProfile?.courriel || '[votre courriel]',
      date: l.relance_le ? new Date(l.relance_le + 'T12:00:00').toLocaleDateString('fr-CA', { weekday: 'long', day: 'numeric', month: 'long' }) + heureDite(l.relance_heure) : '[date du rendez-vous]'
    };
    return gabarit.replace(/\{(\w+)\}/g, (tout, c) => champs[c] ?? tout);
  }

  // ---------- Écrire : une fenêtre pour le texto et le courriel, comme dans le CRM ----------
  const lienEnvoi = (l, texto, adresse, objet, texte) => (texto
    ? `sms:${String(l.telephone || '').replace(/[^\d+]/g, '')}?&body=${encodeURIComponent(texte)}`
    : `mailto:${encodeURIComponent(adresse).replace('%40', '@')}?subject=${encodeURIComponent(objet)}&body=${encodeURIComponent(texte)}`);
  const FORMATS = [['bold', 'Gras', '<b>G</b>'], ['italic', 'Italique', '<i>I</i>'], ['underline', 'Souligné', '<u>S</u>'], ['insertUnorderedList', 'Liste à puces', '• —'], ['insertOrderedList', 'Liste numérotée', '1. —'], ['createLink', 'Lien', '🔗'], ['removeFormat', 'Effacer la mise en forme', '⌫']];
  const enHtml = (t) => e(t).replace(/\n/g, '<br>');
  // Seule la mise en forme reste : un texte collé n'apporte ni image ni script
  const PERMIS = ['B', 'STRONG', 'I', 'EM', 'U', 'UL', 'OL', 'LI', 'A', 'BR', 'DIV', 'P'];
  function propre(html) {
    const corps = new DOMParser().parseFromString(String(html), 'text/html').body;
    const nettoyer = (noeud) => [...noeud.children].forEach((x) => {
      nettoyer(x);
      if (/^(SCRIPT|STYLE)$/.test(x.tagName)) return x.remove();
      if (!PERMIS.includes(x.tagName)) return x.replaceWith(...x.childNodes);
      const href = x.getAttribute('href');
      [...x.attributes].forEach((a) => x.removeAttribute(a.name));
      if (x.tagName === 'A' && /^(https?:\/\/|mailto:)/i.test(href || '')) x.setAttribute('href', href);
    });
    nettoyer(corps);
    return corps.innerHTML;
  }
  const poids = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace('.', ',')} Mo` : `${Math.max(1, Math.round(n / 1e3))} Ko`);
  const enBase64 = (f) => new Promise((ok, non) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = non; r.readAsDataURL(f); });

  // La même règle que la fonction d’envoi : une adresse Korpo écrit en son nom, sinon l’adresse générale
  const expediteur = () => (/@korposolutions\.com$/i.test(currentProfile?.courriel || '') ? currentProfile.courriel : 'commissions@korposolutions.com');
  function ecrire(l, genre, voulu) {
    if (!l || l.ne_pas_appeler) return;
    const sms = genre === 'texto', cle = `${l.id}:${genre}`;
    const liste = MODELES.filter((m) => Boolean(m.texto) === sms);
    // Pendant la relance, le prochain courriel de la cadence est déjà rempli
    const suivant = voulu ?? (sms || !enRelance(l) ? '' : liste.find((m) => !(l.historique || []).some((h) => h.modele === m.cle))?.cle || '');
    const contenu = (c) => {
      const m = liste.find((x) => x.cle === c);
      const texte = remplir((m ? m.texte : 'Bonjour {prenom},\n\n') + (sms ? '' : SIGNATURE), l);
      return { modele: c, objet: m ? remplir(m.objet, l) : '', texte, html: enHtml(texte) };
    };
    const depuis = voulu === undefined && messages[cle] ? messages[cle] : contenu(suivant);
    let fichiers = messages[cle]?.fichiers || [];
    let f = $('pipe-message');
    f?.remove();
    f = document.createElement('dialog');
    f.id = 'pipe-message';
    f.innerHTML = `<form class="kx-message" data-courriel autocomplete="off" novalidate>
      <header><button type="button" data-fermer aria-label="Fermer">✕</button><h3>${sms ? 'Nouveau texto' : 'Nouveau courriel'}</h3></header>
      <div class="corps">
        <div class="ligne"><span>À</span><b>${e(l.contact || l.entreprise)}</b>${sms ? `<small>${e(l.telephone)}</small>` : l.courriel ? `<small>${e(l.courriel)}</small>` : '<input name="adresse" type="email" inputmode="email" maxlength="160" placeholder="Courriel du client" aria-label="Courriel du client">'}</div>
        ${sms ? '' : `<div class="ligne"><span>De</span><small>${e(expediteur())}</small></div>`}
        <label class="ligne"><span>Modèle</span><select name="modele"><option value="">Message libre</option>${liste.map((m) => `<option value="${m.cle}"${m.cle === depuis.modele ? ' selected' : ''}>${m.nom.replace(/^.*? · (.)/, (_, c) => c.toUpperCase())}</option>`).join('')}</select></label>
        <label class="ligne"><span>Mon no</span><input name="numero" type="tel" placeholder="Retenu sur cet appareil" value="${e(numero())}"></label>
        ${sms ? '' : `<label class="ligne"><span>Objet</span><input name="objet" maxlength="200" placeholder="De quoi s’agit-il ?" value="${e(depuis.objet)}"></label>`}
        ${sms ? `<textarea name="texte" maxlength="640" aria-label="Message" placeholder="Écrivez votre message">${e(depuis.texte)}</textarea>`
    : `<div class="kx-format" role="toolbar" aria-label="Mise en forme">${FORMATS.map(([c, n, s]) => `<button type="button" data-format="${c}" title="${n}" aria-label="${n}">${s}</button>`).join('')}<label class="kx-joindre">📎 Joindre<input type="file" name="fichiers" multiple hidden></label></div>
        <div class="kx-editeur" contenteditable="true" role="textbox" aria-multiline="true" aria-label="Message">${propre(depuis.html)}</div>
        <div class="kx-pieces"></div>`}
      </div>
      <footer>${sms ? '<a class="envoyer" data-envoi>Ouvrir dans mes textos</a><button type="submit" class="fait">C’est envoyé, l’inscrire au dossier</button>'
    : '<button type="submit" class="envoyer">Envoyer le courriel</button><a class="fait" data-envoi>Ouvrir dans ma messagerie</a><button type="button" class="fait" data-inscrire>C’est envoyé, l’inscrire au dossier</button>'}<p class="kx-mot" role="alert"></p></footer>
    </form>`;
    document.body.append(f);
    const form = f.querySelector('form'), x = form.elements, z = form.querySelector('.kx-editeur');
    const dire = (mot) => { form.querySelector('.kx-mot').textContent = mot; }; // un message volant resterait caché derrière la fenêtre
    const lireTexte = () => (z ? z.innerText : x.texte.value).trim();
    const lire = () => ({ modele: x.modele.value, objet: x.objet?.value.trim() || '', texte: lireTexte(), html: z ? propre(z.innerHTML) : '', adresse: (l.courriel || x.adresse?.value || '').trim() });
    const garder = () => { messages[cle] = { ...lire(), fichiers }; };
    const pieces = () => {
      const boite = form.querySelector('.kx-pieces');
      if (boite) boite.innerHTML = fichiers.map((p, i) => `<span>${e(p.name)} <small>${poids(p.size)}</small><button type="button" data-retirer-piece="${i}" aria-label="Retirer ${e(p.name)}">✕</button></span>`).join('');
    };
    const pret = () => {
      const v = lire();
      const manque = !sms && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.adresse) ? [x.adresse, 'Inscrivez le courriel du client.'] : !sms && !v.objet ? [x.objet, 'Écrivez un objet.'] : !v.texte ? [z || x.texte, 'Écrivez votre message.'] : null;
      if (manque) { dire(manque[1]); manque[0]?.focus(); return null; }
      // Un champ encore vide ne part pas tel quel
      if (/\[[^\]]+\]/.test(`${v.objet}\n${v.texte}`)) { dire('Remplissez les champs entre [crochets] avant d’envoyer.'); return null; }
      dire('');
      return v;
    };
    // Le dossier garde le texte ; le courriel du client est retenu s'il manquait
    const inscrire = async (v) => {
      const actuel = leads.find((y) => y.id === l.id) || l;
      const champs = { historique: trace(actuel, [v.objet, v.texte].filter(Boolean).join('\n'), genre, v.modele ? { modele: v.modele } : {}) };
      if (!sms && !actuel.courriel) champs.courriel = v.adresse;
      return enregistrer(l.id, champs);
    };
    const finir = (mot) => { delete messages[cle]; f.close(); toast(mot); };
    const PAS_INSCRIT = 'Le dossier n’a pas pu être mis à jour. Réessayez.';
    // Le clavier du téléphone ne doit pas cacher le bouton d’envoi
    const ecran = window.visualViewport;
    if (ecran) {
      const ajuster = () => { f.style.setProperty('--vue', `${ecran.height}px`); f.style.setProperty('--haut', `${ecran.offsetTop}px`); };
      const retirer = () => { ecran.removeEventListener('resize', ajuster); ecran.removeEventListener('scroll', ajuster); };
      ajuster();
      ecran.addEventListener('resize', ajuster);
      ecran.addEventListener('scroll', ajuster);
      f.addEventListener('close', retirer);
    }
    form.addEventListener('input', (ev) => { if (ev.target.name === 'numero') lsSet('korpo_pipe_numero', ev.target.value.trim()); else if (ev.target !== x.modele && ev.target.name !== 'fichiers') garder(); });
    form.addEventListener('change', (ev) => {
      if (ev.target.name === 'fichiers') {
        const tous = [...fichiers, ...ev.target.files];
        ev.target.value = '';
        if (tous.length > 5 || tous.reduce((n, p) => n + p.size, 0) > 5e6) return dire('5 fichiers et 5 Mo au maximum.');
        fichiers = tous;
        garder();
        return pieces();
      }
      if (ev.target === x.numero) { // le numéro remplit son trou sans toucher au reste du message
        const mettre = (t) => t.replaceAll('[votre numéro]', ev.target.value.trim() || '[votre numéro]');
        if (z) z.innerHTML = mettre(z.innerHTML); else x.texte.value = mettre(x.texte.value);
        return garder();
      }
      if (ev.target !== x.modele) return;
      const c = contenu(x.modele.value);
      if (x.objet) x.objet.value = c.objet;
      if (z) z.innerHTML = c.html; else x.texte.value = c.texte;
      delete messages[cle];
    });
    // Un bouton de mise en forme ne doit pas faire perdre le texte choisi
    form.addEventListener('mousedown', (ev) => { if (ev.target.closest('[data-format]')) ev.preventDefault(); });
    form.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-fermer]')) return f.close();
      const format = ev.target.closest('[data-format]')?.dataset.format;
      if (format) {
        z.focus();
        const url = format === 'createLink' ? (window.prompt('Adresse du lien') || '').trim() : null;
        if (format === 'createLink' && !url) return;
        document.execCommand(format, false, url && (/^(https?:\/\/|mailto:)/i.test(url) ? url : `https://${url}`));
        return garder();
      }
      const retrait = ev.target.closest('[data-retirer-piece]');
      if (retrait) { fichiers = fichiers.filter((_, i) => i !== Number(retrait.dataset.retirerPiece)); garder(); return pieces(); }
      const lien = ev.target.closest('[data-envoi]');
      if (lien) {
        const v = pret();
        if (!v) return ev.preventDefault();
        if (fichiers.length) dire('Les fichiers joints ne suivent pas : ajoutez-les dans votre messagerie.');
        lien.href = lienEnvoi(l, sms, v.adresse, v.objet, v.texte);
      }
      const note = ev.target.closest('[data-inscrire]');
      if (note) { const v = pret(); if (v) uneFois(async () => { if (await inscrire(v)) finir('Inscrit au dossier ✓'); else dire(PAS_INSCRIT); }); }
    });
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const v = pret(), b = form.querySelector('[type="submit"]');
      if (!v || b.disabled) return;
      b.disabled = true;
      uneFois(async () => {
        if (sms) { if (await inscrire(v)) finir('Inscrit au dossier ✓'); else dire(PAS_INSCRIT); return; }
        if (!l.courriel && !(await enregistrer(l.id, { courriel: v.adresse }))) return dire('Le courriel du client n’a pas pu être enregistré.');
        const joints = await Promise.all(fichiers.map(async (p) => ({ nom: p.name, base64: await enBase64(p) })));
        const { data, error } = await sb.functions.invoke('pipeline-courriel', { body: { lead: l.id, objet: v.objet, html: v.html, texte: v.texte, pieces: joints } });
        if (error || !data?.ok) return dire(data?.erreur || 'Le courriel n’est pas parti. Essayez « Ouvrir dans ma messagerie ».');
        if (!(await inscrire(v))) return dire('Courriel envoyé, mais pas inscrit au dossier. Ne le renvoyez pas.');
        finir(`Courriel envoyé à ${v.adresse} ✓`);
      }).finally(() => { b.disabled = false; });
    });
    pieces();
    f.showModal();
    if (matchMedia('(hover: hover)').matches) (x.adresse || z || x.texte).focus();
  }

  // ---------- Rendez-vous : la date, l'heure de début et de fin ----------
  const minutes = (h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
  const finDe = (x) => (x.relance_fin > x.relance_heure ? minutes(x.relance_fin) : minutes(x.relance_heure) + 60);
  const jusqua = (x) => (x.relance_heure && x.relance_fin > x.relance_heure ? ` jusqu’à ${x.relance_fin.replace(':', ' h ')}` : '');
  function conflitRdv(l, date, heure, fin) {
    const x = heure && leads.find((y) => y.id !== l.id && y.activite === 'Rencontre' && y.etape !== 'perdu' && y.relance_le === date && y.relance_heure && minutes(heure) < finDe(y) && minutes(y.relance_heure) < finDe({ relance_heure: heure, relance_fin: fin }));
    return x ? `Vous avez déjà un rendez-vous avec ${x.entreprise}${heureDite(x.relance_heure)}${jusqua(x)} ce jour-là.` : '';
  }
  function saisieRdv(l, tel) {
    const prevu = l.activite === 'Rencontre' && l.relance_le, date = prevu ? l.relance_le : dansJours(1), heure = prevu ? l.relance_heure || '' : '', fin = prevu ? l.relance_fin || '' : '';
    return `<form data-prise>
      ${prevu ? `<p class="kx-pipe-rdv">Prévu le <b>${jour(`${l.relance_le}T12:00:00`)}${heureDite(l.relance_heure)}${jusqua(l)}</b></p>${tel ? '<div class="kx-pipe-avenir"><button type="button" data-ecrire="texto" data-gabarit="rv">Confirmer par texto</button></div>' : ''}` : ''}
      <div class="kx-pipe-quand trois">${choix('date', 'quand', 'Date', date)}${choix('heure', 'heure', 'De', heure)}${choix('heure', 'fin', 'Jusqu’à', fin)}</div>
      <label>Note (facultatif)<textarea name="rdv" rows="2" maxlength="1000" placeholder="Lieu, ce que le client veut voir…">${e(brouillons[`${ouvert}:rdv`] || '')}</textarea></label>
      ${conflitRdv(l, date, heure, fin) ? `<p class="kx-pipe-stop">${e(conflitRdv(l, date, heure, fin))}</p>` : ''}
      <button type="submit">${prevu ? 'Changer le rendez-vous' : 'Fixer le rendez-vous'}</button></form>`;
  }
  function fixerRdv(l, d) {
    const quand = String(d.get('quand') || ''), heure = String(d.get('heure') || ''), note = String(d.get('rdv') || '').trim(), fin = String(d.get('fin') || '');
    if (!quand || !heure) return toast('Choisissez la date et l’heure.', 'error');
    if (fin && fin <= heure) return toast('L’heure de fin doit être après l’heure de début.', 'error');
    const champs = { activite: 'Rencontre', relance_le: quand, relance_heure: heure, relance_fin: fin };
    const conflit = conflitRdv(l, quand, heure, fin);
    const suite = `Rendez-vous le ${jour(`${quand}T12:00:00`)}${heureDite(heure)}${jusqua(champs)}`;
    // « prévu le » permet de retirer cette ligne si le rendez-vous est annulé ou déplacé
    const historique = trace(sansPrevu(l), [`Rencontre prévu le ${jour(`${quand}T12:00:00`)}${heureDite(heure)}${jusqua(champs)}`, note].filter(Boolean).join('\n'), 'activite', { rdv: true });
    if (['nouveau', 'appele'].includes(l.etape)) {
      Object.assign(champs, { etape: 'rendez_vous', etape_depuis: new Date().toISOString() });
      historique.push({ le: new Date().toISOString(), par: currentProfile?.nom || '', type: 'etape', etape: 'rendez_vous', texte: `Déplacé vers « ${nomEtape('rendez_vous')} »` });
    }
    return uneFois(async () => {
      delete brouillons[`${l.id}:rdv`];
      if (!(await enregistrer(l.id, { ...champs, historique }))) { brouillons[`${l.id}:rdv`] = note; return dessiner(); }
      toast(conflit || `${suite} ✓`, conflit ? 'error' : undefined);
    });
  }

  // ---------- L'assistant : il propose et rédige, la direction décide et envoie ----------
  function blocConseil(l, etat, texte) {
    const cours = conseils.get(String(l.id)) === null, c = conseils.get(String(l.id));
    return `<section class="kx-pipe-bloc kx-pipe-conseil"><h3>Prochaine action${avecIA() ? `<button type="button" data-conseil="demander"${cours ? ' disabled' : ''}>${cours ? 'Réflexion…' : '✨ Suggérer'}</button>` : ''}</h3>
      ${!l.relance_le && l.etape !== 'perdu' ? '<div class="kx-pipe-avenir demande"><p><b>Aucune activité prévue</b><small>Planifiez la suite pour ne pas oublier ce lead.</small></p><button type="button" data-suite>Planifier</button></div>'
    : `<div class="kx-pipe-avenir"><p class="kx-pipe-etat ${etat}">${e(texte)}</p>${l.relance_le ? '<button type="button" data-fait>Activité faite</button><button type="button" data-suite>Modifier</button><button type="button" data-deprevoir>Supprimer</button>' : ''}</div>`}
      ${c ? `<div class="idee"><p><b class="action">${e(c.action)}</b> · ${e(c.raison)}</p>
        ${c.message ? `<details><summary>Voir le message proposé</summary><blockquote>${c.objet ? `<b>${e(c.objet)}</b>\n\n` : ''}${e(c.message)}</blockquote></details>` : ''}
        <div class="kx-pipe-avenir">${c.message ? '<button type="button" data-conseil="utiliser">Utiliser le message</button>' : ''}${c.activite ? `<button type="button" data-conseil="planifier">Planifier : ${e(c.activite)} le ${jour(dansJours(c.dans_jours) + 'T12:00:00')}</button>` : ''}</div></div>` : ''}</section>`;
  }
  const sansPrevu = (l) => {
    if (!l.relance_le) return l;
    const h = l.historique || [], marque = `prévu le ${jour(l.relance_le + 'T12:00:00')}`;
    const i = h.map((x) => x.type === 'activite' && String(x.texte).includes(marque)).lastIndexOf(true);
    return i < 0 ? l : { ...l, historique: h.filter((_, n) => n !== i) };
  };
  const dansJours = (n) => { const d = new Date(); d.setDate(d.getDate() + Math.min(60, Math.max(0, Math.round(Number(n) || 0)))); return localYmd(d); };

  async function actionConseil(quoi, l) {
    const id = String(l.id), c = conseils.get(id);
    if (quoi === 'demander') {
      if (conseils.get(id) === null) return;
      conseils.set(id, null);
      dessiner();
      const { data, error } = await sb.functions.invoke('assistant-lead', { body: { id } });
      if (error || !data?.action) { conseils.delete(id); toast('L’assistant n’a pas pu répondre.', 'error'); }
      else conseils.set(id, data);
      return dessiner();
    }
    if (!c) return;
    if (quoi === 'utiliser') {
      const texte = c.message + remplir(SIGNATURE, l);
      messages[`${l.id}:courriel`] = { modele: '', objet: c.objet || '', texte, html: enHtml(texte) };
      return ecrire(l, 'courriel');
    }
    return uneFois(async () => {
      const le = dansJours(c.dans_jours);
      if (await enregistrer(l.id, { activite: c.activite, relance_le: le, relance_heure: '', historique: trace(sansPrevu(l), `${c.activite} prévu le ${jour(le + 'T12:00:00')} (suggestion de l’assistant)`, 'activite') })) toast('Activité planifiée ✓');
    });
  }

  // ---------- Appels : cadence, script, et le résultat noté en un clic ----------
  let script = null, editeScript = false;
  const CADENCE = { 1: 'courriel 1, appel et texto', 2: 'appel', 4: 'texto', 6: 'courriel 2', 8: 'appel', 11: 'appel, texto et courriel 3', 14: 'courriel 4', 16: 'appel et texto', 20: 'texto', 22: 'appel', 25: 'dernier texto et appel', 28: 'courriel 5, puis fermer la demande' };
  const SCRIPT = 'Ouverture : « Bonjour {prenom}, ici {moi} de Korpo Solutions. Vous avez demandé de l’information ; avez-vous deux minutes ? »\nQuestions : votre secteur ? vos travaux ? qui fait les soumissions et leur suivi ?\n\nObjections\n• « Pas le temps » : « C’est justement pour ça qu’on appelle. Quel moment vous convient mieux ? »\n• « Envoyez-moi un courriel » : « Avec plaisir. Qu’est-ce qui vous intéresse le plus, pour vous envoyer la bonne information ? »\n• « C’est combien ? » : « Ça dépend de vos besoins. En 20 minutes de rencontre, je vous donne un chiffre juste. »\n• « J’ai déjà quelqu’un » : « Très bien. Est-ce que toutes vos soumissions sont relancées aujourd’hui ? »';
  const jourCadence = (l) => jours(l.cree_le || l.historique?.[0]?.le) + 1;
  const essais = (l) => (l.historique || []).filter((h) => ['appel', 'courriel', 'texto'].includes(h.type)).length;
  const enRelance = (l) => ['nouveau', 'appele'].includes(l.etape);
  function reperes(l) {
    if (!enRelance(l)) return '';
    const j = jourCadence(l), prevu = Object.keys(CADENCE).map(Number).filter((n) => n <= j).at(-1);
    return `Jour ${j} · ${essais(l)} essai${essais(l) > 1 ? 's' : ''} · cadence : ${CADENCE[prevu]}`;
  }
  // Sans réponse : la relance tombe au prochain jour de la cadence, sinon le lendemain
  const prochaineRelance = (l) => {
    const j = jourCadence(l), suivant = enRelance(l) && Object.keys(CADENCE).map(Number).find((n) => n > j);
    return dansJours(suivant ? suivant - j : 1);
  };
  const heureDite = (h) => (h ? ` à ${h.replace(':', ' h ')}` : '');

  function saisieAppel(l, tel) {
    if (l.ne_pas_appeler) return '<p class="kx-pipe-stop">Cette personne a demandé de ne plus être appelée.</p><div class="kx-pipe-avenir"><button type="button" data-reactiver>Elle accepte de nouveau les appels</button></div>';
    const texte = script || SCRIPT;
    return `<form data-appel>
      <div class="kx-pipe-avenir">${tel ? `<a class="kx-pipe-composer" href="tel:${e(tel)}">📞 Appeler ${e(l.telephone)}</a>` : '<span>Ajoutez un téléphone à la fiche.</span>'}<small>${reperes(l)}</small></div>
      <details><summary>Script et objections</summary>
        ${editeScript ? `<textarea name="script" rows="10" maxlength="4000">${e(texte)}</textarea><button type="button" data-script="garder">Enregistrer le script</button>`
    : `<blockquote>${e(remplir(texte, l))}</blockquote><button type="button" data-script="modifier">Modifier le script</button>`}</details>
      <label>Compte rendu (facultatif)<textarea name="appel" rows="2" maxlength="1000">${e(brouillons[`${ouvert}:appel`] || '')}</textarea></label>
      <div class="kx-pipe-quand">${choix('date', 'quand', 'Pour le rappel ou la rencontre', dansJours(1))}${choix('heure', 'heure', 'Heure')}</div>
      <div class="kx-pipe-resultats">
        <button type="button" data-resultat="rien">Pas de réponse</button><button type="button" data-resultat="message">Message laissé</button>
        <button type="button" data-resultat="rappeler">Répondu · à rappeler</button><button type="button" data-resultat="rdv" class="bon">Rendez-vous pris</button>
        <button type="button" data-resultat="refus">Pas intéressé</button><button type="button" data-resultat="stop" class="perdre">Ne plus appeler</button>
      </div></form>`;
  }

  // Un clic inscrit l'appel et fixe la suite, en une seule écriture
  function noterAppel(quoi, l, form) {
    const d = new FormData(form), compteRendu = String(d.get('appel') || '').trim();
    const quand = String(d.get('quand') || ''), heure = String(d.get('heure') || '');
    if ((quoi === 'rappeler' || quoi === 'rdv') && !quand) return toast('Choisissez une date.', 'error');
    const resultat = quoi === 'rien' ? 'Pas de réponse' : quoi === 'message' ? 'Message laissé' : 'Répondu';
    const champs = { activite: 'Appel', relance_le: quand, relance_heure: heure };
    let etape = l.etape, suite = '';
    if (quoi === 'rien' || quoi === 'message') Object.assign(champs, { relance_le: prochaineRelance(l), relance_heure: '' });
    if (quoi === 'rappeler' && etape === 'nouveau') etape = 'appele';
    if (quoi === 'rdv') { champs.activite = 'Rencontre'; if (etape === 'nouveau' || etape === 'appele') etape = 'rendez_vous'; }
    if (quoi === 'refus' || quoi === 'stop') {
      etape = 'perdu';
      Object.assign(champs, { activite: '', relance_le: null, relance_heure: '', perdu_raison: quoi === 'stop' ? 'Ne plus appeler' : compteRendu || 'Pas intéressé' });
      if (quoi === 'stop') champs.ne_pas_appeler = true;
      suite = champs.perdu_raison;
    } else suite = `${champs.activite} prévu le ${jour(champs.relance_le + 'T12:00:00')}${heureDite(champs.relance_heure)}`;
    const historique = trace(l, [compteRendu, suite].filter(Boolean).join('\n'), 'appel', { resultat, ...(quoi === 'rdv' ? { rdv: true } : {}) });
    if (etape !== l.etape) {
      Object.assign(champs, { etape, etape_depuis: new Date().toISOString() });
      historique.push({ le: new Date().toISOString(), par: currentProfile?.nom || '', type: 'etape', etape, texte: `Déplacé vers « ${nomEtape(etape)} »` });
    }
    return uneFois(async () => {
      const cle = `${l.id}:appel`, brouillon = brouillons[cle];
      delete brouillons[cle];
      if (!(await enregistrer(l.id, { ...champs, historique }))) { brouillons[cle] = brouillon ?? compteRendu; return dessiner(); }
      toast(`Noté : ${suite}`);
    });
  }

  async function lireScript() {
    const { data, error } = await sb.from('pipeline_script').select('texte').maybeSingle();
    if (!error) script = data?.texte || null;
  }
  async function garderScript(texte) {
    const { error } = await sb.from('pipeline_script').upsert({ organisation: 'korpo', texte: texte.trim() || SCRIPT });
    if (error) return toast('Le script n’a pas été enregistré.', 'error');
    script = texte.trim() || SCRIPT;
    editeScript = false;
    dessiner();
  }

  // ---------- Date et heure : le même bouton et le même panneau que les périodes du portail ----------
  let serie = 0;
  const enDate = (ymd) => new Date(ymd + 'T12:00:00');
  const libelle = (genre, v) => (genre === 'heure' ? (v ? v.replace(':', ' h ') : 'Aucune heure')
    : v ? enDate(v).toLocaleDateString('fr-CA', { weekday: 'short', day: 'numeric', month: 'short' }) : 'Choisir une date');

  function choix(genre, nom, titre, valeur = '') {
    const id = `kx-choix-${++serie}`;
    return `<div class="kx-periode kx-choix" data-genre="${genre}"><span>${titre}</span><input type="hidden" name="${nom}" value="${e(valeur)}">
      <button type="button" class="kx-periode-btn" popovertarget="${id}">${libelle(genre, valeur)}</button><div id="${id}" class="kx-periode-menu" popover="auto"></div></div>`;
  }

  function contenuDate(valeur, mois) {
    const premier = enDate(mois + '-01'), nb = new Date(premier.getFullYear(), premier.getMonth() + 1, 0).getDate();
    const voisin = (n) => localYmd(new Date(premier.getFullYear(), premier.getMonth() + n, 1, 12)).slice(0, 7);
    const aujourdhui = localYmd(new Date());
    return `<div class="raccourcis">${[['Aujourd’hui', 0], ['Demain', 1], ['Dans 3 jours', 3], ['Dans 1 semaine', 7], ['Dans 2 semaines', 14]].map(([n, j]) => `<button type="button" data-valeur="${dansJours(j)}">${n}</button>`).join('')}</div>
      <div class="mois"><button type="button" data-mois="${voisin(-1)}" aria-label="Mois précédent">‹</button><b>${premier.toLocaleDateString('fr-CA', { month: 'long', year: 'numeric' })}</b><button type="button" data-mois="${voisin(1)}" aria-label="Mois suivant">›</button></div>
      <div class="jours">${['D', 'L', 'M', 'M', 'J', 'V', 'S'].map((j) => `<i>${j}</i>`).join('')}${'<i></i>'.repeat(premier.getDay())}${Array.from({ length: nb }, (_, i) => {
    const v = `${mois}-${String(i + 1).padStart(2, '0')}`;
    return `<button type="button" data-valeur="${v}" class="${v === valeur ? 'is-active' : v === aujourdhui ? 'auj' : ''}">${i + 1}</button>`;
  }).join('')}</div>`;
  }

  const HEURES = ['', ...Array.from({ length: 25 }, (_, i) => `${String(8 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`)];
  const contenuHeure = (valeur) => HEURES.map((h) => `<button type="button" data-valeur="${h}" class="${h === valeur ? 'is-active' : ''}">${libelle('heure', h)}</button>`).join('');

  function placer(menu) {
    const r = menu.previousElementSibling.getBoundingClientRect();
    const haut = r.bottom + 6 + menu.offsetHeight > window.innerHeight ? Math.max(8, r.top - menu.offsetHeight - 6) : r.bottom + 6;
    Object.assign(menu.style, { left: `${Math.max(8, Math.min(r.left, window.innerWidth - menu.offsetWidth - 8))}px`, top: `${haut}px` });
  }
  // Ces écouteurs sont sur le document : la fenêtre « Nouveau lead » s'en sert aussi
  document.addEventListener('toggle', (ev) => {
    const bloc = ev.target.closest?.('.kx-choix');
    if (!bloc || ev.newState !== 'open') return;
    const valeur = bloc.querySelector('input').value;
    ev.target.innerHTML = bloc.dataset.genre === 'date' ? contenuDate(valeur, (valeur || localYmd(new Date())).slice(0, 7)) : contenuHeure(valeur);
    placer(ev.target);
    ev.target.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' });
  }, true);
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest?.('.kx-choix .kx-periode-menu button');
    if (!b) return;
    const bloc = b.closest('.kx-choix'), menu = b.closest('.kx-periode-menu'), champ = bloc.querySelector('input');
    ev.preventDefault();
    if (b.dataset.mois) { menu.innerHTML = contenuDate(champ.value, b.dataset.mois); return placer(menu); }
    champ.value = b.dataset.valeur;
    bloc.querySelector('.kx-periode-btn').textContent = libelle(bloc.dataset.genre, champ.value);
    menu.hidePopover();
  }, true);

  function saisie(l, tel) {
    const texte = (nom, titre, aide) => `<label>${titre}<textarea name="${nom}" rows="3" maxlength="1000" placeholder="${aide}">${e(brouillons[`${ouvert}:${nom}`] || '')}</textarea></label>`;
    if (onglet === 'appel') return saisieAppel(l, tel);
    if (onglet === 'rdv') return saisieRdv(l, tel);
    return `<form data-note>${texte('note', 'Nouvelle note', 'Ce qui s’est dit, ce qui a été promis…')}<button type="submit">Ajouter la note</button></form>`;
  }

  // Ce qui a été saisi se corrige et se supprime ; les changements d'étape et les ententes restent tels quels
  const modifiable = (h) => ['note', 'appel', 'courriel', 'texto', 'activite', 'recherche'].includes(h.type || 'note') && !h.etape && !h.entente;
  let edition = null, aSupprimer = null; // position dans l'historique

  function entree(h, l) {
    const type = h.type || 'note', corps = ['note', 'appel', 'courriel', 'texto', 'recherche'].includes(type);
    const titre = type === 'appel' ? `Appel sortant (${h.resultat || 'Répondu'})` : corps ? TITRES[type] : h.texte;
    const i = (l.historique || []).indexOf(h), peut = i >= 0 && modifiable(h);
    const bouton = (quoi, texte) => `<button type="button" data-h="${quoi}" data-i="${i}">${texte}</button>`;
    const contenu = peut && edition === i ? `<form data-corriger="${i}"><textarea name="correction" rows="3" maxlength="4000">${e(h.texte)}</textarea><div>${bouton('garder', 'Enregistrer')}${bouton('annuler', 'Annuler')}</div></form>`
      : corps && h.texte ? `<p>${lier(h.texte)}</p>` : '';
    const actions = !peut || edition === i ? ''
      : `<div class="actions">${aSupprimer === i ? `<span>Supprimer pour de bon ?</span>${bouton('oui', 'Oui, supprimer')}${bouton('annuler', 'Non')}` : `${bouton('modifier', 'Modifier')}${bouton('supprimer', 'Supprimer')}`}</div>`;
    return `<li class="${e(type)}"><div><b>${e(titre)}</b><small>${quand(h.le)} · ${e(h.par)}${l.contact ? ` · ${e(l.contact)}` : ''}${h.modifie_le ? ' · modifié' : ''}</small>${contenu}${actions}</div></li>`;
  }

  // Le montant se corrige sur place : Entrée ou un clic ailleurs enregistre, Échap annule
  function modifierMontant(bouton, l, cle) {
    const champ = Object.assign(document.createElement('input'), { type: 'number', min: 0, step: 1, inputMode: 'numeric', name: 'montant', value: Number(l[cle] || 0), className: 'kx-pipe-montant' });
    champ.setAttribute('aria-label', 'Montant en dollars');
    bouton.replaceWith(champ);
    champ.select();
    let fini = false;
    const finir = async (garder) => {
      if (fini) return;
      fini = true;
      const valeur = Number(champ.value);
      if (!garder || champ.value === '' || !(valeur >= 0) || valeur === Number(l[cle] || 0)) return dessiner();
      if (await enregistrer(l.id, { [cle]: valeur, historique: trace(sansSujet(l, `montant:${cle}`), `Montant ${cle === 'mensuel' ? 'par mois' : 'unique'} : ${argent(valeur)}`, 'modif', { sujet: `montant:${cle}` }) })) toast('Montant enregistré ✓');
      else dessiner();
    };
    champ.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') finir(true);
      if (ev.key === 'Escape') { ev.stopPropagation(); finir(false); }
    });
    champ.addEventListener('blur', () => finir(true));
  }

  function actionHistorique(b, l) {
    const i = Number(b.dataset.i), h = (l.historique || [])[i];
    if (b.dataset.h === 'annuler') { edition = aSupprimer = null; return dessiner(); }
    if (!h || !modifiable(h)) return;
    if (b.dataset.h === 'modifier') { edition = i; aSupprimer = null; dessiner(); return $('pipe-page').querySelector('[name="correction"]').focus(); }
    if (b.dataset.h === 'supprimer') { aSupprimer = i; edition = null; return dessiner(); }
    const supprime = b.dataset.h === 'oui';
    const texte = supprime ? '' : b.closest('form').elements.correction.value.trim();
    if (!supprime && !texte) return toast('Le texte est vide.', 'error');
    const historique = supprime ? l.historique.filter((_, n) => n !== i) : l.historique.map((x, n) => (n === i ? { ...x, texte, modifie_le: new Date().toISOString() } : x));
    // Supprimer l'activité qui est encore prévue la retire aussi de la carte
    const prevue = supprime && l.relance_le && String(h.texte).includes(`prévu le ${jour(l.relance_le + 'T12:00:00')}`);
    return uneFois(async () => {
      edition = aSupprimer = null;
      if (await enregistrer(l.id, { historique, ...(prevue ? { relance_le: null, relance_heure: '', activite: '' } : {}) })) toast(supprime ? 'Supprimé ✓' : 'Modifié ✓');
      else dessiner();
    });
  }

  function page(l) {
    const durees = dureeEtapes(l), perdu = l.etape === 'perdu', rang = COLONNES.findIndex(([c]) => c === l.etape);
    const [etat, texte] = activite(l);
    const info = (nom, valeur) => `<div><dt>${nom}</dt><dd>${valeur || '—'}</dd></div>`;
    const tel = l.ne_pas_appeler ? '' : String(l.telephone || '').replace(/[^\d+]/g, '');
    const debut = l.cree_le || l.historique?.[0]?.le;
    const tout = [...(l.historique || []), ...tracesEntente(l)].sort((a, b) => String(b.le).localeCompare(String(a.le)));
    const entrees = tout.filter((h) => filtre === 'tout' || famille(h) === filtre);
    return `<div class="kx-pipe-entete">
        <button type="button" data-retour>← Pipeline</button>
        <div><h2>${e(l.entreprise)}</h2><p>Pipeline → ${e(nomEtape(l.etape))}${perdu ? ` · ${e(l.perdu_raison || 'raison non précisée')}` : ''}</p></div>
        ${l.etape === 'service' ? '<strong class="gagne">Gagné</strong>' : '<button type="button" class="gagne" data-gagne>Gagné</button>'}
        ${perdu ? '' : '<button type="button" class="perdre" data-perdre>Perdu</button>'}
      </div>
      <nav class="kx-pipe-barre" aria-label="Étapes">${COLONNES.map(([c, n], i) => {
        const passe = c in durees || c === l.etape;
        const dit = e(passe ? `${durees[c] ?? 0} j · ${n}` : n);
        return `<button type="button" data-aller="${c}" class="${!perdu && i <= rang ? 'faite' : ''}" title="${passe ? dit : `${e(n)} : pas encore passé par cette étape`}"${c === l.etape ? ' aria-current="step"' : ''}>${dit}</button>`;
      }).join('')}</nav>
      ${perte ? `<form class="kx-pipe-bloc" data-perte><label>Pourquoi ce lead est-il perdu ?<input name="raison" maxlength="200" placeholder="Prix, délai, concurrent…"></label><button type="submit" class="perdre">Confirmer la perte</button></form>` : ''}
      <div class="kx-pipe-deux">
        <aside>
          <section class="kx-pipe-bloc"><h3>Coordonnées<button type="button" data-modifier>Modifier</button></h3>
            <dl>${l.contact ? info('Personne à contacter', e(l.contact)) : ''}${info('Téléphone', tel ? `<a href="tel:${e(tel)}">${e(l.telephone)}</a>` : e(l.telephone))}${info('Courriel', l.courriel ? (l.ne_pas_appeler ? e(l.courriel) : `<button type="button" class="lien-courriel" data-ecrire="courriel">${e(l.courriel)}</button>`) : '')}</dl></section>
          ${avecRep(l) ? blocEntente(l) : ''}
          <section class="kx-pipe-bloc"><h3>Résumé</h3>
            <div class="kx-pipe-montants">${[['valeur', 'Unique'], ['mensuel', 'Par mois']].map(([c, n]) => `<div><small>${n}</small><button type="button" class="kx-pipe-montant" data-montant="${c}" title="Modifier le montant">${argent(l[c])}<i aria-hidden="true">✎</i></button></div>`).join('')}</div>
            ${services(l)}
            <dl>${info('Source', e(l.source))}${l.publicite ? info('Publicité', e((OFFRE.find(([c]) => c === l.publicite) || [])[1])) : ''}${info('Créé le', debut ? quand(debut) : '')}${info('Dans le pipeline depuis', `${jours(debut)} j`)}${info('Consentement', l.consentement ? 'Accepte d’être contacté' : 'Non confirmé')}</dl></section>
          ${entreprise(l)}
        </aside>
        <div>
          ${blocConseil(l, etat, texte)}
          <section class="kx-pipe-bloc"><div class="kx-pipe-onglets" role="tablist">${ONGLETS.map(([c, n]) => `<button type="button" role="tab" data-onglet="${c}" aria-selected="${c === onglet}">${n}</button>`).join('')}<div class="kx-rapide"><small class="kx-groupe">Raccourcis</small>${tel ? '<button type="button" data-ecrire="texto">Texto</button>' : ''}${l.ne_pas_appeler ? '' : '<button type="button" data-ecrire="courriel">Courriel</button>'}</div></div>${saisie(l, tel)}</section>
          <h3 class="kx-pipe-titre">Historique</h3>
          <div class="kx-pipe-filtres">${FILTRES.map(([c, n]) => `<button type="button" data-filtre="${c}" aria-pressed="${c === filtre}">${n} (${c === 'tout' ? tout.length : tout.filter((h) => famille(h) === c).length})</button>`).join('')}</div>
          <ol class="kx-pipe-fil">${entrees.map((h) => entree(h, l)).join('') || '<li><div>Rien pour le moment.</div></li>'}</ol>
        </div>
      </div>`;
  }

  function ouvrir(id, demanderPerte = false) {
    ouvert = String(id);
    marquerVu(leads.find((x) => String(x.id) === ouvert));
    perte = demanderPerte;
    filtre = 'tout';
    onglet = 'note';
    toutLire = false;
    editeScript = false;
    edition = aSupprimer = null;
    dessiner();
    if (perte) $('pipe-page').querySelector('[name="raison"]').focus();
    else $('pipe-page').scrollIntoView({ block: 'start' });
  }

  function dessiner() {
    const client = ouvert && leads.find((x) => String(x.id) === ouvert);
    if (!client) ouvert = null;
    $('tab-pipeline').classList.toggle('fiche', Boolean(client));
    $('pipe-page').innerHTML = client ? page(client) : '';
    if (client) return;
    const q = ($('pipe-recherche').value || '').trim().toLowerCase();
    const vus = leads.filter((l) => !q || [l.entreprise, l.contact, l.telephone, l.courriel].join(' ').toLowerCase().includes(q));
    const ouverts = leads.filter((l) => !['service', 'perdu'].includes(l.etape));
    const perdus = leads.filter((l) => l.etape === 'perdu').length, urgents = leads.filter(aFaire).length;
    $('pipe-resume').textContent = `${ouverts.length} en cours · ${montants(somme(ouverts), somme(ouverts, 'mensuel'))}${urgents ? ` · ${urgents} à faire` : ''}`;
    $('pipe-vue').textContent = vue === 'cours' ? `Perdus (${perdus})` : '← Retour au pipeline';
    const colonnes = vue === 'cours' ? COLONNES : [ETAPES.at(-1)];
    if (!renommage) $('pipe-kanban').innerHTML = colonnes.map(([cle, nom]) => {
      // Dans une colonne, ce qui presse passe devant
      const ordre = { retard: 0, jour: 1, manque: 2, prevue: 3 };
      const dedans = vus.filter((l) => l.etape === cle).sort((a, b) => (ordre[activite(a)[0]] ?? 4) - (ordre[activite(b)[0]] ?? 4));
      return `<section class="kx-pipe-col" data-etape="${cle}">
        <header><h3>${vue === 'cours' ? `<button type="button" data-renommer="${cle}" title="Modifier le titre">${e(nom)}<i aria-hidden="true">✎</i></button>` : e(nom)}${vue === 'cours' && ajoutee(cle) && !leads.some((l) => l.etape === cle) ? `<button type="button" data-retirer="${cle}" aria-label="Retirer la colonne ${e(nom)}" title="Retirer la colonne">✕</button>` : ''}</h3><p>${montants(somme(dedans), somme(dedans, 'mensuel'))} · ${dedans.length} lead${dedans.length > 1 ? 's' : ''}</p></header>
        ${dedans.map(carte).join('')}
        ${cle === 'perdu' ? '' : `<button type="button" class="kx-pipe-ajout" data-ajouter="${cle}" aria-label="Ajouter un lead à ${e(nom)}">+</button>`}
      </section>`;
    }).join('');
    $('pipe-colonne').hidden = vue !== 'cours';
  }

  async function renderPipeline() {
    if (!permis()) return;
    // Les quatre lectures partent ensemble : à la file, chaque geste attendait quatre allers-retours
    const [{ data, error }] = await Promise.all([sb.from('pipeline_leads').select('*').order('maj_le', { ascending: false }), lireTitres(), lireScript(), lireEntentes()]);
    if (error) {
      $('pipe-kanban').innerHTML = `<p class="kx-pipe-vide">Le pipeline n’est pas encore disponible : ${e(error.message)}</p>`;
      return;
    }
    leads = data || [];
    await suivreSignatures();
    dessiner();
  }

  // Rien n'est montré comme enregistré tant que la base n'a pas répondu
  async function enregistrer(id, champs) {
    const ligne = { ...champs, maj_le: new Date().toISOString() };
    // L'heure de fin ne survit pas à une nouvelle heure de début
    const avant = id && leads.find((x) => String(x.id) === String(id));
    if (avant?.relance_fin && 'relance_heure' in champs && !('relance_fin' in champs) && champs.relance_heure !== avant.relance_heure) ligne.relance_fin = '';
    const requete = id ? sb.from('pipeline_leads').update(ligne).eq('id', id) : sb.from('pipeline_leads').insert(ligne);
    const { error } = await requete;
    if (error) { toast(error.message, 'error'); return false; }
    await renderPipeline();
    return true;
  }

  const trace = (l, texte, type = 'note', plus = {}) => [...(l?.historique || []), { le: new Date().toISOString(), par: currentProfile?.nom || '', texte, type, ...plus }];

  function changerEtape(l, etape, raison = '') {
    const texte = etape === 'perdu' ? `Perdu : ${raison || 'raison non précisée'}` : `Déplacé vers « ${nomEtape(etape)} »`;
    return enregistrer(l.id, { etape, perdu_raison: raison, etape_depuis: new Date().toISOString(), historique: trace(l, texte, 'etape', { etape }) });
  }

  function deplacer(id, etape) {
    const l = leads.find((x) => String(x.id) === String(id));
    if (!l || l.etape === etape) return;
    // Perdre un lead demande sa raison : sa page s'ouvre au lieu d'enregistrer d'un coup
    if (etape === 'perdu') return ouvrir(l.id, true);
    return changerEtape(l, etape);
  }

  // Une seule écriture à la fois depuis la page : un double clic n'inscrit rien deux fois
  async function uneFois(travail) {
    if (occupe) return false;
    occupe = true;
    try { return await travail(); } finally { occupe = false; }
  }
  const client = () => leads.find((x) => String(x.id) === ouvert);

  function actionPage(ev) {
    const b = ev.target.closest('button'), l = client();
    if (!b || !l) return;
    if ('retour' in b.dataset) { ouvert = null; return dessiner(); }
    if (b.dataset.h) return actionHistorique(b, l);
    if (b.dataset.montant) return modifierMontant(b, l, b.dataset.montant);
    if (b.dataset.service) return basculerService(b.dataset.service, b.dataset.etat, l);
    if ('suite' in b.dataset) return demanderSuite(l.id, Boolean(l.relance_le));
    if ('deprevoir' in b.dataset) return uneFois(async () => {
      if (await enregistrer(l.id, { relance_le: null, relance_heure: '', activite: '', historique: trace(sansPrevu(l), `${l.activite || 'Relance'} : annulé`, 'activite') })) { toast('Activité retirée ✓'); demanderSuite(l.id); }
    });
    if (b.dataset.resultat) return noterAppel(b.dataset.resultat, l, b.form);
    if (b.dataset.script === 'modifier') { editeScript = true; dessiner(); return $('pipe-page').querySelector('[data-appel] details').setAttribute('open', ''); }
    if (b.dataset.script === 'garder') return uneFois(() => garderScript(b.form.elements.script.value));
    if ('reactiver' in b.dataset) return uneFois(() => enregistrer(l.id, { ne_pas_appeler: false, historique: trace(l, 'Appels de nouveau acceptés', 'modif') }));
    if ('modifier' in b.dataset) return fiche(l.id);
    if ('chercher' in b.dataset) return rechercher(l.id);
    if ('lire' in b.dataset) { toutLire = !toutLire; return dessiner(); }
    if (b.dataset.conseil) return actionConseil(b.dataset.conseil, l);
    if (b.dataset.ecrire) return ecrire(l, b.dataset.ecrire, b.dataset.gabarit);
    if (b.dataset.entente) return actionEntente(b.dataset.entente, l);
    if (b.dataset.onglet) { onglet = b.dataset.onglet; return dessiner(); }
    if (b.dataset.filtre) { filtre = b.dataset.filtre; return dessiner(); }
    if ('perdre' in b.dataset) return ouvrir(l.id, true);
    const etape = 'gagne' in b.dataset ? 'service' : b.dataset.aller;
    if (etape && etape !== l.etape) { perte = false; return uneFois(() => changerEtape(l, etape)); }
    if ('fait' in b.dataset) return uneFois(async () => {
      if (await enregistrer(l.id, { relance_le: null, relance_heure: '', activite: '', historique: trace(sansPrevu(l), `${l.activite || 'Relance'} : fait`, 'activite') })) { toast('Activité notée ✓'); demanderSuite(l.id); }
    });
  }

  function envoiPage(form) {
    const l = client();
    if (!l) return;
    const d = new FormData(form), texte = (n) => String(d.get(n) || '').trim();
    if ('prise' in form.dataset) return fixerRdv(l, d);
    return uneFois(async () => {
      if ('perte' in form.dataset) {
        perte = false;
        if (!(await changerEtape(l, 'perdu', texte('raison')))) perte = true;
      } else if ('note' in form.dataset) { // un appel se note avec les boutons de résultat
        const note = texte('note'), cle = `${l.id}:note`, brouillon = brouillons[cle];
        if (!note) return toast('Écrivez quelques mots.', 'error');
        delete brouillons[cle];
        if (!(await enregistrer(l.id, { historique: trace(l, note) }))) {
          brouillons[cle] = brouillon ?? note;
          dessiner();
        }
      }
    });
  }

  // Rien de prévu : on demande tout de suite la suite, pour qu'aucun lead ne reste oublié
  function demanderSuite(id, modifier) {
    const l = leads.find((x) => String(x.id) === String(id));
    if (!l || (l.relance_le && !modifier) || l.etape === 'perdu') return;
    let f = $('pipe-suite');
    if (!f) {
      f = document.createElement('dialog');
      f.id = 'pipe-suite';
      document.body.append(f);
    }
    f.innerHTML = `<form class="kx-pipe-fiche">
      <header><h3>${modifier ? 'Modifier l’activité prévue' : 'Quelle est la prochaine activité ?'}</h3><button type="button" data-fermer aria-label="Fermer">✕</button></header>
      <p>${e(l.entreprise)}</p>
      <label>Activité<select name="activite">${ACTIVITES.map((a) => `<option${a === l.activite ? ' selected' : ''}>${a}</option>`).join('')}</select></label>
      <div>${choix('date', 'relance_le', 'Prévue le', l.relance_le || dansJours(1))}${choix('heure', 'relance_heure', 'Heure', l.relance_heure || '')}</div>
      <button type="submit">Planifier</button>
      <button type="button" data-fermer class="plus-tard">Pas pour l’instant</button>
    </form>`;
    f.querySelectorAll('[data-fermer]').forEach((b) => { b.onclick = () => f.close(); });
    f.querySelector('form').onsubmit = (ev) => {
      ev.preventDefault();
      const d = new FormData(ev.target), texte = (n) => String(d.get(n) || '').trim(), actuel = leads.find((x) => String(x.id) === String(id));
      if (!actuel || !texte('relance_le')) return;
      uneFois(async () => {
        if (!(await enregistrer(actuel.id, { activite: texte('activite'), relance_le: texte('relance_le'), relance_heure: texte('relance_heure'), historique: trace(sansPrevu(actuel), `${texte('activite')} prévu le ${jour(texte('relance_le') + 'T12:00:00')}${heureDite(texte('relance_heure'))}`, 'activite') }))) return;
        f.close();
        toast('Activité planifiée ✓');
      });
    };
    f.showModal();
  }

  // La fenêtre : créer un lead, ou corriger ses coordonnées
  function fiche(id, etapeVoulue) {
    const l = leads.find((x) => String(x.id) === String(id)) || { etape: 'nouveau', source: '', historique: [] };
    const etape = etapeVoulue || l.etape;
    let f = $('pipe-modal');
    if (!f) {
      f = document.createElement('dialog');
      f.id = 'pipe-modal';
      document.body.append(f);
    }
    const champ = (nom, titre, type = 'text', plus = '') => `<label>${titre}<input name="${nom}" type="${type}" value="${e(l[nom] || '')}" ${plus}></label>`;
    const liste = (nom, titre, choix, vide) => `<label>${titre}<select name="${nom}"><option value="">${vide}</option>${choix.map((s) => `<option${s === l[nom] ? ' selected' : ''}>${s}</option>`).join('')}</select></label>`;
    const depart = l.id ? '' : `<fieldset class="kx-pipe-etapes"><legend>Services qui l’intéressent</legend>
        ${OFFRE.map(([c, n]) => `<label><input type="checkbox" name="services" value="${c}"><span>${n}</span></label>`).join('')}</fieldset>
      <fieldset class="kx-pipe-etapes"><legend>Étape</legend>
        ${COLONNES.map(([c, n]) => `<label><input type="radio" name="etape" value="${c}"${c === etape ? ' checked' : ''}><span>${e(n)}</span></label>`).join('')}</fieldset>
      <div>${liste('activite', 'Prochaine activité', ACTIVITES, 'Relance')}${choix('date', 'relance_le', 'Prévue le', l.relance_le || '')}</div>`;
    f.innerHTML = `<form class="kx-pipe-fiche" autocomplete="off">
      <header><h3>${l.id ? 'Modifier les coordonnées' : 'Nouveau lead'}</h3><button type="button" data-fermer aria-label="Fermer">✕</button></header>
      ${champ('entreprise', 'Entreprise', 'text', 'required maxlength="160"')}
      <div>${champ('contact', 'Personne-ressource')}${champ('telephone', 'Téléphone', 'tel')}</div>
      <div>${champ('courriel', 'Courriel', 'email')}${liste('source', 'Source', SOURCES, '—')}</div>
      <label>Publicité d’origine<select name="publicite"><option value="">Aucune</option>${OFFRE.map(([c, n]) => `<option value="${c}"${c === l.publicite ? ' selected' : ''}>Publicité ${n}</option>`).join('')}</select></label>
      <div>${champ('valeur', 'Montant unique ($)', 'number', 'min="0" step="1" inputmode="numeric"')}${champ('mensuel', 'Montant par mois ($)', 'number', 'min="0" step="1" inputmode="numeric"')}</div>
      <label class="case"><input name="consentement" type="checkbox"${l.consentement ? ' checked' : ''}> A accepté d’être contacté</label>
      ${depart}
      ${l.id ? '' : '<label>Note<textarea name="note" rows="2" maxlength="1000"></textarea></label>'}
      <button type="submit">Enregistrer</button>
    </form>`;
    // Seuls ✕ et Échap ferment : un clic à côté ne doit pas effacer la saisie
    f.querySelector('[data-fermer]').onclick = () => f.close();
    f.querySelector('[name="publicite"]').onchange = (ev) => {
      const coche = ev.target.value && f.querySelector(`[name="services"][value="${ev.target.value}"]`);
      if (coche) coche.checked = true;
    };
    f.querySelector('form').onsubmit = async (ev) => {
      ev.preventDefault();
      const bouton = f.querySelector('[type="submit"]');
      if (bouton.disabled) return; // un double envoi ne crée pas deux fiches
      const d = new FormData(ev.target), texte = (n) => String(d.get(n) || '').trim();
      if (!texte('entreprise')) return toast('Inscrivez le nom de l’entreprise.', 'error');
      const champs = {
        entreprise: texte('entreprise'), contact: texte('contact'), telephone: texte('telephone'), courriel: texte('courriel'),
        source: texte('source'), valeur: Math.max(0, Number(texte('valeur')) || 0), mensuel: Math.max(0, Number(texte('mensuel')) || 0), consentement: d.has('consentement'), publicite: texte('publicite')
      };
      if (l.id) {
        const noms = { entreprise: 'entreprise', contact: 'personne-ressource', telephone: 'téléphone', courriel: 'courriel', source: 'source', valeur: 'montant unique', mensuel: 'montant par mois', consentement: 'consentement', publicite: 'publicité d’origine' };
        const changes = Object.keys(noms).filter((k) => String(champs[k]) !== String(k === 'valeur' || k === 'mensuel' ? Number(l[k] || 0) : l[k] ?? ''));
        if (!changes.length) return f.close();
        champs.historique = trace(l, `Modifié : ${changes.map((k) => noms[k]).join(', ')}`, 'modif');
        // La demande suit la publicité : son service passe à « Intéressé », sans rien retirer de ce qui est déjà coché
        if (champs.publicite && !(l.services || []).includes(champs.publicite)) champs.services = [...(l.services || []), champs.publicite];
      } else {
        Object.assign(champs, { services: [...new Set([...d.getAll('services'), champs.publicite].filter(Boolean))], source: champs.source || (champs.publicite ? 'Publicité Meta' : ''), etape: texte('etape'), etape_depuis: new Date().toISOString(), activite: texte('activite'), relance_le: texte('relance_le') || null });
        let historique = trace(l, 'Lead créé', 'creation', { etape: champs.etape });
        if (texte('note')) historique = trace({ historique }, texte('note'));
        champs.historique = historique;
      }
      bouton.disabled = true;
      const avant = new Set(leads.map((x) => String(x.id)));
      if (!(await enregistrer(l.id, champs))) { bouton.disabled = false; return; }
      f.close();
      // Un nouveau lead déclenche la recherche sur son entreprise, sans faire attendre
      const nouveau = !l.id && leads.find((x) => !avant.has(String(x.id)));
      if (nouveau && avecIA()) rechercher(nouveau.id);
    };
    f.showModal();
  }

  const zone = $('tab-pipeline');
  if (zone) {
    const finGlisse = () => { glisse = null; zone.classList.remove('glisse'); };
    zone.addEventListener('click', (ev) => {
      const titre = ev.target.closest('[data-renommer]');
      if (titre) return renommer(titre);
      if (ev.target.closest('[data-colonne]')) return uneFois(ajouterColonne);
      const retrait = ev.target.closest('[data-retirer]');
      if (retrait) return uneFois(() => retirerColonne(retrait.dataset.retirer));
      if (ev.target.closest('#pipe-nouveau')) return fiche();
      if (ev.target.closest('#pipe-vue')) { vue = vue === 'cours' ? 'perdus' : 'cours'; return dessiner(); }
      const ajout = ev.target.closest('[data-ajouter]');
      if (ajout) return fiche(null, ajout.dataset.ajouter);
      const c = ev.target.closest('[data-ouvrir]');
      if (c) return ouvrir(c.parentElement.dataset.id);
      if (ouvert) actionPage(ev);
    });
    zone.addEventListener('change', (ev) => {
      const c = ev.target.closest('.kx-pipe-carte');
      if (c && ev.target.tagName === 'SELECT') deplacer(c.dataset.id, ev.target.value);
    });
    zone.addEventListener('input', (ev) => {
      if (ev.target.id === 'pipe-recherche') dessiner();
      if (ev.target.tagName === 'TEXTAREA') brouillons[`${ouvert}:${ev.target.name}`] = ev.target.value;
    });
    zone.addEventListener('submit', (ev) => { ev.preventDefault(); envoiPage(ev.target); });
    zone.addEventListener('dragstart', (ev) => {
      glisse = ev.target.closest('.kx-pipe-carte')?.dataset.id || null;
      if (!glisse) return;
      ev.dataTransfer.setData('text/plain', glisse);
      setTimeout(() => zone.classList.toggle('glisse', Boolean(glisse))); // après le départ, sinon le navigateur l'annule
    });
    zone.addEventListener('dragover', (ev) => { if (glisse && ev.target.closest('[data-etape]')) ev.preventDefault(); });
    zone.addEventListener('drop', (ev) => {
      const cible = ev.target.closest('[data-etape]');
      if (!cible || !glisse) return;
      ev.preventDefault();
      const id = glisse;
      finGlisse();
      deplacer(id, cible.dataset.etape);
    });
    zone.addEventListener('dragend', finGlisse);
  }

  // L'envoi vient de la fenêtre des ententes : on rattache l'entente au lead qui l'a ouverte
  window.addEventListener('entente-envoyee', async (ev) => {
    const l = leads.find((x) => String(x.id) === pourLead);
    if (!l || !ev.detail.id) return;
    await enregistrer(l.id, { entente_ids: [...(l.entente_ids || []), String(ev.detail.id)], courriel: l.courriel || ev.detail.courriel });
  });
  document.addEventListener('close', (ev) => {
    if (ev.target.id !== 'entente-modal') return;
    pourLead = null;
    if (zone && !zone.classList.contains('hidden')) renderPipeline();
  }, true);
  // Ouverte, lue, signée : relu chaque minute, redessiné seulement si ça a changé et qu'on n'est pas en train d'écrire
  setInterval(async () => {
    if (document.hidden || !permis() || !zone || zone.classList.contains('hidden') || zone.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
    const avant = JSON.stringify(ententes);
    await lireEntentes();
    if (JSON.stringify(ententes) !== avant) renderPipeline();
  }, 60000);

  // ---------- Les leads arrivés seuls (site web, essai du CRM) : annoncés dans la cloche jusqu'à ce qu'on ouvre leur fiche ----------
  // Un lead est « à voir » tant que sa dernière ligne d'historique est automatique et n'a pas été ouverte sur cet appareil
  const CLE_VUS = 'korpo_pipe_vus_v1';
  const lireVus = () => { try { return JSON.parse(localStorage.getItem(CLE_VUS)) || []; } catch (x) { return []; } };
  const marque = (l) => `${l.id}|${l.historique.at(-1).le}`;
  const aVoir = (l) => Boolean(l?.historique?.at(-1)?.auto) && !lireVus().includes(marque(l));
  let arrives = [], luLe = 0, derniere = null;

  function marquerVu(l) {
    if (!l || !aVoir(l)) return;
    lsSet(CLE_VUS, JSON.stringify([...lireVus(), marque(l)].slice(-200)));
    arrives = arrives.filter((x) => String(x.id) !== String(l.id));
    renderUnifiedBellNotifications();
  }

  async function lireArrives() {
    if (!permis() || !sb || Date.now() - luLe < 30000) return;
    luLe = Date.now();
    const { data, error } = await sb.from('pipeline_leads').select('id, entreprise, source, historique, maj_le').order('maj_le', { ascending: false }).limit(40);
    if (error || !permis()) return;
    arrives = (data || []).filter(aVoir);
    renderUnifiedBellNotifications();
    // Le tableau à l'écran suit, sauf si on est en train d'écrire
    const recent = String(arrives[0]?.historique.at(-1).le || ''), nouveau = derniere !== null && recent > derniere;
    derniere = recent > (derniere || '') ? recent : derniere || '';
    if (nouveau && !zone?.classList.contains('hidden') && !(zone.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))) renderPipeline();
  }
  setInterval(() => { if (!document.hidden) lireArrives(); }, 90000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) lireArrives(); });

  // La cloche demande la liste ; la lecture dans la base se fait à côté, sans la faire attendre
  window.korpoLeadsArrives = () => { lireArrives(); return permis() ? arrives : []; };
  window.ouvrirLeadPipeline = async (id) => {
    $('admin-notif-dropdown')?.classList.add('hidden');
    ouvert = null;
    switchTab('tab-pipeline');
    await renderPipeline();
    if (leads.some((x) => String(x.id) === String(id))) ouvrir(id);
  };

  // Toucher l'alerte mène à la fiche, que le portail soit déjà ouvert ou non
  const demande = (url) => { const id = new URL(url, document.baseURI).searchParams.get('lead'); return /^[0-9a-f-]{36}$/.test(id || '') ? id : null; };
  navigator.serviceWorker?.addEventListener('message', (ev) => { const id = ev.data?.korpoUrl && demande(ev.data.korpoUrl); if (id && permis()) window.ouvrirLeadPipeline(id); });
  const attendu = location.protocol.startsWith('http') && demande(location.href);
  if (attendu) {
    const attente = setInterval(() => { // la connexion d'abord
      if (!currentProfile) return;
      clearInterval(attente);
      history.replaceState(null, '', location.pathname + location.hash);
      if (permis()) window.ouvrirLeadPipeline(attendu);
    }, 500);
  }

  window.renderPipeline = renderPipeline;
})();
