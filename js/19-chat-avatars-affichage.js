    // =========================================================================
    function getChatAvatarInitials(name) {
      const parts = String(name || '?').trim().split(/[\s-]+/).filter(Boolean);
      if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
      return String(name || '?').trim().slice(0, 2).toUpperCase();
    }

    function getChatAvatarBgHex(name) {
      const palette = ['#4f46e5', '#059669', '#d97706', '#0284c7', '#7c3aed', '#e11d48', '#0d9488'];
      const s = String(name || '');
      let h = 0;
      for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
      return palette[h % palette.length];
    }

    function renderTeamChatFeed(scrollToBottom = false) {
      const feed = document.getElementById('chat-messages-feed');
      if (!feed) return;
      const isAdminUser = currentProfile?.role === 'admin';

      const subEl = document.getElementById('wa-chat-members-subtitle');
      if (subEl) {
        const names = getMentionableTeamMembers().map(m => m.nom.split(' ')[0]);
        subEl.textContent = names.length ? names.join(', ') : 'Équipe Korpo • En direct';
      }

      const list = chatSalesOnlyMode
        ? teamChatMessages.filter(m => m.kind === 'sale')
        : teamChatMessages;

      if (!list.length) {
        feed.innerHTML = `
          <div class="py-16 text-center space-y-2">
            <div class="inline-block px-4 py-2 rounded-2xl bg-white dark:bg-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700">
              Aucun message pour le moment. Écrivez ci-dessous ou envoyez un vocal !
            </div>
          </div>
        `;
        return;
      }

      const prevSeenCutoff = window._chatOpenedPrevSeenTs || '';
      let insertedUnreadDivider = false;
      let lastDayKey = '';

      const olderBannerHtml = (!window._chatShowAllHistory && Number(window._chatHiddenOlderCount || 0) > 0)
        ? `<div class="text-center py-2"><button type="button" onclick="window._chatShowAllHistory = true; buildTeamChatMessagesFromState(); renderTeamChatFeed(false);" class="px-3.5 py-1.5 text-[11px] font-bold rounded-full bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-slate-700 shadow-2xs hover:bg-indigo-50 transition cursor-pointer">⬆️ Charger les ${window._chatHiddenOlderCount} message(s) plus ancien(s)</button></div>`
        : '';

      feed.innerHTML = olderBannerHtml + list.map((m, idx) => {
        const isMe = String(m.authorId) === String(currentProfile?.id);
        const canDel = isAdminUser || (m.kind === 'msg' && isMe);
        const isMentionedMe = isCurrentUserMentionedInMsg(m);

        let dayDividerHtml = '';
        const dayKey = m.at ? localYmd(new Date(m.at)) : '';
        if (dayKey && dayKey !== lastDayKey) {
          lastDayKey = dayKey;
          dayDividerHtml = `
            <div class="flex items-center justify-center my-2.5">
              <span class="px-3 py-0.5 text-[10.5px] font-bold rounded-full bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                ${esc(formatChatDayDividerLabel(m.at))}
              </span>
            </div>
          `;
        }

        let unreadDividerHtml = '';
        if (!insertedUnreadDivider && prevSeenCutoff && !isMe && String(m.at || '') > prevSeenCutoff) {
          insertedUnreadDivider = true;
          unreadDividerHtml = `
            <div id="chat-unread-divider" class="flex items-center justify-center my-2.5">
              <span class="px-3 py-0.5 text-[10.5px] font-extrabold rounded-full bg-indigo-600 text-white shadow-2xs">
                Nouveaux messages
              </span>
            </div>
          `;
        }

        // CARTE DE NOUVELLE VENTE (2 LIGNES PROPRES, NON TRONQUÉES)
        if (m.kind === 'sale') {
          const sd = m.saleData || {};
          const localSaleMatch = (isAdminUser || isMe)
            ? ((state.mesVentes || []).find(v => String(v.id) === String(sd.saleId)) || (state.ventes || []).find(v => String(v.id) === String(sd.saleId)))
            : null;
          const resolvedLocalCli = localSaleMatch
            ? (localSaleMatch.client_nom || state.clients.find(c => String(c.id) === String(localSaleMatch.client_id))?.nom || '')
            : '';
          const displayCli = (isAdminUser || isMe)
            ? ((resolvedLocalCli && resolvedLocalCli !== 'Client confidentiel') ? resolvedLocalCli : (sd.clientNom && sd.clientNom !== 'Client confidentiel' ? sd.clientNom : ''))
            : '';
          const showClient = Boolean(displayCli);
          return dayDividerHtml + unreadDividerHtml + `
            <div id="chat-item-${esc(m.id)}" ontouchstart="handleChatTouchStart(event, this)" ontouchmove="handleChatTouchMove(event)" ontouchend="handleChatTouchEnd(event, '${escJs(m.id)}')" class="my-2 flex justify-center">
              <div class="chat-sale-pill w-full max-w-[96%] sm:max-w-md px-3.5 py-2.5 flex flex-col gap-1.5 text-xs shadow-2xs">
                <div class="flex items-center justify-between gap-2 w-full">
                  <div class="flex items-center gap-1.5 min-w-0 flex-wrap">
                    <span class="text-sm shrink-0">💵</span>
                    <strong class="font-extrabold text-slate-900 dark:text-white">${esc(sd.repNom || m.authorName)}</strong>
                    <span class="text-slate-400">•</span>
                    <span class="font-bold text-indigo-700 dark:text-indigo-300">${esc(sd.entNom || '')}</span>
                    ${showClient ? `<span class="text-slate-500 dark:text-slate-400">(${esc(displayCli)})</span>` : ''}
                  </div>
                  <span class="text-[10.5px] text-slate-400 tabular-nums shrink-0">${esc(formatChatHourOnly(m.at))}</span>
                </div>
                <div class="flex items-center justify-between gap-2 w-full pt-0.5 border-t border-emerald-200/40 dark:border-emerald-500/20">
                  <strong class="text-sm font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">${fmtMoney(sd.valeur)}</strong>
                  <div class="flex items-center gap-2 shrink-0">
                    <button type="button" onclick="setChatReplyTarget('${escJs(m.id)}')" class="text-[11px] font-bold text-indigo-600 dark:text-indigo-300 hover:underline cursor-pointer">Répondre</button>
                    ${!isMe ? `<button type="button" onclick="sendQuickBravoInChat('${escJs(sd.repNom || m.authorName)}', '${escJs(sd.entNom || '')}', ${Number(sd.valeur || 0)})" class="px-2.5 py-0.5 text-[10.5px] font-extrabold rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 transition cursor-pointer">👏 Bravo</button>` : ''}
                  </div>
                </div>
              </div>
            </div>
          `;
        }

        const prevMsg = idx > 0 ? list[idx - 1] : null;
        const prevDayKey = prevMsg?.at ? localYmd(new Date(prevMsg.at)) : '';
        const isGroupedWithPrev = prevMsg && prevMsg.kind === 'msg' && String(prevMsg.authorId) === String(m.authorId) && prevDayKey === dayKey && !unreadDividerHtml && !dayDividerHtml;

        const nextMsg = idx < list.length - 1 ? list[idx + 1] : null;
        const nextDayKey = nextMsg?.at ? localYmd(new Date(nextMsg.at)) : '';
        const isGroupedWithNext = nextMsg && nextMsg.kind === 'msg' && String(nextMsg.authorId) === String(m.authorId) && nextDayKey === dayKey;

        const groupRadiusCls = (isGroupedWithPrev && isGroupedWithNext)
          ? 'is-grouped-mid'
          : (isGroupedWithPrev ? 'is-grouped-bot' : (isGroupedWithNext ? 'is-grouped-top' : ''));

        const isAuthorAdmin = m.authorRole === 'admin';
        const senderColor = getWaSenderColorClass(m.authorName);
        const formattedBody = m.text ? formatChatMessageWithMentions(m.text, isMe) : '';
        const imgUrl = getChatMediaUrl(m.imageRef);
        const audioUrl = getChatMediaUrl(m.audioRef);

        const quotedHtml = m.replyTo ? `
          <div onclick="scrollToQuotedChatMessage('${escJs(m.replyTo.id)}')" class="mb-1.5 px-2.5 py-1.5 rounded-xl text-[11px] cursor-pointer border-l-3 ${isMe ? 'bg-black/5 border-l-slate-900 text-slate-700' : 'bg-slate-100 dark:bg-slate-800/90 border-l-indigo-500 text-slate-600 dark:text-slate-300'}">
            <div class="font-extrabold truncate">${esc(m.replyTo.authorName || '')}</div>
            <div data-emoji class="truncate opacity-90">${esc(m.replyTo.snippet || '')}</div>
          </div>
        ` : '';

        const photoHtml = imgUrl ? `
          <div class="${m.text ? 'mb-1.5' : 'mb-0.5'}">
            <img src="${esc(imgUrl)}" alt="Photo" onclick="openChatImageLightbox('${escJs(imgUrl)}')" class="max-h-56 w-auto rounded-xl object-cover cursor-pointer hover:opacity-95 transition" />
          </div>
        ` : '';

        const audioHtml = audioUrl
          ? renderWhatsAppVoicePlayerHtml(m, audioUrl, isMe)
          : chatMediaPendingHtml(m.audioRef, 'Vocal');

        const bubbleClass = isMe
          ? `chat-bubble-out ${groupRadiusCls}`
          : `chat-bubble-in ${groupRadiusCls} ${isMentionedMe ? 'ring-2 ring-amber-400' : ''}`;

        const avatarHtml = !isMe
          ? (!isGroupedWithPrev
              ? `<span class="chat-avatar-dot" style="background-color: ${getChatAvatarBgHex(m.authorName)};${photoAuteurCss(m)}" title="${esc(m.authorName)}">${esc(getChatAvatarInitials(m.authorName))}</span>`
              : `<span class="chat-avatar-spacer"></span>`)
          : '';


        return dayDividerHtml + unreadDividerHtml + `
          <div id="chat-item-${esc(m.id)}" ondblclick="setChatReplyTarget('${escJs(m.id)}')" ontouchstart="handleChatTouchStart(event, this)" ontouchmove="handleChatTouchMove(event)" ontouchend="handleChatTouchEnd(event, '${escJs(m.id)}')" class="group flex items-end gap-2 ${isMe ? 'justify-end' : 'justify-start'} ${isGroupedWithPrev ? 'mt-[2px]' : 'mt-2.5'}">
            ${avatarHtml}
            <div class="flex flex-col ${isMe ? 'items-end' : 'items-start'} max-w-[82%] sm:max-w-[74%]">
              <div class="w-fit max-w-full px-3.5 py-2 text-[13.5px] leading-snug break-words text-left flex flex-col items-start ${bubbleClass}">
                ${!isMe && !isGroupedWithPrev ? `
                  <div class="flex items-center justify-start gap-1.5 mb-1 w-full">
                    <span class="text-[11px] font-extrabold ${senderColor}">${esc(m.authorName)}</span>
                    ${isAuthorAdmin ? '<span class="text-[9.5px] font-bold text-slate-400">Admin</span>' : ''}
                    ${isMentionedMe ? '<span class="px-1.5 py-0.2 text-[9px] font-extrabold rounded bg-amber-200 text-amber-950">@Vous</span>' : ''}
                  </div>
                ` : ''}
                ${quotedHtml}
                ${photoHtml || chatMediaPendingHtml(m.imageRef, 'Photo')}
                ${audioHtml}
                ${formattedBody ? `<div data-emoji class="whitespace-pre-wrap text-left w-full">${formattedBody}</div>` : ''}
                ${!(audioUrl && !formattedBody && !imgUrl) ? `
                  <div class="flex items-center justify-end gap-1 mt-1 text-[10px] opacity-75 tabular-nums select-none w-full">
                    <span>${esc(formatChatHourOnly(m.at))}</span>
                    ${isMe ? '<span>✓✓</span>' : ''}
                  </div>
                ` : ''}
              </div>
              <div class="flex items-center ${isMe ? 'justify-end' : 'justify-start'} gap-2 mt-0.5 px-1 text-[10.5px] text-slate-400">
                <button type="button" onclick="setChatReplyTarget('${escJs(m.id)}')" class="hover:text-indigo-600 dark:hover:text-indigo-300 font-semibold transition cursor-pointer">Répondre</button>
                ${canDel ? `<button type="button" onclick="deleteTeamChatMessage('${escJs(m.id)}')" class="hover:text-rose-600 transition cursor-pointer">Supprimer</button>` : ''}
              </div>
            </div>
          </div>
        `;
      }).join('');

      if (scrollToBottom) {
        const unreadDiv = document.getElementById('chat-unread-divider');
        if (unreadDiv) {
          unreadDiv.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } else {
          feed.scrollTop = feed.scrollHeight;
        }
      }
    }

    // Autocomplétion @Nom dans la zone de saisie du chat
    function hideMentionAutocomplete() {
      const box = document.getElementById('chat-mention-autocomplete');
      if (box) box.classList.add('hidden');
      mentionAcCandidates = [];
      mentionAcSelectedIndex = 0;
    }

    function renderMentionAutocompleteList() {
      const box = document.getElementById('chat-mention-autocomplete');
      const listEl = document.getElementById('chat-mention-autocomplete-list');
      if (!box || !listEl) return;
      if (!mentionAcCandidates.length) {
        hideMentionAutocomplete();
        return;
      }
      listEl.innerHTML = mentionAcCandidates.map((m, idx) => `
        <button type="button" onmousedown="event.preventDefault(); applyMentionAutocomplete(${idx});" class="w-full px-3.5 py-2 text-left text-xs flex items-center justify-between gap-2 transition ${idx === mentionAcSelectedIndex ? 'bg-indigo-50 text-indigo-900 font-extrabold' : 'hover:bg-slate-50 text-slate-700 font-semibold'}">
          <span class="flex items-center gap-2">
            <span class="w-6 h-6 rounded-full bg-indigo-600 text-white text-[10px] font-extrabold flex items-center justify-center" style="${photoRepCss(m.nom)}">${esc(m.nom.slice(0, 2).toUpperCase())}</span>
            <span>@${esc(m.nom)}</span>
          </span>
          <span class="text-[10px] text-slate-400">${m.role === 'admin' ? 'Admin' : 'Rep'}</span>
        </button>
      `).join('');
      box.classList.remove('hidden');
    }

    window.applyMentionAutocomplete = (idx) => {
      const input = document.getElementById('chat-message-input');
      const chosen = mentionAcCandidates[idx];
      if (!input || !chosen) return;
      const curPos = input.selectionStart ?? input.value.length;
      const before = input.value.slice(0, curPos);
      const after = input.value.slice(curPos);
      const replacedBefore = before.replace(/@([A-Za-zÀ-ÖØ-öø-ÿ0-9_-]*)$/, `@${chosen.nom} `);
      input.value = replacedBefore + after;
      const newPos = replacedBefore.length;
      input.focus();
      input.setSelectionRange(newPos, newPos);
      autoResizeChatTextarea();
      hideMentionAutocomplete();
    };

    window.insertAtSymbolInChat = () => {
      const input = document.getElementById('chat-message-input');
      if (!input) return;
      const needsSpace = input.value.length > 0 && !/\s$/.test(input.value);
      input.value += (needsSpace ? ' @' : '@');
      input.focus();
      autoResizeChatTextarea();
      input.dispatchEvent(new Event('input'));
    };

    const chatInputEl = document.getElementById('chat-message-input');
    if (chatInputEl) {
      chatInputEl.addEventListener('input', () => {
        autoResizeChatTextarea();
        const curPos = chatInputEl.selectionStart ?? chatInputEl.value.length;
        const before = chatInputEl.value.slice(0, curPos);
        const match = before.match(/(?:^|\s)@([A-Za-zÀ-ÖØ-öø-ÿ0-9_-]*)$/);
        if (!match) {
          hideMentionAutocomplete();
          return;
        }
        const queryNorm = normalizeMentionStr(match[1]);
        const members = getMentionableTeamMembers();
        mentionAcCandidates = members.filter(m =>
          !queryNorm || normalizeMentionStr(m.nom).includes(queryNorm)
        );
        mentionAcSelectedIndex = 0;
        renderMentionAutocompleteList();
      });

      chatInputEl.addEventListener('keydown', (e) => {
        if (mentionAcCandidates.length) {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            mentionAcSelectedIndex = (mentionAcSelectedIndex + 1) % mentionAcCandidates.length;
            renderMentionAutocompleteList();
            return;
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            mentionAcSelectedIndex = (mentionAcSelectedIndex - 1 + mentionAcCandidates.length) % mentionAcCandidates.length;
            renderMentionAutocompleteList();
            return;
          } else if (e.key === 'Enter' || e.key === 'Tab') {
            e.preventDefault();
            applyMentionAutocomplete(mentionAcSelectedIndex);
            return;
          } else if (e.key === 'Escape') {
            e.stopPropagation();
            hideMentionAutocomplete();
            return;
          }
        }
        // Envoyer avec Entrée (Shift+Entrée pour sauter une ligne)
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          document.getElementById('form-team-chat')?.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
        }
      });

      chatInputEl.addEventListener('blur', () => {
        setTimeout(hideMentionAutocomplete, 150);
      });
    }

    // Bouton cloche @mentions dans le header
    const mentionBellBtn = document.getElementById('btn-chat-mention-notif');
    const mentionDropdown = document.getElementById('chat-mention-notif-dropdown');
    if (mentionBellBtn && mentionDropdown) {
      mentionBellBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        document.getElementById('admin-notif-dropdown')?.classList.add('hidden');
        document.getElementById('user-menu-dropdown')?.classList.add('hidden');
        mentionDropdown.classList.toggle('hidden');
      });
      document.addEventListener('click', (e) => {
        if (!mentionDropdown.contains(e.target) && !mentionBellBtn.contains(e.target)) {
          mentionDropdown.classList.add('hidden');
        }
      });
    }

    let refreshingChatNow = false;
    window.refreshTeamChatMessages = async (forceScroll = false) => {
      if (!sb || !currentProfile || refreshingChatNow) return;
      // Ne jamais reconstruire le DOM pendant qu'un message vocal est en cours d'écoute
      if (_activeWaAudioEl && !_activeWaAudioEl.paused) return;
      refreshingChatNow = true;
      try {
        const prevSig = chatFeedSignature();
        const rows = await fetchAllRows(() =>
          sb.from('kpi_hebdo').select('*').in('semaine_index', [-12, -14, -15, -16]).order('id')
        );
        const chatRowsOnly = rows.filter(r => Number(r.semaine_index) === -12);
        const fetchedIds = new Set(chatRowsOnly.map(r => String(r.mois_commission)));
        const pendingRows = Array.from(_pendingVoiceUploads.values()).filter(r => !fetchedIds.has(String(r.mois_commission)));
        kpiHebdoRows = [
          ...(kpiHebdoRows || []).filter(r => ![-12, -14, -15, -16].includes(Number(r.semaine_index))),
          ...rows,
          ...pendingRows
        ];
        rows.forEach(r => {
          if (Number(r.semaine_index) === -16 && r.mois_commission && r.representant_nom) {
            try {
              const parsedDaily = JSON.parse(r.representant_nom);
              const dKey = String(r.mois_commission);
              if (parsedDaily && typeof parsedDaily === 'object') {
                const locD = dailyRdvLogsStore[dKey];
                if (!locD || !locD.updatedAt || (parsedDaily.updatedAt && parsedDaily.updatedAt >= locD.updatedAt)) {
                  dailyRdvLogsStore[dKey] = parsedDaily;
                  saveDailyRdvLogsStore();
                  renderDailyRdvTrackerCard();
                }
              }
            } catch (e) {}
          }
          if (Number(r.semaine_index) === -14 && r.mois_commission === 'red_phone_cfg' && r.representant_nom) {
            try {
              const parsedRp = JSON.parse(r.representant_nom);
              if (parsedRp && typeof parsedRp === 'object') {
                redPhoneConfig = { ...redPhoneConfig, ...parsedRp };
                lsSet('korpo_red_phone_cfg_v1', JSON.stringify(redPhoneConfig));
                syncRedPhoneUI();
              }
            } catch (e) {}
          }
        });
        checkIncomingRedPhoneAlerts();
        buildTeamChatMessagesFromState();
        await resolveChatMediaSignedUrls();
        const nextSig = chatFeedSignature();
        // Ne redessiner le fil que si de nouveaux messages/médias sont arrivés (et qu'aucun audio ne joue)
        if (nextSig !== prevSig && !(_activeWaAudioEl && !_activeWaAudioEl.paused)) {
          renderTeamChatFeed(forceScroll);
        }
      } catch (e) {
        console.warn('Actualisation canal:', e.message);
      } finally {
        refreshingChatNow = false;
      }
    };

    function subscribeToTeamChatRealtime() {
      if (!sb || !currentProfile) return;
      buildTeamChatMessagesFromState();
      resolveChatMediaSignedUrls().then(() => renderTeamChatFeed(true));

      if (!chatRealtimeChannel) {
        chatRealtimeChannel = sb
          .channel('korpo-team-chat-' + Date.now())
          .on('postgres_changes', { event: '*', schema: 'public', table: 'kpi_hebdo' }, async (payload) => {
            const sIdx = Number(payload?.new?.semaine_index ?? payload?.old?.semaine_index);
            if (sIdx === -12 || sIdx === -14 || sIdx === -15 || sIdx === -16) {
              await refreshTeamChatMessages(activeChatTabOpen);
            }
          })
          .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'ventes' }, async () => {
            await refreshTeamChatMessages(activeChatTabOpen);
          })
          .subscribe((status) => {
            if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
              chatRealtimeChannel = null;
            }
          });
      }

      if (!chatPollingTimer) {
        // Chaque relecture télécharge tout le chat : souvent quand il est ouvert, rarement sinon, jamais en arrière-plan
        let derniere = Date.now();
        chatPollingTimer = setInterval(() => {
          if (document.hidden || Date.now() - derniere < (activeChatTabOpen ? 4000 : 30000)) return;
          derniere = Date.now();
          if (!chatRealtimeChannel) subscribeToTeamChatRealtime();
          refreshTeamChatMessages(activeChatTabOpen);
        }, 4000);
      }
      if (!window._chatAutoFocusBound) {
        window._chatAutoFocusBound = true;
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            refreshTeamChatMessages(activeChatTabOpen);
          }
        });
        window.addEventListener('focus', () => {
          refreshTeamChatMessages(activeChatTabOpen);
        });
      }
    }

    const KORPO_CHAT_EMOJIS = [
      '🔥', '💰', '💵', '🏆', '👏', '🎉', '🚀', '💪',
      '👑', '⭐', '💯', '🤝', '📈', '💎', '⚡', '🎯',
      '😀', '😂', '🥳', '😎', '🤩', '🙌', '👍', '❤️',
      '✅', '📞', '📅', '🏠', '❄️', '☀️', '👀', '🙏'
    ];

    function initChatEmojiPicker() {
      const grid = document.getElementById('chat-emoji-grid');
      if (!grid || grid.dataset.ready) return;
      grid.dataset.ready = '1';
      grid.innerHTML = KORPO_CHAT_EMOJIS.map(em => `
        <button type="button" onclick="insertEmojiInChat('${escJs(em)}')" class="w-8 h-8 rounded-lg hover:bg-slate-100 active:scale-90 flex items-center justify-center transition">
          ${em}
        </button>
      `).join('');
    }

    window.toggleChatEmojiPicker = (forceState) => {
      const picker = document.getElementById('chat-emoji-picker');
      if (!picker) return;
      initChatEmojiPicker();
      hideMentionAutocomplete();
      const show = typeof forceState === 'boolean' ? forceState : picker.classList.contains('hidden');
      picker.classList.toggle('hidden', !show);
    };

    window.insertEmojiInChat = (emoji) => {
      const input = document.getElementById('chat-message-input');
      if (!input) return;
      const start = input.selectionStart ?? input.value.length;
      const end = input.selectionEnd ?? input.value.length;
      input.value = input.value.slice(0, start) + emoji + input.value.slice(end);
      const nextPos = start + emoji.length;
      input.focus();
      input.setSelectionRange(nextPos, nextPos);
      autoResizeChatTextarea();
    };

    document.addEventListener('click', (e) => {
      const picker = document.getElementById('chat-emoji-picker');
      const btn = document.getElementById('btn-toggle-chat-emoji');
      if (picker && !picker.classList.contains('hidden') && !picker.contains(e.target) && (!btn || !btn.contains(e.target))) {
        picker.classList.add('hidden');
      }
    });

    document.getElementById('form-team-chat')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      hideMentionAutocomplete();
      toggleChatEmojiPicker(false);
      const input = document.getElementById('chat-message-input');
      if (!input) return;
      const val = input.value.trim();
      if (!val && !pendingChatPhotoDataUrl) return;
      input.value = '';
      autoResizeChatTextarea();
      await postMessageToTeamChat(val);
    });

    // CHARGEMENT SUPABASE (VENTES & COMMISSIONS)
