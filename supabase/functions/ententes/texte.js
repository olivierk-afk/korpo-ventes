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

// Grand titre en deux temps (contour puis accent) et trait tricolore, comme une diapo.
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
const chiffres = (b) => `<div class="d-deux"><div>${grandTitre(b)}${enHtml(b.texte)}</div><div class="d-chiffres">${(b.items || []).map((x) => `<div><strong>${echapper(x.titre)}</strong><small>${echapper(x.texte)}</small></div>`).join('')}</div></div>`;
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

const RENDUS = {
  couverture, argument: argumentaire, etapes, chiffres, infos, prix,
  image: (b) => `<figure>${imageHtml(b.image, b.legende)}${b.legende ? `<figcaption>${echapper(b.legende)}</figcaption>` : ''}</figure>`,
  texte: (b) => enHtml(b.texte),
};
// Les diapos claires et foncées alternent comme dans un devis présenté.
const FONDS = { couverture: 'nuit', argument: 'nuit', etapes: 'clair', chiffres: 'nuit', infos: 'clair', prix: 'nuit', image: 'clair', texte: 'clair' };
export const blocHtml = (b) => (Object.hasOwn(RENDUS, b.type) ? RENDUS[b.type](b) : enHtml(b.texte));
export const documentHtml = (d) => `<article class="doc">${(d.blocs || []).map((b) => `<section class="d-${Object.hasOwn(FONDS, b.type) ? FONDS[b.type] : 'clair'}">${blocHtml(b)}</section>`).join('')}</article>`;

export const STYLE_DOC = `
.doc{color:#242426;font:15px/1.6 system-ui,sans-serif;text-align:left;container-type:inline-size;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.doc *{box-sizing:border-box}.doc p{margin:.5em 0}.doc ul,.doc ol{padding-left:20px;list-style:disc}
.doc h1,.doc h2,.doc h3,.doc h4{line-height:1.15;margin:1em 0 .4em}.doc h3{font-size:1.1rem}
.doc section{border-radius:22px;padding:26px 22px;margin-bottom:14px}
.doc .d-clair{background:#fff;--accent:#c79a12;--carte:#242426}
.doc .d-nuit{background:radial-gradient(120% 100% at 0 40%,#3a3a40 0,#242426 55%);color:#fff;--accent:#ffd65a;--carte:#323236}
.doc .d-grand{font-size:clamp(1.6rem,6cqi,2.7rem);font-weight:900;text-transform:uppercase;letter-spacing:-.01em;margin:0}
.doc .d-grand span,.doc .d-grand em{display:block;font-style:normal}.doc .d-grand em{color:var(--accent)}
.doc .d-couv .d-grand span{color:transparent;-webkit-text-stroke:1.3px #fff}
.doc .d-trait{display:block;width:140px;height:5px;margin:14px 0;background:linear-gradient(90deg,#ffd65a 0 33%,#f6f2e8 33% 66%,#8a8a92 66%)}
.doc .d-image svg,.doc .d-image img{display:block;width:100%;height:auto;max-height:420px;object-fit:cover;border-radius:18px}
.doc figure{margin:0}.doc figcaption{font-size:.8rem;color:#6b6b70;text-align:center;margin-top:4px}
.doc .d-couv,.doc .d-deux{display:grid;gap:22px;align-items:center;grid-template-columns:1fr}
@container (min-width:620px){.doc .d-couv{grid-template-columns:1.5fr 1fr}.doc .d-deux{grid-template-columns:1fr 1.15fr}.doc .d-colonnes{columns:2}}
.doc .d-couv .d-image svg,.doc .d-couv .d-image img{aspect-ratio:1;object-fit:cover}
.doc .d-marque{display:flex;align-items:center;gap:10px;margin-bottom:30px}.doc .d-marque img{width:46px;height:46px;background:#fff;border-radius:12px;padding:3px}
.doc .d-pastille{display:inline-block;border:1px solid #ffffff40;background:#ffffff14;border-radius:8px;padding:6px 16px;letter-spacing:.18em;text-transform:uppercase;font-size:.72rem}
.doc .d-pour{font-weight:800;margin-top:26px}.doc .d-contact{font-size:.85rem;color:#d4d4d8;text-align:right}
.doc .d-liste{list-style:none;padding:0;margin:0}.doc .d-liste li{display:flex;gap:14px;align-items:center;padding:11px 0;border-bottom:1px solid #ffffff22}
.doc .d-liste p,.doc .d-etapes p{margin:2px 0 0;font-size:.78rem;opacity:.82;line-height:1.45}
.doc .d-icone{flex:none;width:42px;height:42px;border-radius:10px;background:#ffd65a;color:#242426;display:grid;place-items:center}.doc .d-icone svg{width:22px;height:22px}
.doc .d-etapes,.doc .d-prix{display:grid;gap:10px;grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}
.doc .d-etapes>div{background:var(--carte);color:#fff;border-radius:14px;padding:14px}
.doc .d-etapes span{display:block;font-size:2.6rem;font-weight:200;line-height:1;color:#ffd65a}
.doc .d-chiffres{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;border:1px solid #ffffff55;background:#ffffff14;border-radius:18px;padding:18px 8px;text-align:center}
.doc .d-chiffres>div{padding:0 8px}.doc .d-chiffres>div+div{border-left:1px solid #ffffff33}
.doc .d-chiffres strong{display:block;font-size:clamp(1.05rem,3.4cqi,1.8rem);white-space:nowrap}.doc .d-chiffres small{display:block;font-size:.66rem;text-transform:uppercase;opacity:.75}
.doc .d-prix>div{border:1px solid #ffd65a;border-radius:10px;padding:12px;text-align:center}
.doc .d-prix b{display:block;font-size:.88rem;min-height:2.6em}.doc .d-prix span{display:block;border-top:1px solid #ffffff55;padding-top:8px;margin-top:8px;font-weight:800}
.doc .d-totaux{max-width:340px;margin:14px 0 0 auto}.doc .d-totaux>div{display:flex;justify-content:space-between;gap:20px;padding:3px 0}
.doc .d-total{font-weight:900;font-size:1.15rem;color:#ffd65a;border-top:1px solid #ffffff55}
.doc .d-colonnes{font-size:.8rem;column-gap:28px}.doc .d-colonnes h3,.doc .d-colonnes h4{font-size:.85rem;margin:.9em 0 .2em;break-after:avoid}
@media print{.doc section{break-inside:avoid;border-radius:0}}`;

// Copie signée : une page autonome, imprimable en PDF.
export function copieSignee(e) {
  const s = e.signature, k = e.korpo_signataire, c = e.caution_signature;
  const quand = (d) => new Date(d).toLocaleString('fr-CA', { timeZone: 'America/Toronto', dateStyle: 'long', timeStyle: 'short' });
  const bloc = (titre, lignes, image) => `<div class="s"><b>${echapper(titre)}</b>${lignes.map((l) => `<div>${echapper(l)}</div>`).join('')}${image ? `<img alt="Signature" src="${echapper(image)}">` : ''}</div>`;
  return `<!doctype html><html lang="fr"><meta charset="utf-8"><title>Entente signée - ${echapper(e.entreprise_nom)}</title>
<style>body{font:15px/1.6 system-ui,sans-serif;max-width:780px;margin:24px auto;padding:0 20px;color:#111}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}${STYLE_DOC}.s{border-top:1px solid #999;margin-top:22px;padding-top:10px;break-inside:avoid}.s img{display:block;max-width:320px;max-height:120px}small{color:#555;word-break:break-all}</style>
${e.documents.map(documentHtml).join('')}
${bloc('Pour Korpo Solutions inc.', [k.nom, `Envoyée et signée le ${quand(k.date)}`])}
${bloc('Pour le client', [s.identite.entreprise, `NEQ ${s.identite.neq} · RBQ ${s.identite.rbq || 'non fournie'}`, s.identite.adresse, `${s.identite.nom}, ${s.identite.titre}`, `Signée le ${quand(s.date)} · courriel vérifié : ${e.courriel}`], s.image)}
${c ? bloc('Caution personnelle', [c.nom, c.adresse, `Signée le ${quand(c.date)}`], c.image) : ''}
<p><small>Preuve : adresse IP ${echapper(s.ip)} · appareil ${echapper(s.agent)}<br>Empreinte SHA-256 : ${echapper(e.empreinte)}</small></p></html>`;
}
