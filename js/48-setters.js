    // =========================================================================
    // SETTERS : rendez-vous bookés par entreprise, facturation et commissions.
    // Un setter se connecte au même portail ; il n'a accès qu'à sa page.
    // =========================================================================
    (function () {
      // Offre « rdv » : compte le mois du booking (sauf annulé). Offre « vente » : compte le mois de la vente.
      const moisDe = (d) => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`; };
      const compte = (r, mois) => (r.offre === 'rdv'
        ? r.statut !== 'annule' && moisDe(r.booke_le) === mois
        : r.statut === 'vendu' && moisDe(r.vendu_le) === mois);
      const grouper = (rdvs, mois, cle, champ) => {
        const out = {};
        for (const r of rdvs.filter((x) => compte(x, mois))) {
          const g = (out[r[cle]] ||= { total: 0, lignes: [] });
          g.total = Math.round((g.total + Number(r[champ])) * 100) / 100;
          g.lignes.push(r);
        }
        return out;
      };
      const facturation = (rdvs, mois) => grouper(rdvs, mois, 'entreprise_id', 'prix');
      const commissions = (rdvs, mois) => grouper(rdvs, mois, 'setter_id', 'prime');

      const $ = (id) => document.getElementById(id);
      const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
      const argent = (n) => `${Number(n).toLocaleString('fr-CA', { maximumFractionDigits: 2 })} $`;
      const quand = (d) => new Date(d).toLocaleString('fr-CA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
      const STATUTS = { a_venir: 'À venir', tenu: 'Tenu', absent: 'Absent', annule: 'Annulé', vendu: 'Vendu' };
      const tuile = (valeur, nom, fort) => `<div class="kx-st-tuile${fort ? ' fort' : ''}"><strong>${valeur}</strong><span>${nom}</span></div>`;

      // Toute erreur de la base est montrée : rien n'est « enregistré » en silence.
      async function lire(requete) {
        const { data, error } = await requete;
        if (error) { toast(error.message, 'error'); throw error; }
        return data || [];
      }

      let entreprises = [], rdvs = [], setters = [], choisie = null;

      // ---------- Vue setter ----------
      async function renderSetter() {
        const moi = currentProfile;
        if (moi?.role !== 'setter') return;
        entreprises = await lire(sb.rpc('korpo_entreprises_setter'));
        rdvs = await lire(sb.from('rdv_setter').select('*').order('booke_le', { ascending: false }));
        const mois = moisDe(new Date()), jour = new Date().toDateString();
        const miens = rdvs.filter((r) => r.setter_id === moi.id);
        const duMois = miens.filter((r) => moisDe(r.booke_le) === mois);
        const aujourdhui = duMois.filter((r) => new Date(r.booke_le).toDateString() === jour && r.statut !== 'annule');
        const gains = commissions(miens, mois)[moi.id] || { total: 0 };
        if (!entreprises.some((e) => e.id === choisie)) choisie = entreprises.length === 1 ? entreprises[0].id : null;
        $('st-bonjour').textContent = `Bonjour ${String(moi.nom).split(' ')[0]}`;
        $('st-chiffres').innerHTML = tuile(aujourdhui.length, 'aujourd’hui') + tuile(duMois.filter((r) => r.statut !== 'annule').length, 'ce mois-ci')
          + tuile(miens.filter((r) => r.statut === 'vendu' && moisDe(r.vendu_le) === mois).length, 'vendus ce mois') + tuile(argent(gains.total), 'ma commission du mois', true);
        $('st-entreprises').innerHTML = entreprises.map((e) => `<button type="button" class="kx-st-choix${e.id === choisie ? ' choisie' : ''}" data-id="${esc(e.id)}">${esc(e.nom)}<b>${aujourdhui.filter((r) => r.entreprise_id === e.id).length}</b></button>`).join('') || 'Aucune entreprise ne vous est offerte pour le moment.';
        const nom = (id) => entreprises.find((e) => e.id === id)?.nom || 'Entreprise retirée';
        $('st-titre').textContent = choisie ? `Nouveau rendez-vous — ${nom(choisie)}` : 'Choisissez d’abord une entreprise';
        $('st-liste').innerHTML = duMois.map((r) => `<div class="kx-st-ligne"><span><b>${esc(r.prospect)}</b><small>${esc(nom(r.entreprise_id))} · ${esc(quand(r.rdv_le))} · ${esc(r.telephone)}</small></span>`
          + `<span>${STATUTS[r.statut]}${r.statut === 'a_venir' ? ` <button type="button" class="kx-st-petit" data-annuler="${esc(r.id)}">Annuler</button>` : ''}</span></div>`).join('') || 'Aucun rendez-vous ce mois-ci.';
      }

      // ---------- Vue direction ----------
      async function renderAdminSetters() {
        if (currentProfile?.role !== 'admin') return;
        setters = await lire(sb.from('setters').select('*'));
        entreprises = await lire(sb.from('entreprises').select('id,nom').order('nom'));
        const offres = await lire(sb.from('offres_setter').select('*'));
        rdvs = await lire(sb.from('rdv_setter').select('*').order('booke_le', { ascending: false }));
        $('sd-mois').value ||= moisDe(new Date());
        const mois = $('sd-mois').value;
        const nomE = (id) => entreprises.find((e) => e.id === id)?.nom || '—';
        const nomS = (id) => setters.find((s) => s.id === id)?.nom || '—';
        const duMois = rdvs.filter((r) => moisDe(r.booke_le) === mois || (r.vendu_le && moisDe(r.vendu_le) === mois));
        const factures = facturation(rdvs, mois), paies = commissions(rdvs, mois);
        const aFacturer = Object.values(factures).reduce((t, f) => t + f.total, 0), aVerser = Object.values(paies).reduce((t, p) => t + p.total, 0);
        $('sd-chiffres').innerHTML = tuile(rdvs.filter((r) => moisDe(r.booke_le) === mois && r.statut !== 'annule').length, 'RDV bookés') + tuile(argent(aFacturer), 'à facturer')
          + tuile(argent(aVerser), 'à verser') + tuile(argent(aFacturer - aVerser), 'reste à Korpo', true);
        $('sd-rdv').innerHTML = duMois.map((r) => `<div class="kx-st-ligne"><span><b>${esc(r.prospect)}</b> · ${esc(nomE(r.entreprise_id))}<small>${esc(nomS(r.setter_id))} · ${esc(quand(r.rdv_le))} · ${esc(r.telephone)} · offre ${argent(r.prix)}${r.note ? ` · ${esc(r.note)}` : ''}</small></span>`
          + `<select data-statut="${esc(r.id)}" aria-label="Statut de ${esc(r.prospect)}">${Object.entries(STATUTS).map(([k, v]) => `<option value="${k}" ${k === r.statut ? 'selected' : ''}>${v}</option>`).join('')}</select></div>`).join('') || 'Aucun rendez-vous ce mois-ci.';
        $('sd-facture').innerHTML = Object.entries(factures).map(([id, f]) => `<div class="kx-st-ligne"><span><b>${esc(nomE(id))}</b><small>${f.lignes.length} rendez-vous facturable(s)</small></span><span><b>${argent(f.total)}</b> <button type="button" class="kx-st-petit" data-copier="${esc(id)}">Copier la liste</button></span></div>`).join('') || 'Rien à facturer ce mois-ci.';
        $('sd-paie').innerHTML = Object.entries(paies).map(([id, p]) => `<div class="kx-st-ligne"><span><b>${esc(nomS(id))}</b><small>${p.lignes.length} rendez-vous payé(s)</small></span><b>${argent(p.total)}</b></div>`).join('') || 'Rien à verser ce mois-ci.';
        const choix = [['', 'Aucune'], ['rdv', '25 $ par RDV booké'], ['vente', '100 $ par RDV vendu']];
        $('sd-offres').innerHTML = entreprises.map((e) => {
          const o = offres.find((x) => x.entreprise_id === e.id)?.offre || '';
          return `<div class="kx-st-ligne"><b>${esc(e.nom)}</b><select data-offre="${esc(e.id)}" aria-label="Offre de ${esc(e.nom)}">${choix.map(([k, v]) => `<option value="${k}" ${k === o ? 'selected' : ''}>${v}</option>`).join('')}</select></div>`;
        }).join('') || 'Aucune entreprise partenaire.';
      }

      // ---------- Page Équipe : la même fiche que pour un représentant ----------
      // Les rendez-vous payés sont notés dans korpo_store (réservé à l'administrateur), un par rendez-vous.
      const fm = (n) => (typeof fmtMoney === 'function' ? fmtMoney(n) : argent(n));
      const somme = (l) => Math.round(l.reduce((t, r) => t + Number(r.prime), 0) * 100) / 100;
      const periode = () => getAdminSubTabMonths($('admin-rep-period-filter')?.value || 'this_month');
      const dans = (date, mois) => Boolean(date) && (!mois.length || mois.includes(moisDe(date)));
      const gagne = (r, mois) => (r.offre === 'rdv' ? r.statut !== 'annule' && dans(r.booke_le, mois) : r.statut === 'vendu' && dans(r.vendu_le, mois));
      let payes = {}, rendu = 0;

      function bilan(s) {
        const mois = periode(), miens = rdvs.filter((r) => r.setter_id === s.id);
        const bookes = miens.filter((r) => r.statut !== 'annule' && dans(r.booke_le, mois));
        const vendus = miens.filter((r) => r.statut === 'vendu' && dans(r.vendu_le, mois));
        const lignes = miens.filter((r) => gagne(r, mois));
        const aVerser = lignes.filter((r) => !payes[r.id]);
        return { mois, bookes, vendus, lignes, aVerser, gagne: somme(lignes), verse: somme(lignes.filter((r) => payes[r.id])), solde: somme(aVerser) };
      }

      const indicateur = (titre, valeur, detail) => `<div class="korpo-subpanel bg-slate-50/90 rounded-2xl border border-slate-200/70 p-3 flex flex-col justify-between">
        <span class="text-[10.5px] font-bold text-slate-400">${titre}</span><div class="mt-1"><strong class="text-sm font-extrabold text-slate-900 tabular-nums">${valeur}</strong><span class="text-[10px] text-slate-500 block">${detail}</span></div></div>`;
      const champ = (nom, titre, valeur, pas) => `<div><label class="block text-[10.5px] font-bold text-slate-600 mb-1">${titre}</label>
        <input type="number" min="0" step="${pas}" data-champ="${nom}" value="${esc(valeur)}" class="w-full px-3 text-xs font-extrabold bg-white border border-slate-200 tabular-nums" /></div>`;
      const texte = (nom, titre, valeur, type, exemple) => `<div><label class="block text-[10.5px] font-bold text-slate-500 mb-1">${titre}</label>
        <input type="${type}" data-champ="${nom}" value="${esc(valeur)}" placeholder="${exemple}" class="w-full px-3 text-xs bg-white border border-slate-200" /></div>`;

      function fiche(s) {
        const b = bilan(s), prof = getRepProfilesStore()[s.id] || {};
        const objectif = Number(prof.objRdv || 0) * Math.max(1, b.mois.length);
        const pct = objectif > 0 && b.mois.length ? Math.round((b.bookes.length / objectif) * 100) : null;
        const taux = b.bookes.length ? (b.vendus.length / b.bookes.length) * 100 : 0;
        return `<div id="setter-card-${esc(s.id)}" class="korpo-entity-card bg-white rounded-3xl border border-slate-200/90 p-5 sm:p-6 shadow-xs flex flex-col justify-between space-y-5 text-left">
          <div class="space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-slate-100">
              <div class="flex items-center gap-3 min-w-0">
                ${entityPhotoHtml('rep', s.id, s.nom)}
                <div class="min-w-0"><div class="flex flex-wrap items-center gap-1.5"><h4 class="text-base font-extrabold text-slate-900 truncate">${esc(s.nom)}</h4>
                  <span class="text-[10.5px] font-bold px-2 py-0.5 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200">Setter${s.actif ? '' : ' · désactivé'}</span></div>
                  <div class="text-xs text-slate-500 truncate">${esc(s.courriel)}</div></div>
              </div>
              <div class="flex items-center gap-1.5 shrink-0">
                <button type="button" data-releve="${esc(s.id)}" class="h-8 px-3 text-xs font-extrabold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl cursor-pointer">🧾 Relevé</button>
                <button type="button" data-taux="${esc(s.id)}" class="h-8 px-3 text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200 rounded-xl cursor-pointer">Taux</button>
                <button type="button" data-retirer="${esc(s.id)}" title="Retirer de l'équipe" class="h-8 w-8 text-xs font-bold text-slate-400 hover:text-rose-600 rounded-xl cursor-pointer">✕</button>
              </div>
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              ${indicateur('RDV bookés', b.bookes.length, `${b.vendus.length} vendu(s)`)}
              ${indicateur('Taux de vente', `${taux.toFixed(1)} %`, `${b.vendus.length}/${b.bookes.length} RDV`)}
              ${indicateur('Commissions', fm(b.gagne), `Versé ${fm(b.verse)}`)}
              ${indicateur('Solde à verser', fm(b.solde), `${b.aVerser.length} RDV non payé(s)`)}
            </div>
            ${pct === null ? '' : `<div class="space-y-1.5"><div class="flex items-center justify-between text-[11px] font-bold tabular-nums"><span class="text-slate-600">Target : ${b.bookes.length} / ${objectif} RDV</span><span class="text-indigo-700 font-extrabold">${pct} %</span></div>
              <div class="w-full h-2 bg-slate-100 rounded-full overflow-hidden"><div class="h-full ${progressColor(pct)} rounded-full" style="width:${Math.min(100, pct)}%"></div></div></div>`}
            <div class="korpo-subpanel rounded-2xl bg-slate-50/90 border border-slate-200/80 p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              ${champ('prime_rdv', 'Commission par RDV booké ($), offre à 25 $', s.prime_rdv, '0.5')}
              ${champ('prime_vente', 'Commission par RDV vendu ($), offre à 100 $', s.prime_vente, '0.5')}
              ${champ('objRdv', 'Obj. RDV (par mois)', prof.objRdv || '', '1')}
              ${champ('objComm', 'Obj. Comm. ($/mois)', prof.objComm || '', '50')}
            </div>
            <details class="korpo-card-accordion korpo-subpanel rounded-2xl bg-slate-50/80 border border-slate-200/80 overflow-hidden">
              <summary class="px-3.5 py-2.5 flex items-center justify-between text-xs font-bold text-slate-700"><span>📱 Nom, téléphone &amp; notes de paie${prof.phone ? ` (${esc(prof.phone)})` : ''}</span><span class="korpo-acc-chevron text-[10px] text-slate-400">▼</span></summary>
              <div class="p-3.5 pt-2 border-t border-slate-200/70 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                ${texte('nom', 'Prénom / Nom', s.nom, 'text', '')}
                ${texte('phone', 'Téléphone cellulaire', prof.phone || '', 'tel', 'Ex. 514-555-0199')}
                ${texte('notes', 'Entité / Notes de paie', prof.notes || '', 'text', 'Ex. Inc. inscrit aux taxes...')}
              </div>
            </details>
          </div>
          <div class="pt-3.5 border-t border-slate-100 flex items-center justify-between gap-2">
            <button type="button" data-actif="${esc(s.id)}" class="h-9 px-3 text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200 rounded-xl cursor-pointer">${s.actif ? 'Désactiver son accès' : 'Réactiver son accès'}</button>
            <button type="button" data-enregistrer="${esc(s.id)}" class="h-9 px-4 text-xs font-extrabold text-white bg-slate-900 rounded-xl cursor-pointer">✓ Enregistrer le profil</button>
          </div>
        </div>`;
      }

      async function renderEquipeSetters() {
        if (currentProfile?.role !== 'admin') return;
        const tour = ++rendu;
        const [liste, tous, noms, paie] = await Promise.all([
          lire(sb.from('setters').select('*').order('nom')),
          lire(sb.from('rdv_setter').select('*').order('booke_le', { ascending: false })),
          lire(sb.from('entreprises').select('id,nom')),
          lire(sb.from('korpo_store').select('item_key,value').eq('store', 'setter_paie')),
        ]);
        if (tour !== rendu) return; // un rendu plus récent est en route
        setters = liste; rdvs = tous; entreprises = noms;
        payes = Object.fromEntries(paie.map((l) => [l.item_key, l.value]));
        $('sd-setters').innerHTML = setters.map(fiche).join('') || '<p>Aucun setter pour le moment. Ajoutez-en un avec « Nouveau membre ».</p>';
      }

      // ---------- Relevé ----------
      function releve(id) {
        const s = setters.find((x) => x.id === id), b = bilan(s);
        const titre = `Relevé — ${s.nom} — ${$('admin-rep-period-filter')?.selectedOptions[0]?.textContent || ''}`;
        const rangs = b.lignes.map((r) => `<tr><td>${esc(quand(r.rdv_le))}</td><td>${esc(r.prospect)}</td><td>${esc(entreprises.find((e) => e.id === r.entreprise_id)?.nom || '—')}</td><td>${STATUTS[r.statut]}</td><td>${payes[r.id] ? 'Payé' : 'À payer'}</td><td style="text-align:right">${fm(r.prime)}</td></tr>`).join('');
        const doc = `<!doctype html><meta charset="utf-8"><style>body{font:14px system-ui,sans-serif;color:#111;margin:16px}table{width:100%;border-collapse:collapse}td,th{border-bottom:1px solid #ddd;padding:6px;text-align:left}</style>
          <h2>${esc(titre)}</h2><table><tr><th>Rendez-vous</th><th>Prospect</th><th>Entreprise</th><th>Statut</th><th>Paie</th><th>Commission</th></tr>${rangs || '<tr><td colspan="6">Aucun rendez-vous payable sur la période.</td></tr>'}</table>
          <p>Gagné : <b>${fm(b.gagne)}</b> · Versé : <b>${fm(b.verse)}</b> · Solde à verser : <b>${fm(b.solde)}</b></p>`;
        $('st-releve')?.remove();
        const d = document.createElement('dialog');
        d.id = 'st-releve';
        d.innerHTML = `<iframe title="${esc(titre)}"></iframe><div><button type="button" data-r="fermer">Fermer</button><button type="button" data-r="imprimer">Imprimer / PDF</button>${b.aVerser.length ? `<button type="button" data-r="payer" class="kx-st-principal">Marquer ${fm(b.solde)} payé</button>` : ''}</div>`;
        d.querySelector('iframe').srcdoc = doc;
        document.body.append(d);
        d.addEventListener('click', async (e) => {
          const action = e.target.dataset.r;
          if (action === 'fermer') d.close();
          if (action === 'imprimer') d.querySelector('iframe').contentWindow.print();
          if (action !== 'payer' || !confirm(`Marquer ${fm(b.solde)} comme versé à ${s.nom} ?`)) return;
          e.target.disabled = true;
          const le = new Date().toISOString();
          await lire(sb.from('korpo_store').upsert(b.aVerser.map((r) => ({ store: 'setter_paie', owner: 'shared', item_key: r.id, value: { montant: Number(r.prime), le }, updated_at: le })), { onConflict: 'store,item_key,owner' }));
          d.close();
          toast('Paie enregistrée ✓');
          renderEquipeSetters();
        });
        d.addEventListener('close', () => d.remove());
        d.showModal();
      }

      $('eq-setters').addEventListener('click', async (e) => {
        const bouton = e.target.closest('button');
        if (!bouton) return;
        const { actif, enregistrer, retirer, taux } = bouton.dataset;
        if (bouton.dataset.releve) return releve(bouton.dataset.releve);
        if (taux) return $(`setter-card-${taux}`).querySelector('[data-champ="prime_rdv"]').focus();
        if (actif) {
          await lire(sb.from('setters').update({ actif: !setters.find((s) => s.id === actif).actif }).eq('id', actif));
          return renderEquipeSetters();
        }
        if (retirer) {
          const s = setters.find((x) => x.id === retirer);
          if (rdvs.some((r) => r.setter_id === retirer)) return toast(`${s.nom} a des rendez-vous à son nom : désactivez son accès pour garder l’historique.`, 'error');
          if (!confirm(`Retirer ${s.nom} de l’équipe ?`)) return;
          await lire(sb.from('setters').delete().eq('id', retirer));
          return renderEquipeSetters();
        }
        if (!enregistrer) return;
        const carte = $(`setter-card-${enregistrer}`), lu = (nom) => carte.querySelector(`[data-champ="${nom}"]`).value.trim();
        if (!lu('nom') || !lu('prime_rdv') || !lu('prime_vente') || !(Number(lu('prime_rdv')) >= 0) || !(Number(lu('prime_vente')) >= 0)) return toast('Remplissez le nom et les deux commissions.', 'error');
        // Les rendez-vous passés gardent la commission qu'ils avaient.
        await lire(sb.from('setters').update({ nom: lu('nom'), prime_rdv: Number(lu('prime_rdv')), prime_vente: Number(lu('prime_vente')) }).eq('id', enregistrer));
        const profils = getRepProfilesStore();
        profils[enregistrer] = { ...profils[enregistrer], phone: lu('phone'), notes: lu('notes'), objRdv: Number(lu('objRdv')) || 0, objComm: Number(lu('objComm')) || 0 };
        saveRepProfilesStore(profils);
        toast('Setter enregistré ✓');
        renderEquipeSetters();
      });

      // La période de la page et les photos redessinent les représentants : les setters suivent
      const equipeDorigine = renderAdminEquipe;
      renderAdminEquipe = function () { equipeDorigine(); renderEquipeSetters(); };

      const vue = $('tab-setter'), direction = $('tab-admin-setters');
      vue.addEventListener('click', async (e) => {
        const choix = e.target.closest('[data-id]');
        if (choix) { choisie = choix.dataset.id; return renderSetter(); }
        const id = e.target.dataset.annuler;
        if (!id || !confirm('Annuler ce rendez-vous ?')) return;
        await lire(sb.from('rdv_setter').update({ statut: 'annule' }).eq('id', id));
        renderSetter();
      });
      $('st-rdv').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!choisie) return toast('Choisissez l’entreprise pour laquelle vous appelez.', 'error');
        const bouton = e.target.querySelector('[type="submit"]');
        if (bouton.disabled) return;
        bouton.disabled = true;
        try {
          await lire(sb.from('rdv_setter').insert({ setter_id: currentProfile.id, entreprise_id: choisie, prospect: $('st-prospect').value.trim(), telephone: $('st-tel').value.trim(), rdv_le: new Date($('st-quand').value).toISOString(), note: $('st-note').value.trim() }));
          e.target.reset();
          toast('Rendez-vous booké ✓');
          await renderSetter();
        } finally { bouton.disabled = false; }
      });

      $('sd-mois').addEventListener('change', renderAdminSetters);
      direction.addEventListener('change', async (e) => {
        const { statut, offre } = e.target.dataset;
        if (statut) await lire(sb.from('rdv_setter').update({ statut: e.target.value }).eq('id', statut));
        else if (offre) await lire(e.target.value ? sb.from('offres_setter').upsert({ entreprise_id: offre, offre: e.target.value }) : sb.from('offres_setter').delete().eq('entreprise_id', offre));
        else return;
        toast('Enregistré ✓');
        renderAdminSetters();
      });
      direction.addEventListener('click', async (e) => {
        const onglet = e.target.dataset.onglet;
        if (onglet) {
          direction.querySelectorAll('[data-onglet]').forEach((b) => b.classList.toggle('choisie', b === e.target));
          direction.querySelectorAll('[data-panneau]').forEach((p) => { p.hidden = p.dataset.panneau !== onglet; });
          return;
        }
        const { copier } = e.target.dataset;
        if (!copier) return;
        const f = facturation(rdvs, $('sd-mois').value)[copier];
        const texte = `${entreprises.find((x) => x.id === copier)?.nom} — ${$('sd-mois').value}\n`
          + f.lignes.map((r) => `- ${r.prospect}, ${r.telephone}, rendez-vous du ${quand(r.rdv_le)}${r.statut === 'vendu' ? ' (vendu)' : ''} : ${argent(r.prix)}`).join('\n') + `\nTotal avant taxes : ${argent(f.total)}`;
        try { await navigator.clipboard.writeText(texte); toast('Liste copiée ✓'); } catch { prompt('Copiez la liste :', texte); }
      });

      window.renderSetter = renderSetter;
      window.renderAdminSetters = renderAdminSetters;
      window.renderEquipeSetters = renderEquipeSetters;
      window.korpoSetters = { facturation, commissions, moisDe };
    })();
