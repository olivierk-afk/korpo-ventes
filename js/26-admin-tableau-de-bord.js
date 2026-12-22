    function getSaleTargetFutureMonth(v) {
      if (!v) return '';
      const sYm = getSaleStatsMonth(v);
      if (isValidYearMonth(sYm) && sYm > currentMonthStr) return sYm;
      return '';
    }

    function renderFutureMonthsBreakdown() {
      const kpisBox = document.getElementById('dash-future-kpis');
      const tbody = document.getElementById('tbody-dash-future-reps');
      const mobileBox = document.getElementById('mobile-dash-future-reps');
      const monthSel = document.getElementById('dash-future-month-filter');
      if (!kpisBox || !tbody || !mobileBox) return;

      const allFutureSales = (state.ventes || []).filter(v => Boolean(getSaleTargetFutureMonth(v)));
      const futureMonthsSet = new Set(allFutureSales.map(v => getSaleTargetFutureMonth(v)).filter(Boolean));
      const futureMonthsSorted = Array.from(futureMonthsSet).sort();

      if (monthSel) {
        const prevVal = monthSel.value || 'ALL';
        monthSel.innerHTML = `<option value="ALL">Tous les mois futurs (${futureMonthsSorted.length})</option>` +
          futureMonthsSorted.map(ym => `<option value="${ym}">${esc(formatYearMonthLabelFr(ym))}</option>`).join('');
        monthSel.value = (prevVal === 'ALL' || futureMonthsSorted.includes(prevVal)) ? prevVal : 'ALL';
      }

      const selectedFutureYm = monthSel?.value || 'ALL';
      const scopedFutureSales = selectedFutureYm === 'ALL'
        ? allFutureSales
        : allFutureSales.filter(v => getSaleTargetFutureMonth(v) === selectedFutureYm);

      const totCount = scopedFutureSales.length;
      const totVol = scopedFutureSales.reduce((s, v) => s + Number(v.valeur || 0), 0);
      const totCommRep = scopedFutureSales.reduce((s, v) => s + Number(v.commission_rep || 0), 0);
      const totCommOli = scopedFutureSales.reduce((s, v) => s + Number(v.commission_olivier || 0), 0);

      kpisBox.innerHTML = `
        <div class="bg-slate-50/90 rounded-xl border border-slate-200/80 p-3.5">
          <div class="text-[11px] font-semibold text-slate-500">Ventes planifiées</div>
          <div class="text-xl font-extrabold text-slate-900 mt-1 tabular-nums">${totCount} <span class="text-xs font-semibold text-slate-400">dossier(s)</span></div>
          <div class="text-[10px] text-slate-400 mt-0.5">${selectedFutureYm === 'ALL' ? `Sur ${futureMonthsSorted.length} mois futur(s)` : esc(formatYearMonthLabelFr(selectedFutureYm))}</div>
        </div>
        <div class="bg-slate-50/90 rounded-xl border border-slate-200/80 p-3.5">
          <div class="text-[11px] font-semibold text-slate-500">Volume ventes futures</div>
          <div class="text-xl font-extrabold text-indigo-700 mt-1 tabular-nums">${fmtMoney(totVol)}</div>
          <div class="text-[10px] text-slate-400 mt-0.5">Contrats reportés / à venir</div>
        </div>
        <div class="bg-amber-50/70 rounded-xl border border-amber-200/80 p-3.5">
          <div class="text-[11px] font-semibold text-amber-900">Commissions Rep à venir</div>
          <div class="text-xl font-extrabold text-amber-700 mt-1 tabular-nums">${fmtMoney(totCommRep)}</div>
          <div class="text-[10px] text-amber-800/80 mt-0.5">À verser aux représentants</div>
        </div>
        <div class="bg-emerald-50/70 rounded-xl border border-emerald-200/80 p-3.5">
          <div class="text-[11px] font-semibold text-emerald-900">Commissions Olivier à venir</div>
          <div class="text-xl font-extrabold text-emerald-700 mt-1 tabular-nums">${fmtMoney(totCommOli)}</div>
          <div class="text-[10px] text-emerald-800/80 mt-0.5">Votre part sur mois ultérieurs</div>
        </div>
      `;

      const repSummaries = state.representants.map(r => {
        const repSales = scopedFutureSales.filter(v => String(v.representant_id) === String(r.id));
        const byYmMap = new Map();
        repSales.forEach(v => {
          const fYm = getSaleTargetFutureMonth(v);
          if (!fYm) return;
          const cur = byYmMap.get(fYm) || { count: 0, val: 0, cRep: 0, cOli: 0 };
          cur.count += 1;
          cur.val += Number(v.valeur || 0);
          cur.cRep += Number(v.commission_rep || 0);
          cur.cOli += Number(v.commission_olivier || 0);
          byYmMap.set(fYm, cur);
        });
        const monthsBreakdown = Array.from(byYmMap.entries()).sort((a, b) => a[0].localeCompare(b[0]));
        return {
          rep: r,
          count: repSales.length,
          vol: repSales.reduce((s, v) => s + Number(v.valeur || 0), 0),
          cRep: repSales.reduce((s, v) => s + Number(v.commission_rep || 0), 0),
          cOli: repSales.reduce((s, v) => s + Number(v.commission_olivier || 0), 0),
          monthsBreakdown
        };
      }).sort((a, b) => b.count - a.count || b.vol - a.vol);

      if (!scopedFutureSales.length) {
        tbody.innerHTML = `<tr><td colspan="6" class="py-8 text-center text-xs text-slate-400">Aucune vente planifiée dans un mois ultérieur pour le moment.</td></tr>`;
        mobileBox.innerHTML = `<div class="py-6 text-center text-xs text-slate-400 bg-slate-50 rounded-xl border border-slate-200/80">Aucune vente planifiée dans un mois ultérieur.</div>`;
        return;
      }

      tbody.innerHTML = repSummaries.map(item => {
        const pillsHtml = item.monthsBreakdown.length
          ? item.monthsBreakdown.map(([ym, info]) => `
              <button type="button" onclick="selectDashMonth('${escJs(ym)}')" title="Filtrer le tableau de bord sur ${esc(formatYearMonthLabelFr(ym))}" class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200/80 text-[11px] font-bold transition tabular-nums">
                <span>${esc(formatYearMonthLabelFr(ym, true))} :</span>
                <span class="px-1.5 py-0.2 rounded bg-indigo-600 text-white text-[10px]">${info.count}</span>
                <span class="text-slate-600 font-semibold">(${fmtMoney0(info.val)})</span>
              </button>
            `).join(' ')
          : `<span class="text-xs text-slate-400 italic">Aucune vente future</span>`;

        return `
          <tr class="${item.count === 0 ? 'opacity-50' : 'hover:bg-slate-50/90'} transition">
            <td class="py-3 px-4 font-extrabold text-slate-900 whitespace-nowrap">${esc(item.rep.nom)}</td>
            <td class="py-3 px-4"><div class="flex flex-wrap gap-1.5">${pillsHtml}</div></td>
            <td class="py-3 px-3 text-center tabular-nums">
              <span class="inline-flex items-center justify-center min-w-[28px] px-2 py-0.5 rounded-full text-xs font-extrabold ${item.count > 0 ? 'bg-indigo-100 text-indigo-800' : 'bg-slate-100 text-slate-500'}">${item.count}</span>
            </td>
            <td class="py-3 px-4 text-right tabular-nums font-bold text-slate-900 whitespace-nowrap">${fmtMoney(item.vol)}</td>
            <td class="py-3 px-4 text-right tabular-nums font-extrabold text-amber-600 whitespace-nowrap">${fmtMoney(item.cRep)}</td>
            <td class="py-3 px-4 text-right tabular-nums font-extrabold text-emerald-600 whitespace-nowrap">${fmtMoney(item.cOli)}</td>
          </tr>
        `;
      }).join('');

      mobileBox.innerHTML = repSummaries.filter(x => x.count > 0).map(item => `
        <div class="bg-slate-50/80 rounded-xl border border-slate-200/90 p-3.5 space-y-2.5">
          <div class="flex items-center justify-between">
            <span class="font-extrabold text-sm text-slate-900">${esc(item.rep.nom)}</span>
            <span class="px-2.5 py-0.5 rounded-full text-xs font-extrabold bg-indigo-100 text-indigo-800 tabular-nums">${item.count} vente(s)</span>
          </div>
          <div class="flex flex-wrap gap-1.5">
            ${item.monthsBreakdown.map(([ym, info]) => `
              <button type="button" onclick="selectDashMonth('${escJs(ym)}')" class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-indigo-200 text-[11px] font-bold text-indigo-900 tabular-nums">
                <span>${esc(formatYearMonthLabelFr(ym, true))} :</span>
                <span class="text-indigo-600">${info.count}</span>
                <span class="text-slate-500 font-normal">(${fmtMoney0(info.val)})</span>
              </button>
            `).join('')}
          </div>
          <div class="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200/80 text-[11px] tabular-nums">
            <div>
              <span class="text-slate-400 block">Volume</span>
              <strong class="text-slate-900">${fmtMoney0(item.vol)}</strong>
            </div>
            <div>
              <span class="text-slate-400 block">Comm. Rep</span>
              <strong class="text-amber-700">${fmtMoney(item.cRep)}</strong>
            </div>
            <div class="text-right">
              <span class="text-slate-400 block">Comm. Olivier</span>
              <strong class="text-emerald-700">${fmtMoney(item.cOli)}</strong>
            </div>
          </div>
        </div>
      `).join('');

      const contractsBox = document.getElementById('dash-future-contracts-list-box');
      if (contractsBox) {
        const sortedContracts = [...scopedFutureSales].sort((a, b) => {
          const mA = getSaleTargetFutureMonth(a);
          const mB = getSaleTargetFutureMonth(b);
          if (mA !== mB) return mA.localeCompare(mB);
          return String(a.date_vente || '').localeCompare(String(b.date_vente || ''));
        });

        contractsBox.innerHTML = `
          <div class="flex items-center justify-between px-1 pt-2">
            <span class="text-xs font-extrabold uppercase tracking-wider text-slate-600">📋 Liste détaillée des contrats prévus (${sortedContracts.length})</span>
            <span class="text-[11px] text-slate-400">Vendus maintenant • Réalisation future</span>
          </div>
          <div class="overflow-x-auto border border-slate-200/80 rounded-xl">
            <table class="w-full text-left border-collapse text-xs">
              <thead>
                <tr class="bg-slate-50/90 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500">
                  <th class="py-2.5 px-3">Mois prévu</th>
                  <th class="py-2.5 px-3">Vendu le</th>
                  <th class="py-2.5 px-3">Rep</th>
                  <th class="py-2.5 px-3">Entreprise & Client</th>
                  <th class="py-2.5 px-3 text-right">Montant</th>
                  <th class="py-2.5 px-3 text-right text-amber-700">Comm. Rep</th>
                  <th class="py-2.5 px-3 text-right text-emerald-700">Comm. Olivier</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                ${sortedContracts.map(v => {
                  const fYm = getSaleTargetFutureMonth(v);
                  const repN = state.representants.find(r => String(r.id) === String(v.representant_id))?.nom || v.rep_nom || '—';
                  const entN = state.entreprises.find(e => String(e.id) === String(v.entreprise_id))?.nom || v.entreprise_nom || '—';
                  const cliN = state.clients.find(c => String(c.id) === String(v.client_id))?.nom || v.client_nom || '—';
                  return `
                    <tr class="hover:bg-slate-50/80 transition">
                      <td class="py-2.5 px-3 whitespace-nowrap">
                        <span class="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-800 border border-indigo-200 font-extrabold">${esc(formatYearMonthLabelFr(fYm, true))}</span>
                      </td>
                      <td class="py-2.5 px-3 text-slate-500 tabular-nums whitespace-nowrap">${esc(v.date_vente || '—')}</td>
                      <td class="py-2.5 px-3 font-bold text-slate-900 whitespace-nowrap">${esc(repN)}</td>
                      <td class="py-2.5 px-3">
                        <div class="flex items-center gap-1.5 flex-wrap">
                          ${entBadge(entN)}
                          <span class="font-semibold text-slate-800">${esc(cliN)}</span>
                        </div>
                      </td>
                      <td class="py-2.5 px-3 text-right font-extrabold text-slate-900 tabular-nums whitespace-nowrap">${fmtMoney(v.valeur)}</td>
                      <td class="py-2.5 px-3 text-right font-bold text-amber-700 tabular-nums whitespace-nowrap">${fmtMoney(v.commission_rep)}</td>
                      <td class="py-2.5 px-3 text-right font-extrabold text-emerald-700 tabular-nums whitespace-nowrap">${fmtMoney(v.commission_olivier)}</td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        `;
      }
    }

    function getRepMonthlyMileage(rep, ym = null) {
      const store = lsGetJson('korpo_rep_mileage_v1', '{}');
      const entries = Object.values(store)
        .filter(it => it && (String(it.repId) === String(rep.id) || (it.repNom && it.repNom === rep.nom)) && (!ym || it.ym === ym))
        .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
      const totalKm = Math.round(entries.reduce((s, it) => s + Number(it.totalKm || 0), 0) * 10) / 10;
      return { entries, totalKm };
    }

    window.openPayslipModal = (repId) => {
      const rep = state.representants.find(r => r.id === repId);
      if (!rep) return;
      // Le relevé suit la période de la page d'où on l'ouvre (Équipe ou tableau de bord)
      let dashPeriod = readPeriodFilterState('dash-filter'), moisEquipe = null;
      if (document.getElementById('tab-admin-equipe')?.classList.contains('hidden') === false) {
        const mode = document.getElementById('admin-rep-period-filter')?.value || 'this_month';
        moisEquipe = getAdminSubTabMonths(mode);
        const label = mode === 'this_month' ? `Ce mois-ci (${formatYearMonthLabelFr(currentMonthStr)})`
          : mode === 'this_quarter' ? `Ce trimestre (${getQuarterForMonth(currentMonthStr).replace('-Q', ' • T')})`
          : mode === 'this_year' ? `Cette année (${currentMonthStr.slice(0, 4)})` : 'Cumul global (Toutes les périodes)';
        dashPeriod = { ...dashPeriod, mode, label, singleMonth: mode === 'this_month' ? currentMonthStr : '' };
      }
      const m = dashPeriod.label;
      const isOlivier = rep.role === 'admin';
      const isConfirmedOnly = commDisplayMode === 'confirme';
      const sales = state.ventes.filter(v => (isOlivier ? true : v.representant_id === repId) && (moisEquipe ? !moisEquipe.length || moisEquipe.includes(getSaleStatsMonth(v)) : matchesSalePeriod(v, dashPeriod, true)) && (!isConfirmedOnly || v.statut_depot === 'depot_recu'));

      const totalVentes = sales.reduce((s, v) => s + Number(v.valeur), 0);
      const totalComm = sales.reduce((s, v) => s + Number(isOlivier ? v.commission_olivier : v.commission_rep), 0);
      const totalPaye = sales.filter(v => v.statut_paiement === 'paye').reduce((s, v) => s + Number(isOlivier ? v.commission_olivier : v.commission_rep), 0);
      const mileageYm = dashPeriod.singleMonth || (dashPeriod.mode === 'all' ? null : currentMonthStr);
      const mileageInfo = getRepMonthlyMileage(rep, mileageYm);
      const totalKmFmt = mileageInfo.totalKm.toLocaleString('fr-CA', { maximumFractionDigits: 1 });

      document.getElementById('payslip-print-area').innerHTML = `
        <div class="flex items-start justify-between border-b border-slate-200 pb-5">
          <div>
            <div class="text-xl font-extrabold text-slate-900">Korpo Solutions</div>
            <div class="text-xs text-slate-500 mt-0.5">Relevé détaillé des commissions — <strong>${isConfirmedOnly ? 'Sur total confirmé (Dépôt reçu)' : 'Sur total vendu'}</strong> (${sales.length} dossier(s))</div>
          </div>
          <div class="text-right">
            <div class="text-sm font-bold text-slate-900">${esc(rep.nom)}</div>
            <div class="text-xs text-slate-500">${esc(rep.courriel)}</div>
            <div class="text-xs font-semibold text-indigo-600 mt-1">Période : ${m || 'Cumul complet'}</div>
          </div>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div class="bg-slate-50 p-4 rounded-xl border border-slate-200">
            <div class="text-xs text-slate-500">Volume des ventes</div>
            <div class="text-lg font-extrabold text-slate-900 mt-1 tabular-nums">${fmtMoney(totalVentes)}</div>
          </div>
          <div class="bg-emerald-50 p-4 rounded-xl border border-emerald-200">
            <div class="text-xs text-emerald-700">Total commissions</div>
            <div class="text-lg font-extrabold text-emerald-700 mt-1 tabular-nums">${fmtMoney(totalComm)}</div>
          </div>
          <div class="bg-indigo-50 p-4 rounded-xl border border-indigo-200">
            <div class="text-xs text-indigo-700">Solde à verser</div>
            <div class="text-lg font-extrabold text-indigo-700 mt-1 tabular-nums">${fmtMoney(totalComm - totalPaye)}</div>
          </div>
          <div class="bg-sky-50 p-4 rounded-xl border border-sky-200">
            <div class="text-xs text-sky-700">Kilométrage validé</div>
            <div class="text-lg font-extrabold text-sky-800 mt-1 tabular-nums">${totalKmFmt} km</div>
          </div>
        </div>

        <table class="w-full text-left border-collapse text-xs">
          <thead>
            <tr class="border-b-2 border-slate-200 text-slate-500 uppercase">
              <th class="py-2">Date</th>
              <th class="py-2">Entreprise</th>
              <th class="py-2">Client</th>
              <th class="py-2 text-right">Vente</th>
              <th class="py-2 text-right">Commission</th>
              <th class="py-2 text-right">Statut</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            ${sales.map(v => {
              const ent = state.entreprises.find(e => e.id === v.entreprise_id)?.nom || resolveSaleArchivedEntName(v) || '—';
              const cli = state.clients.find(c => c.id === v.client_id)?.nom || '—';
              const comm = isOlivier ? v.commission_olivier : v.commission_rep;
              return `
                <tr>
                  <td class="py-2">${esc(v.date_vente)}</td>
                  <td class="py-2 font-semibold">${esc(ent)}</td>
                  <td class="py-2">${esc(cli)}</td>
                  <td class="py-2 text-right tabular-nums">${fmtMoney(v.valeur)}</td>
                  <td class="py-2 text-right font-bold text-emerald-700 tabular-nums">${fmtMoney(comm)}</td>
                  <td class="py-2 text-right">${v.statut_paiement === 'paye' ? 'Payé' : 'À payer'}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>

        ${mileageInfo.entries.length > 0 ? `
          <div class="pt-4 border-t border-slate-200 space-y-2.5">
            <div class="flex items-center justify-between">
              <div class="text-xs font-extrabold uppercase tracking-wider text-slate-700">🧭 Registre des déplacements & adresses visitées</div>
              <div class="text-xs font-extrabold text-sky-700 tabular-nums">Total : ${totalKmFmt} km (${mileageInfo.entries.length} trajet(s))</div>
            </div>
            <table class="w-full text-left border-collapse text-xs">
              <thead>
                <tr class="border-b-2 border-slate-200 text-slate-500 uppercase">
                  <th class="py-2">Date</th>
                  <th class="py-2">Itinéraire complet (Départ → Arrêts)</th>
                  <th class="py-2 text-right">Distance</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                ${mileageInfo.entries.map(tr => `
                  <tr>
                    <td class="py-2 whitespace-nowrap align-top">${esc(tr.date)}</td>
                    <td class="py-2 text-slate-700"><strong>Départ :</strong> ${esc(tr.depart)} → ${(tr.arrets || []).map(a => esc(a)).join(' → ')}${tr.retour ? ` → <em>Retour (${esc(tr.depart)})</em>` : ''}</td>
                    <td class="py-2 text-right font-bold text-sky-700 tabular-nums whitespace-nowrap align-top">${Number(tr.totalKm || 0).toLocaleString('fr-CA', { maximumFractionDigits: 1 })} km</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        ` : ''}
      `;

      const btnSendSingleEmail = document.getElementById('btn-send-payslip-email');
      if (btnSendSingleEmail) {
        btnSendSingleEmail.onclick = async () => {
          const ym = dashPeriod.singleMonth || currentMonthStr;
          await sendStatementsForReps([rep], ym, isConfirmedOnly);
        };
      }

      document.getElementById('btn-export-payslip-csv').onclick = () => {
        const headers = ['Date', 'Mois', 'Entreprise', 'Client', 'Valeur_vente', 'Commission', 'Statut_paiement'];
        const rows = sales.map(v => {
          const ent = state.entreprises.find(e => e.id === v.entreprise_id)?.nom || '';
          const cli = state.clients.find(c => c.id === v.client_id)?.nom || '';
          const comm = isOlivier ? v.commission_olivier : v.commission_rep;
          return [v.date_vente, v.mois_commission, csvCell(ent), csvCell(cli), v.valeur, comm, v.statut_paiement].join(',');
        });
        const blob = new Blob(['\ufeff' + [headers.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `releve-${rep.nom.toLowerCase().replace(/\s+/g, '-')}-${m || 'complet'}.csv`;
        a.click();
      };

      document.getElementById('payslip-modal').classList.remove('hidden');
    };

    window.selectDashMonth = (ym) => {
      const perSel = document.getElementById('dash-filter-period');
      const input = document.getElementById('dash-filter-month');
      if (perSel && input) {
        if (perSel.value === 'specific_month' && input.value === ym) {
          perSel.value = 'all';
        } else {
          perSel.value = 'specific_month';
          input.value = ym;
        }
      }
      syncPeriodInputsVisibility('dash-filter', false);
      korpoSafe('renderAdminDashboard', () => renderAdminDashboard());
    };

