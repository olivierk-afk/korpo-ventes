// Règles des ententes, sans dépendance au serveur : testées dans tests/ententes.html.
import { copieSignee, echapper, blocsChoix } from './texte.js';

const JOUR = 86400000;
const hexa = (b) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
export const sha256 = async (t) => hexa(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)));
const hasard = (n) => hexa(crypto.getRandomValues(new Uint8Array(n)));
const code6 = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0');

class Refus extends Error { constructor(m, statut = 400) { super(m); this.statut = statut; } }
const exiger = (ok, m, statut) => { if (!ok) throw new Refus(m, statut); };
const champ = (v, nom, max = 200) => { const t = String(v ?? '').replace(/[⟦⟧]/g, '').replace(/\s+/g, ' ').trim(); exiger(t && t.length <= max, `Champ à remplir : ${nom}.`); return t; };
const image = (v) => { const t = String(v || ''); exiger(t.length > 500 && t.length < 300000 && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(t), 'Signature manquante ou illisible.'); return t; };
export const courrielValide = (c) => /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]{2,}$/.test(c);
export const moisEnLettres = (ym) => new Date(`${ym}-15T12:00:00Z`).toLocaleDateString('fr-CA', { timeZone: 'UTC', month: 'long', year: 'numeric' });

// Ce qui a été convenu : la commission et les frais ne s'appliquent que si la représentation est retenue.
// Les ententes d'avant n'ont pas ces données : elles se lisent dans l'option cochée par le client.
export function modalitesDe(entente) {
  const options = (entente.signature?.choix || []).flatMap((c) => c.options);
  const route = options.find((o) => /repr[ée]sentation/i.test(o));
  const m = entente.documents?.[0]?.modalites || {};
  const lu = (motif) => Number(String(route?.match(motif)?.[1] || '').replace(',', '.')) || null;
  const avecRep = !options.length || !!route;
  return { commission: avecRep ? m.commission ?? lu(/([\d,.]+)\s*%/) : null, frais: avecRep ? m.frais ?? lu(/(\d+)\s*\$\s*\/\s*mois/) : null, debut: m.debut || null };
}

// Crée l'entreprise si elle n'existe pas, puis remplit sa fiche sans écraser ce qui y est déjà.
async function fichePartenaire(db, entente, maintenant) {
  const s = entente.signature, i = s.identite, voulu = String(entente.entreprise_nom).trim();
  const meme = (x) => String(x.nom).trim().toLowerCase() === voulu.toLowerCase();
  const fiche = (await db.entreprises()).find((x) => (entente.entreprise_id ? String(x.id) === String(entente.entreprise_id) : meme(x))) || await db.ajouterEntreprise(voulu);
  const m = modalitesDe(entente);
  const debut = m.debut || maintenant.toLocaleDateString('fr-CA', { timeZone: 'America/Toronto' }).slice(0, 7);
  const telephone = await db.telephoneLead?.(entente.id).catch(() => '') || '';
  // Rien n'est écrit sur l'entente elle-même : une fois signée, la base la refuse. La fiche se retrouve par son nom.
  const notes = [`Entente signée le ${maintenant.toLocaleDateString('fr-CA', { timeZone: 'America/Toronto' })}`, `Nom légal : ${i.entreprise}`, `NEQ : ${i.neq}`, `RBQ : ${i.rbq}`,
    `Adresse : ${i.adresse}`, `Signataire : ${i.nom}, ${i.titre}`, `Début : ${moisEnLettres(debut)}`,
    ...(m.commission ? [`Commission : ${String(m.commission).replace('.', ',')} %`] : []), ...(m.frais ? [`Frais de gestion : ${m.frais} $ par mois`] : []), ...(s.choix || []).map((c) => `Services : ${c.options.join(', ')}`)].join('\n');
  const actuel = await db.profil(fiche.nom) || {};
  const nouveau = { contactName: i.nom, billingEmail: entente.courriel, phone: telephone, notes };
  for (const [k, v] of Object.entries(actuel)) if (v) nouveau[k] = v;
  if (actuel.notes && !actuel.notes.includes(notes)) nouveau.notes = `${actuel.notes}\n\n${notes}`;
  // Les modalités de la dernière entente signée remplacent les précédentes
  Object.assign(nouveau, { commission: m.commission, fraisMensuels: m.frais, debut });
  await db.enregistrerProfil(fiche.nom, { ...nouveau, updatedAt: maintenant.toISOString() });
}

export const champsNonRemplis = (t) => String(t).match(/\{\{[^}]*\}\}|\[[^\]\n]{0,60}\]/g) || [];

// Les champs sont remplis dans tous les textes d'un bloc ; les images sont laissées telles quelles.
function remplir(v, champs) {
  if (typeof v === 'string') return v.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, cle) => (cle in champs ? champs[cle] : m));
  if (Array.isArray(v)) return v.map((x) => remplir(x, champs));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'image' ? x : remplir(x, champs)]));
  return v;
}
const textesDe = (v, cle) => (cle === 'image' ? [] : typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => textesDe(x, k)) : []);

// deps : { db, courriel(message), notifier(entente), admin (null ou {nom, courriel}), ip, agent, site, maintenant() }
export async function traiter(corps, deps) {
  const { db, courriel: envoyer, admin, site } = deps;
  const maintenant = deps.maintenant ? deps.maintenant() : new Date();
  const action = corps?.action;
  try {
    // « apercu » assemble les mêmes documents que l’envoi, sans rien enregistrer ni envoyer
    if (action === 'envoyer' || action === 'apercu') {
      const apercu = action === 'apercu';
      exiger(admin, 'Réservé aux administrateurs.', 403);
      const courriel = String(corps.courriel || '').trim().toLowerCase();
      exiger(apercu || courrielValide(courriel), 'Courriel invalide.');
      // Une entente peut viser un prospect : aucune fiche entreprise n'est créée avant la signature.
      const infos = corps.infos || {};
      const saisi = (k, max = 200) => String(infos[k] ?? '').trim().slice(0, max);
      let entreprise;
      if (corps.entrepriseId) {
        entreprise = await db.entreprise(corps.entrepriseId);
        exiger(entreprise, 'Entreprise introuvable.', 404);
      } else entreprise = { id: null, nom: champ(corps.entrepriseNom, 'nom de l’entreprise', 120) };
      // Le document choisi dans la fenêtre part seul
      let modeles = (await db.modeles()).filter((m) => m.actif !== false && m.blocs?.length && (!corps.document || String(m.id) === String(corps.document)));
      exiger(modeles.length, 'Aucun document à envoyer : ajoutez d’abord vos documents.');
      // Texte retouché pour ce client seulement : il remplace celui du document, sans l’enregistrer
      if (corps.blocs != null) {
        exiger(modeles.length === 1 && Array.isArray(corps.blocs) && corps.blocs.length && corps.blocs.length <= 100 && corps.blocs.every((b) => typeof b?.type === 'string'), 'Le texte modifié pour ce client est illisible.');
        modeles = [{ ...modeles[0], blocs: corps.blocs }];
      }
      const taux = Number(corps.commission);
      exiger(Number.isFinite(taux) && taux > 0 && taux <= 100, 'Taux de commission invalide.');
      // 0 $ est permis, mais doit être écrit : un champ vide n’est pas un zéro
      const frais = corps.frais === null || corps.frais === '' ? NaN : Number(corps.frais);
      exiger(frais === 0 || (frais >= 395 && frais <= 1000), 'Les frais de gestion doivent être de 0 $, ou entre 395 $ et 1 000 $ par mois.');
      const debut = /^\d{4}-(0[1-9]|1[0-2])$/.test(corps.debut) ? corps.debut : maintenant.toLocaleDateString('fr-CA', { timeZone: 'America/Toronto' }).slice(0, 7);
      // Un champ laissé au client reste un repère ⟦…⟧ : la page de signature en fait une case à remplir.
      const champs = {
        neq: saisi('neq', 20) || '⟦neq⟧', rbq: saisi('rbq', 30) || '⟦rbq⟧', adresse: saisi('adresse') || '⟦adresse⟧',
        contact: saisi('contact') || '⟦contact⟧', titre: saisi('titre') || '⟦titre⟧',
        services: saisi('services', 400) || 'Tous les travaux et produits offerts par le Client',
        territoire: saisi('territoire', 300) || 'Tous les secteurs desservis par le Client',
        exclusions: saisi('exclusions', 400) || 'Aucune',
        entreprise: entreprise.nom, courriel, commission: String(taux).replace('.', ','), frais: String(frais).replace('.', ','), debut: moisEnLettres(debut),
        date: maintenant.toLocaleDateString('fr-CA', { timeZone: 'America/Toronto', dateStyle: 'long' }),
      };
      // Les blocs de cautionnement ne partent que si la caution est demandée.
      const documents = modeles.map((m) => ({ nom: m.nom, blocs: remplir(m.blocs.filter((b) => !b.siCaution || corps.caution === true), champs) }));
      // Le mois de début doit figurer sur ce que le client signe, même si vos documents ne le mentionnent pas
      if (!/\{\{\s*debut\s*\}\}/.test(JSON.stringify(modeles))) documents[0].blocs.push({ type: 'texte', texte: `**Début de l’entente :** ${champs.debut}.` });
      // Gardé avec l'entente (et dans son empreinte) pour la fiche partenaire et les finances
      documents[0].modalites = { commission: taux, frais, debut };
      const options = blocsChoix(documents).flatMap((b) => (b.options || []).map((o) => o.nom));
      const orphelin = documents.flatMap((d) => d.blocs).flatMap((b) => [b, ...(b.items || [])]).find((b) => b.siOption && !options.includes(b.siOption));
      exiger(!orphelin, `Un bloc dépend d’une option qui n’existe plus : « ${orphelin?.siOption} ». Corrigez-le dans vos documents.`);
      // Ce que la page de signature pré-remplit (le signataire peut corriger).
      documents[0].prerempli = { entreprise: entreprise.nom, neq: saisi('neq', 20), rbq: saisi('rbq', 30), adresse: saisi('adresse'), nom: saisi('contact'), titre: saisi('titre') };
      const restants = [...new Set(documents.flatMap((d) => textesDe(d.blocs).flatMap(champsNonRemplis)))];
      if (apercu) return { statut: 200, corps: { ok: true, documents, restants } };
      exiger(!restants.length, `Complétez ces champs dans vos documents avant d’envoyer : ${restants.slice(0, 6).join(', ')}`);
      const jeton = hasard(32);
      const ligne = await db.inserer({
        entreprise_id: entreprise.id, entreprise_nom: entreprise.nom, courriel, documents, caution: corps.caution === true,
        statut: 'envoyee', jeton_hash: await sha256(jeton), expire_le: new Date(maintenant.getTime() + 30 * JOUR).toISOString(),
        korpo_signataire: { nom: admin.nom, courriel: admin.courriel, date: maintenant.toISOString() },
      });
      const lien = `${site}/signer.html#${jeton}`;
      const parti = await envoyer({
        to: courriel, subject: `Entente à signer : Korpo Solutions et ${entreprise.nom}`,
        html: `<p>Bonjour,</p><p>Voici les documents de l’entente entre Korpo Solutions et <strong>${echapper(entreprise.nom)}</strong>.</p><p><a href="${echapper(lien)}">Lire et signer les documents</a></p><p>Ce lien personnel expire dans 30 jours. Ne le transférez qu’à la personne autorisée à signer.</p><p>${echapper(admin.nom)}<br>Korpo Solutions</p>`,
      });
      if (!parti) { await db.maj(ligne.id, { statut: 'annulee' }, ['envoyee']); throw new Refus('Le courriel n’a pas pu partir. Rien n’a été envoyé.', 502); }
      // Un nouvel envoi remplace les précédents non signés.
      await db.annulerAutres(entreprise.id, ligne.id, entreprise.nom);
      return { statut: 200, corps: { ok: true, id: ligne.id } };
    }

    if (action === 'annuler') {
      exiger(admin, 'Réservé aux administrateurs.', 403);
      exiger(await db.maj(corps.id, { statut: 'annulee' }, ['envoyee', 'consultee']), 'Cette entente ne peut plus être annulée.', 409);
      return { statut: 200, corps: { ok: true } };
    }

    // Actions publiques : le jeton du lien est la seule clé d'accès.
    const jeton = String(corps?.jeton || '');
    exiger(/^[0-9a-f]{64}$/.test(jeton), 'Lien invalide.', 404);
    const e = await db.parJeton(await sha256(jeton));
    exiger(e && e.statut !== 'annulee', 'Ce lien n’est plus valide. Demandez un nouvel envoi à Korpo.', 404);
    const ouverte = e.statut !== 'signee';
    exiger(!ouverte || new Date(e.expire_le) > maintenant, 'Ce lien a expiré. Demandez un nouvel envoi à Korpo.', 410);

    if (action === 'ouvrir') {
      if (e.statut === 'envoyee') await db.maj(e.id, { statut: 'consultee', vue_le: maintenant.toISOString() }, ['envoyee']);
      if (!ouverte) return { statut: 200, corps: { ok: true, signee: true, entreprise: e.entreprise_nom, copie: copieSignee(e) } };
      const [u, d] = e.courriel.split('@');
      return { statut: 200, corps: { ok: true, entreprise: e.entreprise_nom, documents: e.documents, prerempli: e.documents[0]?.prerempli || {}, caution: e.caution, courriel: `${u.slice(0, 2)}…@${d}`, korpo: e.korpo_signataire.nom } };
    }

    // « Lue » : la personne a fait défiler le document jusqu'au bout.
    if (action === 'lu') {
      if (ouverte && !e.lue_le) await db.maj(e.id, { lue_le: maintenant.toISOString() }, ['envoyee', 'consultee']);
      return { statut: 200, corps: { ok: true } };
    }

    exiger(ouverte, 'Cette entente est déjà signée.', 409);

    if (action === 'code') {
      exiger(!e.code_envoye_le || maintenant - new Date(e.code_envoye_le) > 60000, 'Un code vient d’être envoyé. Attendez une minute.', 429);
      exiger((e.code_envois || 0) < 10, 'Trop de codes demandés. Demandez un nouvel envoi à Korpo.', 429);
      const code = code6();
      await db.maj(e.id, { code_hash: await sha256(e.id + code), code_expire_le: new Date(maintenant.getTime() + 600000).toISOString(), code_envoye_le: maintenant.toISOString(), code_essais: 0, code_envois: (e.code_envois || 0) + 1 }, ['envoyee', 'consultee']);
      exiger(await envoyer({ to: e.courriel, subject: `${code} : votre code de signature Korpo`, html: `<p>Votre code pour signer l’entente :</p><p style="font-size:28px;letter-spacing:6px"><strong>${code}</strong></p><p>Il expire dans 10 minutes. Si vous n’avez rien demandé, ignorez ce courriel.</p>` }), 'Le code n’a pas pu être envoyé. Réessayez.', 502);
      return { statut: 200, corps: { ok: true } };
    }

    if (action === 'signer') {
      exiger(corps.consentement === true, 'Cochez la case de consentement.');
      exiger(e.code_hash && new Date(e.code_expire_le) > maintenant, 'Demandez un nouveau code.');
      exiger((e.code_essais || 0) < 5, 'Trop d’essais. Demandez un nouveau code.', 429);
      const i = corps.identite || {};
      const identite = {
        entreprise: champ(i.entreprise, 'nom légal de l’entreprise'), neq: champ(i.neq, 'NEQ', 20), rbq: champ(i.rbq, 'licence RBQ (ou « aucune »)', 30),
        adresse: champ(i.adresse, 'adresse'), nom: champ(i.nom, 'votre nom'), titre: champ(i.titre, 'votre titre'),
      };
      // Choix du client, vérifiés contre les options envoyées (jamais contre ce que dit la page).
      const recus = Array.isArray(corps.choix) ? corps.choix : [];
      const choix = blocsChoix(e.documents).map((b, n) => {
        const index = [...new Set(Array.isArray(recus[n]) ? recus[n] : [])].filter((k) => Number.isInteger(k) && b.options?.[k]).sort((x, y) => x - y);
        exiger(index.length && (b.plusieurs || index.length === 1), `Faites votre choix : ${b.titre || 'options'}.`);
        return { index, options: index.map((k) => `${b.options[k].nom} (${b.options[k].prix})`) };
      });
      const trait = image(corps.signature);
      let caution = null;
      if (e.caution) {
        const c = corps.cautionSignee || {};
        exiger(c.consentement === true, 'La caution doit être acceptée séparément.');
        caution = { nom: champ(c.nom, 'nom de la caution'), adresse: champ(c.adresse, 'adresse de la caution'), image: image(c.signature), date: maintenant.toISOString() };
      }
      if ((await sha256(e.id + String(corps.code || '').trim())) !== e.code_hash) {
        await db.maj(e.id, { code_essais: (e.code_essais || 0) + 1 }, ['envoyee', 'consultee']);
        throw new Refus('Code incorrect.', 403);
      }
      const signature = { identite, choix, image: trait, date: maintenant.toISOString(), ip: deps.ip || 'inconnue', agent: String(deps.agent || '').slice(0, 300) };
      const empreinte = await sha256(JSON.stringify([e.id, e.courriel, e.documents, e.korpo_signataire, signature, caution]));
      const signee = await db.maj(e.id, { statut: 'signee', signature, caution_signature: caution, empreinte, signee_le: maintenant.toISOString(), code_hash: null }, ['envoyee', 'consultee']);
      exiger(signee, 'Cette entente vient d’être modifiée. Rechargez la page.', 409);
      // La fiche partenaire se crée toute seule. Un échec n'annule jamais la signature : le bouton manuel reste offert.
      try { await fichePartenaire(db, signee, maintenant); } catch (err) { console.error('fiche partenaire', err); }
      // Alerte sur les appareils des administrateurs : elle aussi ne doit jamais annuler la signature
      try { await deps.notifier?.(signee); } catch (err) { console.error('alerte signature', err); }
      const copie = copieSignee(signee);
      const msg = { subject: `Entente signée : Korpo Solutions et ${signee.entreprise_nom}`, html: `<p>L’entente est signée. La copie est jointe : ouvrez-la puis imprimez-la en PDF au besoin.</p>` };
      const joindre = (contenu) => [{ filename: 'entente-signee.html', contenu }];
      // Le client reçoit la copie sans les détails techniques ; Korpo garde la version avec la preuve.
      const envois = await Promise.all([envoyer({ ...msg, to: signee.courriel, attachments: joindre(copie) }), envoyer({ ...msg, to: signee.korpo_signataire.courriel, attachments: joindre(copieSignee(signee, { preuve: true })) })]);
      return { statut: 200, corps: { ok: true, copie, courrielsPartis: envois.every(Boolean) } };
    }

    throw new Refus('Action inconnue.');
  } catch (err) {
    if (err instanceof Refus) return { statut: err.statut, corps: { ok: false, erreur: err.message } };
    console.error(err);
    return { statut: 500, corps: { ok: false, erreur: 'Erreur interne.' } };
  }
}
