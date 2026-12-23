    // =========================================================================
    let teamChatMessages = []; // [{ id, kind: 'sale'|'msg', at, authorId, authorName, authorRole, text, mentions, saleData }]
    let activeChatTabOpen = false;
    const chatSalesOnlyMode = false;
    let chatRealtimeChannel = null;
    let chatPollingTimer = null;
    function readSavedChatLastSeenTimestamp() {
      try {
        const raw = localStorage.getItem('korpo_chat_last_seen_v1') || '';
        if (!raw) return '';
        if (raw.startsWith('{')) {
          const obj = JSON.parse(raw);
          return String(obj?.ts || '');
        }
        return raw;
      } catch (e) {
        return '';
      }
    }
    let lastSeenChatTimestamp = readSavedChatLastSeenTimestamp();
    let readMentionIds = new Set(lsGetJson('korpo_read_mention_ids_v1', '[]'));
    let alertedMentionIds = new Set();
    let hasInitializedMentionsBaseline = false;
    let mentionAcCandidates = [];
    let mentionAcSelectedIndex = 0;

    function saveReadMentionIds() {
      const arr = Array.from(readMentionIds).slice(-150);
      lsSet('korpo_read_mention_ids_v1', JSON.stringify(arr));
    }

    function normalizeMentionStr(s) {
      return String(s || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]/g, '');
    }

    function getMentionableTeamMembers() {
      const map = new Map();
      (state.representants || []).forEach(r => {
        if (r && r.nom) {
          map.set(String(r.nom).trim().toLowerCase(), {
            id: String(r.id || ''),
            nom: String(r.nom).trim(),
            role: r.role || 'representant'
          });
        }
      });
      ALL_KPI_REPS.forEach(rn => {
        const key = rn.toLowerCase();
        if (!map.has(key)) {
          map.set(key, { id: '', nom: rn, role: rn === 'Olivier' ? 'admin' : 'representant' });
        }
      });
      return Array.from(map.values()).sort((a, b) => a.nom.localeCompare(b.nom));
    }

    function extractMentionedNamesFromText(text) {
      const raw = String(text || '');
      if (!raw.includes('@')) return [];
      const members = getMentionableTeamMembers();
      const found = new Set();

      // Match @Name (including hyphenated names like @Jean-Sébastien or @Olivier)
      const regex = /@([A-Za-zÀ-ÖØ-öø-ÿ0-9_-]+)/g;
      let match;
      while ((match = regex.exec(raw)) !== null) {
        const tokenNorm = normalizeMentionStr(match[1]);
        if (!tokenNorm) continue;
        if (tokenNorm === 'tous' || tokenNorm === 'equipe' || tokenNorm === 'all') {
          members.forEach(m => found.add(m.nom));
          continue;
        }
        const exact = members.find(m => normalizeMentionStr(m.nom) === tokenNorm);
        if (exact) {
          found.add(exact.nom);
        } else {
          const partial = members.find(m => normalizeMentionStr(m.nom).startsWith(tokenNorm) && tokenNorm.length >= 2);
          if (partial) found.add(partial.nom);
        }
      }
      return Array.from(found);
    }

    function isCurrentUserMentionedInMsg(m) {
      if (!m || m.kind !== 'msg' || !currentProfile) return false;
      if (String(m.authorId) === String(currentProfile.id)) return false;
      const myNorm = normalizeMentionStr(currentProfile.nom);
      if (!myNorm) return false;
      const explicitList = Array.isArray(m.mentions) && m.mentions.length
        ? m.mentions
        : extractMentionedNamesFromText(m.text);
      return explicitList.some(name => normalizeMentionStr(name) === myNorm);
    }

    function formatChatMessageWithMentions(text, isMeBubble = false) {
      const members = getMentionableTeamMembers();
      const myNorm = normalizeMentionStr(currentProfile?.nom || '');
      const escaped = esc(text || '');
      return escaped.replace(/@([A-Za-zÀ-ÖØ-öø-ÿ0-9_-]+)/g, (full, handle) => {
        const normH = normalizeMentionStr(handle);
        const matched = members.find(m =>
          normalizeMentionStr(m.nom) === normH ||
          (normH.length >= 2 && normalizeMentionStr(m.nom).startsWith(normH))
        ) || (['tous', 'equipe', 'all'].includes(normH) ? { nom: handle } : null);

        if (!matched) return full;
        const isMeTag = myNorm && normalizeMentionStr(matched.nom) === myNorm;
        const pillCls = isMeBubble
          ? 'chat-mention-pill-own-bubble bg-black/10 text-slate-900 font-extrabold px-1.5 py-0.5 rounded-md'
          : (isMeTag
            ? 'chat-mention-pill-me bg-amber-200/90 text-amber-950 font-extrabold px-1.5 py-0.5 rounded-md ring-1 ring-amber-400'
            : 'chat-mention-pill-other bg-indigo-100 text-indigo-800 font-extrabold px-1.5 py-0.5 rounded-md');
        return `<span class="${pillCls}">@${esc(handle)}</span>`;
      });
    }

    function formatChatTime(isoStr) {
      if (!isoStr) return '';
      try {
        const d = new Date(isoStr);
        const isToday = localYmd(d) === localYmd(new Date());
        const timePart = d.toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' });
        if (isToday) return `Aujourd'hui à ${timePart}`;
        return d.toLocaleDateString('fr-CA', { day: 'numeric', month: 'short' }) + ` • ${timePart}`;
      } catch (e) {
        return isoStr;
      }
    }

    function updateChatUnreadBadges() {
      const unreadCount = teamChatMessages.filter(m => {
        if (String(m.authorId) === String(currentProfile?.id)) return false;
        if (!lastSeenChatTimestamp) return true;
        return String(m.at || '') > lastSeenChatTimestamp;
      }).length;

      document.querySelectorAll('.chat-unread-badge').forEach(el => {
        if (unreadCount > 0 && !activeChatTabOpen) {
          el.textContent = unreadCount > 99 ? '99+' : String(unreadCount);
          el.classList.remove('hidden');
        } else {
          el.classList.add('hidden');
        }
      });
    }

    function renderChatMentionNotifications() {
      if (!currentProfile) return;
      const myMentions = teamChatMessages
        .filter(m => isCurrentUserMentionedInMsg(m))
        .sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));

      const unreadMentions = myMentions.filter(m => !readMentionIds.has(String(m.id)));
      const topBanner = document.getElementById('chat-mention-top-banner');

      if (!hasInitializedMentionsBaseline) {
        unreadMentions.forEach(m => alertedMentionIds.add(String(m.id)));
        hasInitializedMentionsBaseline = true;
      } else {
        unreadMentions.forEach(m => {
          const mid = String(m.id);
          if (!alertedMentionIds.has(mid)) {
            alertedMentionIds.add(mid);
            playNotificationChime();
            toast(`@ ${m.authorName} vous a identifié : "${String(m.text || '').slice(0, 65)}"`);
            sendChatMentionSystemNotification(m);
          }
        });
      }

      if (topBanner) {
        if (unreadMentions.length > 0) {
          const latest = unreadMentions[0];
          topBanner.dataset.targetMsgId = String(latest.id);
          document.getElementById('chat-mention-banner-title').textContent =
            unreadMentions.length === 1
              ? `${latest.authorName} vous a tagué dans le canal`
              : `${unreadMentions.length} messages vous identifient dans le canal (dernier par ${latest.authorName})`;
          document.getElementById('chat-mention-banner-desc').textContent =
            `« ${String(latest.text || '')} » — Cliquez pour ouvrir directement le message`;
          topBanner.classList.remove('hidden');
        } else {
          topBanner.classList.add('hidden');
        }
      }

      renderUnifiedBellNotifications();
    }

    window.markAllChatMentionsRead = () => {
      teamChatMessages.forEach(m => {
        if (isCurrentUserMentionedInMsg(m)) {
          readMentionIds.add(String(m.id));
        }
      });
      saveReadMentionIds();
      renderChatMentionNotifications();
    };

    window.jumpToLatestUnreadMention = () => {
      const banner = document.getElementById('chat-mention-top-banner');
      const targetId = banner?.dataset?.targetMsgId;
      if (targetId) {
        jumpToChatMessage(targetId);
      } else {
        openTeamChatModal();
      }
    };

    window.jumpToChatMessage = (msgId) => {
      document.getElementById('admin-notif-dropdown')?.classList.add('hidden');
      const sid = String(msgId);
      readMentionIds.add(sid);
      saveReadMentionIds();

      // Si le filtre "Ventes seulement" était actif, le désactiver pour afficher le message texte tagué
      if (chatSalesOnlyMode) {
        chatSalesOnlyMode = false;
        const btn = document.getElementById('btn-chat-filter-sales');
        if (btn) {
          btn.classList.remove('bg-emerald-500', 'text-slate-950');
          btn.classList.add('bg-white/10', 'text-slate-200');
        }
      }

      const backdrop = document.getElementById('chat-modal-backdrop');
      if (backdrop) backdrop.classList.remove('hidden');
      setChatBackgroundScrollLocked(true);
      activeChatTabOpen = true;
      markTeamChatAsRead();
      renderTeamChatFeed(false);
      renderChatMentionNotifications();

      setTimeout(() => {
        const el = document.getElementById(`chat-item-${sid}`);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          el.classList.add('ring-2', 'ring-amber-400', 'bg-amber-50/70', 'dark:bg-amber-500/15', 'rounded-2xl', 'p-2', '-mx-2', 'transition-all');
          setTimeout(() => {
            el.classList.remove('ring-2', 'ring-amber-400', 'bg-amber-50/70', 'dark:bg-amber-500/15', 'p-2', '-mx-2');
          }, 2800);
        }
      }, 90);
    };

    function markTeamChatAsRead() {
      const latestAt = teamChatMessages.length
        ? teamChatMessages[teamChatMessages.length - 1].at
        : new Date().toISOString();
      let changedSeen = false;
      if (latestAt && (!lastSeenChatTimestamp || latestAt > lastSeenChatTimestamp)) {
        lastSeenChatTimestamp = latestAt;
        changedSeen = true;
      }
      if (lastSeenChatTimestamp) {
        lsSet('korpo_chat_last_seen_v1', JSON.stringify({ ts: lastSeenChatTimestamp }));
      }
      teamChatMessages.forEach(m => {
        if (isCurrentUserMentionedInMsg(m)) {
          readMentionIds.add(String(m.id));
        }
      });
      saveReadMentionIds();
      if (changedSeen && typeof kvFlush === 'function') {
        kvFlush().catch(() => {});
      }
      updateChatUnreadBadges();
      renderChatMentionNotifications();
    }

    function buildTeamChatMessagesFromState() {
      const itemsMap = new Map();

      const isAdminViewer = currentProfile?.role === 'admin';
      const unconfirmedOtherSaleIds = new Set(
        (state.ventes || [])
          .filter(v => String(v.representant_id) !== String(currentProfile?.id) && v.statut_depot === 'a_confirmer')
          .map(v => `sale_${v.id}`)
      );

      // 1. Messages & annonces stockés dans kpi_hebdo (semaine_index = -12) — fenêtre glissante des 150 plus récents par défaut
      const rawChatRecords = [];
      (kpiHebdoRows || []).forEach(r => {
        if (Number(r.semaine_index) !== -12 || !r.representant_nom) return;
        try {
          const parsed = JSON.parse(r.representant_nom);
          if (parsed && parsed.id) {
            if (!isAdminViewer && parsed.kind === 'sale' && unconfirmedOtherSaleIds.has(String(parsed.id))) {
              return;
            }
            rawChatRecords.push(parsed);
          }
        } catch (e) {}
      });
      rawChatRecords.sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')));
      const chatLimit = window._chatShowAllHistory ? rawChatRecords.length : 150;
      window._chatHiddenOlderCount = Math.max(0, rawChatRecords.length - chatLimit);
      rawChatRecords.slice(-chatLimit).forEach(parsed => {
        itemsMap.set(String(parsed.id), parsed);
      });

      // 2. Garantir que toutes les ventes récentes apparaissent dans le canal (les ventes non confirmées des autres reps restent invisibles pour un représentant)
      const isAdminUser = currentProfile?.role === 'admin';
      const sortedSales = [...(state.ventes || [])]
        .filter(v => {
          if (isAdminUser) return true;
          if (String(v.representant_id) === String(currentProfile?.id)) return true;
          return v.statut_depot === 'depot_recu';
        })
        .sort((a, b) => String(a.created_at || a.date_vente || '').localeCompare(String(b.created_at || b.date_vente || '')))
        .slice(-40);

      sortedSales.forEach(v => {
        const autoId = `sale_${v.id}`;
        if (itemsMap.has(autoId)) return;
        const repObj = state.representants.find(r => String(r.id) === String(v.representant_id));
        const repNom = repObj?.nom || v.rep_nom || 'Rep';
        const entNom = state.entreprises.find(e => String(e.id) === String(v.entreprise_id))?.nom || v.entreprise_nom || 'Entreprise';
        const isOwnSale = String(v.representant_id) === String(currentProfile?.id);
        const rawCli = v.client_nom || state.clients.find(c => String(c.id) === String(v.client_id))?.nom || '';
        const cliDisplay = (isAdminUser || isOwnSale) && rawCli && rawCli !== 'Client confidentiel' ? rawCli : '';
        const noteUp = String(v.note || '').toUpperCase();
        const typeKpi = noteUp.includes('[SUIVI]') ? 'SUIVI' : 'OTS';
        const atIso = v.created_at || (v.date_vente ? `${v.date_vente}T12:00:00.000Z` : new Date().toISOString());

        itemsMap.set(autoId, {
          id: autoId,
          kind: 'sale',
          at: atIso,
          authorId: String(v.representant_id || ''),
          authorName: repNom,
          authorRole: repObj?.role || 'representant',
          saleData: {
            saleId: String(v.id),
            repNom,
            entNom,
            clientNom: cliDisplay,
            valeur: Number(v.valeur || 0),
            typeKpi,
            dateVente: v.date_vente || ''
          }
        });
      });

      teamChatMessages = Array.from(itemsMap.values()).sort((a, b) =>
        String(a.at || '').localeCompare(String(b.at || ''))
      );

      // Détecter une nouvelle vente d'un collègue en temps réel pour lancer la fusée d'équipe
      if (!window._knownChatSaleIds) {
        window._knownChatSaleIds = new Set(teamChatMessages.filter(m => m.kind === 'sale').map(m => String(m.id)));
      } else if (currentProfile) {
        const freshCutoffIso = new Date(Date.now() - 2 * 60 * 1000).toISOString();
        teamChatMessages.forEach(m => {
          if (m.kind !== 'sale') return;
          const sid = String(m.id);
          if (window._knownChatSaleIds.has(sid)) return;
          window._knownChatSaleIds.add(sid);
          if (currentProfile.role === 'setter') korpoSafe('renderSetter', () => renderSetter()); // un rendez-vous vient peut-être de passer à « Vendu »
          if (String(m.authorId) === String(currentProfile.id)) return;
          if (m.at && String(m.at) < freshCutoffIso) return;
          const sd = m.saleData || {};
          const localSale = (state.ventes || []).find(v => `sale_${v.id}` === sid);
          const commForViewer = currentProfile.role === 'admin'
            ? Number(localSale?.commission_olivier || 0)
            : 0;
          triggerSaleCelebration(
            sd.repNom || m.authorName || 'Équipe',
            sd.clientNom || '',
            sd.entNom || 'Korpo',
            Number(sd.valeur || 0),
            commForViewer,
            commForViewer === 0
          );
        });
      }

      if (activeChatTabOpen) {
        markTeamChatAsRead();
      } else {
        updateChatUnreadBadges();
        renderChatMentionNotifications();
      }
    }

    async function publishAutoSaleToTeamChat(saleRow, repNom, entNom, clientNom, typeKpi) {
      if (!sb || !currentProfile || !saleRow?.id) return;
      const msgId = `sale_${saleRow.id}`;
      const atIso = saleRow.created_at || new Date().toISOString();
      const chatObj = {
        id: msgId,
        kind: 'sale',
        at: atIso,
        authorId: String(saleRow.representant_id || currentProfile.id),
        authorName: repNom,
        authorRole: currentProfile.role || 'representant',
        saleData: {
          saleId: String(saleRow.id),
          repNom,
          entNom,
          clientNom: '',
          valeur: Number(saleRow.valeur || 0),
          typeKpi: typeKpi || 'OTS',
          dateVente: saleRow.date_vente || localYmd()
        }
      };

      kpiHebdoRows.push({
        mois_commission: msgId,
        semaine_index: -12,
        representant_nom: JSON.stringify(chatObj),
        booke: 0,
        rdv_realise: 0,
        updated_at: atIso
      });
      buildTeamChatMessagesFromState();
      renderTeamChatFeed(true);

      await safeUpsertKpiHebdoRow({
        mois_commission: msgId,
        semaine_index: -12,
        representant_nom: JSON.stringify(chatObj),
        booke: 0,
        rdv_realise: 0,
        updated_at: atIso
      });
      triggerAdminSaleWebPush(chatObj);
    }

    let chatReplyTarget = null; // { id, authorName, snippet }
    let pendingChatPhotoDataUrl = '';
    let chatMediaRecorder = null;
    let chatAudioChunks = [];
    let chatVoiceStartTs = 0;
    let chatVoiceTimerInterval = null;
    let chatVoiceCancelled = false;
    const chatMediaUrlCache = new Map();

    // Médias du chat (vocaux & photos) : stockés dans Supabase Storage (bucket privé « preuves-ventes »,
    // dossier <id utilisateur>/chat/). Le message ne contient que le chemin du fichier.
    // Repli (rare) : une seule ligne `korpo_store` si Storage est indisponible.
    // Les anciens médias (refs `media:` et `chunk:`) restent lisibles.
    const chatMediaFailAt = new Map(); // ref -> timestamp du dernier échec de résolution

    async function uploadChatMediaBlob(blob, ext, mimeType) {
      const mediaId = `cm_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      window._lastChatMediaError = '';

      // Tentative 1 : Supabase Storage
      try {
        const path = `${currentUser?.id || 'anon'}/chat/${mediaId}.${ext}`;
        const { error } = await sb.storage.from(PROOF_BUCKET).upload(path, blob, { contentType: mimeType, upsert: false });
        if (error) throw error;
        chatMediaUrlCache.set(path, { url: URL.createObjectURL(blob), exp: Date.now() + 2 * 60 * 1000 });
        return path;
      } catch (e) {
        window._lastChatMediaError = 'Storage : ' + String((e && (e.message || e.error)) || e);
        console.warn('Échec Storage média chat :', e);
      }

      // Tentative 2 : une seule ligne korpo_store (petits fichiers seulement)
      try {
        if (blob.size > 1500000) throw new Error('fichier trop volumineux pour le repli');
        const dataUrl = await new Promise((resolve) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(String(reader.result || ''));
          reader.readAsDataURL(blob);
        });
        if (!dataUrl) throw new Error('lecture du fichier impossible');
        const { error } = await sb.from(KV_TABLE).upsert({
          store: 'chat_media',
          item_key: mediaId,
          owner: 'shared',
          value: { dataUrl, mimeType, ext, at: new Date().toISOString() },
          updated_at: new Date().toISOString()
        }, { onConflict: 'store,item_key,owner' });
        if (error) throw error;
        chatMediaUrlCache.set(`media:${mediaId}`, { url: dataUrl, exp: Date.now() + 2 * 60 * 1000 });
        return `media:${mediaId}`;
      } catch (e2) {
        window._lastChatMediaError += ' | Repli : ' + String((e2 && (e2.message || e2.error)) || e2);
        console.warn('Échec repli média chat :', e2);
        return '';
      }
    }

    async function resolveChatMediaSignedUrls() {
      const now = Date.now();
      const mediaKeys = [];
      const chunkPrefixes = [];
      const storagePaths = [];
      const pendingRefs = [];

      (teamChatMessages || []).forEach(m => {
        [m.imageRef, m.audioRef].forEach(ref => {
          if (!ref) return;
          const sRef = String(ref);
          if (chatMediaUrlCache.get(sRef)?.exp > now + 60000) return;
          if ((chatMediaFailAt.get(sRef) || 0) > now - 20000) return; // on réessaie au plus toutes les 20 s
          pendingRefs.push(sRef);
          if (sRef.startsWith('media:')) {
            mediaKeys.push(sRef.slice(6));
          } else if (sRef.startsWith('chunk:')) {
            const parts = sRef.split(':');
            if (parts[1]) chunkPrefixes.push({ fullRef: sRef, mediaId: parts[1], total: Number(parts[2] || 0) });
          } else if (isProofPath(sRef)) {
            storagePaths.push(sRef);
          }
        });
      });

      const uniqMediaKeys = [...new Set(mediaKeys)];
      if (uniqMediaKeys.length && sb) {
        try {
          const { data, error } = await sb
            .from(KV_TABLE)
            .select('item_key,value')
            .eq('store', 'chat_media')
            .eq('owner', 'shared')
            .in('item_key', uniqMediaKeys);
          if (!error && Array.isArray(data)) {
            data.forEach(row => {
              const url = row?.value?.dataUrl;
              if (url) chatMediaUrlCache.set(`media:${row.item_key}`, { url, exp: now + 24 * 3600 * 1000 });
            });
          }
        } catch (e) {}
      }

      // Anciens vocaux/photos découpés en blocs (lecture seule, avec pagination)
      if (chunkPrefixes.length && sb) {
        for (const item of chunkPrefixes) {
          try {
            const data = await fetchAllRows(() =>
              sb.from('kpi_hebdo')
                .select('mois_commission,representant_nom,booke')
                .eq('semaine_index', -13)
                .like('mois_commission', `${item.mediaId}__%`)
                .order('booke')
            );
            if (Array.isArray(data) && data.length > 0 && (!item.total || data.length >= item.total)) {
              data.sort((a, b) => Number(a.booke || 0) - Number(b.booke || 0));
              const fullDataUrl = data.map(r => r.representant_nom || '').join('');
              if (fullDataUrl.startsWith('data:')) {
                chatMediaUrlCache.set(item.fullRef, { url: fullDataUrl, exp: now + 24 * 3600 * 1000 });
              }
            }
          } catch (e) {}
        }
      }

      const uniqStoragePaths = [...new Set(storagePaths)];
      if (uniqStoragePaths.length && sb) {
        try {
          const { data, error } = await sb.storage.from(PROOF_BUCKET).createSignedUrls(uniqStoragePaths, 3600);
          if (error) throw error;
          if (Array.isArray(data)) {
            data.forEach(d => {
              if (d.signedUrl) chatMediaUrlCache.set(d.path, { url: d.signedUrl, exp: now + 3600 * 1000 });
            });
          }
        } catch (e) {
          console.warn('URL signées du chat indisponibles :', e && e.message);
        }
      }

      pendingRefs.forEach(r => {
        if (chatMediaUrlCache.get(r)?.url) chatMediaFailAt.delete(r);
        else chatMediaFailAt.set(r, now);
      });
    }

    function chatFeedSignature() {
      return (teamChatMessages || []).map(m => `${m.id}:${m.audioRef || ''}:${m.imageRef || ''}`).join('|')
        + `|c${chatMediaUrlCache.size}|f${chatMediaFailAt.size}`;
    }

    function chatMediaPendingHtml(ref, label) {
      if (!ref) return '';
      if (chatMediaFailAt.has(String(ref))) {
        return `<div class="py-1.5 px-2 text-xs opacity-90 flex items-center gap-2"><span>⚠️ ${label} indisponible</span><button type="button" onclick="retryChatMediaLoad()" class="underline font-extrabold cursor-pointer">Réessayer</button></div>`;
      }
      return `<div class="py-1.5 px-2 text-xs italic opacity-75 flex items-center gap-2"><span class="w-2 h-2 rounded-full bg-current animate-ping"></span><span>Chargement…</span></div>`;
    }

    window.retryChatMediaLoad = async () => {
      chatMediaFailAt.clear();
      await resolveChatMediaSignedUrls();
      renderTeamChatFeed(false);
    };

    function getChatMediaUrl(ref) {
      if (!ref) return '';
      const sRef = String(ref);
      if (sRef.startsWith('media:') || sRef.startsWith('chunk:') || sRef.startsWith('local_audio_') || isProofPath(sRef)) {
        return chatMediaUrlCache.get(sRef)?.url || '';
      }
      return sRef;
    }

    function autoResizeChatTextarea() {
      const ta = document.getElementById('chat-message-input');
      if (!ta) return;
      ta.style.height = 'auto';
      ta.style.height = Math.min(ta.scrollHeight, 112) + 'px';
    }

    window.setChatReplyTarget = (msgId) => {
      const target = teamChatMessages.find(m => String(m.id) === String(msgId));
      if (!target) return;
      let snippet = '';
      if (target.kind === 'sale') {
        const sd = target.saleData || {};
        snippet = `💵 Vente ${sd.entNom || ''} — ${fmtMoney(sd.valeur)}`;
      } else if (target.audioRef) {
        snippet = `🎤 Message vocal${target.audioDuration ? ` (${target.audioDuration})` : ''}`;
      } else if (target.imageRef && !target.text) {
        snippet = '📷 Photo';
      } else {
        snippet = (target.imageRef ? '📷 ' : '') + String(target.text || '');
      }
      chatReplyTarget = {
        id: String(target.id),
        authorName: target.authorName || target.saleData?.repNom || 'Membre',
        snippet: snippet.slice(0, 120)
      };
      const bar = document.getElementById('chat-reply-preview-bar');
      const authEl = document.getElementById('chat-reply-preview-author');
      const snipEl = document.getElementById('chat-reply-preview-snippet');
      if (authEl) authEl.textContent = `Répondre à ${chatReplyTarget.authorName}`;
      if (snipEl) snipEl.textContent = chatReplyTarget.snippet;
      bar?.classList.remove('hidden');
      document.getElementById('chat-message-input')?.focus();
    };

    window.clearChatReplyTarget = () => {
      chatReplyTarget = null;
      document.getElementById('chat-reply-preview-bar')?.classList.add('hidden');
    };

    window.handleChatPhotoSelected = async (inputEl) => {
      const file = inputEl?.files?.[0];
      if (!file) return;
      try {
        const dataUrl = await compressImageToDataUrl(file, 900, 0.68);
        pendingChatPhotoDataUrl = dataUrl;
        const img = document.getElementById('chat-photo-preview-img');
        if (img) img.src = dataUrl;
        document.getElementById('chat-photo-preview-bar')?.classList.remove('hidden');
        document.getElementById('chat-message-input')?.focus();
      } catch (e) {
        toast('Impossible de charger cette photo.', 'error');
      } finally {
        inputEl.value = '';
      }
    };

    window.clearPendingChatPhoto = () => {
      pendingChatPhotoDataUrl = '';
      const img = document.getElementById('chat-photo-preview-img');
      if (img) img.src = '';
      document.getElementById('chat-photo-preview-bar')?.classList.add('hidden');
    };

    window.openChatImageLightbox = (src) => {
      if (!src) return;
      const modal = document.getElementById('proof-modal');
      const body = document.getElementById('proof-modal-body');
      const delBtn = document.getElementById('btn-delete-proof-modal');
      if (!modal || !body) return;
      document.getElementById('proof-modal-title').textContent = 'Photo partagée — Korpo Top Earner';
      document.getElementById('proof-modal-subtitle').textContent = '';
      if (delBtn) delBtn.classList.add('hidden');
      body.innerHTML = `<img src="${esc(src)}" alt="Photo partagée" class="max-h-[75vh] rounded-xl shadow-md object-contain" />`;
      modal.classList.remove('hidden');
    };

    // Encodeur PCM -> WAV mono 8 000 Hz ultra-léger (~8 Ko/s) + enveloppe visuelle 24 barres façon WhatsApp
    function encodeFloat32SamplesToWavBlob(floatChunks, inputSampleRate) {
      const targetRate = 8000;
      let totalLen = 0;
      for (const c of floatChunks) totalLen += c.length;
      const merged = new Float32Array(totalLen);
      let pos = 0;
      for (const c of floatChunks) {
        merged.set(c, pos);
        pos += c.length;
      }

      const barCount = 24;
      const wavePeaks = [];
      const step = Math.max(1, Math.floor(merged.length / barCount));
      let maxPeak = 0.015;
      const rawRms = [];
      for (let b = 0; b < barCount; b++) {
        let sumSq = 0;
        const start = b * step;
        const end = Math.min(merged.length, start + step);
        const count = Math.max(1, end - start);
        for (let j = start; j < end; j += 4) {
          const v = merged[j];
          sumSq += v * v;
        }
        const rms = Math.sqrt(sumSq / Math.max(1, Math.ceil(count / 4)));
        rawRms.push(rms);
        if (rms > maxPeak) maxPeak = rms;
      }
      for (let b = 0; b < barCount; b++) {
        const norm = Math.round(18 + Math.min(1, rawRms[b] / maxPeak) * 82);
        wavePeaks.push(norm);
      }

      const ratio = Math.max(1, inputSampleRate / targetRate);
      const outLen = Math.max(1, Math.floor(merged.length / ratio));
      const buffer = new ArrayBuffer(44 + outLen * 2);
      const view = new DataView(buffer);
      const writeStr = (off, str) => { for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i)); };

      writeStr(0, 'RIFF');
      view.setUint32(4, 36 + outLen * 2, true);
      writeStr(8, 'WAVE');
      writeStr(12, 'fmt ');
      view.setUint32(16, 16, true);
      view.setUint16(20, 1, true); // PCM
      view.setUint16(22, 1, true); // Mono
      view.setUint32(24, targetRate, true);
      view.setUint32(28, targetRate * 2, true);
      view.setUint16(32, 2, true);
      view.setUint16(34, 16, true);
      writeStr(36, 'data');
      view.setUint32(40, outLen * 2, true);

      let offset = 44;
      for (let i = 0; i < outLen; i++, offset += 2) {
        const srcIdx = Math.min(merged.length - 1, Math.floor(i * ratio));
        const s = Math.max(-1, Math.min(1, merged[srcIdx]));
        view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
      }
      return { blob: new Blob([buffer], { type: 'audio/wav' }), wavePeaks };
    }

    let chatVoiceStream = null;
    let chatVoiceAudioCtx = null;
    let chatVoiceSource = null;
    let chatVoiceProcessor = null;
    let chatVoiceSilentGain = null;
    const _pendingVoiceUploads = new Map();
    let chatVoicePcmChunks = [];
    let chatVoiceInputRate = 44100;
    let chatVoiceLiveLevels = new Array(22).fill(18);

    function renderLiveVoiceWaveBars(levelPct = null) {
      const box = document.getElementById('chat-voice-live-wave');
      if (!box) return;
      if (levelPct !== null) {
        chatVoiceLiveLevels.push(levelPct);
        if (chatVoiceLiveLevels.length > 22) chatVoiceLiveLevels.shift();
      }
      box.innerHTML = chatVoiceLiveLevels.map(h =>
        `<span class="wa-live-bar" style="height:${Math.max(16, Math.min(100, h))}%"></span>`
      ).join('');
    }

    function cleanupChatVoiceHardware() {
      clearInterval(chatVoiceTimerInterval);
      if (chatVoiceSource) {
        try { chatVoiceSource.disconnect(); } catch (e) {}
        chatVoiceSource = null;
      }
      if (chatVoiceProcessor) {
        try { chatVoiceProcessor.disconnect(); } catch (e) {}
        chatVoiceProcessor.onaudioprocess = null;
        chatVoiceProcessor = null;
      }
      if (chatVoiceSilentGain) {
        try { chatVoiceSilentGain.disconnect(); } catch (e) {}
        chatVoiceSilentGain = null;
      }
      if (chatVoiceAudioCtx) {
        try { chatVoiceAudioCtx.close(); } catch (e) {}
        chatVoiceAudioCtx = null;
      }
      if (chatVoiceStream) {
        try { chatVoiceStream.getTracks().forEach(t => t.stop()); } catch (e) {}
        chatVoiceStream = null;
      }
      document.getElementById('chat-voice-recording-bar')?.classList.add('hidden');
      document.getElementById('form-team-chat')?.classList.remove('hidden');
    }

    window.startChatVoiceRecording = async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        return toast('Microphone indisponible sur ce navigateur (HTTPS requis).', 'error');
      }
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) {
        return toast('AudioContext non supporté sur cet appareil.', 'error');
      }

      try {
        cleanupChatVoiceHardware();
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
        });
        chatVoiceStream = stream;
        chatVoicePcmChunks = [];
        chatVoiceCancelled = false;
        chatVoiceLiveLevels = new Array(22).fill(18);

        const ctx = new AudioCtx();
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }
        chatVoiceAudioCtx = ctx;
        chatVoiceInputRate = ctx.sampleRate || 44100;

        const source = ctx.createMediaStreamSource(stream);
        const processor = ctx.createScriptProcessor(4096, 1, 1);
        const silentGain = ctx.createGain();
        silentGain.gain.value = 0; // Empêche tout écho / larsen dans le haut-parleur pendant l'enregistrement
        chatVoiceSource = source;
        chatVoiceProcessor = processor;
        chatVoiceSilentGain = silentGain;

        processor.onaudioprocess = (e) => {
          if (chatVoiceCancelled) return;
          const input = e.inputBuffer.getChannelData(0);
          chatVoicePcmChunks.push(new Float32Array(input));
          let peak = 0;
          for (let i = 0; i < input.length; i += 16) {
            const a = Math.abs(input[i]);
            if (a > peak) peak = a;
          }
          renderLiveVoiceWaveBars(Math.round(18 + Math.min(1, peak * 3.8) * 82));
        };

        source.connect(processor);
        processor.connect(silentGain);
        silentGain.connect(ctx.destination);

        chatVoiceStartTs = Date.now();
        const timerEl = document.getElementById('chat-voice-timer');
        if (timerEl) timerEl.textContent = '0:00';
        renderLiveVoiceWaveBars();
        document.getElementById('form-team-chat')?.classList.add('hidden');
        document.getElementById('chat-voice-recording-bar')?.classList.remove('hidden');

        chatVoiceTimerInterval = setInterval(() => {
          const sec = Math.floor((Date.now() - chatVoiceStartTs) / 1000);
          if (timerEl) timerEl.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
          if (sec >= 60) stopAndSendChatVoiceRecording();
        }, 350);
      } catch (err) {
        cleanupChatVoiceHardware();
        const msg = String(err?.name || err?.message || '');
        if (msg.includes('NotAllowed') || msg.includes('Permission')) {
          toast('Accès au micro refusé : autorisez le microphone dans les réglages.', 'error');
        } else {
          toast('Erreur micro : ' + (err?.message || 'vérifiez les permissions audio'), 'error');
        }
      }
    };

    window.cancelChatVoiceRecording = () => {
      chatVoiceCancelled = true;
      chatVoicePcmChunks = [];
      cleanupChatVoiceHardware();
    };

    window.stopAndSendChatVoiceRecording = async () => {
      chatVoiceCancelled = false;
      const chunksCopy = chatVoicePcmChunks.slice();
      const sampleRate = chatVoiceInputRate;
      const elapsedSec = Math.max(1, Math.round((Date.now() - chatVoiceStartTs) / 1000));
      chatVoicePcmChunks = [];
      cleanupChatVoiceHardware();

      if (!chunksCopy.length) {
        return toast('Aucun son capté. Parlez au moins 1 seconde.', 'error');
      }

      const mins = Math.floor(elapsedSec / 60);
      const secs = String(elapsedSec % 60).padStart(2, '0');
      const durationLabel = `${mins}:${secs}`;

      const { blob: wavBlob, wavePeaks } = encodeFloat32SamplesToWavBlob(chunksCopy, sampleRate);
      const instantLocalUrl = URL.createObjectURL(wavBlob);
      const tempRef = `local_audio_${Date.now()}`;
      chatMediaUrlCache.set(tempRef, { url: instantLocalUrl, exp: Date.now() + 24 * 3600 * 1000 });

      // 1) Affichage immédiat (0 ms) dans la conversation avec lecture instantanée
      const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const nowIso = new Date().toISOString();
      const replyPayload = chatReplyTarget ? { ...chatReplyTarget } : null;
      clearChatReplyTarget();

      const optimisticObj = {
        id: msgId,
        kind: 'msg',
        at: nowIso,
        authorId: String(currentProfile.id),
        authorName: currentProfile.nom,
        authorRole: currentProfile.role || 'representant',
        text: '',
        mentions: [],
        ...(replyPayload ? { replyTo: replyPayload } : {}),
        audioRef: tempRef,
        audioDuration: durationLabel,
        wavePeaks
      };

      const optimisticRow = {
        mois_commission: msgId,
        semaine_index: -12,
        representant_nom: JSON.stringify(optimisticObj),
        booke: 0,
        rdv_realise: 0,
        updated_at: nowIso
      };
      _pendingVoiceUploads.set(msgId, optimisticRow);
      kpiHebdoRows.push(optimisticRow);
      buildTeamChatMessagesFromState();
      renderTeamChatFeed(true);

      // 2) Envoi cloud en arrière-plan sans jamais interrompre la lecture locale
      try {
        const uploadedRef = await uploadChatMediaBlob(wavBlob, 'wav', 'audio/wav');
        if (!uploadedRef) {
          kpiHebdoRows = kpiHebdoRows.filter(r => !(Number(r.semaine_index) === -12 && String(r.mois_commission) === msgId));
          buildTeamChatMessagesFromState();
          renderTeamChatFeed(false);
          return toast('Vocal non envoyé : ' + (window._lastChatMediaError || 'réseau indisponible'), 'error');
        }
        chatMediaUrlCache.set(uploadedRef, { url: instantLocalUrl, exp: Date.now() + 24 * 3600 * 1000 });
        optimisticObj.audioRef = uploadedRef;
        optimisticRow.representant_nom = JSON.stringify(optimisticObj);
        const rowIdx = kpiHebdoRows.findIndex(r => Number(r.semaine_index) === -12 && String(r.mois_commission) === msgId);
        if (rowIdx >= 0) kpiHebdoRows[rowIdx].representant_nom = JSON.stringify(optimisticObj);

        const voiceRes = await safeUpsertKpiHebdoRow({
          mois_commission: msgId,
          semaine_index: -12,
          representant_nom: JSON.stringify(optimisticObj),
          booke: 0,
          rdv_realise: 0,
          updated_at: nowIso
        });
        if (voiceRes && voiceRes.error) {
          toast('Vocal non enregistré : ' + (voiceRes.error.message || 'erreur'), 'error');
        }
      } finally {
        _pendingVoiceUploads.delete(msgId);
      }
    };

    // Contrôleur du lecteur vocal WhatsApp (1 seule lecture active à la fois + vitesse 1x / 1.5x / 2x + barre interactive)
    let _activeWaAudioEl = null;
    let _activeWaMsgId = null;
    const _waPlaybackRates = [1, 1.5, 2];

    function fmtAudioSec(sec) {
      if (!isFinite(sec) || sec < 0) return '0:00';
      const s = Math.floor(sec);
      return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    }

    function syncWaPlayerVisuals(msgId, isPlaying) {
      const playIcon = document.getElementById(`wa-play-icon-${msgId}`);
      const pauseIcon = document.getElementById(`wa-pause-icon-${msgId}`);
      if (playIcon) playIcon.classList.toggle('hidden', isPlaying);
      if (pauseIcon) pauseIcon.classList.toggle('hidden', !isPlaying);
    }

    window.toggleWaVoicePlay = (msgId) => {
      const audio = document.getElementById(`wa-audio-el-${msgId}`);
      if (!audio) return;
      if (_activeWaAudioEl && _activeWaAudioEl !== audio) {
        _activeWaAudioEl.pause();
        if (_activeWaMsgId) syncWaPlayerVisuals(_activeWaMsgId, false);
      }
      if (audio.paused) {
        _activeWaAudioEl = audio;
        _activeWaMsgId = msgId;
        audio.play().then(() => syncWaPlayerVisuals(msgId, true)).catch(() => {
          toast('Impossible de lire ce message vocal.', 'error');
        });
      } else {
        audio.pause();
        syncWaPlayerVisuals(msgId, false);
      }
    };

    window.cycleWaVoiceSpeed = (msgId, btnEl) => {
      const audio = document.getElementById(`wa-audio-el-${msgId}`);
      if (!audio) return;
      const cur = audio.playbackRate || 1;
      const idx = _waPlaybackRates.findIndex(r => Math.abs(r - cur) < 0.05);
      const next = _waPlaybackRates[(idx + 1) % _waPlaybackRates.length];
      audio.playbackRate = next;
      if (btnEl) btnEl.textContent = `${next}x`;
    };

    window.seekWaVoiceWave = (event, msgId) => {
      const audio = document.getElementById(`wa-audio-el-${msgId}`);
      const container = event.currentTarget;
      if (!audio || !container || !isFinite(audio.duration) || audio.duration <= 0) return;
      const rect = container.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / Math.max(1, rect.width)));
      audio.currentTime = ratio * audio.duration;
      updateWaVoiceProgress(msgId);
    };

    window.updateWaVoiceProgress = (msgId) => {
      const audio = document.getElementById(`wa-audio-el-${msgId}`);
      const barsWrap = document.getElementById(`wa-wave-${msgId}`);
      const timeEl = document.getElementById(`wa-time-${msgId}`);
      if (!audio || !barsWrap) return;
      const dur = isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
      const cur = audio.currentTime || 0;
      const pct = dur > 0 ? (cur / dur) : 0;
      const isMe = barsWrap.dataset.isme === '1';
      const bars = barsWrap.querySelectorAll('.wa-wave-bar');
      const activeCount = Math.round(pct * bars.length);
      bars.forEach((b, i) => {
        if (i < activeCount) {
          b.style.backgroundColor = '#2e2e30';
        } else {
          b.style.backgroundColor = isMe ? 'rgba(36,36,38,0.25)' : 'rgba(100,116,139,0.38)';
        }
      });
      if (timeEl) {
        timeEl.textContent = cur > 0.05 ? fmtAudioSec(cur) : (timeEl.dataset.defaultDur || fmtAudioSec(dur));
      }
    };

    window.onWaVoiceEnded = (msgId) => {
      syncWaPlayerVisuals(msgId, false);
      const audio = document.getElementById(`wa-audio-el-${msgId}`);
      if (audio) audio.currentTime = 0;
      updateWaVoiceProgress(msgId);
    };

    function renderWhatsAppVoicePlayerHtml(msg, audioUrl, isMe) {
      const mid = esc(msg.id);
      const midJs = escJs(msg.id);
      const defaultPeaks = [28, 52, 74, 42, 86, 96, 62, 38, 70, 92, 50, 34, 78, 98, 66, 46, 84, 58, 40, 76, 52, 36, 60, 30];
      const peaks = Array.isArray(msg.wavePeaks) && msg.wavePeaks.length === 24 ? msg.wavePeaks : defaultPeaks;
      const durLabel = esc(msg.audioDuration || '0:05');
      const timeLabel = esc(formatChatHourOnly(msg.at));
      const playBtnCls = isMe
        ? 'bg-slate-900 text-white shadow-sm'
        : 'bg-indigo-600 text-white hover:bg-indigo-700 shadow-sm';
      const speedPillCls = isMe
        ? 'bg-black/10 hover:bg-black/20 text-slate-900'
        : 'bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-700/90 dark:text-slate-200 border border-slate-200/80 dark:border-slate-600';
      const barIdleColor = isMe ? 'rgba(36,36,38,0.25)' : 'rgba(100,116,139,0.38)';

      const barsHtml = peaks.map(h =>
        `<span class="wa-wave-bar" style="height:${Math.max(20, Math.min(100, Number(h || 40)))}%;background-color:${barIdleColor};"></span>`
      ).join('');

      return `
        <div class="wa-player-wrap">
          <audio id="wa-audio-el-${mid}" preload="metadata" src="${esc(audioUrl)}"
            ontimeupdate="updateWaVoiceProgress('${midJs}')"
            onloadedmetadata="updateWaVoiceProgress('${midJs}')"
            onended="onWaVoiceEnded('${midJs}')"></audio>
          <button type="button" onclick="toggleWaVoicePlay('${midJs}')" aria-label="Lire ou mettre en pause" class="wa-play-btn ${playBtnCls}">
            <svg id="wa-play-icon-${mid}" class="w-4 h-4 translate-x-0.5" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
            <svg id="wa-pause-icon-${mid}" class="hidden w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>
          </button>
          <div class="flex-1 min-w-0 flex flex-col gap-1.5">
            <div id="wa-wave-${mid}" data-isme="${isMe ? '1' : '0'}" onclick="seekWaVoiceWave(event, '${midJs}')" class="wa-wave-bars">
              ${barsHtml}
            </div>
            <div class="flex items-center justify-between gap-2 text-[10px] font-bold tabular-nums leading-none">
              <div class="flex items-center gap-1.5">
                <span id="wa-time-${mid}" data-default-dur="${durLabel}" class="opacity-90">${durLabel}</span>
                <button type="button" onclick="cycleWaVoiceSpeed('${midJs}', this)" title="Changer la vitesse de lecture" class="wa-speed-pill ${speedPillCls}">1x</button>
              </div>
              <span class="opacity-70 font-semibold">${timeLabel}${isMe ? ' ✓✓' : ''}</span>
            </div>
          </div>
        </div>
      `;
    }

    async function postMessageToTeamChat(text, extraMedia = {}) {
      const cleanText = String(text || '').trim();
      const hasPhoto = Boolean(pendingChatPhotoDataUrl);
      const hasAudio = Boolean(extraMedia.audioRef);
      if (!cleanText && !hasPhoto && !hasAudio) return;
      if (!sb || !currentProfile) return;

      const nowIso = new Date().toISOString();
      const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const mentionedNames = extractMentionedNamesFromText(cleanText);
      const replyPayload = chatReplyTarget ? { ...chatReplyTarget } : null;

      let imageRef = '';
      if (hasPhoto) {
        const photoData = pendingChatPhotoDataUrl;
        const sendBtn = document.getElementById('btn-send-chat');
        if (sendBtn) sendBtn.disabled = true;
        toast('📷 Envoi de la photo…');
        try {
          imageRef = await uploadChatMediaBlob(dataUrlToBlob(photoData), 'jpg', 'image/jpeg');
        } finally {
          if (sendBtn) sendBtn.disabled = false;
        }
        if (!imageRef) {
          toast('Photo non envoyée : ' + (window._lastChatMediaError || 'réseau indisponible'), 'error');
          const inp = document.getElementById('chat-message-input');
          if (inp && cleanText && !inp.value) { inp.value = cleanText; autoResizeChatTextarea(); }
          return; // la photo reste en aperçu pour réessayer
        }
        clearPendingChatPhoto();
      }
      clearChatReplyTarget();

      const chatObj = {
        id: msgId,
        kind: 'msg',
        at: nowIso,
        authorId: String(currentProfile.id),
        authorName: currentProfile.nom,
        authorRole: currentProfile.role || 'representant',
        text: cleanText,
        mentions: mentionedNames,
        ...(replyPayload ? { replyTo: replyPayload } : {}),
        ...(imageRef ? { imageRef } : {}),
        ...(hasAudio ? { audioRef: extraMedia.audioRef, audioDuration: extraMedia.audioDuration || '', ...(Array.isArray(extraMedia.wavePeaks) ? { wavePeaks: extraMedia.wavePeaks } : {}) } : {})
      };

      kpiHebdoRows.push({
        mois_commission: msgId,
        semaine_index: -12,
        representant_nom: JSON.stringify(chatObj),
        booke: 0,
        rdv_realise: 0,
        updated_at: nowIso
      });
      buildTeamChatMessagesFromState();
      await resolveChatMediaSignedUrls();
      renderTeamChatFeed(true);

      const res = await safeUpsertKpiHebdoRow({
        mois_commission: msgId,
        semaine_index: -12,
        representant_nom: JSON.stringify(chatObj),
        booke: 0,
        rdv_realise: 0,
        updated_at: nowIso
      });
      if (res && res.error) {
        toast('Erreur lors de l’envoi du message : ' + res.error.message, 'error');
      } else if (mentionedNames && mentionedNames.length > 0) {
        triggerServerMentionWebPush(chatObj, mentionedNames);
      }
    }

    window.deleteTeamChatMessage = async (msgId) => {
      if (!sb || !currentProfile) return;
      const target = teamChatMessages.find(m => String(m.id) === String(msgId));
      if (!target) return;
      const canDelete = currentProfile.role === 'admin' || String(target.authorId) === String(currentProfile.id);
      if (!canDelete) return;

      kpiHebdoRows = kpiHebdoRows.filter(r => !(Number(r.semaine_index) === -12 && String(r.mois_commission) === String(msgId)));
      buildTeamChatMessagesFromState();
      renderTeamChatFeed(false);

      try {
        const filesToRemove = [target.imageRef, target.audioRef]
          .map(r => String(r || ''))
          .filter(r => r.includes('/chat/') && isProofPath(r));
        if (filesToRemove.length) await sb.storage.from(PROOF_BUCKET).remove(filesToRemove);
      } catch (e) {}

      try {
        await sb.from('kpi_hebdo').delete().eq('mois_commission', String(msgId)).eq('semaine_index', -12);
      } catch (e) {}
    };

    window.sendQuickBravoInChat = async (repNom, entNom, montant) => {
      await postMessageToTeamChat(`🔥 Félicitations @${repNom} pour la vente ${entNom} (${fmtMoney0(montant)}) ! 👏`);
    };

    function formatChatDayDividerLabel(isoStr) {
      if (!isoStr) return '';
      try {
        const d = new Date(isoStr);
        const now = new Date();
        const todayStr = localYmd(now);
        const yest = new Date(now);
        yest.setDate(now.getDate() - 1);
        const yestStr = localYmd(yest);
        const msgDayStr = localYmd(d);
        if (msgDayStr === todayStr) return "Aujourd'hui";
        if (msgDayStr === yestStr) return 'Hier';
        const raw = d.toLocaleDateString('fr-CA', { weekday: 'long', day: 'numeric', month: 'long' });
        return raw.charAt(0).toUpperCase() + raw.slice(1);
      } catch (e) {
        return '';
      }
    }

    function formatChatHourOnly(isoStr) {
      if (!isoStr) return '';
      try {
        return new Date(isoStr).toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' });
      } catch (e) {
        return '';
      }
    }

    window.scrollTeamChatToBottom = () => {
      const feed = document.getElementById('chat-messages-feed');
      if (feed) {
        feed.scrollTo({ top: feed.scrollHeight, behavior: 'smooth' });
      }
    };

    window.scrollToQuotedChatMessage = (targetId) => {
      const el = document.getElementById(`chat-item-${String(targetId)}`);
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.add('ring-2', 'ring-indigo-400', 'rounded-2xl', 'transition-all');
      setTimeout(() => el.classList.remove('ring-2', 'ring-indigo-400'), 1800);
    };

    // Glisser vers la droite sur un message (mobile/tactile) pour y répondre directement
    let _chatSwipeStartX = 0;
    let _chatSwipeStartY = 0;
    let _chatSwipeEl = null;

    window.handleChatTouchStart = (e, el) => {
      const t = e.touches && e.touches[0];
      if (!t) return;
      _chatSwipeStartX = t.clientX;
      _chatSwipeStartY = t.clientY;
      _chatSwipeEl = el;
    };

    window.handleChatTouchMove = (e) => {
      if (!_chatSwipeEl) return;
      const t = e.touches && e.touches[0];
      if (!t) return;
      const dx = t.clientX - _chatSwipeStartX;
      const dy = Math.abs(t.clientY - _chatSwipeStartY);
      if (dy > 28) {
        _chatSwipeEl.style.transform = '';
        _chatSwipeEl = null;
        return;
      }
      if (dx > 6 && dx < 72) {
        _chatSwipeEl.style.transform = `translateX(${dx}px)`;
      }
    };

    window.handleChatTouchEnd = (e, msgId) => {
      if (!_chatSwipeEl) return;
      const t = e.changedTouches && e.changedTouches[0];
      const dx = t ? (t.clientX - _chatSwipeStartX) : 0;
      _chatSwipeEl.style.transition = 'transform 0.18s ease';
      _chatSwipeEl.style.transform = '';
      setTimeout(() => { if (_chatSwipeEl) _chatSwipeEl.style.transition = ''; }, 200);
      _chatSwipeEl = null;
      if (dx >= 46) {
        setChatReplyTarget(msgId);
      }
    };

    const CHAT_SENDER_COLORS = [
      'text-indigo-700 dark:text-indigo-300',
      'text-emerald-700 dark:text-emerald-300',
      'text-sky-700 dark:text-sky-300',
      'text-amber-700 dark:text-amber-300',
      'text-purple-700 dark:text-purple-300',
      'text-rose-700 dark:text-rose-300'
    ];

    function getWaSenderColorClass(name) {
      const str = String(name || '');
      let hash = 0;
      for (let i = 0; i < str.length; i++) {
        hash = ((hash << 5) - hash) + str.charCodeAt(i);
        hash |= 0;
      }
      return CHAT_SENDER_COLORS[Math.abs(hash) % CHAT_SENDER_COLORS.length];
    }


    // =========================================================================
    // AVATARS & COULEURS D'ÉQUIPE
