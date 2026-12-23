    window._pushRelanceMap = new Map();

    window.closePushRelanceModal = () => {
      document.getElementById('push-relance-modal')?.classList.add('hidden');
    };

    window.updatePushRelanceSelectionCount = () => {
      const checked = document.querySelectorAll('.push-relance-rep-cb:checked').length;
      const lbl = document.getElementById('push-relance-selected-count');
      const btn = document.getElementById('btn-confirm-send-push-relance');
      if (lbl) lbl.textContent = `${checked} représentant(s) sélectionné(s)`;
      if (btn) {
        btn.disabled = checked === 0;
        btn.classList.toggle('opacity-50', checked === 0);
        btn.classList.toggle('cursor-not-allowed', checked === 0);
      }
    };

    window.toggleAllPushRelanceCheckboxes = (checkedState) => {
      document.querySelectorAll('.push-relance-rep-cb').forEach(cb => {
        cb.checked = Boolean(checkedState);
      });
      updatePushRelanceSelectionCount();
    };

    window.triggerUnconfirmedMonthEndPushNow = () => {
      if (currentProfile?.role !== 'admin') return;
      const monthUnconfirmed = (state.ventes || []).filter(v =>
        v.statut_depot === 'a_confirmer' && getSaleStatsMonth(v) === currentMonthStr
      );
      if (!monthUnconfirmed.length) {
        return toast(`Aucun dossier non confirmé pour ${formatYearMonthLabelFr(currentMonthStr)} ✓`);
      }

      const byRep = new Map();
      monthUnconfirmed.forEach(v => {
        const repObj = state.representants.find(r => String(r.id) === String(v.representant_id));
        const rName = repObj?.nom || v.rep_nom || '';
        if (!rName) return;
        if (!byRep.has(rName)) byRep.set(rName, { dossiers: [], totalVol: 0, totalComm: 0 });
        const cli = v.client_nom || state.clients.find(c => String(c.id) === String(v.client_id))?.nom || 'Client';
        const entry = byRep.get(rName);
        entry.dossiers.push(`${cli} (${fmtMoney0(v.valeur)})`);
        entry.totalVol += Number(v.valeur || 0);
        entry.totalComm += Number(v.commission_rep || 0);
      });

      window._pushRelanceMap = byRep;
      const subEl = document.getElementById('push-relance-subtitle');
      if (subEl) {
        subEl.textContent = `${formatYearMonthLabelFr(currentMonthStr)} • ${monthUnconfirmed.length} dossier(s) en attente au total`;
      }

      const listEl = document.getElementById('push-relance-reps-list');
      if (listEl) {
        listEl.innerHTML = Array.from(byRep.entries()).map(([repName, info]) => `
          <label class="flex items-start gap-3 p-3.5 rounded-2xl border border-slate-200 bg-slate-50/70 hover:bg-indigo-50/50 cursor-pointer transition select-none">
            <input type="checkbox" value="${esc(repName)}" checked onchange="updatePushRelanceSelectionCount()" class="push-relance-rep-cb mt-0.5 w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-600" />
            <div class="min-w-0 flex-1 space-y-1">
              <div class="flex items-center justify-between gap-2">
                <span class="text-xs sm:text-sm font-extrabold text-slate-900">${esc(repName)}</span>
                <span class="px-2 py-0.5 text-[10px] font-extrabold rounded-full bg-amber-100 text-amber-900 border border-amber-200 shrink-0">
                  ${info.dossiers.length} dossier(s) • ${fmtMoney0(info.totalVol)}
                </span>
              </div>
              <div class="text-[11px] text-slate-600 leading-snug break-words">
                ${esc(info.dossiers.join(', '))}
              </div>
            </div>
          </label>
        `).join('');
      }

      updatePushRelanceSelectionCount();
      document.getElementById('push-relance-modal')?.classList.remove('hidden');
    };

    window.executeSelectedPushRelance = async () => {
      if (currentProfile?.role !== 'admin') return;
      const selectedReps = Array.from(document.querySelectorAll('.push-relance-rep-cb:checked')).map(cb => cb.value);
      if (!selectedReps.length) {
        return toast('Sélectionnez au moins un représentant.', 'error');
      }

      const btn = document.getElementById('btn-confirm-send-push-relance');
      const origTxt = btn ? btn.innerHTML : '';
      if (btn) {
        btn.disabled = true;
        btn.innerHTML = '⏳ Envoi en cours...';
      }

      let invokedCount = 0;
      let totalDossiers = 0;
      for (const repName of selectedReps) {
        const info = window._pushRelanceMap?.get(repName);
        if (!info) continue;
        totalDossiers += info.dossiers.length;
        const summary = `⏳ Rappel fin de mois (${formatYearMonthLabelFr(currentMonthStr)}) — ${info.dossiers.length} dossier(s) non confirmé(s) : ${info.dossiers.join(', ')}`;
        try {
          await sb.functions.invoke('send-mention-push', {
            body: {
              msgId: `month-end-${currentMonthStr}-${repName}-${Date.now()}`,
              authorId: currentProfile.id,
              authorName: currentProfile.nom,
              text: summary,
              mentionedNames: [repName],
              customTitle: `⏳ Dossier(s) non confirmé(s) — ${formatYearMonthLabelFr(currentMonthStr)}`,
              eventType: 'month_end_reminder'
            }
          });
          invokedCount++;
        } catch (e) {}
      }

      if (btn) {
        btn.disabled = false;
        btn.innerHTML = origTxt;
      }
      closePushRelanceModal();
      toast(`🔔 Notification push envoyée à ${invokedCount} représentant(s) (${totalDossiers} dossier(s)) !`);
    };

    function renderRepDepositReminderBanner(scopeSales, isAdmin, isInspectingRep) {
      const banner = document.getElementById('rep-deposit-reminder-banner');
      if (!banner || !currentProfile) return;
      if (isAdmin && !isInspectingRep) {
        banner.classList.add('hidden');
        return;
      }

      const isPenultimate = isPenultimateDayOfMonth(new Date());
      const allUnconfirmedThisMonth = (scopeSales || [])
        .filter(v => v.statut_depot === 'a_confirmer' && getSaleStatsMonth(v) === currentMonthStr)
        .sort((a, b) => String(a.date_vente || '').localeCompare(String(b.date_vente || '')));

      if (isPenultimate && !isInspectingRep && allUnconfirmedThisMonth.length > 0) {
        maybeSendPenultimateDayUnconfirmedPush(allUnconfirmedThisMonth);
      }

      const dismissedToday = localStorage.getItem(`korpo_deposit_reminder_dismissed_${currentProfile.id}_${currentDateStr}`) === '1';
      if (dismissedToday) {
        banner.classList.add('hidden');
        return;
      }

      const targetList = isPenultimate
        ? allUnconfirmedThisMonth
        : (scopeSales || [])
            .filter(v => v.statut_depot === 'a_confirmer' && !getProofRef(v))
            .sort((a, b) => String(a.date_vente || '').localeCompare(String(b.date_vente || '')));

      // La photo de preuve n'est pas demandée au représentant ; l'avis de fin de mois reste
      if (!targetList.length || (!isPenultimate && currentProfile.role !== 'admin')) {
        banner.classList.add('hidden');
        return;
      }

      const pendingWithMissingProof = targetList;
      const lockedCommTotal = pendingWithMissingProof.reduce((s, v) => s + Number(v.commission_rep || 0), 0);
      const oldestDays = Math.max(...pendingWithMissingProof.map(v => getDaysSince(v.date_vente)));
      const titleEl = document.getElementById('rep-deposit-reminder-title');
      const descEl = document.getElementById('rep-deposit-reminder-desc');
      const listEl = document.getElementById('rep-deposit-reminder-list');

      if (titleEl) {
        titleEl.textContent = isPenultimate
          ? `🚨 Avant-dernier jour du mois : ${pendingWithMissingProof.length} dossier(s) non confirmé(s) (${fmtMoney(lockedCommTotal)} de comm.)`
          : `${pendingWithMissingProof.length} dossier(s) attendent leur preuve Interac (${fmtMoney(lockedCommTotal)} de commission à débloquer)`;
      }
      if (descEl) {
        descEl.textContent = isPenultimate
          ? `Demain est le dernier jour de ${formatYearMonthLabelFr(currentMonthStr)} : tout dossier non confirmé sera reporté au mois prochain.`
          : (oldestDays >= 3
            ? `Le plus ancien date d'il y a ${oldestDays} jour(s). Ajoutez la capture du virement ou du chèque en 1 clic ci-dessous :`
            : 'Ajoutez la photo du virement Interac ou du chèque pour accélérer la confirmation de votre commission :');
      }
      if (listEl) {
        listEl.innerHTML = pendingWithMissingProof.slice(0, 6).map(v => {
          const cli = v.client_nom || state.clients.find(c => String(c.id) === String(v.client_id))?.nom || 'Client';
          const ent = v.entreprise_nom || state.entreprises.find(e => String(e.id) === String(v.entreprise_id))?.nom || '';
          const days = getDaysSince(v.date_vente);
          const inputId = `quick-proof-up-${v.id}`;
          return `
            <div class="bg-white rounded-xl border border-amber-200/90 p-2.5 flex items-center justify-between gap-2">
              <div class="min-w-0">
                <div class="text-xs font-extrabold text-slate-900 truncate">${esc(cli)} <span class="font-semibold text-slate-500">(${esc(ent)})</span></div>
                <div class="text-[11px] text-slate-600 tabular-nums">
                  Comm. : <strong class="text-emerald-700">${fmtMoney(v.commission_rep)}</strong> • ${days > 0 ? `il y a ${days}j` : "aujourd'hui"}
                </div>
              </div>
              <label for="${inputId}" class="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold shrink-0 cursor-pointer transition">
                📷 Photo
                <input id="${inputId}" type="file" accept="image/*" class="sr-only" onchange="if(this.files && this.files[0]) attachProofToExistingSale('${escJs(v.id)}', this.files[0])" />
              </label>
            </div>
          `;
        }).join('');
      }
      banner.classList.remove('hidden');
    }

    function buildWeeklyDigestSnapshot() {
      const wb = getCurrentWeekBounds(today);
      const weekPeriod = { mode: 'this_week', weekBounds: wb };
      const weekSales = (state.ventes || []).filter(v => matchesSalePeriod(v, weekPeriod, true));
      const weekVol = weekSales.reduce((s, v) => s + Number(v.valeur || 0), 0);
      const weekConfirmedVol = weekSales.filter(v => v.statut_depot === 'depot_recu').reduce((s, v) => s + Number(v.valeur || 0), 0);
      const weekCommRep = weekSales.reduce((s, v) => s + Number(v.commission_rep || 0), 0);
      const weekCommOli = weekSales.reduce((s, v) => s + Number(v.commission_olivier || 0), 0);

      const repRanking = (state.representants || []).map(r => {
        const sub = weekSales.filter(v => String(v.representant_id) === String(r.id));
        return {
          nom: r.nom,
          count: sub.length,
          vol: sub.reduce((s, v) => s + Number(v.valeur || 0), 0)
        };
      }).filter(x => x.vol > 0 || x.count > 0).sort((a, b) => b.vol - a.vol);

      const allPending = (state.ventes || [])
        .filter(v => v.statut_depot === 'a_confirmer')
        .sort((a, b) => String(a.date_vente || '').localeCompare(String(b.date_vente || '')));
      const agedPending = allPending.filter(v => getDaysSince(v.date_vente) >= 3);

      // Projection fin de mois
      const [yStr, mStr] = currentMonthStr.split('-');
      const totalDaysInM = new Date(parseInt(yStr, 10), parseInt(mStr, 10), 0).getDate();
      const totalBiz = Math.max(1, countBusinessDaysInMonth(currentMonthStr));
      const elapsedBiz = Math.max(1, countBusinessDaysInMonth(currentMonthStr, Math.min(today.getDate(), totalDaysInM)));
      const monthPeriod = { mode: 'this_month', singleMonth: currentMonthStr };
      const monthSales = (state.ventes || []).filter(v => matchesSalePeriod(v, monthPeriod, true));
      const monthVol = monthSales.reduce((s, v) => s + Number(v.valeur || 0), 0);
      const projectedMonthVol = Math.round((monthVol / elapsedBiz) * totalBiz);

      return {
        wb,
        weekSales,
        weekVol,
        weekConfirmedVol,
        weekCommRep,
        weekCommOli,
        repRanking,
        allPending,
        agedPending,
        monthVol,
        projectedMonthVol
      };
    }

    function formatWeeklyDigestPlainText(snap) {
      const lines = [
        `📊 BILAN HEBDOMADAIRE KORPO SOLUTIONS`,
        `Période : Du ${formatDateLabelFr(snap.wb.start)} au ${formatDateLabelFr(snap.wb.end)}`,
        ``,
        `• Volume signé cette semaine : ${fmtMoney(snap.weekVol)} (${snap.weekSales.length} dossier${snap.weekSales.length > 1 ? 's' : ''})`,
        `• Volume confirmé (dépôt reçu) : ${fmtMoney(snap.weekConfirmedVol)}`,
        `• Commissions générées (Olivier) : ${fmtMoney(snap.weekCommOli)}`,
        `• Projection fin de mois (${formatYearMonthLabelFr(currentMonthStr)}) : ${fmtMoney0(snap.projectedMonthVol)}`,
        ``,
        `🏆 TOP REPRÉSENTANTS DE LA SEMAINE :`,
        ...(snap.repRanking.length
          ? snap.repRanking.map((r, i) => `  ${i + 1}. ${r.nom} — ${fmtMoney(r.vol)} (${r.count} vente${r.count > 1 ? 's' : ''})`)
          : [`  Aucune vente enregistrée cette semaine.`]),
        ``,
        `⏳ DÉPÔTS À CONFIRMER : ${snap.allPending.length} dossier(s) au total (dont ${snap.agedPending.length} en attente depuis 3+ jours)`
      ];
      return lines.join('\n');
    }

    window.toggleWeeklyDigestAutoFriday = (enabled) => {
      try {
        localStorage.setItem('korpo_weekly_digest_auto_friday_v1', enabled ? '1' : '0');
      } catch (e) {}
      toast(enabled ? 'Bilan automatique du vendredi 17h activé ✓' : 'Affichage automatique du vendredi désactivé');
    };

    window.openWeeklyDigestModal = () => {
      if (currentProfile?.role !== 'admin') return;
      const snap = buildWeeklyDigestSnapshot();
      const subEl = document.getElementById('weekly-digest-subtitle');
      if (subEl) {
        subEl.textContent = `Semaine du ${formatDateLabelFr(snap.wb.start)} au ${formatDateLabelFr(snap.wb.end)}`;
      }
      const autoCb = document.getElementById('weekly-digest-auto-friday');
      if (autoCb) {
        autoCb.checked = localStorage.getItem('korpo_weekly_digest_auto_friday_v1') !== '0';
      }

      const body = document.getElementById('weekly-digest-body');
      if (body) {
        const medals = ['🥇', '🥈', '🥉'];
        body.innerHTML = `
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div class="bg-slate-50 rounded-2xl border border-slate-200/80 p-3.5">
              <div class="text-[11px] font-semibold text-slate-500">Ventes semaine</div>
              <div class="text-lg sm:text-xl font-extrabold text-slate-900 mt-1 tabular-nums">${fmtMoney0(snap.weekVol)}</div>
              <div class="text-[11px] text-slate-400 mt-0.5">${snap.weekSales.length} dossier(s)</div>
            </div>
            <div class="bg-emerald-50/70 rounded-2xl border border-emerald-200/80 p-3.5">
              <div class="text-[11px] font-semibold text-emerald-800">Confirmé semaine</div>
              <div class="text-lg sm:text-xl font-extrabold text-emerald-700 mt-1 tabular-nums">${fmtMoney0(snap.weekConfirmedVol)}</div>
              <div class="text-[11px] text-emerald-700/80 mt-0.5">Dépôts reçus</div>
            </div>
            <div class="bg-indigo-50/70 rounded-2xl border border-indigo-200/80 p-3.5">
              <div class="text-[11px] font-semibold text-indigo-800">Projection mois</div>
              <div class="text-lg sm:text-xl font-extrabold text-indigo-700 mt-1 tabular-nums">${fmtMoney0(snap.projectedMonthVol)}</div>
              <div class="text-[11px] text-indigo-700/80 mt-0.5">Cadence actuelle</div>
            </div>
            <div class="bg-amber-50/70 rounded-2xl border border-amber-200/80 p-3.5">
              <div class="text-[11px] font-semibold text-amber-800">Dépôts en attente</div>
              <div class="text-lg sm:text-xl font-extrabold text-amber-700 mt-1 tabular-nums">${snap.allPending.length}</div>
              <div class="text-[11px] text-amber-800/80 mt-0.5">${snap.agedPending.length} de 3+ jours</div>
            </div>
          </div>

          <div class="bg-slate-50 rounded-2xl border border-slate-200/80 p-4 space-y-2.5">
            <div class="text-xs font-extrabold uppercase tracking-wider text-slate-700">🏆 Podium de la semaine</div>
            ${snap.repRanking.length
              ? `<div class="divide-y divide-slate-200/70">
                  ${snap.repRanking.map((r, i) => `
                    <div class="py-2 flex items-center justify-between text-xs">
                      <div class="flex items-center gap-2 font-extrabold text-slate-900">
                        <span>${medals[i] || `#${i + 1}`}</span>
                        <span>${esc(r.nom)}</span>
                        <span class="text-[11px] font-semibold text-slate-400">(${r.count} vente${r.count > 1 ? 's' : ''})</span>
                      </div>
                      <span class="font-extrabold text-indigo-700 tabular-nums">${fmtMoney(r.vol)}</span>
                    </div>
                  `).join('')}
                </div>`
              : `<div class="text-xs text-slate-400 italic">Aucune vente enregistrée cette semaine.</div>`}
          </div>

          ${snap.agedPending.length ? `
            <div class="bg-rose-50/60 rounded-2xl border border-rose-200 p-4 space-y-2">
              <div class="flex items-center justify-between">
                <span class="text-xs font-extrabold text-rose-900">⚠️ Dossiers en attente de dépôt depuis 3+ jours (${snap.agedPending.length})</span>
                <button type="button" onclick="closeWeeklyDigestModal(); goToPendingSales();" class="text-xs font-extrabold text-rose-700 hover:underline cursor-pointer">Gérer →</button>
              </div>
              <div class="space-y-1.5">
                ${snap.agedPending.slice(0, 5).map(v => {
                  const repN = state.representants.find(r => String(r.id) === String(v.representant_id))?.nom || '—';
                  const cliN = state.clients.find(c => String(c.id) === String(v.client_id))?.nom || '—';
                  const entN = state.entreprises.find(e => String(e.id) === String(v.entreprise_id))?.nom || '';
                  return `<div class="text-xs text-slate-700 flex items-center justify-between gap-2 bg-white/90 px-3 py-1.5 rounded-xl border border-rose-200/70">
                    <span class="truncate"><strong>${esc(repN)}</strong> • ${esc(cliN)} (${esc(entN)})</span>
                    <span class="font-bold text-rose-700 shrink-0 tabular-nums">${fmtMoney(v.valeur)} • ${getDaysSince(v.date_vente)}j</span>
                  </div>`;
                }).join('')}
              </div>
            </div>
          ` : ''}
        `;
      }

      try {
        localStorage.setItem(`korpo_weekly_digest_shown_${wbKeyFromDate(snap.wb.start)}`, '1');
      } catch (e) {}
      document.getElementById('weekly-digest-modal')?.classList.remove('hidden');
    };

