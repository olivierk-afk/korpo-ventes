    // =========================================================================
    // SYSTÈME DE NOTIFICATIONS EN TEMPS RÉEL + SECOURS AUTOMATIQUE (ADMIN)
    // =========================================================================
    let realtimeVentesChannel = null;
    let adminPollingTimer = null;
    let knownPendingSaleIds = new Set();
    let hasInitializedPendingBaseline = false;
    let sharedAudioCtx = null;

    function unlockAudioContext() {
      try {
        if (!sharedAudioCtx) {
          sharedAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
        }
        if (sharedAudioCtx.state === 'suspended') {
          sharedAudioCtx.resume();
        }
      } catch (e) {}
    }
    document.addEventListener('click', unlockAudioContext, { once: false, passive: true });

    function playNotificationChime() {
      try {
        const ctx = sharedAudioCtx || new (window.AudioContext || window.webkitAudioContext)();
        if (ctx.state === 'suspended') ctx.resume();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, ctx.currentTime);
        osc.frequency.setValueAtTime(1174.66, ctx.currentTime + 0.12);
        gain.gain.setValueAtTime(0.15, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.48);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.48);
      } catch (e) {}
    }

    function sendBrowserPushNotification(title, body) {
      if (!isMentionPushCurrentlyEnabled()) return;
      if (korpoSwRegistration && typeof korpoSwRegistration.showNotification === 'function') {
        korpoSwRegistration.showNotification(title, {
          body,
          tag: 'korpo-new-sale',
          renotify: true,
          data: { url: './' }
        }).catch(() => {});
        return;
      }
      if (Notification.permission === 'granted') {
        const n = new Notification(title, { body, tag: 'korpo-new-sale' });
        n.onclick = () => {
          window.focus();
          goToPendingSales();
          n.close();
        };
      }
    }

    function renderUnifiedBellNotifications() {
      if (!currentProfile) return;
      const isAdmin = currentProfile.role === 'admin';
      const wrapper = document.getElementById('admin-notif-wrapper');
      const badge = document.getElementById('admin-notif-badge');
      const listEl = document.getElementById('admin-notif-list');
      const banner = document.getElementById('admin-pending-banner');
      const markAllBtn = document.getElementById('btn-mark-all-mentions-bell');
      const pendingFooterBtn = document.getElementById('btn-notif-footer-pending');
      if (!wrapper || !badge || !listEl) return;

      wrapper.classList.remove('hidden');

      const myMentions = (typeof teamChatMessages !== 'undefined' ? teamChatMessages : [])
        .filter(m => isCurrentUserMentionedInMsg(m))
        .sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
      const unreadMentions = myMentions.filter(m => !readMentionIds.has(String(m.id)));

      const recentRedCalls = isAdmin ? getRecentRedPhoneCallsForAdmin() : [];
      const unreadRedCalls = recentRedCalls.filter(c => !seenRedPhoneCallIds.has(String(c.id)));

      const pendingSales = isAdmin
        ? (state.ventes || [])
            .filter(v => v.statut_depot === 'a_confirmer')
            .sort((a, b) => (b.created_at || b.date_vente || '').localeCompare(a.created_at || a.date_vente || ''))
        : [];

      const leadsArrives = isAdmin && window.korpoLeadsArrives ? window.korpoLeadsArrives() : [];

      const totalBadgeCount = unreadMentions.length + pendingSales.length + unreadRedCalls.length + leadsArrives.length;
      if (totalBadgeCount > 0) {
        badge.textContent = totalBadgeCount > 99 ? '99+' : String(totalBadgeCount);
        badge.classList.remove('hidden');
      } else {
        badge.classList.add('hidden');
      }

      if (markAllBtn) markAllBtn.classList.toggle('hidden', unreadMentions.length === 0);
      if (pendingFooterBtn) pendingFooterBtn.classList.toggle('hidden', !(isAdmin && pendingSales.length > 0));

      if (isAdmin && pendingSales.length > 0) {
        if (banner) {
          banner.classList.remove('hidden');
          const latest = pendingSales[0];
          const repN = state.representants.find(r => r.id === latest.representant_id)?.nom || 'Un représentant';
          const entN = state.entreprises.find(e => e.id === latest.entreprise_id)?.nom || '';
          const cliN = state.clients.find(c => c.id === latest.client_id)?.nom || '';
          document.getElementById('admin-pending-banner-title').textContent = `${pendingSales.length} vente(s) en attente de confirmation`;
          document.getElementById('admin-pending-banner-desc').textContent = `Dernière : ${repN} • ${entN} — ${cliN} (${fmtMoney(latest.valeur)})`;
        }
      } else if (banner) {
        banner.classList.add('hidden');
      }

      const subParts = [];
      if (unreadMentions.length > 0) subParts.push(`${unreadMentions.length} mention(s) @`);
      if (isAdmin && pendingSales.length > 0) subParts.push(`${pendingSales.length} vente(s) à confirmer`);
      if (leadsArrives.length > 0) subParts.push(`${leadsArrives.length} lead(s) à voir`);
      document.getElementById('admin-notif-subtitle').textContent = subParts.length
        ? subParts.join(' • ')
        : 'Aucune nouvelle notification';

      const sectionsHtml = [];

      if (leadsArrives.length > 0) {
        sectionsHtml.push(`
          <div class="px-3.5 py-2 bg-amber-50/80 text-[10px] font-extrabold uppercase tracking-wider text-amber-900 flex items-center justify-between">
            <span>🗂️ Pipeline</span>
            <span>${leadsArrives.length} à voir</span>
          </div>
          ${leadsArrives.slice(0, 8).map(l => `
              <button type="button" onclick="ouvrirLeadPipeline('${escJs(l.id)}')" class="w-full text-left p-3.5 hover:bg-indigo-50/60 transition flex items-start justify-between gap-3">
                <div class="min-w-0 space-y-0.5">
                  <div class="flex items-center gap-1.5">
                    <span class="text-xs font-extrabold text-slate-900">${esc(l.entreprise)}</span>
                    <span class="text-[10px] text-slate-400">• ${esc(formatChatTime(l.historique.at(-1).le))}</span>
                  </div>
                  <div class="text-xs text-slate-700 line-clamp-2 break-words">${esc(l.historique.at(-1).texte || '')}</div>
                </div>
                <span class="text-[11px] font-bold text-indigo-600 shrink-0">Voir →</span>
              </button>
            `).join('')}
        `);
      }

      if (isAdmin && recentRedCalls.length > 0) {
        sectionsHtml.push(`
          <div class="px-3.5 py-2 bg-rose-50 text-[10px] font-extrabold uppercase tracking-wider text-rose-800 flex items-center justify-between">
            <span>☎️ Appels Directeur (Téléphone Rouge)</span>
            <span>${recentRedCalls.length} récent(s)</span>
          </div>
          ${recentRedCalls.slice(0, 6).map(c => {
            const isFresh = !seenRedPhoneCallIds.has(String(c.id));
            return `
              <div class="p-3.5 ${isFresh ? 'bg-rose-50/60' : ''} flex items-start justify-between gap-3">
                <div class="min-w-0 space-y-0.5">
                  <div class="flex items-center gap-1.5">
                    ${isFresh ? '<span class="w-2 h-2 rounded-full bg-rose-600 shrink-0"></span>' : ''}
                    <span class="text-xs font-extrabold text-rose-900">☎️ ${esc(c.repNom)}</span>
                    <span class="text-[10px] text-slate-400">• ${esc(formatChatTime(c.at))}</span>
                  </div>
                  <div class="text-xs text-slate-700 break-words">${esc(c.reason || 'Aide closing deal')}</div>
                </div>
                ${isFresh ? `<button type="button" onclick="seenRedPhoneCallIds.add('${escJs(c.id)}'); lsSet('korpo_seen_red_calls_v1', JSON.stringify(Array.from(seenRedPhoneCallIds).slice(-60))); renderUnifiedBellNotifications();" class="px-2.5 py-1 text-[10px] font-bold bg-rose-600 text-white rounded-lg shrink-0 cursor-pointer">Vu ✓</button>` : ''}
              </div>
            `;
          }).join('')}
        `);
      }

      if (myMentions.length > 0) {
        sectionsHtml.push(`
          <div class="px-3.5 py-2 bg-indigo-50/70 text-[10px] font-extrabold uppercase tracking-wider text-indigo-900 flex items-center justify-between">
            <span>💬 Mentions (@${esc(currentProfile.nom)})</span>
            <span>${unreadMentions.length} non lue(s)</span>
          </div>
          ${myMentions.slice(0, 12).map(m => {
            const isUnread = !readMentionIds.has(String(m.id));
            return `
              <button type="button" onclick="jumpToChatMessage('${escJs(m.id)}')" class="w-full text-left p-3.5 hover:bg-indigo-50/60 transition flex items-start justify-between gap-3 ${isUnread ? 'bg-indigo-50/40' : ''}">
                <div class="min-w-0 space-y-0.5">
                  <div class="flex items-center gap-1.5">
                    ${isUnread ? '<span class="w-2 h-2 rounded-full bg-indigo-600 shrink-0"></span>' : ''}
                    <span class="text-xs font-extrabold text-slate-900">${esc(m.authorName)}</span>
                    <span class="text-[10px] text-slate-400">• ${esc(formatChatTime(m.at))}</span>
                  </div>
                  <div class="text-xs text-slate-700 line-clamp-2 break-words">${esc(m.text || '')}</div>
                </div>
                <span class="text-[11px] font-bold text-indigo-600 shrink-0">Voir →</span>
              </button>
            `;
          }).join('')}
        `);
      }

      if (isAdmin && pendingSales.length > 0) {
        sectionsHtml.push(`
          <div class="px-3.5 py-2 bg-amber-50/80 text-[10px] font-extrabold uppercase tracking-wider text-amber-900 flex items-center justify-between">
            <span>💵 Ventes à confirmer</span>
            <span>${pendingSales.length} dossier(s)</span>
          </div>
          ${pendingSales.slice(0, 10).map(v => {
            const repN = state.representants.find(r => r.id === v.representant_id)?.nom || '—';
            const entN = state.entreprises.find(e => e.id === v.entreprise_id)?.nom || '—';
            const cliN = state.clients.find(c => c.id === v.client_id)?.nom || '—';
            return `
              <div class="p-3.5 hover:bg-slate-50 transition flex items-start justify-between gap-3">
                <div class="min-w-0">
                  <div class="flex items-center gap-1.5">
                    <span class="text-xs font-extrabold text-slate-900">${esc(repN)}</span>
                    <span class="text-[10px] text-slate-400">• ${esc(v.date_vente)}</span>
                  </div>
                  <div class="text-xs font-semibold text-slate-700 truncate mt-0.5">${esc(entN)} — ${esc(cliN)}</div>
                  <div class="text-xs font-extrabold text-indigo-600 tabular-nums mt-0.5">${fmtMoney(v.valeur)}</div>
                </div>
                <div class="flex flex-col gap-1.5 shrink-0">
                  <button type="button" onclick="quickConfirmSale('${escJs(v.id)}')" class="px-2.5 py-1 text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg shadow-xs transition">
                    ✓ Confirmer
                  </button>
                  <button type="button" onclick="openEditVenteDrawer('${escJs(v.id)}', false); document.getElementById('admin-notif-dropdown').classList.add('hidden');" class="px-2.5 py-1 text-[10px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg transition">
                    Inspecter
                  </button>
                </div>
              </div>
            `;
          }).join('')}
        `);
      }

      if (!sectionsHtml.length) {
        listEl.innerHTML = `<div class="p-6 text-center text-xs text-slate-400">Aucune notification pour le moment.</div>`;
      } else {
        listEl.innerHTML = sectionsHtml.join('');
      }
    }

    function renderAdminNotifications() {
      renderUnifiedBellNotifications();
    }

    window.quickConfirmSale = async (saleId) => {
      const targetV = (state.ventes || []).find(x => String(x.id) === String(saleId));
      const { error } = await sb.from('ventes').update({ statut_depot: 'depot_recu' }).eq('id', saleId);
      if (error) return toast(error.message, 'error');
      if (targetV && !isHitSale(targetV)) {
        const repN = state.representants.find(r => String(r.id) === String(targetV.representant_id))?.nom || 'Rep';
        const entN = state.entreprises.find(e => String(e.id) === String(targetV.entreprise_id))?.nom || 'Korpo';
        const cliN = state.clients.find(c => String(c.id) === String(targetV.client_id))?.nom || '';
        triggerSaleCelebration(repN, cliN, entN, Number(targetV.valeur || 0), Number(targetV.commission_olivier || targetV.commission_rep || 0));
      }
      await recordSaleAudit(saleId, 'Dépôt confirmé (Reçu)', 'Validation rapide depuis les notifications', '✅');
      toast('Vente confirmée (Dépôt reçu) ✓');
      await loadAllData();
      warnPossibleDuplicateSales([saleId]);
    };

    window.goToPendingSales = () => {
      document.getElementById('admin-notif-dropdown')?.classList.add('hidden');
      switchTab('tab-admin-ventes');
      const statSel = document.getElementById('admin-filter-statut');
      if (statSel) {
        statSel.value = 'depot_attente';
        korpoSafe('renderAdminVentes', () => renderAdminVentes());
      }
    };

    function triggerAdminNewSaleAlert(saleRow) {
      if (!saleRow || !saleRow.id) return;
      const saleKey = String(saleRow.id);
      if (knownPendingSaleIds.has(saleKey)) return;
      knownPendingSaleIds.add(saleKey);

      // Ignorer l'alerte sonore/push uniquement si l'admin lui-même vient de créer cette vente dans sa session actuelle
      if (window._justCreatedSaleClientSide && currentProfile && saleRow.representant_id === currentProfile.id) {
        window._justCreatedSaleClientSide = false;
        return;
      }

      const repN = state.representants.find(r => String(r.id) === String(saleRow.representant_id))?.nom || 'Un représentant';
      const entN = state.entreprises.find(e => String(e.id) === String(saleRow.entreprise_id))?.nom || '';
      const cliN = state.clients.find(c => String(c.id) === String(saleRow.client_id))?.nom || '';
      const msg = `${repN} a déclaré une vente ${entN}${cliN ? ` (${cliN})` : ''} de ${fmtMoney(saleRow.valeur)} — à confirmer`;

      playNotificationChime();
      toast(`🔔 ${msg}`);
      sendBrowserPushNotification('Nouvelle vente à confirmer — Korpo', msg);
    }

    function syncPendingBaselineAndNotify() {
      if (!currentProfile || currentProfile.role !== 'admin') return;
      const pending = (state.ventes || []).filter(v => v.statut_depot === 'a_confirmer');
      if (!hasInitializedPendingBaseline) {
        pending.forEach(v => knownPendingSaleIds.add(String(v.id)));
        hasInitializedPendingBaseline = true;
        return;
      }
      pending.forEach(v => {
        if (!knownPendingSaleIds.has(String(v.id))) {
          triggerAdminNewSaleAlert(v);
        }
      });
    }

    let checkingPendingNow = false;
    let adminVisibilityBound = false;

    async function checkNewPendingSalesNow() {
      if (!sb || !currentProfile || currentProfile.role !== 'admin') return;
      if (checkingPendingNow) return;
      checkingPendingNow = true;
      try {
        // 1) Requête légère (id + statut) ; la requête complète n'a lieu que s'il y a du nouveau
        const light = await fetchAllRows(() => sb.from('ventes').select('id,statut_depot').order('id'));
        const hasNew = light.some(v => v.statut_depot === 'a_confirmer' && !knownPendingSaleIds.has(String(v.id)));
        if (!hasNew) return;

        const [latestVentes, latestClients] = await Promise.all([
          fetchAllRows(() => sb.from('ventes').select('*').order('date_vente', { ascending: false }).order('created_at', { ascending: false }).order('id', { ascending: false })),
          fetchAllRows(() => sb.from('clients').select('*').order('nom').order('id'))
        ]);
        state.clients = latestClients;

        const newPending = latestVentes.filter(v => v.statut_depot === 'a_confirmer' && !knownPendingSaleIds.has(String(v.id)));
        if (newPending.length > 0) {
          state.ventes = latestVentes;
          state.mesVentes = state.ventes.map(mapAdminPersonalSaleRow);
          applySaleBonusOverridesToState();
          syncSalesIntoKpi();
          korpoSafe('renderAdminNotifications', () => renderAdminNotifications());
          korpoSafe('renderAdminVentes', () => renderAdminVentes());
          korpoSafe('renderAdminDashboard', () => renderAdminDashboard());
        renderAdminFinances();
          korpoSafe('renderMesVentes', () => renderMesVentes());
          korpoSafe('renderKpiDashboard', () => renderKpiDashboard());
          newPending.forEach(v => triggerAdminNewSaleAlert(v));
        }
      } catch (e) {
        console.warn('Vérification nouvelles ventes:', e.message);
      } finally {
        checkingPendingNow = false;
      }
    }

    function stopAdminBackgroundSync() {
      if (adminPollingTimer) { clearInterval(adminPollingTimer); adminPollingTimer = null; }
      if (chatPollingTimer) { clearInterval(chatPollingTimer); chatPollingTimer = null; }
      if (realtimeVentesChannel && sb) { try { sb.removeChannel(realtimeVentesChannel); } catch (e) {} }
      if (chatRealtimeChannel && sb) { try { sb.removeChannel(chatRealtimeChannel); } catch (e) {} }
      chatRealtimeChannel = null;
      realtimeVentesChannel = null;
      knownPendingSaleIds = new Set();
      hasInitializedPendingBaseline = false;
    }

    function subscribeToNewSalesRealtime() {
      if (!sb || !currentProfile || currentProfile.role !== 'admin') return;
      syncPendingBaselineAndNotify();

      if (!realtimeVentesChannel) {
        realtimeVentesChannel = sb
          .channel('admin-ventes-notifications-' + Date.now())
          .on('postgres_changes', { event: '*', schema: 'public', table: 'ventes' }, async () => {
            await checkNewPendingSalesNow();
          })
          .subscribe((status) => {
            if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
              realtimeVentesChannel = null;
            }
          });
      }

      // Filet de sécurité toutes les 15 s (le temps réel fait l'essentiel) + dès le retour sur l'onglet
      if (!adminPollingTimer) {
        adminPollingTimer = setInterval(() => { if (!document.hidden) checkNewPendingSalesNow(); }, 15000);
      }
      if (!adminVisibilityBound) {
        adminVisibilityBound = true;
        document.addEventListener('visibilitychange', () => {
          if (!document.hidden) checkNewPendingSalesNow();
        });
      }
    }

    function initAdminNotificationControls() {
      const btnBell = document.getElementById('btn-admin-notif');
      const dropdown = document.getElementById('admin-notif-dropdown');
      if (btnBell && dropdown) {
        btnBell.addEventListener('click', (e) => {
          e.stopPropagation();
          dropdown.classList.toggle('hidden');
        });
        document.addEventListener('click', (e) => {
          if (!dropdown.contains(e.target) && !btnBell.contains(e.target)) {
            dropdown.classList.add('hidden');
          }
        });
      }

      const btnPush = document.getElementById('btn-enable-browser-notif');
      if (btnPush) {
        const updatePushBtnState = () => {
          if (!('Notification' in window)) {
            btnPush.textContent = 'Non supporté';
            btnPush.disabled = true;
          } else if (Notification.permission === 'granted') {
            btnPush.textContent = '✓ Alertes actives';
            btnPush.classList.replace('bg-indigo-600', 'bg-emerald-600');
          }
        };
        updatePushBtnState();
        btnPush.addEventListener('click', async () => {
          if (!('Notification' in window)) return;
          const perm = await Notification.requestPermission();
          updatePushBtnState();
          if (perm === 'granted') {
            toast('Notifications bureau activées ! Vous recevrez une alerte dès qu’une vente est déclarée.');
          } else {
            toast('Autorisez les notifications dans les paramètres de votre navigateur.', 'error');
          }
        });
      }
    }

    // =========================================================================
    // PREUVES PHOTO DE DÉPÔT / CONTRAT & ANCIENNETÉ DES DOSSIERS (CHANTIER 2)
