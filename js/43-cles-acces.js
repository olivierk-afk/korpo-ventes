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

  // Le serveur ne dit pas quelle clé vient de quel appareil : on le note ici, par compte
  const MEMO = 'korpo_passkey_appareil';
  const memos = () => { try { return JSON.parse(localStorage.getItem(MEMO)) || {}; } catch (e) { return {}; } };
  const compte = async () => (await sb.auth.getSession()).data?.session?.user?.id;
  function noter(id, cle) {
    const tout = memos();
    if (cle === null) delete tout[id]; else tout[id] = cle;
    localStorage.setItem(MEMO, JSON.stringify(tout));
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
    const id = await compte(), cle = memos()[id];
    const active = cle !== undefined && data?.length > 0 && (!cle || data.some((c) => c.id === cle));
    if (cle !== undefined && !active) noter(id, null);
    // Sur un appareil déjà activé, « Désactiver » remplace « Activer »
    activer.classList.toggle('hidden', active);
    retirer.textContent = active ? 'Désactiver Face ID / empreinte' : 'Retirer Face ID de mes autres appareils';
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
        if (memos()[data.user.id] === undefined) noter(data.user.id, '');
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
      const { data, error } = await sb.auth.registerPasskey();
      if (error) throw error;
      noter(await compte(), data?.id || '');
      toast('Face ID / empreinte activé', 'success');
    } catch (e) {
      if (/credential_exists|already|previously_registered|InvalidStateError/i.test(`${e?.name} ${e?.code} ${e?.message}`)) {
        noter(await compte(), '');
        toast('Cet appareil est déjà activé');
      }
      else if (!annule(e)) toast('Activation impossible pour le moment', 'error');
    }
    preparerMenu();
  });

  // Désactive la clé de cet appareil ; si on ne sait pas laquelle c’est (ou appareil perdu), toutes
  $('btn-passkey-remove').addEventListener('click', async () => {
    $('user-menu-dropdown')?.classList.add('hidden');
    const id = await compte(), cle = memos()[id];
    const question = cle ? 'Désactiver Face ID / empreinte sur cet appareil ?' : 'Retirer la connexion par Face ID / empreinte sur tous vos appareils ?';
    if (!confirm(question)) return;
    const { data, error } = await sb.auth.passkey.list();
    let echec = !!error;
    for (const c of (data || []).filter((c) => !cle || c.id === cle)) {
      const res = await sb.auth.passkey.delete({ passkeyId: c.id });
      if (res.error) echec = true;
    }
    if (!echec) noter(id, null);
    toast(echec ? 'Retrait incomplet, réessayez' : 'Connexion biométrique désactivée', echec ? 'error' : 'success');
    preparerMenu();
  });

  const surveiller = (id, fn) => new MutationObserver(fn).observe($(id), { attributes: true, attributeFilter: ['class'] });
  surveiller('screen-login', preparerConnexion);
  surveiller('screen-app', preparerMenu);
  preparerConnexion();
  preparerMenu();
})();
