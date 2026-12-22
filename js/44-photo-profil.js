// Photo du représentant sur l'accueil. Chacun gère la sienne : elle est enregistrée dans ses réglages
// personnels (korpo_store, propriétaire = son compte), réduite à une petite image carrée.
const PHOTO_KEY = 'korpo_profile_photo_v1';

function getProfilePhoto() {
  const p = lsGetJson(PHOTO_KEY, '{}').me;
  return typeof p === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(p) ? p : '';
}

function renderProfilePhoto() {
  const photo = getProfilePhoto();
  const initiales = (currentProfile?.nom || '').slice(0, 2).toUpperCase();
  for (const id of ['kx-photo-face', 'header-avatar']) {
    const el = document.getElementById(id);
    if (!el) continue;
    el.textContent = photo ? '' : initiales;
    el.style.setProperty('background-image', photo ? `url("${photo}")` : '', photo ? 'important' : '');
    el.style.backgroundSize = 'cover';
    el.style.backgroundPosition = 'center';
  }
  document.getElementById('kx-photo-remove')?.classList.toggle('hidden', !photo);
}

// Recadre au centre et réduit : quelques dizaines de Ko au lieu de plusieurs Mo
async function reducePhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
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

document.getElementById('kx-photo-input')?.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    lsSet(PHOTO_KEY, JSON.stringify({ me: await reducePhoto(file) }));
    renderProfilePhoto();
    toast('Photo enregistrée ✓');
  } catch (err) {
    toast('Image illisible. Essayez une photo JPG ou PNG.', 'error');
  }
});

document.getElementById('kx-photo-remove')?.addEventListener('click', () => {
  lsSet(PHOTO_KEY, '{}');
  renderProfilePhoto();
  toast('Photo retirée');
});
