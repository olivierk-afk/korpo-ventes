// Page publique de signature. Le jeton est après le # : il n'est jamais envoyé au serveur web.
import { documentHtml, STYLE_DOC } from './supabase/functions/ententes/texte.js?v=20261222en2';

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
  $('bloc-caution').hidden = !r.caution;
  $('chargement').hidden = true;
  $('contenu').hidden = false;
  preparer('s-client'); preparer('s-caution');
}

document.querySelectorAll('[data-effacer]').forEach((b) => b.addEventListener('click', () => {
  const c = $(b.dataset.effacer);
  c.getContext('2d').clearRect(0, 0, c.width, c.height);
  traits[b.dataset.effacer] = 0;
}));
$('demander').addEventListener('click', async () => {
  $('demander').disabled = true;
  const r = await demander({ action: 'code' });
  if (r.ok) dire('Code envoyé par courriel. Il expire dans 10 minutes.');
  setTimeout(() => { $('demander').disabled = false; }, r.ok ? 60000 : 1000);
});
$('formulaire').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('signer').disabled = true;
  const identite = Object.fromEntries(['entreprise', 'neq', 'rbq', 'adresse', 'nom', 'titre'].map((k) => [k, $('f-' + k).value]));
  const r = await demander({
    action: 'signer', identite, code: $('code').value, consentement: $('ok').checked, signature: signature('s-client'),
    cautionSignee: $('bloc-caution').hidden ? null : { nom: $('c-nom').value, adresse: $('c-adresse').value, consentement: $('c-ok').checked, signature: signature('s-caution') },
  });
  $('signer').disabled = false;
  if (r.ok) terminer(r.copie, r.courrielsPartis ? 'Une copie vous a été envoyée par courriel.' : 'La signature est enregistrée, mais le courriel n\'est pas parti : téléchargez votre copie.');
});
demarrer();
