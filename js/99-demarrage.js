    window.addEventListener('error', (ev) => {
      if (document.getElementById('screen-app')?.classList.contains('hidden') &&
          document.getElementById('screen-login')?.classList.contains('hidden')) {
        document.getElementById('screen-login')?.classList.remove('hidden');
      }
      console.error('Erreur application :', ev.error || ev.message);
    });

    initApp().catch((err) => {
      console.error('Erreur initApp :', err);
      showScreen('screen-login');
      const errBox = document.getElementById('login-error');
      if (errBox) {
        errBox.textContent = 'Erreur de démarrage : ' + (err?.message || err);
        errBox.classList.remove('hidden');
      }
    });
