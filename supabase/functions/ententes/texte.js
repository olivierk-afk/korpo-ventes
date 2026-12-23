// Mise en page des documents (blocs), partagée par le portail, la page de signature et la copie signée.
import { LOGO } from './logo.js';
import { ILLUSTRATIONS } from './illustrations.js';

export const echapper = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Texte simple : « # titre », « ## sous-titre », « - puce », « **gras** ». Tout le reste est échappé.
export function enHtml(texte) {
  let html = '', liste = false;
  const ligne = (t) => echapper(t).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  for (const brute of String(texte || '').split(/\r?\n/)) {
    const t = brute.trim();
    const puce = /^(?:[-•]|\d+\.)\s+/.test(t);
    if (liste && !puce) { html += '</ul>'; liste = false; }
    if (!t) continue;
    if (puce) {
      if (!liste) { html += '<ul>'; liste = true; }
      html += `<li>${ligne(t.replace(/^(?:[-•]|\d+\.)\s+/, ''))}</li>`;
    } else if (t.startsWith('#')) {
      const n = Math.min(t.match(/^#+/)[0].length + 1, 4);
      html += `<h${n}>${ligne(t.replace(/^#+\s*/, ''))}</h${n}>`;
    } else html += `<p>${ligne(t)}</p>`;
  }
  return html + (liste ? '</ul>' : '');
}

// Une image est une illustration (« illu:toiture ») ou une photo téléversée. Rien d'autre n'est accepté.
export function imageHtml(src, alt = '') {
  const t = String(src || '');
  if (t.startsWith('illu:')) {
    const illu = ILLUSTRATIONS[t.slice(5)];
    return illu ? `<div class="d-image">${illu[1]}</div>` : '';
  }
  return /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(t) ? `<div class="d-image"><img src="${t}" alt="${echapper(alt)}"></div>` : '';
}

const argent = (n) => new Intl.NumberFormat('fr-CA', { style: 'currency', currency: 'CAD' }).format(n);
const nombre = (v) => { const t = String(v ?? '').replace(/[\s$]/g, '').replace(',', '.'); return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null; };

// Un prix en chiffres s'additionne ; un texte (« 10 % de la vente ») s'affiche tel quel, hors total.
export function totaux(bloc) {
  const sousTotal = (bloc.lignes || []).reduce((s, l) => s + (nombre(l.prix) ?? 0) * (nombre(l.qte) ?? 1), 0);
  const tps = bloc.taxes ? Math.round(sousTotal * 5) / 100 : 0, tvq = bloc.taxes ? Math.round(sousTotal * 9.975) / 100 : 0;
  return { sousTotal, tps, tvq, total: sousTotal + tps + tvq };
}

// Icônes au trait des listes d'arguments (dessinées ici).
const ICONES = ['M3 7h11v9H3zM14 10h4l3 3v3h-7M7 19a2 2 0 1 0 0-.1M17 19a2 2 0 1 0 0-.1', 'M12 3v4M12 17v4M3 12h4M17 12h4M12 9a3 3 0 1 0 .1 0', 'M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z', 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5', 'M4 12l5 5L20 6', 'M6 3h9l4 4v14H6zM14 3v5h5'];
const icone = (i) => `<span class="d-icone"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${ICONES[i % ICONES.length]}"/></svg></span>`;

// Grand titre en deux temps (le second surligné) et pastille, dans le style du portail.
const grandTitre = (b) => (b.titre || b.accent ? `<h2 class="d-grand">${b.titre ? `<span>${echapper(b.titre)}</span>` : ''}${b.accent ? `<em>${echapper(b.accent)}</em>` : ''}</h2><i class="d-trait"></i>` : '');

function couverture(b) {
  const contact = String(b.contact || '').split(/\r?\n/).filter((l) => l.trim()).map((l) => `<div>${echapper(l)}</div>`).join('');
  return `<div class="d-couv"><div>
      <div class="d-marque"><img src="${LOGO}" alt="Korpo"><b>Korpo Solutions</b></div>
      <h1 class="d-grand">${b.titre ? `<span>${echapper(b.titre)}</span>` : ''}${b.accent ? `<em>${echapper(b.accent)}</em>` : ''}</h1>
      ${b.sousTitre ? `<p class="d-pastille">${echapper(b.sousTitre)} →</p>` : ''}
      ${b.pour ? `<p class="d-pour">${echapper(b.pour)}</p>` : ''}
    </div><div>${imageHtml(b.image)}<i class="d-trait"></i><div class="d-contact">${contact}</div></div></div>`;
}
const argumentaire = (b) => `<div class="d-deux"><div>${grandTitre(b)}${enHtml(b.texte)}</div><ul class="d-liste">${(b.items || []).map((x, i) => `<li>${icone(i)}<div><b>${echapper(x.titre)}</b><p>${echapper(x.texte)}</p></div></li>`).join('')}</ul></div>`;
const etapes = (b) => `${grandTitre(b)}<div class="d-etapes">${(b.items || []).map((x, i) => `<div><span>${i + 1}</span><div><b>${echapper(x.titre)}</b><p>${echapper(x.texte)}</p></div></div>`).join('')}</div>`;
const chiffres = (b) => `<div class="d-deux"><div>${grandTitre(b)}${enHtml(b.texte)}</div><div class="d-chiffres">${(b.items || []).map((x) => `<div${x.siOption ? ` data-si="${echapper(x.siOption)}"` : ''}><strong>${echapper(x.titre)}</strong><small>${echapper(x.texte)}</small></div>`).join('')}</div></div>`;
const infos = (b) => `${grandTitre(b)}<div class="d-colonnes">${enHtml(b.texte)}</div>`;

function prix(b) {
  const t = totaux(b);
  const cartes = (b.lignes || []).map((l) => {
    const p = nombre(l.prix), qte = nombre(l.qte) ?? 1;
    return `<div><b>${echapper(l.desc)}</b><span>${p === null ? echapper(l.prix) : argent(p * qte)}</span>${p !== null && qte !== 1 ? `<small>${echapper(l.qte)} × ${argent(p)}</small>` : ''}</div>`;
  }).join('');
  const ligne = (nom, v, cls = '') => `<div class="${cls}"><span>${nom}</span><span>${argent(v)}</span></div>`;
  const pied = t.sousTotal ? `<div class="d-totaux">${b.taxes ? ligne('Sous-total', t.sousTotal) + ligne('TPS (5 %)', t.tps) + ligne('TVQ (9,975 %)', t.tvq) : ''}${ligne('Total', t.total, 'd-total')}</div>` : '';
  return `${grandTitre(b)}<div class="d-prix">${cartes}</div>${pied}${b.note ? enHtml(b.note) : ''}`;
}

// Choix à cocher par le client. Sur la copie signée (b.choisis), seuls ses choix restent.
let groupe = 0;
function choix(b) {
  const nom = `choix-${++groupe}`, signe = Array.isArray(b.choisis);
  const cartes = (b.options || []).map((o, i) => {
    if (signe && !b.choisis.includes(i)) return '';
    const corps = `<span><b>${echapper(o.nom)}</b>${o.desc ? `<small>${echapper(o.desc)}</small>` : ''}</span><em>${echapper(o.prix)}</em>`;
    return signe ? `<div class="d-option choisie"><i>✓</i>${corps}</div>`
      : `<label class="d-option"><input type="${b.plusieurs ? 'checkbox' : 'radio'}" name="${nom}" value="${i}" data-nom="${echapper(o.nom)}">${corps}</label>`;
  }).join('');
  const aide = signe ? 'Choix du client' : b.plusieurs ? 'Cochez une ou plusieurs options' : 'Choisissez une option';
  return `${grandTitre(b)}<div class="d-choix" tabindex="-1" role="group" aria-label="${echapper(aide)}"><p class="d-aide">${aide}</p>${cartes}</div>`;
}

const RENDUS = {
  choix,
  couverture, argument: argumentaire, etapes, chiffres, infos, prix,
  image: (b) => `<figure>${imageHtml(b.image, b.legende)}${b.legende ? `<figcaption>${echapper(b.legende)}</figcaption>` : ''}</figure>`,
  texte: (b) => enHtml(b.texte),
};
// Les diapos claires et foncées alternent comme dans un devis présenté.
const FONDS = { couverture: 'soleil', argument: 'clair', etapes: 'creme', chiffres: 'nuit', infos: 'clair', prix: 'creme', image: 'clair', texte: 'clair', choix: 'creme' };
export const blocHtml = (b) => (Object.hasOwn(RENDUS, b.type) ? RENDUS[b.type](b) : enHtml(b.texte));
// Un bloc « siOption » ne s'applique que si le client coche l'option de ce nom.
const conditionnel = (b) => (b.siOption ? [` data-si="${echapper(b.siOption)}"`, `<p class="d-si">S’applique si vous choisissez « ${echapper(b.siOption)} »</p>`] : ['', '']);
export const documentHtml = (d) => `<article class="doc">${(d.blocs || []).map((b) => { const [attribut, mention] = conditionnel(b); return `<section class="d-${Object.hasOwn(FONDS, b.type) ? FONDS[b.type] : 'clair'}"${attribut}>${mention}${blocHtml(b)}</section>`; }).join('')}</article>`;

export const STYLE_DOC = `
.doc{color:#242426;font:15px/1.6 Outfit,system-ui,sans-serif;text-align:left;container-type:inline-size;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.doc *{box-sizing:border-box}.doc p{margin:.5em 0}.doc ul,.doc ol{padding-left:20px;list-style:disc}
.doc h1,.doc h2,.doc h3,.doc h4{line-height:1.15;margin:1em 0 .4em}.doc h3{font-size:1.1rem}
.doc section{border-radius:32px;padding:28px 24px;margin-bottom:14px}
.doc .d-clair{background:#fff}.doc .d-creme{background:#fdf6de}.doc .d-nuit{background:#242426;color:#fff}.doc .d-soleil{background:#ffd65a}
.doc .d-grand{font-size:clamp(1.7rem,6cqi,2.8rem);font-weight:800;letter-spacing:-.025em;margin:0}
.doc .d-grand span,.doc .d-grand em{display:block;font-style:normal}
.doc .d-grand em{display:table;background:linear-gradient(transparent 64%,#ffd65a 64%)}
.doc .d-nuit .d-grand em{background:none;color:#ffd65a}.doc .d-soleil .d-grand em{background:linear-gradient(transparent 64%,#fff 64%)}
.doc .d-trait{display:block;width:44px;height:8px;border-radius:99px;margin:14px 0;background:#ffd65a}.doc .d-soleil .d-trait{background:#242426;margin-left:auto}
.doc .d-image svg,.doc .d-image img{display:block;width:100%;height:auto;max-height:420px;object-fit:cover;border-radius:26px}
.doc figure{margin:0}.doc figcaption{font-size:.8rem;color:#6b6b70;text-align:center;margin-top:4px}
.doc .d-couv,.doc .d-deux{display:grid;gap:24px;align-items:center;grid-template-columns:1fr}
@container (min-width:620px){.doc .d-couv{grid-template-columns:1.4fr 1fr}.doc .d-deux{grid-template-columns:1fr 1.15fr}.doc .d-colonnes{columns:2}}
.doc .d-couv .d-image svg,.doc .d-couv .d-image img{aspect-ratio:1;object-fit:cover}
.doc .d-marque{display:flex;align-items:center;gap:12px;margin-bottom:30px;font-size:1.05rem}.doc .d-marque img{width:54px;height:54px}
.doc .d-pastille{display:inline-block;background:#242426;color:#fff;border-radius:99px;padding:7px 18px;font-size:.82rem;font-weight:600}
.doc .d-pour{font-weight:800;margin-top:24px}.doc .d-contact{font-size:.85rem;text-align:right}
.doc .d-liste{list-style:none;padding:0;margin:0;display:grid;gap:8px}.doc .d-liste li{display:flex;gap:14px;align-items:center;padding:12px 14px;background:#f8f7f3;border-radius:22px}
.doc .d-liste p,.doc .d-etapes p{margin:2px 0 0;font-size:.8rem;color:#52504a;line-height:1.45}
.doc .d-icone{flex:none;width:42px;height:42px;border-radius:50%;background:#242426;color:#ffd65a;display:grid;place-items:center}.doc .d-icone svg{width:21px;height:21px}
.doc .d-etapes,.doc .d-prix{display:grid;gap:10px;grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}
.doc .d-etapes>div{background:#fff;border-radius:24px;padding:16px}
.doc .d-etapes span{display:grid;place-items:center;width:38px;height:38px;border-radius:50%;background:#ffd65a;font-weight:800;margin-bottom:10px}
.doc .d-chiffres{display:grid;gap:8px;grid-template-columns:repeat(auto-fit,minmax(96px,1fr));text-align:center}
.doc .d-chiffres>div{background:#343437;border-radius:24px;padding:18px 8px}.doc .d-chiffres>div:nth-child(1 of :not([hidden])){background:#ffd65a;color:#242426}
.doc .d-chiffres strong{display:block;font-size:clamp(1.05rem,3.4cqi,1.9rem);font-weight:300;white-space:nowrap}.doc .d-chiffres small{display:block;font-size:.72rem;line-height:1.35;opacity:.85}
.doc .d-prix>div{background:#fff;border-radius:24px;padding:16px 12px;text-align:center}
.doc .d-prix b{display:block;font-size:.9rem;min-height:2.6em}.doc .d-prix span{display:inline-block;background:#242426;color:#ffd65a;border-radius:99px;padding:5px 14px;margin-top:8px;font-weight:800;font-size:.85rem}.doc .d-prix small{display:block}
.doc .d-totaux{max-width:340px;margin:14px 0 0 auto}.doc .d-totaux>div{display:flex;justify-content:space-between;gap:20px;padding:3px 0}
.doc .d-total{font-weight:900;font-size:1.15rem;border-top:2px solid #242426}
.doc .d-colonnes{font-size:.85rem;column-gap:28px}.doc .d-colonnes h3,.doc .d-colonnes h4{font-size:.9rem;margin:.9em 0 .2em;break-after:avoid}
.doc .d-si{display:inline-block;background:#242426;color:#ffd65a;border-radius:99px;padding:4px 12px;font-size:.72rem;font-weight:600;margin:0 0 10px}
.doc .d-choix{display:grid;gap:8px;border-radius:24px}
.doc .d-aide{font-size:.8rem;font-weight:600;color:#52504a;margin:0}
.doc .d-option{display:flex;gap:14px;align-items:center;background:#fff;border:2px solid transparent;border-radius:22px;padding:14px 16px;cursor:pointer}
.doc .d-option input{flex:none;width:22px;height:22px;accent-color:#242426;margin:0}.doc .d-option i{font-style:normal;font-weight:900}
.doc .d-option span{flex:1;min-width:0}.doc .d-option b{display:block}.doc .d-option small{display:block;font-size:.8rem;color:#52504a;line-height:1.4}
.doc .d-option em{font-style:normal;font-weight:800;font-size:.85rem;background:#242426;color:#ffd65a;border-radius:99px;padding:5px 12px;text-align:center}
.doc .d-option:has(input:checked),.doc .d-option.choisie{border-color:#242426;background:#fff1bd}
/* Relief façon portail : cartes en verre, ombres douces, grands chiffres fins */
.doc section{border-radius:32px;padding:34px 28px;box-shadow:0 1px 2px rgba(36,36,38,.04),0 18px 40px -26px rgba(36,36,38,.3)}
.doc .d-clair{background:rgba(255,255,255,.88);border:1px solid #fff}
.doc .d-creme{background:linear-gradient(140deg,#fffdf4,#fdf1c6);border:1px solid #fff}
.doc .d-soleil{background:linear-gradient(135deg,#ffe07a,#ffd65a 55%,#f7c733)}
.doc .d-nuit{background:radial-gradient(90% 110% at 100% 100%,rgba(255,214,90,.22),transparent 60%),#242426}
.doc .d-grand{font-weight:700;letter-spacing:-.035em}
.doc .d-chiffres strong{font-weight:300;font-size:clamp(1.3rem,4.4cqi,2.4rem)}
.doc .d-option{padding:18px;transition:transform .18s,box-shadow .18s,border-color .18s}
.doc .d-option:hover{transform:translateY(-2px);box-shadow:0 14px 26px -18px rgba(36,36,38,.45)}
.doc .d-option:has(input:checked){background:#fff1bd;box-shadow:0 14px 28px -18px rgba(36,36,38,.55)}
@media (prefers-reduced-motion:reduce){.doc .d-option{transition:none}.doc .d-option:hover{transform:none}}
@media (max-width:520px){.doc section{padding:26px 18px;border-radius:28px}}
/* Sans points de liste : chaque élément est un paragraphe */
.doc ul,.doc ol{list-style:none;padding-left:0}.doc li{margin:.5em 0}
/* Téléphone : le texte prend toute la largeur, le prix passe dessous */
.doc p,.doc li{overflow-wrap:break-word}
@container (max-width:520px){.doc .d-option{flex-wrap:wrap;align-items:flex-start;row-gap:10px}.doc .d-option span{flex:1 1 calc(100% - 36px)}.doc .d-option em{margin-left:36px}.doc .d-chiffres{grid-template-columns:repeat(2,minmax(0,1fr))}.doc .d-etapes,.doc .d-prix{grid-template-columns:1fr}.doc .d-prix b{min-height:0}}
@media print{.doc section{break-inside:avoid;border-radius:0;box-shadow:none}}`;

// Les blocs de choix, dans l'ordre où ils apparaissent à l'écran.
export const blocsChoix = (documents) => documents.flatMap((d) => (d.blocs || []).filter((b) => b.type === 'choix'));
export function placerChoix(documents, choisis = []) {
  let n = 0;
  const noms = blocsChoix(documents).flatMap((b, i) => (choisis[i]?.index || []).map((k) => b.options[k]?.nom));
  return documents.map((d) => ({ ...d, blocs: (d.blocs || [])
    .filter((b) => !b.siOption || noms.includes(b.siOption))
    .map((b) => (b.type === 'choix' ? { ...b, choisis: choisis[n++]?.index || [] }
      : { ...b, siOption: undefined, items: b.items?.filter((x) => !x.siOption || noms.includes(x.siOption)).map((x) => ({ ...x, siOption: undefined })) })) }));
}

// Remplace les repères ⟦champ⟧ par ce que le signataire a inscrit.
export function placerChamps(v, identite) {
  if (typeof v === 'string') return v.replace(/⟦(\w+)⟧/g, (_m, k) => String(identite[k === 'contact' ? 'nom' : k] || (k === 'rbq' ? 'non fournie' : '')));
  if (Array.isArray(v)) return v.map((x) => placerChamps(x, identite));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, placerChamps(x, identite)]));
  return v;
}

// Copie signée : une page autonome, imprimable en PDF.
// preuve : détails techniques (IP, appareil, empreinte), réservés à Korpo ; jamais dans la copie du client.
export function copieSignee(e, { preuve = false } = {}) {
  const s = e.signature, k = e.korpo_signataire, c = e.caution_signature;
  const quand = (d) => new Date(d).toLocaleString('fr-CA', { timeZone: 'America/Toronto', dateStyle: 'long', timeStyle: 'short' });
  const bloc = (titre, lignes, image) => `<div class="s"><b>${echapper(titre)}</b>${lignes.map((l) => `<div>${echapper(l)}</div>`).join('')}${image ? `<img alt="Signature" src="${echapper(image)}">` : ''}</div>`;
  return `<!doctype html><html lang="fr"><meta charset="utf-8"><title>Entente signée - ${echapper(e.entreprise_nom)}</title>
<style>body{font:15px/1.6 system-ui,sans-serif;max-width:780px;margin:24px auto;padding:0 20px;color:#111}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}${STYLE_DOC}.s{border-top:1px solid #999;margin-top:22px;padding-top:10px;break-inside:avoid}.s img{display:block;max-width:320px;max-height:120px}small{color:#555;word-break:break-all}</style>
${placerChoix(placerChamps(e.documents, s.identite), s.choix).map(documentHtml).join('')}
${bloc('Pour Korpo Solutions inc.', [k.nom, `Envoyée et signée le ${quand(k.date)}`])}
${bloc('Pour le client', [s.identite.entreprise, `NEQ ${s.identite.neq} · RBQ ${s.identite.rbq || 'non fournie'}`, s.identite.adresse, `${s.identite.nom}, ${s.identite.titre}`, `Signée le ${quand(s.date)} · courriel vérifié : ${e.courriel}`], s.image)}
${c ? bloc('Caution personnelle', [c.nom, c.adresse, `Signée le ${quand(c.date)}`], c.image) : ''}
${preuve ? `<p><small>Preuve : adresse IP ${echapper(s.ip)} · appareil ${echapper(s.agent)}<br>Empreinte SHA-256 : ${echapper(e.empreinte)}</small></p>` : ''}</html>`;
}
