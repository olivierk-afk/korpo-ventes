// Connexion par Face ID / empreinte (« clés d’accès » Supabase, encore expérimentales).
// Le mot de passe reste toujours disponible. Rien ne s’affiche si l’appareil ne le permet pas
// ou si l’option n’est pas activée dans Supabase (Authentication → Passkeys).
(function () {
  const $ = (id) => document.getElementById(id);
  const annule = (e) => /NotAllowed|AbortError|ABORTED|cancel|timed out/i.test(`${e?.name} ${e?.code} ${e?.message}`);

  async function appareilCompatible() {
    if (!window.PublicKeyCredential || !sb?.auth?.passkey) return false;
    try { return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch (e) { return false; }
  }

  // Écran de connexion : le bouton n’apparaît que si le serveur accepte les clés d’accès
  let serveurPret = null;
  async function preparerConnexion() {
    if ($('screen-login').classList.contains('hidden') || !(await appareilCompatible())) return;
    if (serveurPret === null) {
      const { error } = await sb.auth.passkey.startAuthentication().catch((e) => ({ error: e }));
      serveurPret = !error;
    }
    $('lg-passkey').classList.toggle('hidden', !serveurPret);
  }

  // Menu du compte : activer ou retirer
  async function preparerMenu() {
    const activer = $('btn-passkey-add'), retirer = $('btn-passkey-remove');
    activer.classList.add('hidden');
    retirer.classList.add('hidden');
    if ($('screen-app').classList.contains('hidden') || !(await appareilCompatible())) return;
    const { data, error } = await sb.auth.passkey.list().catch((e) => ({ error: e }));
    if (error) return;
    activer.classList.remove('hidden');
    retirer.classList.toggle('hidden', !data?.length);
    if (!data?.length && !localStorage.getItem('korpo_passkey_astuce')) {
      localStorage.setItem('korpo_passkey_astuce', '1');
      toast('Astuce : activez Face ID ou l’empreinte dans le menu de votre compte');
    }
  }

  $('lg-passkey').addEventListener('click', async () => {
    const bouton = $('lg-passkey'), erreur = $('login-error');
    erreur.classList.add('hidden');
    bouton.disabled = true;
    try {
      const { data, error } = await sb.auth.signInWithPasskey();
      if (error) throw error;
      if (data?.user) {
        showStartupSplash('Connexion réussie', 'Préparation de votre espace Korpo...');
        await handleAuthenticatedUser(data.user);
      }
    } catch (e) {
      if (!annule(e)) {
        erreur.textContent = 'Connexion biométrique impossible. Utilisez votre mot de passe.';
        erreur.classList.remove('hidden');
      }
    } finally {
      bouton.disabled = false;
    }
  });

  $('btn-passkey-add').addEventListener('click', async () => {
    $('user-menu-dropdown')?.classList.add('hidden');
    try {
      const { error } = await sb.auth.registerPasskey();
      if (error) throw error;
      toast('Face ID / empreinte activé', 'success');
    } catch (e) {
      if (/credential_exists|already/i.test(`${e?.code} ${e?.message}`)) toast('Cet appareil est déjà activé');
      else if (!annule(e)) toast('Activation impossible pour le moment', 'error');
    }
    preparerMenu();
  });

  // Retire toutes les clés du compte (utile si un appareil est perdu)
  $('btn-passkey-remove').addEventListener('click', async () => {
    $('user-menu-dropdown')?.classList.add('hidden');
    if (!confirm('Retirer la connexion par Face ID / empreinte sur tous vos appareils ?')) return;
    const { data, error } = await sb.auth.passkey.list();
    let echec = !!error;
    for (const cle of data || []) {
      const res = await sb.auth.passkey.delete({ passkeyId: cle.id });
      if (res.error) echec = true;
    }
    toast(echec ? 'Retrait incomplet, réessayez' : 'Connexion biométrique retirée', echec ? 'error' : 'success');
    preparerMenu();
  });

  const surveiller = (id, fn) => new MutationObserver(fn).observe($(id), { attributes: true, attributeFilter: ['class'] });
  surveiller('screen-login', preparerConnexion);
  surveiller('screen-app', preparerMenu);
  preparerConnexion();
  preparerMenu();
})();
