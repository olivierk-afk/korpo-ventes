    window.toggleSelectSale = (id, checked) => {
      if (checked) selectedSaleIds.add(id);
      else selectedSaleIds.delete(id);
      updateBulkBar();
    };

    window.clearBulkSelection = () => {
      selectedSaleIds.clear();
      const master = document.getElementById('select-all-ventes');
      if (master) master.checked = false;
      document.querySelectorAll('.sale-row-cb').forEach(cb => cb.checked = false);
      updateBulkBar();
    };

    window.bulkUpdateStatut = async (field, newVal) => {
      const ids = Array.from(selectedSaleIds);
      if (!ids.length) return;
      const { error } = await sb.from('ventes').update({ [field]: newVal }).in('id', ids);
      if (error) return toast(error.message, 'error');
      const label = field === 'statut_depot'
        ? (newVal === 'depot_recu' ? 'Dépôt confirmé (Lot)' : 'Dépôt remis À confirmer (Lot)')
        : (newVal === 'paye' ? 'Commission marquée Payée (Lot)' : 'Commission remise Non payée (Lot)');
      for (const sid of ids) {
        await recordSaleAudit(sid, label, '', '📦');
      }
      toast(`${ids.length} vente(s) mise(s) à jour`);
      await loadAllData();
      if (field === 'statut_depot' && newVal === 'depot_recu') warnPossibleDuplicateSales(ids);
    };

    window.bulkDeleteVentes = async () => {
      const ids = Array.from(selectedSaleIds);
      if (!ids.length) return;
      const ok = await askConfirm(`Mettre ${ids.length} vente(s) à la corbeille ?`, 'Les ventes sélectionnées pourront être restaurées depuis la corbeille pendant 30 jours.');
      if (!ok) return;
      const toTrash = state.ventes.filter(v => ids.includes(v.id));
      if (toTrash.length) {
        const trashOk = await moveSalesToTrash(toTrash);
        if (!trashOk) return toast('La sauvegarde cloud de la corbeille a échoué : suppression annulée.', 'error');
        for (const ts of toTrash) {

        }
      }
      const { error } = await sb.from('ventes').delete().in('id', ids);
      if (error) return toast(error.message, 'error');
      toast(`${ids.length} vente(s) déplacée(s) dans la corbeille 🗑️`);
      await loadAllData();
    };

    function renderAdminVentes() {
      const q = String(window._globalClientFilterQuery || '').trim().toLowerCase();
      const fRep = document.getElementById('admin-filter-rep').value;
      const fEnt = document.getElementById('admin-filter-ent').value;
      const adminPeriod = readPeriodFilterState('admin-filter');
      const fStat = document.getElementById('admin-filter-statut').value;

      const list = state.ventes.filter(v => {
        if (fRep && v.representant_id !== fRep) return false;
        if (fEnt && v.entreprise_id !== fEnt) return false;
        if (!matchesSalePeriod(v, adminPeriod, false) && !matchesSalePeriod(v, adminPeriod, true)) return false;
        if (fStat === 'depot_attente' && v.statut_depot !== 'a_confirmer') return false;
        if (fStat === 'non_paye' && v.statut_paiement !== 'non_paye') return false;
        if (fStat === 'paye' && v.statut_paiement !== 'paye') return false;
        if (q) {
          const cli = state.clients.find(c => c.id === v.client_id)?.nom || '';
          const note = v.note || '';
          if (!cli.toLowerCase().includes(q) && !note.toLowerCase().includes(q)) return false;
        }
        return true;
      });

      updateSortIndicators('adm', ['date_vente', 'rep_nom', 'entreprise_client', 'valeur', 'commission_rep', 'commission_olivier', 'statut_depot', 'statut_paiement'], adminVentesSort);
      list.sort((a, b) => {
        const col = adminVentesSort.col;
        const dir = adminVentesSort.dir;
        if (col === 'valeur' || col === 'commission_rep' || col === 'commission_olivier') {
          return compareSaleValues(a[col], b[col], dir, true);
        }
        if (col === 'date_vente') {
          const cmp = compareSaleValues(a.date_vente, b.date_vente, dir, false);
          if (cmp !== 0) return cmp;
          const cmpCreated = compareSaleValues(a.created_at || '', b.created_at || '', dir, false);
          if (cmpCreated !== 0) return cmpCreated;
          return compareSaleValues(a.id || '', b.id || '', dir, false);
        }
        if (col === 'rep_nom') {
          const rA = state.representants.find(r => r.id === a.representant_id)?.nom || '';
          const rB = state.representants.find(r => r.id === b.representant_id)?.nom || '';
          return compareSaleValues(rA, rB, dir, false);
        }
        if (col === 'entreprise_client') {
          const eA = state.entreprises.find(e => e.id === a.entreprise_id)?.nom || '';
          const eB = state.entreprises.find(e => e.id === b.entreprise_id)?.nom || '';
          const cmpE = compareSaleValues(eA, eB, dir, false);
          if (cmpE !== 0) return cmpE;
          const cA = state.clients.find(c => c.id === a.client_id)?.nom || '';
          const cB = state.clients.find(c => c.id === b.client_id)?.nom || '';
          return compareSaleValues(cA, cB, dir, false);
        }
        return compareSaleValues(a[col], b[col], dir, false);
      });

      currentFilteredAdminSales = list;
      const signedInAdminPeriod = adminPeriod.mode === 'all'
        ? list
        : list.filter(v => matchesSalePeriod(v, adminPeriod, false));
      const movedInAdminSales = adminPeriod.mode === 'all'
        ? []
        : list.filter(v => !matchesSalePeriod(v, adminPeriod, false) && matchesSalePeriod(v, adminPeriod, true));
      const movedOutSales = signedInAdminPeriod.filter(v => {
        const saleYm = (v.date_vente || '').trim().slice(0, 7);
        const statsYm = getSaleStatsMonth(v);
        if (!saleYm || !statsYm || saleYm === statsYm) return false;
        if (adminPeriod.mode === 'all') return true;
        return !matchesSalePeriod(v, adminPeriod, true);
      });

      const sumVal = signedInAdminPeriod.reduce((s, v) => s + Number(v.valeur || 0), 0);
      const movedOutSum = movedOutSales.reduce((s, v) => s + Number(v.valeur || 0), 0);
      const movedInSum = movedInAdminSales.reduce((s, v) => s + Number(v.valeur || 0), 0);
      const billableAdminSales = list.filter(v => matchesSalePeriod(v, adminPeriod, true));
      const billableSum = Math.round(billableAdminSales.reduce((s, v) => s + Number(v.valeur || 0), 0) * 100) / 100;
      const billableCount = billableAdminSales.length;

      const sumEl = document.getElementById('admin-filter-summary');
      if (sumEl) {
        const movedInBadge = movedInAdminSales.length > 0
          ? `<span class="inline-flex items-center px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-900 border border-indigo-200 font-bold tabular-nums">
              ⤵️ Reportées d'un mois passé : <strong class="ml-1">+ ${fmtMoney(movedInSum)}</strong> (${movedInAdminSales.length})
            </span>`
          : '';
        sumEl.innerHTML = `
          <div class="flex flex-wrap items-center gap-2">
            <span class="inline-flex items-center px-2.5 py-1 rounded-lg bg-slate-100 text-slate-900 font-bold tabular-nums">
              ${ventesIco('copie')} ${signedInAdminPeriod.length} contrat(s) • Total vendu : <strong class="ml-1">${fmtMoney(sumVal)}</strong>
            </span>
            <span class="inline-flex items-center px-2.5 py-1 rounded-lg bg-amber-50 text-amber-900 border border-amber-200 font-bold tabular-nums">
              ${ventesIco('fleche')} Total déplacé : <strong class="ml-1">${movedOutSum > 0 ? `- ${fmtMoney(movedOutSum)}` : fmtMoney(0)}</strong> (${movedOutSales.length})
            </span>
            ${movedInBadge}
            <span class="inline-flex items-center px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-900 border border-emerald-200 font-extrabold tabular-nums">
              ${ventesIco('ok')} Total facturable : <strong class="ml-1">${fmtMoney(billableSum)}</strong> (${billableCount})
            </span>
          </div>
        `;
      }

      updateDedupBadge();
      const tbody = document.getElementById('tbody-admin-ventes');
      const mobileAdminBox = document.getElementById('mobile-admin-ventes-cards');
      if (!list.length) {
        tbody.innerHTML = `<tr><td colspan="8" class="py-12 text-center text-sm text-slate-400">Aucune vente ne correspond à ces critères.</td></tr>`;
        if (mobileAdminBox) {
          mobileAdminBox.innerHTML = `<div class="bg-white rounded-2xl border border-slate-200/80 p-8 text-center text-xs text-slate-400">Aucune vente ne correspond à ces critères.</div>`;
        }
        return;
      }

      if (mobileAdminBox) {
        mobileAdminBox.innerHTML = list.map(v => {
          const rep = state.representants.find(r => r.id === v.representant_id)?.nom || resolveSaleArchivedRepName(v) || '—';
          const ent = state.entreprises.find(e => e.id === v.entreprise_id)?.nom || resolveSaleArchivedEntName(v) || '—';
          const cli = state.clients.find(c => c.id === v.client_id)?.nom || '—';
          const isSuivi = (v.note || '').toUpperCase().includes('[SUIVI]');
          const proofSrc = getProofForSale(v);
          const cleanNote = cleanDisplaySaleNote(v.note);
          const hitRow = isHitSale(v);
          return `
            <div data-sale-id="${v.id}" class="bg-white rounded-2xl border ${hitRow ? 'border-rose-300 bg-rose-50/20' : 'border-slate-200/80'} p-4 shadow-xs space-y-3">
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <div class="flex items-center flex-wrap gap-1.5">
                    ${entBadge(ent)}
                    ${hitBadgeHtml(v)}
                    <span class="text-xs font-bold text-indigo-700">${esc(rep)}</span>
                    <span class="text-[11px] text-slate-400">• ${esc(v.date_vente)}</span>
                    ${v._carriedOverFrom ? `<span class="px-1.5 py-0.5 text-[10px] font-bold rounded-md bg-amber-50 text-amber-800 border border-amber-200">${ventesIco('fleche')} Transférée de ${esc(v._carriedOverFrom)}</span>` : ''}
                  </div>
                  <div class="font-extrabold text-sm text-slate-900 mt-1 truncate">${esc(cli)}</div>
                  ${cleanNote ? `<div class="text-[11px] text-slate-400 truncate">${esc(cleanNote)}</div>` : ''}
                </div>
                <div class="text-right shrink-0 tabular-nums">
                  <div class="text-sm font-extrabold text-slate-900">${fmtMoney(v.valeur)}</div>
                  <button type="button" onclick="openRateAdjustModal('${escJs(v.id)}')" class="mt-0.5 inline-flex flex-col items-end text-right hover:opacity-80">
                    <span class="text-[11px] text-slate-500">Rep: ${fmtMoney(v.commission_rep)} (${fmtPct(v.taux_rep_applique)}) ✎</span>
                    <span class="text-[11px] font-bold text-emerald-600">Oli: ${fmtMoney(v.commission_olivier)} (${fmtPct(v.taux_olivier_applique)}) ✎</span>
                  </button>
                </div>
              </div>

              <div class="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
                <button type="button" onclick="toggleVenteKpiType('${escJs(v.id)}')" class="px-2.5 py-1 text-[11px] font-extrabold rounded-lg border ${isSuivi ? 'bg-purple-50 text-purple-700 border-purple-200' : 'bg-sky-50 text-sky-700 border-sky-200'}">${isSuivi ? 'SUIVI' : 'OTS'}</button>
                <button type="button" onclick="toggleVenteStatut('${escJs(v.id)}', 'statut_depot', '${v.statut_depot === 'depot_recu' ? 'a_confirmer' : 'depot_recu'}')" class="px-2.5 py-1 text-[11px] font-bold rounded-full ${v.statut_depot === 'depot_recu' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-700 border border-amber-200'}">
                  ${v.statut_depot === 'depot_recu' ? (isNoDepositSale(v) ? '✓ Sans dépôt requis' : '✓ Dépôt reçu') : '⏳ À confirmer'}
                </button>
                ${agingBadgeForDeposit(v)}
                <button type="button" onclick="toggleVenteStatut('${escJs(v.id)}', 'statut_paiement', '${v.statut_paiement === 'paye' ? 'non_paye' : 'paye'}')" class="px-2.5 py-1 text-[11px] font-bold rounded-full ${v.statut_paiement === 'paye' ? 'bg-indigo-50 text-indigo-700 border border-indigo-200' : 'bg-slate-100 text-slate-600'}">
                  ${v.statut_paiement === 'paye' ? 'Payé' : 'Non payé'}
                </button>
              </div>

              <div class="grid grid-cols-4 gap-1.5 pt-1">
                ${proofSrc
                  ? `<button type="button" onclick="openProofModal('${escJs(v.id)}')" class="py-2 px-1.5 text-[11px] font-bold rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200 text-center">${ventesIco('photo')} Preuve</button>`
                  : `<label class="cursor-pointer py-2 px-1.5 text-[11px] font-bold rounded-xl bg-slate-100 text-slate-700 text-center">${ventesIco('plus')}${ventesIco('photo')}<input type="file" accept="image/*" class="sr-only" onchange="attachProofToExistingSale('${escJs(v.id)}', this.files[0])" /></label>`
                }
                <button type="button" onclick="openSaleAuditModal('${escJs(v.id)}')" class="py-2 px-1.5 text-[11px] font-bold rounded-xl bg-slate-100 text-slate-700 text-center">${ventesIco('histo')} Audit</button>
                <button type="button" onclick="openEditVenteDrawer('${escJs(v.id)}', false)" class="py-2 px-1.5 text-[11px] font-bold rounded-xl bg-slate-100 text-slate-800 text-center">Modifier</button>
                <button type="button" onclick="deleteVente('${escJs(v.id)}')" class="py-2 px-1.5 text-[11px] font-bold rounded-xl bg-rose-50 text-rose-600 text-center">Supprimer</button>
              </div>
            </div>
          `;
        }).join('');
      }

      tbody.innerHTML = list.map(v => {
        const rep = state.representants.find(r => r.id === v.representant_id)?.nom || resolveSaleArchivedRepName(v) || '—';
        const ent = state.entreprises.find(e => e.id === v.entreprise_id)?.nom || resolveSaleArchivedEntName(v) || '—';
        const cli = state.clients.find(c => c.id === v.client_id)?.nom || '—';
        const isChecked = selectedSaleIds.has(v.id);
        const isSuivi = (v.note || '').toUpperCase().includes('[SUIVI]');
        const cleanNote = cleanDisplaySaleNote(v.note);
        const proofSrc = getProofForSale(v);
        const showMoisDiff = v.mois_commission && v.date_vente && !v.date_vente.startsWith(v.mois_commission);
        return `
          <tr data-sale-id="${v.id}" class="hover:bg-slate-50/90 transition ${isChecked ? 'bg-indigo-50/40' : ''}">
            <td class="py-3 px-3 text-center align-middle">
              <input type="checkbox" class="sale-row-cb rounded border-slate-300 text-indigo-600" ${isChecked ? 'checked' : ''} onchange="toggleSelectSale('${escJs(v.id)}', this.checked)" />
            </td>
            <td class="py-3 px-3 text-xs whitespace-nowrap align-middle">
              <div class="font-semibold text-slate-900 tabular-nums">${esc(v.date_vente)}</div>
              ${showMoisDiff ? `<div class="text-[11px] text-slate-400">Paie ${esc(v.mois_commission)}</div>` : ''}
              ${v._carriedOverFrom ? `<span class="mt-0.5 inline-block px-1.5 py-0.5 text-[10px] font-bold rounded-md bg-amber-50 text-amber-800 border border-amber-200" title="Reportée de ${esc(v._carriedOverFrom)}">${ventesIco('fleche')} ${esc(v._carriedOverFrom)}</span>` : ''}
            </td>
            <td class="py-3 px-3 align-middle">
              <div class="flex items-center gap-2">
                ${entBadge(ent)}
                <span class="font-bold text-slate-900">${esc(cli)}</span>
              </div>
              <div class="flex items-center flex-wrap gap-1.5 mt-1">
                <span class="text-xs font-semibold text-indigo-600">${esc(rep)}</span>
                <span class="text-slate-300">•</span>
                <button type="button" onclick="toggleVenteKpiType('${escJs(v.id)}')" title="Basculer entre OTS et SUIVI"
                  class="px-1.5 py-0.2 text-[10px] font-extrabold rounded border transition ${isSuivi ? 'bg-purple-50 text-purple-700 border-purple-200 hover:bg-purple-100' : 'bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100'}">
                  ${isSuivi ? 'SUIVI' : 'OTS'}
                </button>
                ${hitBadgeHtml(v)}
                ${cleanNote ? `<span class="text-[11px] text-slate-400 truncate max-w-[210px]">${esc(cleanNote)}</span>` : ''}
              </div>
            </td>
            <td class="py-3 px-3 text-right font-bold text-slate-900 tabular-nums whitespace-nowrap align-middle">${fmtMoney(v.valeur)}</td>
            <td class="py-3 px-3 text-right tabular-nums whitespace-nowrap align-middle">
              <div class="font-semibold ${Number(v.commission_rep) < 0 ? 'text-rose-600' : 'text-slate-900'}">${fmtMoney(v.commission_rep)}</div>
              <div class="text-[11px] text-slate-400 inline-flex items-center justify-end gap-1">
                <button type="button" onclick="openRateAdjustModal('${escJs(v.id)}')" title="Ajuster le taux de commission" class="inline-flex items-center gap-0.5 hover:text-indigo-700 font-medium transition">
                  <span>${fmtPct(v.taux_rep_applique)}</span>
                  <span class="text-[10px]">✎</span>
                </button>
                ${(() => {
                  const baseR = getRateForSale(v.representant_id, v.entreprise_id, v.client_id);
                  const diff = baseR ? (Number(v.taux_rep_applique) - Number(baseR.taux)) : 0;
                  const ov = saleBonusOverridesStore[String(v.id)];
                  if (ov?.noBonus) return '<span class="px-1 text-[9px] font-extrabold rounded bg-amber-100 text-amber-800">Base</span>';
                  if (ov?.customManual) return '<span class="px-1 text-[9px] font-extrabold rounded bg-indigo-100 text-indigo-800">Ajusté</span>';
                  return (baseR && diff > 0.0001) ? `<span class="px-1 text-[9px] font-extrabold rounded bg-emerald-100 text-emerald-800">+${formatBonusPctShort(diff)}</span>` : '';
                })()}
              </div>
            </td>
            <td class="py-3 px-3 text-right tabular-nums whitespace-nowrap align-middle">
              <div class="font-bold ${Number(v.commission_olivier) < 0 ? 'text-rose-600' : 'text-emerald-600'}">${fmtMoney(v.commission_olivier)}</div>
              <button type="button" onclick="openRateAdjustModal('${escJs(v.id)}')" title="Ajuster le taux de commission" class="text-[11px] text-slate-400 inline-flex items-center gap-0.5 hover:text-emerald-700 font-medium transition">
                <span>${fmtPct(v.taux_olivier_applique)}</span>
                <span class="text-[10px]">✎</span>
              </button>
            </td>
            <td class="py-3 px-3 whitespace-nowrap align-middle">
              <div class="flex items-center gap-1.5">
                <button onclick="toggleVenteStatut('${escJs(v.id)}', 'statut_depot', '${v.statut_depot === 'depot_recu' ? 'a_confirmer' : 'depot_recu'}')"
                  class="px-2.5 py-1 text-xs font-semibold rounded-full transition ${v.statut_depot === 'depot_recu' ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100' : 'bg-amber-50 text-amber-700 hover:bg-amber-100'}">
                  ${v.statut_depot === 'depot_recu' ? (isNoDepositSale(v) ? 'Sans dépôt requis' : 'Dépôt reçu') : 'À confirmer'}
                </button>
                <button onclick="toggleVenteStatut('${escJs(v.id)}', 'statut_paiement', '${v.statut_paiement === 'paye' ? 'non_paye' : 'paye'}')"
                  class="px-2.5 py-1 text-xs font-semibold rounded-full transition ${v.statut_paiement === 'paye' ? 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}">
                  ${v.statut_paiement === 'paye' ? 'Payé' : 'Non payé'}
                </button>
                ${agingBadgeForDeposit(v)}
              </div>
            </td>
            <td class="py-3 px-3 text-right whitespace-nowrap align-middle">
              <div class="inline-flex items-center gap-1">
                ${proofSrc
                  ? `<button type="button" onclick="openProofModal('${escJs(v.id)}')" title="Voir la preuve photo" class="p-1.5 text-xs font-bold rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 transition">${ventesIco('photo')}</button>`
                  : `<label title="Ajouter une preuve photo" class="cursor-pointer p-1.5 text-xs font-semibold rounded-lg text-slate-400 hover:bg-slate-100 hover:text-indigo-700 transition">${ventesIco('plus')}${ventesIco('photo')}<input type="file" accept="image/*" class="sr-only" onchange="attachProofToExistingSale('${escJs(v.id)}', this.files[0])" /></label>`
                }
                <button onclick="openSaleAuditModal('${escJs(v.id)}')" title="Journal d'audit" class="p-1.5 text-xs rounded-lg text-slate-400 hover:text-indigo-700 hover:bg-slate-100 transition">${ventesIco('histo')}</button>
                <button onclick="openEditVenteDrawer('${escJs(v.id)}', false)" title="Modifier" class="px-2 py-1 text-xs font-semibold text-indigo-600 hover:bg-indigo-50 rounded-lg transition">Modifier</button>
                <button onclick="openEditVenteDrawer('${escJs(v.id)}', true)" title="Dupliquer" class="p-1.5 text-xs rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition">${ventesIco('copie')}</button>
                <button onclick="deleteVente('${escJs(v.id)}')" title="Supprimer" class="p-1.5 text-xs rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition">${ventesIco('poubelle')}</button>
              </div>
            </td>
          </tr>
        `;
      }).join('');
    }

    window.toggleDashFutureQuickView = () => {
      const sel = document.getElementById('dash-filter-period');
      if (!sel) return;
      sel.value = sel.value === 'future' ? 'all' : 'future';
      syncPeriodInputsVisibility('dash-filter', false);
      korpoSafe('renderAdminDashboard', () => renderAdminDashboard());
      if (sel.value === 'future') {
        toast('🔮 Vue Futur activée : affichage des ventes et commissions à venir');
      }
    };

    function syncDashFutureButtonState() {
      const btn = document.getElementById('btn-dash-future-view');
      const badge = document.getElementById('dash-future-btn-badge');
      const futureCount = (state.ventes || []).filter(v => Boolean(getSaleTargetFutureMonth(v))).length;
      if (badge) badge.textContent = String(futureCount);
      if (!btn) return;
      const isFutureActive = document.getElementById('dash-filter-period')?.value === 'future';
      if (isFutureActive) {
        btn.className = 'px-3.5 py-2 text-xs font-extrabold text-white bg-emerald-600 hover:bg-emerald-700 border border-emerald-600 rounded-xl transition flex items-center gap-1.5 shadow-sm ring-2 ring-emerald-400/40';
        if (badge) badge.className = 'px-1.5 py-0.2 text-[10px] font-extrabold rounded-full bg-white text-emerald-800 tabular-nums';
      } else {
        btn.className = 'px-3.5 py-2 text-xs font-extrabold text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded-xl transition flex items-center gap-1.5 shadow-2xs';
        if (badge) badge.className = 'px-1.5 py-0.2 text-[10px] font-extrabold rounded-full bg-emerald-600 text-white tabular-nums';
      }
    }

    function renderAdminDashboard() {
      syncCommDisplayModeButtons();
      syncDashFutureButtonState();
      const dashPeriod = readPeriodFilterState('dash-filter');
      const m = dashPeriod.singleMonth;
      const statsList = state.ventes.filter(v => matchesSalePeriod(v, dashPeriod, true));
      const list = statsList;
      const confirmedList = list.filter(v => v.statut_depot === 'depot_recu');
      const statsConfirmedList = statsList.filter(v => v.statut_depot === 'depot_recu');
      const isConfirmedOnly = commDisplayMode === 'confirme';
      const activeCommList = isConfirmedOnly ? confirmedList : statsList;

      const totVentes = statsList.reduce((s, v) => s + Number(v.valeur), 0);
      const totVentesConf = statsConfirmedList.reduce((s, v) => s + Number(v.valeur), 0);
      const commRepVendu = statsList.reduce((s, v) => s + Number(v.commission_rep), 0);
      const commRepConf = confirmedList.reduce((s, v) => s + Number(v.commission_rep), 0);
      const commOliVendu = statsList.reduce((s, v) => s + Number(v.commission_olivier), 0);
      const commOliConf = confirmedList.reduce((s, v) => s + Number(v.commission_olivier), 0);

      const dashMovedInSales = statsList.filter(v => {
        const saleYm = (v.date_vente || '').trim().slice(0, 7);
        const statsYm = getSaleStatsMonth(v);
        return Boolean(saleYm && statsYm && saleYm !== statsYm);
      });
      const dashMovedInSum = dashMovedInSales.reduce((s, v) => s + Number(v.valeur || 0), 0);
      document.getElementById('dash-total-ventes').textContent = fmtMoney(totVentes);
      const elDashVConf = document.getElementById('dash-total-ventes-confirme');
      if (elDashVConf) elDashVConf.textContent = fmtMoney(totVentesConf);
      const elDashVMoved = document.getElementById('dash-total-ventes-deplace');
      const elDashVMovedRow = document.getElementById('dash-total-ventes-deplace-row');
      if (elDashVMoved) elDashVMoved.textContent = `${fmtMoney(dashMovedInSum)} (${dashMovedInSales.length})`;
      if (elDashVMovedRow) elDashVMovedRow.classList.toggle('hidden', dashMovedInSales.length === 0);

      document.getElementById('dash-total-comm-rep').textContent = fmtMoney(isConfirmedOnly ? commRepConf : commRepVendu);
      const elDashRepV = document.getElementById('dash-comm-rep-vendu');
      if (elDashRepV) elDashRepV.textContent = fmtMoney(commRepVendu);
      const elDashRepC = document.getElementById('dash-comm-rep-confirme');
      if (elDashRepC) elDashRepC.textContent = fmtMoney(commRepConf);

      document.getElementById('dash-total-comm-olivier').textContent = fmtMoney(isConfirmedOnly ? commOliConf : commOliVendu);
      const elDashOliV = document.getElementById('dash-comm-oli-vendu');
      if (elDashOliV) elDashOliV.textContent = fmtMoney(commOliVendu);
      const elDashOliC = document.getElementById('dash-comm-oli-confirme');
      if (elDashOliC) elDashOliC.textContent = fmtMoney(commOliConf);

      document.getElementById('dash-depots-attente').textContent = list.filter(v => v.statut_depot === 'a_confirmer').length;
      renderExecutiveForecast();
      renderFutureMonthsBreakdown();

      const byMonth = new Map();
      state.ventes.forEach(v => {
        const sYm = getSaleStatsMonth(v);
        if (!sYm) return;
        byMonth.set(sYm, (byMonth.get(sYm) || 0) + Number(v.valeur || 0));
      });
      const monthsSorted = Array.from(byMonth.entries()).sort((a, b) => a[0].localeCompare(b[0]));
      const maxVal = Math.max(...monthsSorted.map(x => x[1]), 1);

      document.getElementById('dash-monthly-chart').innerHTML = monthsSorted.length
        ? monthsSorted.map(([ym, total]) => {
            const hPct = Math.max(10, Math.round((total / maxVal) * 100));
            const isSelected = dashPeriod.mode === 'future' ? (ym > currentMonthStr) : (m === ym);
            return `
              <button onclick="selectDashMonth('${escJs(ym)}')" class="group flex flex-col items-center gap-2 text-center focus:outline-none">
                <span class="text-[10px] font-bold text-slate-500 group-hover:text-indigo-600 tabular-nums">${Math.round(total / 1000)}k$</span>
                <div class="w-full h-28 bg-slate-100 rounded-xl flex items-end p-1">
                  <div class="w-full rounded-lg transition-all ${isSelected ? 'bg-emerald-500' : 'bg-indigo-600 group-hover:bg-indigo-500'}" style="height: ${hPct}%"></div>
                </div>
                <span class="text-[11px] font-bold ${isSelected ? 'text-emerald-600' : 'text-slate-600'}">${esc(formatYearMonthLabelFr(ym, true))}</span>
              </button>
            `;
          }).join('')
        : `<p class="col-span-full text-xs text-slate-400">Aucune donnée mensuelle disponible.</p>`;

      const dashRepEntities = [
        ...state.representants.map(r => ({ ...r, _isArchived: false })),
        ...Object.values(archivedRepsStore || {})
          .filter(a => a && a.nom && !state.representants.some(r => r.nom.toLowerCase() === a.nom.toLowerCase()))
          .map(a => ({ id: a.id || `arch_rep_${a.nom}`, nom: a.nom, _isArchived: true }))
      ];
      const matchDashRepSale = (v, r) => {
        if (!r._isArchived) return String(v.representant_id) === String(r.id);
        return resolveSaleArchivedRepName(v).toLowerCase() === r.nom.toLowerCase();
      };
      const rankedReps = dashRepEntities.map(r => {
        const subAll = statsList.filter(v => matchDashRepSale(v, r));
        const subComm = activeCommList.filter(v => matchDashRepSale(v, r));
        const ventesVol = subAll.reduce((s, v) => s + Number(v.valeur || 0), 0);
        const commRepVol = subComm.reduce((s, v) => s + Number(v.commission_rep || 0), 0);
        const commOliVol = subComm.reduce((s, v) => s + Number(v.commission_olivier || 0), 0);
        const commBaseVol = subComm.reduce((s, v) => s + Number(v.valeur || 0), 0);
        const margePct = commBaseVol > 0 ? ((commOliVol / commBaseVol) * 100) : 0;
        return { r, ventesVol, commRepVol, commOliVol, margePct };
      }).filter(item => !item.r._isArchived || item.ventesVol > 0 || item.commRepVol !== 0 || item.commOliVol !== 0)
        .sort((a, b) => {
          if (Math.abs(b.commOliVol - a.commOliVol) > 0.005) return b.commOliVol - a.commOliVol;
          if (Math.abs(b.margePct - a.margePct) > 0.005) return b.margePct - a.margePct;
          return b.ventesVol - a.ventesVol;
        });

      const repMedals = ['🥇', '🥈', '🥉'];
      document.getElementById('tbody-dash-rep').innerHTML = rankedReps.map((item, idx) => {
        const rankTag = item.commOliVol > 0 && idx < 3
          ? `<span class="text-sm leading-none">${repMedals[idx]}</span>`
          : `<span class="text-[11px] font-bold text-slate-400 w-4 text-center">#${idx + 1}</span>`;
        return `
          <tr class="h-11 ${idx === 0 && item.commOliVol > 0 ? 'bg-emerald-50/40' : ''}">
            <td class="py-2.5 pr-2 font-semibold text-slate-900 whitespace-nowrap align-middle">
              <div class="inline-flex items-center gap-1.5">
                ${rankTag}
                <span>${esc(item.r.nom)}</span>
                ${item.r._isArchived ? `<span class="px-1.5 py-0.2 text-[9px] font-bold rounded bg-slate-100 text-slate-500">Archivé</span>` : ''}
              </div>
            </td>
            <td class="py-2.5 px-2 text-right tabular-nums font-medium whitespace-nowrap align-middle">${fmtMoney(item.ventesVol)}</td>
            <td class="py-2.5 px-2 text-right tabular-nums text-amber-600 font-semibold whitespace-nowrap align-middle">${fmtMoney(item.commRepVol)}</td>
            <td class="py-2.5 px-2 text-right tabular-nums text-emerald-600 font-extrabold whitespace-nowrap align-middle">${fmtMoney(item.commOliVol)}</td>
            <td class="py-2.5 px-2 text-right tabular-nums whitespace-nowrap align-middle">
              <span class="px-1.5 py-0.5 text-[11px] font-bold rounded-md ${item.margePct > 0 ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/80' : 'text-slate-400'}">
                ${item.margePct > 0 ? `${item.margePct.toFixed(2)} %` : '—'}
              </span>
            </td>
            <td class="py-2.5 pl-2 text-right whitespace-nowrap align-middle">
              ${item.r._isArchived ? '<span class="text-[11px] text-slate-400">—</span>' : `<button onclick="openPayslipModal('${escJs(item.r.id)}')" class="px-2.5 py-1 text-[11px] font-semibold bg-slate-100 hover:bg-indigo-600 hover:text-white text-slate-700 rounded-lg transition">Relevé</button>`}
            </td>
          </tr>
        `;
      }).join('');

      const dashEntEntities = [
        ...state.entreprises.map(e => ({ ...e, _isArchived: false })),
        ...Object.values(archivedEntreprisesStore || {})
          .filter(a => a && a.nom && !state.entreprises.some(e => e.nom.toLowerCase() === a.nom.toLowerCase()))
          .map(a => ({ id: a.id || `arch_ent_${a.nom}`, nom: a.nom, _isArchived: true }))
      ];
      const matchDashEntSale = (v, e) => {
        if (!e._isArchived) return String(v.entreprise_id) === String(e.id);
        return resolveSaleArchivedEntName(v).toLowerCase() === e.nom.toLowerCase();
      };
      const rankedEntreprises = dashEntEntities.map(e => {
        const subAll = statsList.filter(v => matchDashEntSale(v, e));
        const subComm = activeCommList.filter(v => matchDashEntSale(v, e));
        const ventesVol = subAll.reduce((s, v) => s + Number(v.valeur || 0), 0);
        const commRepVol = subComm.reduce((s, v) => s + Number(v.commission_rep || 0), 0);
        const commOliVol = subComm.reduce((s, v) => s + Number(v.commission_olivier || 0), 0);
        const commBaseVol = subComm.reduce((s, v) => s + Number(v.valeur || 0), 0);
        const margePct = commBaseVol > 0 ? ((commOliVol / commBaseVol) * 100) : 0;
        return { e, ventesVol, commRepVol, commOliVol, margePct };
      }).filter(item => !item.e._isArchived || item.ventesVol > 0 || item.commRepVol !== 0 || item.commOliVol !== 0)
        .sort((a, b) => {
        if (Math.abs(b.commOliVol - a.commOliVol) > 0.005) return b.commOliVol - a.commOliVol;
        if (Math.abs(b.margePct - a.margePct) > 0.005) return b.margePct - a.margePct;
        return b.ventesVol - a.ventesVol;
      });

      const entMedals = ['🥇', '🥈', '🥉'];
      document.getElementById('tbody-dash-ent').innerHTML = rankedEntreprises.map((item, idx) => {
        const rankTag = item.commOliVol > 0 && idx < 3
          ? `<span class="text-sm leading-none">${entMedals[idx]}</span>`
          : `<span class="text-[11px] font-bold text-slate-400 w-4 text-center">#${idx + 1}</span>`;
        return `
          <tr class="h-11 ${idx === 0 && item.commOliVol > 0 ? 'bg-emerald-50/40' : ''}">
            <td class="py-2.5 pr-2 whitespace-nowrap align-middle">
              <div class="inline-flex items-center gap-1.5">
                ${rankTag}
                ${entBadge(item.e.nom)}
              </div>
            </td>
            <td class="py-2.5 px-2 text-right tabular-nums font-medium whitespace-nowrap align-middle">${fmtMoney(item.ventesVol)}</td>
            <td class="py-2.5 px-2 text-right tabular-nums text-amber-600 font-semibold whitespace-nowrap align-middle">${fmtMoney(item.commRepVol)}</td>
            <td class="py-2.5 px-2 text-right tabular-nums text-emerald-600 font-extrabold whitespace-nowrap align-middle">${fmtMoney(item.commOliVol)}</td>
            <td class="py-2.5 pl-2 text-right tabular-nums whitespace-nowrap align-middle">
              <span class="px-1.5 py-0.5 text-[11px] font-bold rounded-md ${item.margePct > 0 ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/80' : 'text-slate-400'}">
                ${item.margePct > 0 ? `${item.margePct.toFixed(2)} %` : '—'}
              </span>
            </td>
          </tr>
        `;
      }).join('');

      // ACTIVITÉ RÉCENTE (CONSERVÉE)
      const activityEl = document.getElementById('dash-recent-activity-list');
      if (activityEl) {
        const recentSales = [...statsList]
          .sort((a, b) => String(b.created_at || b.date_vente || '').localeCompare(String(a.created_at || a.date_vente || '')))
          .slice(0, 8);

        activityEl.innerHTML = recentSales.length
          ? recentSales.map(v => {
              const repN = state.representants.find(r => String(r.id) === String(v.representant_id))?.nom || resolveSaleArchivedRepName(v) || 'Rep';
              const entN = state.entreprises.find(e => String(e.id) === String(v.entreprise_id))?.nom || resolveSaleArchivedEntName(v) || 'Partenaire';
              const cliN = state.clients.find(c => String(c.id) === String(v.client_id))?.nom || 'Client';
              const isConfirmed = v.statut_depot === 'depot_recu';
              const isHit = isHitSale(v);
              const statusTile = isHit
                ? `<span class="w-6 h-6 rounded-lg bg-rose-100 text-rose-700 border border-rose-200 flex items-center justify-center text-xs font-extrabold shrink-0" title="HIT">!</span>`
                : (isConfirmed
                  ? `<span class="w-6 h-6 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center justify-center text-xs font-extrabold shrink-0" title="Confirmé">${ventesIco('ok')}</span>`
                  : `<span class="w-6 h-6 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 flex items-center justify-center text-xs font-extrabold shrink-0" title="En attente">•</span>`);

              return `
                <div class="px-5 py-3 hover:bg-slate-50 transition flex items-center justify-between gap-3">
                  <div class="flex items-center gap-3 min-w-0">
                    <div class="w-8 h-8 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200/80 text-xs font-extrabold flex items-center justify-center shrink-0" style="${photoRepCss(repN)}">${esc(repN.slice(0, 2).toUpperCase())}</div>
                    <div class="min-w-0">
                      <div class="text-xs font-bold text-slate-900 truncate">${esc(cliN)} <span class="text-slate-400 font-semibold">• ${esc(entN)}</span></div>
                      <div class="text-[11px] text-slate-500 truncate">${esc(repN)} • ${esc(v.date_vente || '')}</div>
                    </div>
                  </div>
                  <div class="flex items-center gap-2 shrink-0">
                    <span class="text-xs font-extrabold text-slate-900 tabular-nums">${fmtMoney0(v.valeur)}</span>
                    ${statusTile}
                  </div>
                </div>
              `;
            }).join('')
          : `<div class="p-6 text-center text-xs text-slate-400">Aucune activité récente sur cette période.</div>`;
      }
    }

