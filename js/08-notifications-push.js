    // =========================================================================
    // NOTIFICATIONS PUSH POUR LES MENTIONS (@) DANS KORPO TOP EARNER
    // =========================================================================
    // Clé publique VAPID (à remplacer par votre clé publique VAPID générée pour le push en arrière-plan)
    const KORPO_VAPID_PUBLIC_KEY = "BFqGwmm2MtWS26Db2ro4fAcLn7o9pIMRbjTS4GerOgric-YH4_uZLzftNRO9hs4pMba8RIdWz0DwSfx2W0c16IY";
    let korpoSwRegistration = null;

    function urlBase64ToUint8Array(base64String) {
      const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
      const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
      const rawData = window.atob(base64);
      const outputArray = new Uint8Array(rawData.length);
      for (let i = 0; i < rawData.length; ++i) outputArray[i] = rawData.charCodeAt(i);
      return outputArray;
    }

    function isMentionPushUserDisabled() {
      return localStorage.getItem('korpo_mention_push_disabled_v1') === '1';
    }

    function isMentionPushCurrentlyEnabled() {
      if (!('Notification' in window)) return false;
      return Notification.permission === 'granted' && !isMentionPushUserDisabled();
    }

    async function initMentionPushServiceWorker() {
      if ('serviceWorker' in navigator) {
        try {
          korpoSwRegistration = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
          if (korpoSwRegistration && typeof korpoSwRegistration.update === 'function') {
            korpoSwRegistration.update().catch(() => {});
          }
        } catch (e) {
          console.warn('Service Worker non enregistré :', e && e.message);
        }
      }
      updateMentionPushBtnUI();
    }

    function updateMentionPushBtnUI() {
      const menuIcon = document.getElementById('menu-push-icon');
      const menuBadge = document.getElementById('menu-push-badge');
      const supported = ('Notification' in window);
      const active = isMentionPushCurrentlyEnabled();

      if (menuIcon) menuIcon.textContent = active ? '🔔' : '🔕';
      if (menuBadge) {
        if (!supported) {
          menuBadge.textContent = 'N/D';
          menuBadge.className = 'text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-500';
        } else if (active) {
          menuBadge.textContent = 'Actif';
          menuBadge.className = 'text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800';
        } else {
          menuBadge.textContent = 'Désactivé';
          menuBadge.className = 'text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600';
        }
      }
    }

    window.disableMentionPushNotifications = async () => {
      try {
        localStorage.setItem('korpo_mention_push_disabled_v1', '1');
      } catch (e) {}

      if (!korpoSwRegistration && 'serviceWorker' in navigator) {
        try { korpoSwRegistration = await navigator.serviceWorker.getRegistration('./sw.js') || await navigator.serviceWorker.ready; } catch (e) {}
      }

      if (korpoSwRegistration && 'PushManager' in window) {
        try {
          const sub = await korpoSwRegistration.pushManager.getSubscription();
          if (sub) {
            const endpointToRemove = sub.endpoint;
            await sub.unsubscribe();
            if (sb && endpointToRemove) {
              await sb.from('push_subscriptions').delete().eq('endpoint', endpointToRemove);
            }
          }
        } catch (err) {
          console.warn('Désabonnement PushManager:', err && err.message);
        }
      }

      updateMentionPushBtnUI();
      toast('Notifications push désactivées sur cet appareil 🔕');
    };

    window.enableMentionPushNotifications = async () => {
      if (!('Notification' in window)) {
        return toast('Les notifications ne sont pas supportées sur ce navigateur.', 'error');
      }
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        updateMentionPushBtnUI();
        return toast('Autorisez les notifications dans les réglages de votre téléphone / navigateur.', 'error');
      }

      try {
        localStorage.removeItem('korpo_mention_push_disabled_v1');
      } catch (e) {}

      if (!korpoSwRegistration && 'serviceWorker' in navigator) {
        try { korpoSwRegistration = await navigator.serviceWorker.register('./sw.js'); } catch (e) {}
      }

      if (korpoSwRegistration && 'PushManager' in window && KORPO_VAPID_PUBLIC_KEY && sb && currentProfile) {
        try {
          let sub = await korpoSwRegistration.pushManager.getSubscription();
          if (!sub) {
            sub = await korpoSwRegistration.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: urlBase64ToUint8Array(KORPO_VAPID_PUBLIC_KEY)
            });
          }
          await sb.from('push_subscriptions').upsert({
            representant_id: currentProfile.id,
            representant_nom: currentProfile.nom,
            endpoint: sub.endpoint,
            subscription: sub.toJSON(),
            updated_at: new Date().toISOString()
          }, { onConflict: 'endpoint' });
        } catch (err) {
          console.warn('Abonnement PushManager:', err && err.message);
        }
      }

      updateMentionPushBtnUI();
      toast('Notifications activées ! Vous recevrez une alerte dès qu’on vous mentionne (@) 🔔');
    };

    window.toggleMentionPushNotifications = async () => {
      if (isMentionPushCurrentlyEnabled()) {
        await disableMentionPushNotifications();
      } else {
        await enableMentionPushNotifications();
      }
    };

    function sendChatMentionSystemNotification(msgObj) {
      if (!isMentionPushCurrentlyEnabled()) return;
      const title = `💬 ${msgObj.authorName} vous a mentionné`;
      const body = String(msgObj.text || '').slice(0, 180);
      const tag = `korpo-mention-${msgObj.id}`;

      if (korpoSwRegistration && typeof korpoSwRegistration.showNotification === 'function') {
        korpoSwRegistration.showNotification(title, {
          body,
          tag,
          renotify: true,
          data: { msgId: msgObj.id, url: './' }
        }).catch(() => {});
      } else {
        try {
          const n = new Notification(title, { body, tag });
          n.onclick = () => {
            window.focus();
            jumpToChatMessage(msgObj.id);
            n.close();
          };
        } catch (e) {}
      }
    }

    async function triggerServerMentionWebPush(chatObj, mentionedNames) {
      if (!sb || !Array.isArray(mentionedNames) || !mentionedNames.length) return;
      try {
        await sb.functions.invoke('send-mention-push', {
          body: {
            msgId: chatObj.id,
            authorId: chatObj.authorId,
            authorName: chatObj.authorName,
            text: chatObj.text,
            mentionedNames
          }
        });
      } catch (e) {
        // Silencieux tant que la Edge Function n'est pas déployée sur Supabase
      }
    }

    async function triggerAdminSaleWebPush(chatObj) {
      if (!sb || !chatObj || !chatObj.saleData) return;
      // N'envoyer un push admin que si ce n'est pas l'admin lui-même qui vient d'enregistrer sa propre vente
      if (currentProfile?.role === 'admin' && String(chatObj.authorId) === String(currentProfile.id)) return;
      const adminNames = (state.representants || [])
        .filter(r => r.role === 'admin' && r.nom)
        .map(r => r.nom);
      if (!adminNames.includes('Olivier')) adminNames.push('Olivier');

      const s = chatObj.saleData;
      const cliPart = s.clientNom ? ` (${s.clientNom})` : '';
      const saleSummaryText = `${s.repNom} • ${s.entNom}${cliPart} — ${fmtMoney(s.valeur)} [${s.typeKpi || 'OTS'}]`;

      try {
        await sb.functions.invoke('send-mention-push', {
          body: {
            msgId: chatObj.id,
            authorId: chatObj.authorId,
            authorName: chatObj.authorName,
            text: saleSummaryText,
            mentionedNames: adminNames,
            customTitle: `💵 Nouvelle vente — ${s.repNom}`,
            eventType: 'sale'
          }
        });
      } catch (e) {
        // Silencieux tant que la Edge Function n'est pas déployée sur Supabase
      }
    }

