    // =========================================================================
    // MOT DE PASSE OUBLIÉ + GLOSSAIRE
    // =========================================================================
    document.getElementById('btn-forgot-pwd')?.addEventListener('click', async () => {
      const info = document.getElementById('login-info');
      const err = document.getElementById('login-error');
      info?.classList.add('hidden'); err?.classList.add('hidden');
      const email = (document.getElementById('login-email')?.value || '').trim();
      if (!email) { if (err) { err.textContent = 'Entrez d\'abord votre courriel ci-dessus, puis cliquez sur « Mot de passe oublié ».'; err.classList.remove('hidden'); } return; }
      try {
        const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + window.location.pathname });
        if (error) throw error;
        if (info) { info.textContent = 'Si ce courriel est enregistré, un lien de réinitialisation vient d\'être envoyé. Vérifiez aussi vos courriels indésirables.'; info.classList.remove('hidden'); }
      } catch (e) {
        if (err) { err.textContent = 'Envoi impossible : ' + (e?.message || e); err.classList.remove('hidden'); }
      }
    });

    const GLOSSARY_ITEMS = [
      ['OTS', 'Vente signée dès le 1er rendez-vous avec le client.'],
      ['Suivi', 'Vente signée après une relance (un 2e contact ou plus).'],
      ['Date réelle de la vente', 'Le jour où le contrat a été signé.'],
      ['Mois de commission', 'Le mois où la commission est comptée et payée (souvent le mois d\'installation).'],
      ['Dépôt client', '« À confirmer » : l\'acompte n\'est pas encore validé. « Dépôt reçu » : confirmé par l\'administration. Joindre la photo du dépôt Interac accélère la confirmation.'],
      ['Statut du paiement', 'Indique si votre commission vous a été versée. Géré par l\'administration.'],
      ['Total vendu / Total confirmé', 'Vendu = tous vos contrats signés. Confirmé = seulement ceux dont le dépôt est reçu.'],
      ['HIT', 'Remboursement ou reprise de commission (par exemple si un contrat est annulé).'],
      ['Bonus Target', 'Pourcentage ajouté au taux de base de la grille de commissions.'],
      ['KPI', 'Indicateurs de performance : vos ventes OTS / Suivi et la progression vers vos objectifs.'],
      ['Korpo Top Earner 🏆', 'Le canal de discussion de l\'équipe. Écrivez @ suivi d\'un nom pour mentionner quelqu\'un : il sera notifié.']
    ];
    window.openGlossaryModal = () => {
      let m = document.getElementById('glossary-modal');
      if (!m) {
        m = document.createElement('div'); m.id = 'glossary-modal';
        m.className = 'fixed inset-0 z-[60] bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4 no-print';
        m.addEventListener('click', (e) => { if (e.target === m) m.classList.add('hidden'); });
        document.body.appendChild(m);
      }
      m.classList.remove('hidden');
      m.innerHTML = `
        <div class="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-md max-h-[85vh] flex flex-col text-slate-900">
          <div class="flex items-center justify-between px-5 pt-5 pb-3"><h3 class="text-base font-extrabold">📖 Glossaire</h3>
            <button type="button" id="glossary-close" class="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600">✕</button></div>
          <div class="px-5 pb-5 overflow-y-auto space-y-3">
            ${GLOSSARY_ITEMS.map(([t, d]) => `<div><div class="text-xs font-extrabold text-indigo-700">${esc(t)}</div><div class="text-xs text-slate-600 leading-relaxed">${esc(d)}</div></div>`).join('')}
          </div>
        </div>`;
      m.querySelector('#glossary-close').onclick = () => m.classList.add('hidden');
    };



