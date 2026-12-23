    // =========================================================================
    // CALENDRIER MENSUEL INTERACTIF — STATS JOURNALIÈRES AU SURVOL (REP + ADMIN)
    // =========================================================================
    let _ovCalendarYm = (typeof currentMonthStr !== 'undefined' && isValidYearMonth(currentMonthStr))
      ? currentMonthStr
      : localYmd(new Date()).slice(0, 7);

    window.shiftOverviewCalendarMonth = (delta) => {
      const [yStr, mStr] = _ovCalendarYm.split('-');
      const d = new Date(parseInt(yStr, 10), parseInt(mStr, 10) - 1 + delta, 1);
      _ovCalendarYm = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      renderOverviewCalendar();
    };

    window.resetOverviewCalendarMonth = () => {
      _ovCalendarYm = localYmd(new Date()).slice(0, 7);
      renderOverviewCalendar();
    };

    function getDailyStatsForCalendarDay(dateStr) {
      const isAdmin = currentProfile?.role === 'admin';
      const myRepId = String(currentProfile?.id || '');
      const myRepNorm = resolveKpiRepName(currentProfile?.nom || '');

      // 1. Rendez-vous (bookés + réalisés)
      let rdvRealises = 0;
      let rdvBookes = 0;
      Object.entries(dailyRdvLogsStore || {}).forEach(([k, entry]) => {
        if (!entry || typeof entry !== 'object') return;
        const parts = k.split('__');
        const dStr = String(entry.date || parts[0] || '').trim().slice(0, 10);
        if (dStr !== dateStr) return;
        const entryRepNorm = resolveKpiRepName(entry.rep || parts[1] || '');
        if (!isAdmin && myRepNorm && entryRepNorm !== myRepNorm) return;
        rdvRealises += Number(entry.rdv || 0);
        rdvBookes += Number(entry.booke || 0);
      });

      // 2. Ventes & commissions du jour (commission_rep pour les représentants, commission_olivier pour admin)
      const sourceSales = isAdmin ? (state.ventes || []) : (state.mesVentes || []);
      let nbVentes = 0;
      let montantVentes = 0;
      let montantComm = 0;

      sourceSales.forEach(v => {
        if (!v || String(v.date_vente || '').slice(0, 10) !== dateStr) return;
        if (!isAdmin && myRepId && String(v.representant_id || '') !== myRepId) return;
        nbVentes += 1;
        montantVentes += Number(v.valeur || 0);
        if (isAdmin) {
          montantComm += Number(v.commission_olivier || 0);
        } else {
          montantComm += Number(v.commission_rep || 0);
        }
      });

      return {
        rdvRealises,
        rdvBookes,
        nbVentes,
        montantVentes: Math.round(montantVentes * 100) / 100,
        montantComm: Math.round(montantComm * 100) / 100,
        isAdmin
      };
    }

    function renderOverviewCalendar() {
      const grid = document.getElementById('ov-calendar-grid');
      const labelEl = document.getElementById('ov-calendar-month-label');
      if (!grid || !labelEl) return;

      const [yStr, mStr] = _ovCalendarYm.split('-');
      const year = parseInt(yStr, 10);
      const monthIdx = parseInt(mStr, 10) - 1;
      const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
      const firstDow = new Date(year, monthIdx, 1).getDay(); // 0 = Dimanche
      const todayStr = localYmd(new Date());

      labelEl.textContent = formatYearMonthLabelFr(_ovCalendarYm);

      // Direction sur téléphone : le même calendrier que les représentants (semaine dès lundi, jaune et noir)
      const telephone = document.body.classList.contains('kx-nav5') && currentProfile?.role === 'admin';
      grid.className = telephone ? 'mb-cal' : 'grid grid-cols-7 gap-1 sm:gap-2';
      document.getElementById('ov-cal-pied')?.remove();
      if (telephone) {
        let total = 0;
        const jours = Array.from({ length: daysInMonth }, (_, i) => {
          const cle = `${_ovCalendarYm}-${String(i + 1).padStart(2, '0')}`;
          const { nbVentes: n, montantComm: comm } = getDailyStatsForCalendarDay(cle);
          total += comm;
          const court = comm < 1000 ? `${Math.round(comm)} $` : `${(comm / 1000).toFixed(1).replace('.', ',')} k`;
          return `<button type="button" onclick="openOverviewCalendarDayModal('${cle}')" class="${n > 1 ? 'g' : n ? 'v' : ''}${cle > todayStr ? ' x' : ''}">${i + 1}${comm > 0 ? `<small>${court}</small>` : ''}</button>`;
        }).join('');
        grid.innerHTML = ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((j) => `<b>${j}</b>`).join('')
          + '<span class="vide"></span>'.repeat((firstDow + 6) % 7) + jours;
        grid.insertAdjacentHTML('afterend', `<p id="ov-cal-pied" class="mb-vide">Commission du mois : ${fmtMoney0(total)} · jaune : une vente · noir : deux et plus</p>`);
        return;
      }

      const cells = [];
      for (let i = 0; i < firstDow; i++) {
        cells.push(`<div class="ov-cal-day is-empty"></div>`);
      }

      for (let day = 1; day <= daysInMonth; day++) {
        const dateStr = `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const stats = getDailyStatsForCalendarDay(dateStr);
        const colIdx = (firstDow + day - 1) % 7;
        const tipAlignCls = colIdx === 0 ? 'tip-left' : (colIdx === 6 ? 'tip-right' : '');
        const hasActivity = stats.rdvRealises > 0 || stats.rdvBookes > 0 || stats.nbVentes > 0;
        const isToday = dateStr === todayStr;

        const dotsHtml = hasActivity
          ? `<div class="flex items-center gap-1 mt-1">
              ${stats.rdvRealises > 0 ? `<span class="w-1.5 h-1.5 rounded-full bg-indigo-500" title="${esc(stats.rdvRealises)} RDV"></span>` : ''}
              ${stats.nbVentes > 0 ? `<span class="w-1.5 h-1.5 rounded-full bg-emerald-500" title="${esc(stats.nbVentes)} vente(s)"></span>` : ''}
            </div>`
          : '';

        const commLabel = stats.isAdmin ? 'Commission' : 'Ma commission';

        const clickAttr = stats.isAdmin ? `onclick="openOverviewCalendarDayModal('${escJs(dateStr)}')"` : '';
        const clickableCls = stats.isAdmin ? 'is-admin-clickable' : '';
        cells.push(`
          <div ${clickAttr} class="ov-cal-day ${clickableCls} ${hasActivity ? 'has-activity' : ''} ${isToday ? 'is-today' : ''} ${tipAlignCls}">
            <div class="flex items-center justify-between gap-0.5">
              <span class="text-[11px] sm:text-xs font-extrabold ${isToday ? 'text-indigo-600' : 'text-slate-800 dark:text-slate-100'} tabular-nums">${day}</span>
              ${stats.nbVentes > 0 ? `<span class="text-[9px] sm:text-[10px] font-extrabold text-emerald-600 tabular-nums leading-none">${esc(stats.nbVentes)}v</span>` : ''}
            </div>
            ${stats.montantComm > 0 ? `<div class="text-[8.5px] sm:text-[10px] font-extrabold text-indigo-600 dark:text-indigo-300 tabular-nums leading-tight truncate mt-0.5">${fmtMoney0(stats.montantComm)}</div>` : dotsHtml}
            <div class="ov-cal-tooltip">
              <div class="font-extrabold text-indigo-300 border-b border-white/10 pb-1 mb-1.5">${esc(formatDateLabelFr(dateStr))}</div>
              <div class="flex justify-between gap-2 tabular-nums">
                <span class="text-slate-300">Rendez-vous :</span>
                <strong class="text-white">${esc(stats.rdvRealises)}${stats.rdvBookes > 0 ? ` <span class="text-slate-400 font-normal">(${esc(stats.rdvBookes)} b.)</span>` : ''}</strong>
              </div>
              <div class="flex justify-between gap-2 tabular-nums">
                <span class="text-slate-300">Nb ventes :</span>
                <strong class="text-white">${esc(stats.nbVentes)}</strong>
              </div>
              <div class="flex justify-between gap-2 tabular-nums">
                <span class="text-slate-300">Montant ventes :</span>
                <strong class="text-emerald-400">${fmtMoney(stats.montantVentes)}</strong>
              </div>
              <div class="flex justify-between gap-2 tabular-nums">
                <span class="text-slate-300">${commLabel} :</span>
                <strong class="text-indigo-300">${fmtMoney(stats.montantComm)}</strong>
              </div>
            </div>
          </div>
        `);
      }

      grid.innerHTML = cells.join('');
    }

    window.closeOverviewCalendarDayModal = () => {
      document.getElementById('ov-cal-day-modal')?.classList.add('hidden');
    };

    window.openOverviewCalendarDayModal = (dateStr) => {
      if (currentProfile?.role !== 'admin') return;
      const modal = document.getElementById('ov-cal-day-modal');
      const titleEl = document.getElementById('ov-cal-day-modal-title');
      const sumEl = document.getElementById('ov-cal-day-modal-summary');
      const bodyEl = document.getElementById('ov-cal-day-modal-body');
      if (!modal || !titleEl || !sumEl || !bodyEl) return;

      titleEl.textContent = formatDateLabelFr(dateStr);

      const daySales = (state.ventes || []).filter(v => v && String(v.date_vente || '').slice(0, 10) === dateStr);
      const totalVentes = daySales.reduce((s, v) => s + Number(v.valeur || 0), 0);
      const totalCommRep = daySales.reduce((s, v) => s + Number(v.commission_rep || 0), 0);
      const totalCommOli = daySales.reduce((s, v) => s + Number(v.commission_olivier || 0), 0);

      sumEl.innerHTML = `
        <div>
          <div class="text-[10px] font-bold uppercase text-slate-500">Ventes</div>
          <div class="text-sm font-extrabold text-slate-900 dark:text-white tabular-nums">${daySales.length} dossier(s)</div>
        </div>
        <div>
          <div class="text-[10px] font-bold uppercase text-slate-500">Montant total</div>
          <div class="text-sm font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">${fmtMoney(totalVentes)}</div>
        </div>
        <div>
          <div class="text-[10px] font-bold uppercase text-slate-500">Comm. Reps</div>
          <div class="text-sm font-extrabold text-indigo-700 dark:text-indigo-300 tabular-nums">${fmtMoney(totalCommRep)}</div>
        </div>
        <div>
          <div class="text-[10px] font-bold uppercase text-slate-500">Comm. Olivier</div>
          <div class="text-sm font-extrabold text-amber-700 dark:text-amber-300 tabular-nums">${fmtMoney(totalCommOli)}</div>
        </div>
      `;

      if (!daySales.length) {
        bodyEl.innerHTML = `<div class="py-10 text-center text-xs text-slate-400">Aucune vente enregistrée pour cette journée.</div>`;
      } else {
        bodyEl.innerHTML = daySales.map(v => {
          const repNom = v.rep_nom || state.representants.find(r => String(r.id) === String(v.representant_id))?.nom || '—';
          const entNom = v.entreprise_nom || state.entreprises.find(e => String(e.id) === String(v.entreprise_id))?.nom || '—';
          const cliNom = v.client_nom || state.clients.find(c => String(c.id) === String(v.client_id))?.nom || '—';
          const cRep = Number(v.commission_rep || 0);
          const cOli = Number(v.commission_olivier || 0);
          const badge = v.statut_depot === 'depot_recu'
            ? `<span class="px-2 py-0.5 text-[10px] font-bold rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">Confirmé</span>`
            : `<span class="px-2 py-0.5 text-[10px] font-bold rounded-full bg-amber-50 text-amber-800 border border-amber-200">À confirmer</span>`;

          return `
            <div class="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div class="min-w-0 space-y-1">
                <div class="flex items-center flex-wrap gap-2">
                  <span class="text-xs font-extrabold text-slate-900 dark:text-white">${esc(repNom)}</span>
                  ${entBadge(entNom)}
                  ${badge}
                </div>
                <div class="text-[11px] text-slate-500 dark:text-slate-400 truncate">Client : <strong class="text-slate-700 dark:text-slate-200">${esc(cliNom)}</strong></div>
              </div>
              <div class="text-left sm:text-right shrink-0 tabular-nums space-y-0.5">
                <div class="text-sm font-extrabold text-slate-900 dark:text-white">${fmtMoney(v.valeur)}</div>
                <div class="text-[11px] font-semibold text-indigo-600 dark:text-indigo-300">Rep : ${fmtMoney(cRep)} • Oli : ${fmtMoney(cOli)}</div>
              </div>
            </div>
          `;
        }).join('');
      }

      modal.classList.remove('hidden');
    };
