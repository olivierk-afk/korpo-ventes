// Page publique de signature. Le jeton est après le # : il n'est jamais envoyé au serveur web.
import { documentHtml, STYLE_DOC } from './supabase/functions/ententes/texte.js?v=20261223en16';

const URL_FONCTION = 'https://fdxqmmudhhofvtuxntqu.supabase.co/functions/v1/ententes';
const $ = (id) => document.getElementById(id);
const jeton = location.hash.slice(1);
// Remplaçable par la page d'essai (tests/ententes.html) pour ne rien envoyer.
const appel = (window.parent !== window && window.parent.KORPO_ESSAI) || (async (corps) => {
  const r = await fetch(URL_FONCTION, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) });
  return r.json();
});

let minuterie;
function dire(texte) {
  $('message').textContent = texte;
  $('message').hidden = false;
  clearTimeout(minuterie);
  minuterie = setTimeout(() => { $('message').hidden = true; }, 7000);
}
async function demander(corps) {
  try {
    const r = await appel({ ...corps, jeton });
    if (!r.ok) dire(r.erreur || 'Erreur. Réessayez.');
    return r;
  } catch (_e) { dire('Connexion impossible. Vérifiez votre réseau.'); return { ok: false }; }
}

const traits = {};
function preparer(id) {
  const c = $(id), x = c.getContext('2d');
  let actif = false;
  x.lineWidth = 3.5; x.lineCap = 'round'; x.strokeStyle = '#111';
  const point = (e) => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * c.width / r.width, (e.clientY - r.top) * c.height / r.height]; };
  c.addEventListener('pointerdown', (e) => { actif = true; try { c.setPointerCapture(e.pointerId); } catch (_e) {} x.beginPath(); x.moveTo(...point(e)); });
  c.addEventListener('pointermove', (e) => { if (!actif) return; x.lineTo(...point(e)); x.stroke(); traits[id] = (traits[id] || 0) + 1; });
  ['pointerup', 'pointercancel'].forEach((n) => c.addEventListener(n, () => { actif = false; }));
}
const signature = (id) => ((traits[id] || 0) > 8 ? $(id).toDataURL('image/png') : '');

function terminer(copie, texte) {
  $('chargement').hidden = $('contenu').hidden = true;
  $('fini').hidden = false;
  $('guide').hidden = true;
  $('fini-texte').textContent = texte;
  $('telecharger').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([copie], { type: 'text/html' }));
    a.download = 'entente-signee.html';
    a.click();
  };
}

async function demarrer() {
  if (!jeton) { $('chargement').textContent = 'Lien incomplet. Ouvrez le lien reçu par courriel.'; return; }
  const r = await demander({ action: 'ouvrir' });
  if (!r.ok) { $('chargement').textContent = r.erreur || 'Impossible de charger les documents.'; return; }
  if (r.signee) return terminer(r.copie, `L'entente avec ${r.entreprise} est déjà signée.`);
  $('titre').textContent = `Entente entre Korpo Solutions et ${r.entreprise}`;
  $('intro').textContent = `Lisez les documents, remplissez vos renseignements et signez. ${r.korpo} a signé pour Korpo. Le code sera envoyé à ${r.courriel}.`;
  document.head.insertAdjacentHTML('beforeend', `<style>${STYLE_DOC}</style>`);
  $('documents').innerHTML = r.documents.map((d) => `<div class="carte">${documentHtml(d)}</div>`).join('');
  for (const [k, v] of Object.entries(r.prerempli || {})) if (v && $('f-' + k)) $('f-' + k).value = v;
  champsDansLeDocument();
  filtrerConditions();
  $('bloc-caution').hidden = !r.caution;
  $('chargement').hidden = true;
  $('contenu').hidden = false;
  preparer('s-client'); preparer('s-caution');
  guider();
  suivreLecture();
}

// Prévient Korpo une seule fois quand la fin du document a été affichée.
function suivreLecture() {
  const fin = document.createElement('div');
  $('documents').append(fin);
  const voir = () => {
    if (fin.getBoundingClientRect().top > innerHeight) return;
    removeEventListener('scroll', voir);
    demander({ action: 'lu' });
  };
  addEventListener('scroll', voir, { passive: true });
  setTimeout(voir, 3000);
}

// Comme un formulaire à signer : les cases du client sont placées dans le texte même.
const CASES = { neq: 'NEQ', rbq: 'Licence RBQ (ou « aucune »)', adresse: 'Adresse de l’entreprise', contact: 'Votre nom complet', titre: 'Votre titre' };
const cle = (k) => (k === 'contact' ? 'nom' : k);
function champsDansLeDocument() {
  const marcheur = document.createTreeWalker($('documents'), NodeFilter.SHOW_TEXT), noeuds = [];
  while (marcheur.nextNode()) if (/⟦\w+⟧/.test(marcheur.currentNode.nodeValue)) noeuds.push(marcheur.currentNode);
  for (const noeud of noeuds) {
    const morceaux = noeud.nodeValue.split(/⟦(\w+)⟧/);
    noeud.replaceWith(...morceaux.map((m, i) => {
      if (!(i % 2) || !CASES[m]) return m;
      const c = document.createElement('input');
      c.type = 'text'; c.className = 'champ-doc'; c.dataset.champ = cle(m); c.placeholder = CASES[m]; c.setAttribute('aria-label', CASES[m]);
      c.maxLength = m === 'neq' ? 20 : m === 'rbq' ? 30 : 200;
      c.value = $('f-' + cle(m)).value;
      c.size = m === 'adresse' ? 30 : 18;
      return c;
    }));
  }
  document.querySelectorAll('.champ-doc').forEach((c) => {
    // La case du bas est remplacée par celle du document : on ne demande rien deux fois.
    const bas = $('f-' + c.dataset.champ);
    bas.hidden = true;
    document.querySelector(`label[for="${bas.id}"]`).hidden = true;
    c.addEventListener('input', () => {
      bas.value = c.value;
      document.querySelectorAll(`.champ-doc[data-champ="${c.dataset.champ}"]`).forEach((x) => { if (x !== c) x.value = c.value; });
    });
  });
}

// La bulle mène d'une case à la suivante, dans l'ordre de la page.
let courant = null;
function etapes() {
  const vus = new Set();
  return [...document.querySelectorAll('#documents .champ-doc, #documents .d-choix, #formulaire input, #formulaire canvas, #demander')].filter((el) => {
    if (el.closest('[hidden]')) return false;
    const k = el.dataset.champ;
    if (k) { if (vus.has(k)) return false; vus.add(k); }
    return true;
  });
}
let codeDemande = false;
function rempli(el) {
  if (el.tagName === 'CANVAS') return (traits[el.id] || 0) > 8;
  if (el.classList.contains('d-choix')) return !!el.querySelector('input:checked');
  if (el.id === 'demander') return codeDemande || $('code').value.trim().length === 6;
  if (el.type === 'checkbox') return el.checked;
  if (el.id === 'code') return el.value.trim().length === 6;
  return el.value.trim() !== '';
}
// Tous les champs sont obligatoires : la bulle mène toujours au premier qui manque, dans l'ordre de la page.
const premierVide = () => etapes().find((el) => !rempli(el));
function guider() {
  const liste = etapes(), vide = premierVide();
  const faits = liste.filter(rempli).length;
  document.documentElement.style.setProperty('--avance', liste.length ? faits / liste.length : 0);
  const g = $('guide');
  g.hidden = !$('fini').hidden;
  const texte = !vide ? 'Signer l’entente ✓' : !courant ? 'Commencer ↓' : !rempli(courant) ? 'Remplir ce champ'
    : liste.indexOf(vide) < liste.indexOf(courant) ? 'Champ oublié plus haut ↑' : 'Passer au suivant ↓';
  g.innerHTML = `${texte}<small>${faits}/${liste.length}</small>`;
}
function suivant() {
  // La case en cours n'est pas finie : on y ramène.
  allerA(courant && etapes().includes(courant) && !rempli(courant) ? courant : premierVide() || $('signer'));
}
function allerA(el) {
  document.querySelector('.actif')?.classList.remove('actif');
  courant = el;
  el.classList.add('actif');
  el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  el.focus({ preventScroll: true });
  guider();
}
$('guide').addEventListener('click', suivant);
// Une condition liée à une offre n’apparaît que si l’offre est cochée.
function filtrerConditions() {
  const noms = [...document.querySelectorAll('.d-choix input:checked')].map((i) => i.dataset.nom);
  document.querySelectorAll('[data-si]').forEach((s) => { s.hidden = !noms.includes(s.dataset.si); });
}
document.addEventListener('change', (e) => {
  if (!e.target.closest?.('.d-choix')) return;
  filtrerConditions();
});
document.addEventListener('focusin', (e) => {
  const cible = e.target.closest?.('.d-choix') || e.target;
  if (!etapes().includes(cible) && !cible.dataset?.champ) return;
  document.querySelector('.actif')?.classList.remove('actif');
  courant = cible;
  courant.classList.add('actif');
  guider();
});
['input', 'change', 'pointerup'].forEach((n) => document.addEventListener(n, (e) => {
  if (e.target.tagName === 'CANVAS') courant = e.target;
  // La case où l'on écrit est la case en cours, même si le navigateur n'a pas signalé le focus.
  else if (e.type === 'input' && (e.target.dataset?.champ || etapes().includes(e.target))) courant = e.target;
  if (!$('contenu').hidden) guider();
}));
// La touche Entrée passe à la case suivante au lieu d'envoyer le formulaire.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
  e.preventDefault();
  suivant();
});

document.querySelectorAll('[data-effacer]').forEach((b) => b.addEventListener('click', () => {
  const c = $(b.dataset.effacer);
  c.getContext('2d').clearRect(0, 0, c.width, c.height);
  traits[b.dataset.effacer] = 0;
  guider();
}));
$('demander').addEventListener('click', async () => {
  $('demander').disabled = true;
  const r = await demander({ action: 'code' });
  if (r.ok) { dire('Code envoyé par courriel. Il expire dans 10 minutes.'); codeDemande = true; allerA($('code')); }
  setTimeout(() => { $('demander').disabled = false; }, r.ok ? 60000 : 1000);
});
$('formulaire').addEventListener('submit', async (e) => {
  e.preventDefault();
  const vide = premierVide();
  if (vide) { dire('Remplissez tous les champs avant de signer.'); return allerA(vide); }
  $('signer').disabled = true;
  const identite = Object.fromEntries(['entreprise', 'neq', 'rbq', 'adresse', 'nom', 'titre'].map((k) => [k, $('f-' + k).value]));
  const r = await demander({
    action: 'signer', identite, choix: [...document.querySelectorAll('#documents .d-choix')].map((g) => [...g.querySelectorAll('input:checked')].map((i) => Number(i.value))), code: $('code').value, consentement: $('ok').checked, signature: signature('s-client'),
    cautionSignee: $('bloc-caution').hidden ? null : { nom: $('c-nom').value, adresse: $('c-adresse').value, consentement: $('c-ok').checked, signature: signature('s-caution') },
  });
  $('signer').disabled = false;
  if (r.ok) terminer(r.copie, r.courrielsPartis ? 'Une copie vous a été envoyée par courriel.' : 'La signature est enregistrée, mais le courriel n\'est pas parti : téléchargez votre copie.');
});
demarrer();
