    // =========================================================================
    // TÉLÉPHONE ROUGE — APPEL DIRECTEUR URGENT POUR CLOSER UN DEAL
    // =========================================================================
    let redPhoneConfig = lsGetJson('korpo_red_phone_cfg_v1', '{"directorName":"Olivier (Directeur)","phone":""}');
    let selectedRedPhoneReason = 'Client prêt à closer maintenant';
    let seenRedPhoneCallIds = new Set(lsGetJson('korpo_seen_red_calls_v1', '[]'));
    let notifiedRedPhoneCallIds = new Set(lsGetJson('korpo_notified_red_calls_v1', '[]'));
    let activeIncomingRedCallId = null;

    function formatPhoneForDial(rawPhone) {
      const digits = String(rawPhone || '').replace(/[^\d+]/g, '');
      if (!digits) return '';
      if (digits.startsWith('+')) return digits;
      if (digits.length === 10) return `+1${digits}`;
      if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
      return digits;
    }

    function isRedPhoneWithinAllowedHours() {
      const now = new Date();
      const day = now.getDay(); // 0 = Dimanche, 6 = Samedi, 1..5 = Lundi..Vendredi
      const nowMins = now.getHours() * 60 + now.getMinutes();
      const isWeekend = (day === 0 || day === 6);
      const startMins = 8 * 60; // 08h00
      const endMins = isWeekend ? (12 * 60) : (18 * 60); // 12h00 fin de semaine, 18h00 semaine
      return nowMins >= startMins && nowMins <= endMins;
    }

    function formatRedPhoneScheduleLabel() {
      return 'Lun–Ven 8h à 18h • Sam–Dim 8h à 12h';
    }

    function syncRedPhoneUI() {
      const isRep = currentProfile && currentProfile.role !== 'admin';
      const isOpenNow = isRedPhoneWithinAllowedHours();
      const hdrBtn = document.getElementById('btn-header-red-phone');
      if (hdrBtn) {
        hdrBtn.classList.toggle('hidden', !isRep);
        hdrBtn.classList.toggle('opacity-55', isRep && !isOpenNow);
        hdrBtn.title = isOpenNow
          ? 'Téléphone Rouge — Appel Directeur'
          : `Téléphone Rouge (Fermé — ${formatRedPhoneScheduleLabel()})`;
      }
      const nameIn = document.getElementById('red-phone-director-name');
      const phoneIn = document.getElementById('red-phone-director-number');
      if (nameIn && document.activeElement !== nameIn) nameIn.value = redPhoneConfig.directorName || 'Olivier (Directeur)';
      if (phoneIn && document.activeElement !== phoneIn) phoneIn.value = redPhoneConfig.phone || '';

      const previewEl = document.getElementById('red-phone-number-preview');
      if (previewEl) {
        previewEl.textContent = redPhoneConfig.phone
          ? `${redPhoneConfig.directorName || 'Directeur'} • ${redPhoneConfig.phone}`
          : 'Numéro non encore configuré par le directeur';
      }
      const hoursEl = document.getElementById('red-phone-hours-preview');
      if (hoursEl) {
        hoursEl.textContent = formatRedPhoneScheduleLabel();
      }
      const closedNotice = document.getElementById('red-phone-closed-notice');
      const callBtn = document.getElementById('btn-trigger-red-phone-now');
      if (closedNotice) closedNotice.classList.toggle('hidden', isOpenNow);
      if (callBtn) {
        callBtn.disabled = !isOpenNow;
        callBtn.classList.toggle('opacity-45', !isOpenNow);
        callBtn.classList.toggle('cursor-not-allowed', !isOpenNow);
        callBtn.classList.toggle('cursor-pointer', isOpenNow);
      }
    }

    window.selectRedPhoneReason = (btnEl, reasonText) => {
      selectedRedPhoneReason = reasonText;
      document.querySelectorAll('.red-reason-chip').forEach(b => {
        b.className = 'red-reason-chip px-3 py-1.5 text-xs font-bold rounded-xl bg-slate-100 text-slate-700 hover:bg-rose-50 border border-slate-200 transition cursor-pointer';
      });
      if (btnEl) {
        btnEl.className = 'red-reason-chip px-3 py-1.5 text-xs font-bold rounded-xl bg-rose-600 text-white border border-rose-600 transition cursor-pointer';
      }
    };

    let _redPhoneCountdownTimer = null;
    let _redPhonePendingDialNumber = '';

    function clearRedPhoneCountdown() {
      if (_redPhoneCountdownTimer) {
        clearInterval(_redPhoneCountdownTimer);
        _redPhoneCountdownTimer = null;
      }
      _redPhonePendingDialNumber = '';
    }

    window.dialRedPhoneNowImmediately = () => {
      const targetNum = _redPhonePendingDialNumber || formatPhoneForDial(redPhoneConfig.phone);
      clearRedPhoneCountdown();
      document.getElementById('red-phone-rep-modal')?.classList.add('hidden');
      if (targetNum) {
        window.location.href = `tel:${targetNum}`;
      }
    };

    window.openRedPhoneRepModal = () => {
      clearRedPhoneCountdown();
      syncRedPhoneUI();
      const noteEl = document.getElementById('red-phone-custom-note');
      if (noteEl) noteEl.value = '';
      document.getElementById('red-phone-step-compose')?.classList.remove('hidden');
      document.getElementById('red-phone-step-countdown')?.classList.add('hidden');
      document.getElementById('red-phone-rep-modal')?.classList.remove('hidden');
    };

    window.closeRedPhoneRepModal = () => {
      clearRedPhoneCountdown();
      document.getElementById('red-phone-rep-modal')?.classList.add('hidden');
    };

    function playRedPhoneRingtone() {
      try {
        const ctx = sharedAudioCtx || new (window.AudioContext || window.webkitAudioContext)();
        if (ctx.state === 'suspended') ctx.resume();
        const pattern = [0, 0.16, 0.32, 0.65, 0.81, 0.97];
        pattern.forEach((offset, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          const startAt = ctx.currentTime + offset;
          osc.frequency.setValueAtTime(idx % 2 === 0 ? 987.77 : 1318.51, startAt);
          gain.gain.setValueAtTime(0.22, startAt);
          gain.gain.exponentialRampToValueAtTime(0.001, startAt + 0.14);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(startAt);
          osc.stop(startAt + 0.14);
        });
      } catch (e) {}
    }

    window.triggerRedPhoneDirectorCall = async () => {
      if (!currentProfile) return;
      if (!isRedPhoneWithinAllowedHours()) {
        syncRedPhoneUI();
        return toast(`⏰ Le Téléphone Rouge est disponible uniquement selon l'horaire : ${formatRedPhoneScheduleLabel()}.`, 'error');
      }
      const dialNumber = formatPhoneForDial(redPhoneConfig.phone);
      if (!dialNumber) {
        return toast('Le numéro du directeur n’est pas encore configuré. Demandez-lui de l’ajouter dans Entreprises & Équipe.', 'error');
      }

      const customNote = document.getElementById('red-phone-custom-note')?.value.trim() || '';
      const reason = customNote || selectedRedPhoneReason || 'Besoin d’aide pour closer un deal';
      const callId = `redcall_${Date.now()}_${currentProfile.id}`;
      const nowIso = new Date().toISOString();

      const payloadObj = {
        id: callId,
        at: nowIso,
        repId: String(currentProfile.id),
        repNom: currentProfile.nom,
        reason,
        status: 'ringing'
      };

      // Basculer immédiatement vers l'écran de décompte de 15 secondes
      clearRedPhoneCountdown();
      _redPhonePendingDialNumber = dialNumber;
      let secondsLeft = 15;
      const timerEl = document.getElementById('red-phone-countdown-timer');
      const barEl = document.getElementById('red-phone-countdown-bar');
      if (timerEl) timerEl.textContent = `${secondsLeft} s`;
      if (barEl) barEl.style.width = '100%';
      document.getElementById('red-phone-step-compose')?.classList.add('hidden');
      document.getElementById('red-phone-step-countdown')?.classList.remove('hidden');

      _redPhoneCountdownTimer = setInterval(() => {
        secondsLeft -= 1;
        if (timerEl) timerEl.textContent = `${Math.max(0, secondsLeft)} s`;
        if (barEl) barEl.style.width = `${Math.max(0, Math.round((secondsLeft / 15) * 100))}%`;
        if (secondsLeft <= 0) {
          dialRedPhoneNowImmediately();
        }
      }, 1000);

      // 1) Enregistrer l'alerte urgente en temps réel dans Supabase (semaine_index = -15) dès 0s
      if (sb) {
        try {
          await safeUpsertKpiHebdoRow({
            mois_commission: callId,
            semaine_index: -15,
            representant_nom: JSON.stringify(payloadObj),
            booke: 0,
            rdv_realise: 0,
            updated_at: nowIso
          });
        } catch (e) {}

        // 2) Déclencher immédiatement la notification Push serveur vers le téléphone du directeur
        try {
          const adminNames = (state.representants || [])
            .filter(r => r.role === 'admin' && r.nom)
            .map(r => r.nom);
          if (!adminNames.includes('Olivier')) adminNames.push('Olivier');
          await sb.functions.invoke('send-mention-push', {
            body: {
              msgId: callId,
              authorId: String(currentProfile.id),
              authorName: currentProfile.nom,
              text: `${currentProfile.nom} t'appelle dans 15s pour un deal (${reason}) !`,
              mentionedNames: adminNames,
              customTitle: `☎️ TÉLÉPHONE ROUGE — ${currentProfile.nom}`,
              eventType: 'red_phone'
            }
          });
        } catch (ePush) {}
      }
    };

    window.acknowledgeIncomingRedPhone = () => {
      if (activeIncomingRedCallId) {
        seenRedPhoneCallIds.add(String(activeIncomingRedCallId));
        lsSet('korpo_seen_red_calls_v1', JSON.stringify(Array.from(seenRedPhoneCallIds).slice(-60)));
        activeIncomingRedCallId = null;
      }
      document.getElementById('red-phone-incoming-modal')?.classList.add('hidden');
      renderUnifiedBellNotifications();
    };

    function getRecentRedPhoneCallsForAdmin() {
      if (!currentProfile || currentProfile.role !== 'admin') return [];
      const cutoffMs = Date.now() - 24 * 3600 * 1000;
      const calls = [];
      (kpiHebdoRows || []).forEach(r => {
        if (Number(r.semaine_index) !== -15 || !r.representant_nom) return;
        try {
          const c = JSON.parse(r.representant_nom);
          if (c && c.id && c.at && new Date(c.at).getTime() >= cutoffMs) {
            calls.push(c);
          }
        } catch (e) {}
      });
      return calls.sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
    }

    function checkIncomingRedPhoneAlerts() {
      if (!currentProfile || currentProfile.role !== 'admin') return;
      const calls = getRecentRedPhoneCallsForAdmin();
      const freshCutoff = Date.now() - 4 * 60 * 1000; // Alerte modale active pour les appels des 4 dernières minutes
      const unacknowledged = calls.find(c => !seenRedPhoneCallIds.has(String(c.id)) && new Date(c.at).getTime() >= freshCutoff);
      if (!unacknowledged) return;

      const callIdStr = String(unacknowledged.id);
      activeIncomingRedCallId = callIdStr;
      document.getElementById('red-phone-incoming-title').textContent = `☎️ ${unacknowledged.repNom} vous appelle !`;
      document.getElementById('red-phone-incoming-subtitle').textContent = `${unacknowledged.repNom} a besoin de vous MAINTENANT pour closer un deal`;
      document.getElementById('red-phone-incoming-meta').innerHTML = `
        <div><strong>Motif :</strong> ${esc(unacknowledged.reason || 'Aide closing deal')}</div>
        <div class="text-[11px] opacity-80">Déclenché à ${esc(formatChatHourOnly(unacknowledged.at))}</div>
      `;
      document.getElementById('red-phone-incoming-modal')?.classList.remove('hidden');

      // Ne jouer la sonnerie qu'UNE SEULE fois par appel (la notification Push serveur avec la raison est déjà envoyée par Supabase)
      if (!notifiedRedPhoneCallIds.has(callIdStr)) {
        notifiedRedPhoneCallIds.add(callIdStr);
        lsSet('korpo_notified_red_calls_v1', JSON.stringify(Array.from(notifiedRedPhoneCallIds).slice(-60)));
        playRedPhoneRingtone();
      }
    }

    document.getElementById('form-red-phone-config')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (currentProfile?.role !== 'admin') return;
      const directorName = document.getElementById('red-phone-director-name')?.value.trim() || 'Olivier (Directeur)';
      const phone = document.getElementById('red-phone-director-number')?.value.trim() || '';
      if (!formatPhoneForDial(phone)) {
        return toast('Veuillez saisir un numéro de téléphone valide.', 'error');
      }
      redPhoneConfig = { directorName, phone, updatedAt: new Date().toISOString() };
      lsSet('korpo_red_phone_cfg_v1', JSON.stringify(redPhoneConfig));
      syncRedPhoneUI();

      if (sb) {
        const res = await safeUpsertKpiHebdoRow({
          mois_commission: 'red_phone_cfg',
          semaine_index: -14,
          representant_nom: JSON.stringify(redPhoneConfig),
          booke: 0,
          rdv_realise: 0,
          updated_at: new Date().toISOString()
        });
        if (res && res.error) {
          return toast('Erreur sauvegarde réseau : ' + res.error.message, 'error');
        }
      }
      toast(`Numéro Téléphone Rouge enregistré (${phone}) ✓`);
    });

