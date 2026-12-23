// Photo du représentant sur l'accueil. Chacun gère la sienne : elle est enregistrée dans ses réglages
// personnels (korpo_store, propriétaire = son compte), réduite à une petite image carrée.
const PHOTO_KEY = 'korpo_profile_photo_v1';

const PHOTO_ADMIN_KEY = 'korpo_admin_photos_v1'; // logos et photos ajoutés par l'administrateur
let teamPhotos = null;                           // photos choisies par les représentants
let teamAjouts = {};                             // images ajoutées par l'administrateur, vues par l'équipe
let teamPhotosPour = '';                         // compte pour lequel elles ont été lues

function validPhoto(p) {
  return typeof p === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(p) ? p : '';
}

// La photo est rangée sous l'identifiant du représentant, pour que l'administrateur la retrouve
function getProfilePhoto() {
  const store = lsGetJson(PHOTO_KEY, '{}');
  const id = String(currentProfile?.id || '');
  if (id && store.me && !store[id]) lsSet(PHOTO_KEY, JSON.stringify({ [id]: store.me }));
  return validPhoto(store[id] || store.me);
}

function renderProfilePhoto() {
  // La photo mise sur sa propre fiche (Admin → Équipe) compte aussi
  const photo = getEntityPhoto('rep', currentProfile?.id);
  const initiales = (currentProfile?.nom || '').slice(0, 2).toUpperCase();
  for (const id of ['kx-photo-face', 'st-photo-face', 'header-avatar']) {
    const el = document.getElementById(id);
    if (!el) continue;
    el.textContent = photo ? '' : initiales;
    el.style.setProperty('background-image', photo ? `url("${photo}")` : '', photo ? 'important' : '');
    // « important » : le thème impose un fond qui, sinon, n'affiche qu'un coin agrandi de la photo
    el.style.setProperty('background-size', 'cover', 'important');
    el.style.setProperty('background-position', 'center', 'important');
  }
  document.getElementById('kx-photo-remove')?.classList.toggle('hidden', !photo);
}

// Recadre au centre et réduit : quelques dizaines de Ko au lieu de plusieurs Mo
async function reducePhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    // onload plutôt que decode(), qui peut ne jamais répondre sur certains navigateurs
    await new Promise((ok, echec) => { img.onload = ok; img.onerror = echec; img.src = url; });
    const cote = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 256, 256);
    ctx.drawImage(img, (img.naturalWidth - cote) / 2, (img.naturalHeight - cote) / 2, cote, cote, 0, 0, 256, 256);
    return canvas.toDataURL('image/jpeg', 0.82);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function choisirMaPhoto(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    if (currentProfile?.role === 'setter') return await enregistrerPhotoSetter(await reducePhoto(file));
    lsSet(PHOTO_KEY, JSON.stringify({ [String(currentProfile.id)]: await reducePhoto(file) }));
    oublierPhotoDeFiche();
    renderProfilePhoto();
    // « Enregistrée » seulement une fois reçue par la base : sinon la personne le sait et recommence
    await kvFlush();
    if (!kvState.ready || kvState.dirty.has(PHOTO_KEY)) toast('Photo gardée sur cet appareil, mais pas encore envoyée. Vérifiez la connexion et recommencez.', 'error');
    else toast('Photo enregistrée ✓');
  } catch (err) {
    toast('Image illisible. Essayez une photo JPG ou PNG.', 'error');
  }
}
for (const id of ['kx-photo-input', 'st-photo-input']) document.getElementById(id)?.addEventListener('change', choisirMaPhoto);

// Un setter n'a pas la synchronisation de l'équipe : sa photo se lit et s'écrit directement.
// La base ne lui ouvre que la sienne et celle que l'administrateur a mise sur sa fiche.
async function chargerPhotoSetter() {
  const moi = String(currentProfile?.id || '');
  teamPhotos = {}; teamAjouts = {}; teamPhotosPour = '';
  renderProfilePhoto();
  const { data, error } = await sb.from('korpo_store').select('store,item_key,value').in('store', ['profile_photo', 'admin_photos']);
  if (error || String(currentProfile?.id || '') !== moi) return;
  for (const r of data || []) {
    if (!validPhoto(r.value)) continue;
    if (r.store === 'admin_photos' && r.item_key === `rep:${moi}`) teamAjouts[r.item_key] = r.value;
    else if (r.store === 'profile_photo' && r.item_key === moi) lsSet(PHOTO_KEY, JSON.stringify({ [moi]: r.value }));
  }
  renderProfilePhoto();
}

async function enregistrerPhotoSetter(photo) {
  const moi = String(currentProfile.id);
  const { error } = await sb.from('korpo_store').upsert({ store: 'profile_photo', item_key: moi, owner: currentUser.id, value: photo, updated_at: new Date().toISOString() }, { onConflict: 'store,item_key,owner' });
  if (error) return toast('La photo n’a pas été enregistrée : ' + error.message, 'error');
  lsSet(PHOTO_KEY, JSON.stringify({ [moi]: photo }));
  renderProfilePhoto();
  toast('Photo enregistrée ✓');
}

document.getElementById('kx-photo-remove')?.addEventListener('click', () => {
  lsSet(PHOTO_KEY, '{}');
  oublierPhotoDeFiche();
  renderProfilePhoto();
  toast('Photo retirée');
});

// Choisir ou retirer sa photo sur l'accueil remplace aussi celle mise sur sa propre fiche
function oublierPhotoDeFiche() {
  const store = lsGetJson(PHOTO_ADMIN_KEY, '{}'), cle = `rep:${currentProfile?.id}`;
  if (store[cle]) { delete store[cle]; lsSet(PHOTO_ADMIN_KEY, JSON.stringify(store)); }
}

// ---------- Fiches représentant et compagnie (administrateur) ----------
function getEntityPhoto(type, id) {
  // Pour soi-même, la photo qu'on a choisie passe avant celle mise par l'administrateur
  if (type === 'rep' && currentProfile?.role !== 'admin' && String(id) === String(currentProfile?.id) && getProfilePhoto()) return getProfilePhoto();
  const ajoutee = validPhoto(lsGetJson(PHOTO_ADMIN_KEY, '{}')[`${type}:${id}`])
    || (currentProfile?.role !== 'admin' ? validPhoto(teamAjouts[`${type}:${id}`]) : '');
  if (ajoutee) return ajoutee;
  if (type !== 'rep') return '';
  return String(id) === String(currentProfile?.id) ? getProfilePhoto() : validPhoto(teamPhotos?.[String(id)]);
}

function entityPhotoHtml(type, id, nom) {
  const photo = getEntityPhoto(type, id);
  const retirable = Boolean(validPhoto(lsGetJson(PHOTO_ADMIN_KEY, '{}')[`${type}:${id}`]));
  const quoi = type === 'rep' ? 'la photo' : 'le logo';
  const initiales = String(nom || '').trim().slice(0, 2).toUpperCase();
  return `<span class="kx-ent-photo ${type === 'rep' ? 'rond' : ''}">
    <label title="Ajouter ou changer ${quoi} de ${esc(nom)}">
      <span class="face" ${photo ? `style="background-image:url('${photo}')"` : ''}>${photo ? '' : esc(initiales)}</span>
      <input type="file" accept="image/*" class="sr-only" data-photo-type="${type}" data-photo-id="${esc(id)}" aria-label="Ajouter ou changer ${quoi} de ${esc(nom)}">
    </label>
    ${retirable ? `<button type="button" data-photo-remove="${type}:${esc(id)}" aria-label="Retirer ${quoi}">×</button>` : ''}
  </span>`;
}

// Style d'une bulle à initiales : la photo du représentant recouvre les lettres, sinon rien ne change
function photoRepCss(nomOuId) {
  const cle = String(nomOuId || '');
  if (!cle) return '';
  const reps = state.representants || [];
  const rep = reps.find(r => String(r.id) === cle) || reps.find(r => resolveKpiRepName(r.nom) === resolveKpiRepName(cle));
  const id = rep?.id ?? (resolveKpiRepName(currentProfile?.nom || '') === resolveKpiRepName(cle) ? currentProfile?.id : null);
  const photo = id == null ? '' : getEntityPhoto('rep', id);
  return photo ? `background:url('${photo}') center/cover !important;color:transparent !important;` : '';
}

// Bulle d'un message du chat : la photo de l'auteur, retrouvée par son identifiant puis par son nom
function photoAuteurCss(m) {
  const photo = m?.authorId ? getEntityPhoto('rep', m.authorId) : '';
  return photo ? `background:url('${photo}') center/cover !important;color:transparent !important;` : photoRepCss(m?.authorName);
}

// Photos de l'équipe. La base décide de ce que chaque compte peut lire.
let teamPhotosLuesLe = 0;
async function loadTeamPhotos(relire) {
  const moi = String(currentProfile?.id || '');
  // « relire » : une photo ajoutée entre-temps apparaît, sans relire plus d'une fois par minute
  if (!moi || (teamPhotosPour === moi && !(relire && Date.now() - teamPhotosLuesLe > 60000))) return;
  if (teamPhotosPour !== moi) { teamPhotos = {}; teamAjouts = {}; }
  teamPhotosPour = moi;
  teamPhotosLuesLe = Date.now();
  const { data, error } = await sb.from('korpo_store').select('store,item_key,value').in('store', ['profile_photo', 'admin_photos']);
  if (error) { teamPhotosPour = ''; return; }
  (data || []).forEach(r => {
    if (!validPhoto(r.value)) return;
    if (r.store === 'admin_photos') teamAjouts[String(r.item_key)] = r.value;
    else if (r.store === 'profile_photo') teamPhotos[String(r.item_key)] = r.value;
  });
  if (!Object.keys(teamPhotos).length && !Object.keys(teamAjouts).length) return;
  redessinerBulles();
}

// Les pages déjà dessinées reprennent les photos
function redessinerBulles() {
  refreshEntityPhotos();
  korpoSafe('renderClassement', () => renderClassement());
  korpoSafe('renderKpiDashboard', () => renderKpiDashboard());
  korpoSafe('renderAdminDashboard', () => { if (currentProfile?.role === 'admin') renderAdminDashboard(); });
  korpoSafe('renderTeamChatFeed', () => renderTeamChatFeed());
}

function refreshEntityPhotos() {
  korpoSafe('renderAdminEquipe', () => renderAdminEquipe());
  korpoSafe('renderAdminEntreprises', () => renderAdminEntreprises());
  renderProfilePhoto();
}

function setEntityPhoto(cle, data) {
  const store = lsGetJson(PHOTO_ADMIN_KEY, '{}');
  if (data) store[cle] = data; else delete store[cle];
  lsSet(PHOTO_ADMIN_KEY, JSON.stringify(store));
  redessinerBulles();
}

document.addEventListener('change', async (e) => {
  const input = e.target.closest?.('input[data-photo-type]');
  const file = input?.files?.[0];
  if (!file) return;
  try {
    setEntityPhoto(`${input.dataset.photoType}:${input.dataset.photoId}`, await reducePhoto(file));
    toast('Image enregistrée ✓');
  } catch (err) {
    toast('Image illisible. Essayez une photo JPG ou PNG.', 'error');
  }
});

document.addEventListener('click', (e) => {
  const btn = e.target.closest?.('[data-photo-remove]');
  if (!btn) return;
  setEntityPhoto(btn.dataset.photoRemove, '');
  toast('Image retirée');
});
