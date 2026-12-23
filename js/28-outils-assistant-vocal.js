    // =========================================================================
    // ASSISTANT VOCAL INTELLIGENT (1 PHRASE COMPLÈTE OU ÉTAPE PAR ÉTAPE + CLAVIER SIRI/GOOGLE)
    // =========================================================================
    let activeVoiceRecognition = null;
    let isVoiceListening = false;
    let isVoiceSpeaking = false;
    let voiceMuted = false;
    let currentVoiceStepIdx = 0;
    let voiceStepAdvanceTimer = null;
    let voiceInterimIdleTimer = null;
    let voiceLastHeardText = '';
    let voicePreferredLang = 'fr-CA';

    const VOICE_SALE_STEPS = [
      {
        key: 'entreprise',
        prompt: '1. Dites la vente, ou seulement l’entreprise',
        spokenPrompt: 'Je vous écoute.',
        hint: 'Toitex, MaClim, MonSpray, VerreVDM ou Diamant Pro'
      },
      {
        key: 'client',
        prompt: '2. Nom du client',
        spokenPrompt: 'Nom du client ?',
        hint: 'Prénom et nom du client'
      },
      {
        key: 'montant',
        prompt: '3. Montant avant taxes ($)',
        spokenPrompt: 'Quel montant ?',
        hint: 'Ex. 14 500 dollars'
      },
      {
        key: 'type_kpi',
        prompt: '4. Type : OTS ou Suivi',
        spokenPrompt: 'O T S ou suivi ?',
        hint: 'Dites « OTS » ou « Suivi »'
      },
      {
        key: 'depot',
        get prompt() { return companyNoDeposit() ? '5. Dépôt : aucun requis pour cette entreprise' : depotParDirection() ? '5. Dépôt : confirmé par la direction' : '5. Dépôt : Reçu ou À confirmer'; },
        get spokenPrompt() { return companyNoDeposit() ? 'Cette entreprise ne demande aucun dépôt. Dites suivant pour continuer.' : depotParDirection() ? 'La direction confirmera le dépôt. Dites suivant pour continuer.' : 'Dépôt reçu ou à confirmer ?'; },
        get hint() { return companyNoDeposit() || depotParDirection() ? 'Dites « Suivant »' : 'Dites « Reçu » ou « À confirmer »'; }
      },
      {
        key: 'mois_comm',
        prompt: '6. Mois de paiement de la commission',
        spokenPrompt: 'Dans quel mois la commission doit-elle être payée ?',
        hint: 'Ex. « Ce mois-ci », « Décembre », « Janvier »...'
      },
      {
        key: 'note',
        prompt: '7. Contrat ou note (ou « Aucun »)',
        spokenPrompt: 'Numéro de contrat ? Sinon dites aucun.',
        hint: 'Ex. Est 3505 ou « Aucun »'
      }
    ];

    function playSoftVoiceBeep(freq = 660) {
      try {
        const ctx = sharedAudioCtx || new (window.AudioContext || window.webkitAudioContext)();
        if (ctx.state === 'suspended') ctx.resume();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, ctx.currentTime);
        gain.gain.setValueAtTime(0.08, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.16);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.16);
      } catch (e) {}
    }

    function getBestFrenchTtsVoice() {
      if (!('speechSynthesis' in window)) return null;
      const voices = window.speechSynthesis.getVoices() || [];
      return voices.find(v => /^fr[-_]CA/i.test(v.lang))
        || voices.find(v => /^fr/i.test(v.lang) && /natural|google|amelie|amélie|thomas|siri|microsoft/i.test(v.name))
        || voices.find(v => /^fr/i.test(v.lang))
        || null;
    }

    if ('speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
      window.speechSynthesis.onvoiceschanged = () => { window.speechSynthesis.getVoices(); };
    }

    function cancelVoiceAssistantSpeech() {
      isVoiceSpeaking = false;
      if ('speechSynthesis' in window) {
        try { window.speechSynthesis.cancel(); } catch (e) {}
      }
    }

    function speakVoiceAssistantPrompt(textToSpeak, onFinishedCallback = null) {
      const cleanSpeech = String(textToSpeak || '').trim();
      if (!cleanSpeech || voiceMuted || !('speechSynthesis' in window)) {
        isVoiceSpeaking = false;
        playSoftVoiceBeep(740);
        if (typeof onFinishedCallback === 'function') setTimeout(onFinishedCallback, 120);
        return;
      }

      cancelVoiceAssistantSpeech();
      isVoiceSpeaking = true;

      const statusEl = document.getElementById('voice-sale-status');
      if (statusEl) statusEl.textContent = '🔊 L’assistant parle...';

      let callbackCalled = false;
      const done = () => {
        if (callbackCalled) return;
        callbackCalled = true;
        isVoiceSpeaking = false;
        if (typeof onFinishedCallback === 'function') onFinishedCallback();
      };

      try {
        const utter = new SpeechSynthesisUtterance(cleanSpeech);
        utter.lang = 'fr-CA';
        const chosenVoice = getBestFrenchTtsVoice();
        if (chosenVoice) utter.voice = chosenVoice;
        utter.rate = 1.08;
        utter.pitch = 1.0;

        const maxWaitMs = Math.min(3500, Math.max(1000, cleanSpeech.length * 65));
        const fallbackTimer = setTimeout(done, maxWaitMs);

        utter.onend = () => {
          clearTimeout(fallbackTimer);
          // Délai de garde 380ms pour éviter que le micro capte l'écho du haut-parleur
          setTimeout(done, 380);
        };
        utter.onerror = () => {
          clearTimeout(fallbackTimer);
          done();
        };

        window.speechSynthesis.speak(utter);
      } catch (e) {
        done();
      }
    }

    window.toggleVoiceMute = () => {
      voiceMuted = !voiceMuted;
      if (voiceMuted) cancelVoiceAssistantSpeech();
      const btn = document.getElementById('btn-voice-mute-toggle');
      if (btn) {
        btn.textContent = voiceMuted ? '🔇 Bip seul' : '🔊 Voix';
        btn.className = voiceMuted
          ? 'px-2 py-0.5 text-[10px] font-extrabold rounded-lg bg-slate-200 text-slate-700 transition'
          : 'px-2 py-0.5 text-[10px] font-extrabold rounded-lg bg-indigo-100 text-indigo-800 transition';
      }
    };

    function renderVoiceQuickChoiceChips() {
      const box = document.getElementById('voice-quick-chips');
      if (!box) return;
      const step = VOICE_SALE_STEPS[currentVoiceStepIdx];
      if (!step) { box.innerHTML = ''; return; }

      let chips = [];
      if (step.key === 'entreprise') {
        const entSel = document.getElementById('vente-entreprise');
        chips = Array.from(entSel?.options || []).map(o => ({
          label: o.textContent.trim(),
          say: o.textContent.trim()
        }));
      } else if (step.key === 'type_kpi') {
        chips = [
          { label: '⚡ OTS (Sur place)', say: 'OTS' },
          { label: '🔄 Suivi', say: 'Suivi' }
        ];
      } else if (step.key === 'depot') {
        chips = companyNoDeposit()
          ? [{ label: '🚫 Aucun dépôt requis', say: 'Aucun dépôt requis' }]
          : depotParDirection() ? [{ label: '⏳ À confirmer par la direction', say: 'À confirmer' }] : [
            { label: '✅ Dépôt reçu', say: 'Dépôt reçu' },
            { label: '⏳ À confirmer', say: 'À confirmer' }
          ];
      } else if (step.key === 'mois_comm') {
        const baseYm = document.getElementById('vente-mois-comm')?.value || currentMonthStr;
        const [by, bm] = baseYm.split('-').map(Number);
        for (let offset = 0; offset < 4; offset++) {
          const d = new Date(by, (bm - 1) + offset, 1);
          const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
          const lbl = offset === 0 ? `📅 ${formatYearMonthLabelFr(ym)} (Ce mois)` : formatYearMonthLabelFr(ym);
          chips.push({ label: lbl, say: ym });
        }
      } else if (step.key === 'note') {
        chips = [
          { label: 'Aucun', say: 'Aucun' }
        ];
      }

      if (!chips.length) {
        box.classList.add('hidden');
        box.innerHTML = '';
        return;
      }
      box.classList.remove('hidden');
      box.innerHTML = chips.map(c => `
        <button type="button" onclick="pickVoiceQuickChoice('${escJs(c.say)}')" class="px-2.5 py-1 text-[11px] font-extrabold rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200 transition active:scale-95">
          ${esc(c.label)}
        </button>
      `).join('');
    }

    window.pickVoiceQuickChoice = (spokenValue) => {
      clearTimeout(voiceStepAdvanceTimer);
      clearTimeout(voiceInterimIdleTimer);
      const res = applySingleStepVoiceAnswer(currentVoiceStepIdx, [spokenValue]);
      if (!res.ok) return;

      if (activeVoiceRecognition) {
        try { activeVoiceRecognition.onend = null; activeVoiceRecognition.stop(); } catch (e) {}
        activeVoiceRecognition = null;
      }

      if (currentVoiceStepIdx < VOICE_SALE_STEPS.length - 1) {
        currentVoiceStepIdx++;
        updateVoiceStepUI();
        if (isVoiceListening) {
          startListeningForCurrentStep(true, res.spokenAck);
        } else {
          const statusEl = document.getElementById('voice-sale-status');
          if (statusEl) statusEl.textContent = `Étape ${currentVoiceStepIdx + 1} / ${VOICE_SALE_STEPS.length} — ${VOICE_SALE_STEPS[currentVoiceStepIdx].hint}`;
          speakVoiceAssistantPrompt(`${res.spokenAck}. ${VOICE_SALE_STEPS[currentVoiceStepIdx].spokenPrompt}`);
        }
      } else {
        stopVoiceSaleDictation(true);
        const statusEl = document.getElementById('voice-sale-status');
        if (statusEl) statusEl.textContent = '✅ Dictée terminée ! Cliquez sur Enregistrer.';
        speakVoiceAssistantPrompt(`${res.spokenAck}. Formulaire prêt.`);
      }
    };

    function updateVoiceStepUI() {
      const step = VOICE_SALE_STEPS[currentVoiceStepIdx] || VOICE_SALE_STEPS[0];
      const badgeEl = document.getElementById('voice-step-badge');
      const promptEl = document.getElementById('voice-step-prompt');
      if (badgeEl) badgeEl.textContent = `Étape ${currentVoiceStepIdx + 1} / ${VOICE_SALE_STEPS.length}`;
      if (promptEl) promptEl.textContent = `${step.prompt}`;
      renderVoiceQuickChoiceChips();
    }

    function stopVoiceSaleDictation(keepSpeech = false) {
      isVoiceListening = false;
      clearTimeout(voiceStepAdvanceTimer);
      clearTimeout(voiceInterimIdleTimer);
      if (!keepSpeech) cancelVoiceAssistantSpeech();
      if (activeVoiceRecognition) {
        try { activeVoiceRecognition.onend = null; activeVoiceRecognition.stop(); } catch (e) {}
        activeVoiceRecognition = null;
      }
      const btn = document.getElementById('btn-voice-sale-toggle');
      const iconEl = document.getElementById('voice-sale-btn-icon');
      const lblEl = document.getElementById('voice-sale-btn-label');
      if (btn) {
        btn.classList.remove('bg-rose-600', 'hover:bg-rose-700', 'animate-pulse');
        btn.classList.add('bg-indigo-600', 'hover:bg-indigo-700');
      }
      if (iconEl) iconEl.textContent = '🎙️';
      if (lblEl) lblEl.textContent = 'Parler';
    }

    window.toggleVoiceManualInputBox = () => {
      const box = document.getElementById('voice-sale-manual-box');
      if (!box) return;
      box.classList.toggle('hidden');
      if (!box.classList.contains('hidden')) {
        document.getElementById('voice-sale-live-box')?.classList.remove('hidden');
        updateVoiceStepUI();
        document.getElementById('voice-sale-manual-input')?.focus();
      }
    };

    window.clearVoiceSaleTranscript = () => {
      currentVoiceStepIdx = 0;
      voiceLastHeardText = '';
      const tEl = document.getElementById('voice-sale-transcript');
      const sEl = document.getElementById('voice-sale-summary');
      const mEl = document.getElementById('voice-sale-manual-input');
      if (tEl) tEl.textContent = '';
      if (sEl) sEl.textContent = '';
      if (mEl) mEl.value = '';
      updateVoiceStepUI();
    };

    window.prevVoiceStep = () => {
      clearTimeout(voiceStepAdvanceTimer);
      clearTimeout(voiceInterimIdleTimer);
      currentVoiceStepIdx = Math.max(0, currentVoiceStepIdx - 1);
      updateVoiceStepUI();
      if (isVoiceListening) startListeningForCurrentStep(true);
    };

    window.skipVoiceStep = () => {
      clearTimeout(voiceStepAdvanceTimer);
      clearTimeout(voiceInterimIdleTimer);
      if (currentVoiceStepIdx < VOICE_SALE_STEPS.length - 1) {
        currentVoiceStepIdx++;
        updateVoiceStepUI();
        if (isVoiceListening) startListeningForCurrentStep(true);
      } else {
        stopVoiceSaleDictation(true);
        const stEl = document.getElementById('voice-sale-status');
        if (stEl) stEl.textContent = '✓ Toutes les étapes sont complétées !';
        speakVoiceAssistantPrompt('Formulaire prêt. Appuyez sur enregistrer.');
      }
    };

    window.retryCurrentVoiceStep = () => {
      clearTimeout(voiceStepAdvanceTimer);
      clearTimeout(voiceInterimIdleTimer);
      voiceLastHeardText = '';
      const tEl = document.getElementById('voice-sale-transcript');
      if (tEl) tEl.textContent = '';
      updateVoiceStepUI();
      startListeningForCurrentStep(true);
    };

