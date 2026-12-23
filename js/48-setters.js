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
        $('sd-setters').innerHTML = setters.map((s) => `<div class="kx-st-ligne"><span><b>${esc(s.nom)}</b><small>${esc(s.courriel)} · ${argent(s.prime_rdv)} par RDV booké · ${argent(s.prime_vente)} par RDV vendu</small></span><button type="button" class="kx-st-petit" data-actif="${esc(s.id)}">${s.actif ? 'Désactiver' : 'Réactiver'}</button></div>`).join('') || 'Aucun setter pour le moment.';
        const choix = [['', 'Aucune'], ['rdv', '25 $ par RDV booké'], ['vente', '100 $ par RDV vendu']];
        $('sd-offres').innerHTML = entreprises.map((e) => {
          const o = offres.find((x) => x.entreprise_id === e.id)?.offre || '';
          return `<div class="kx-st-ligne"><b>${esc(e.nom)}</b><select data-offre="${esc(e.id)}" aria-label="Offre de ${esc(e.nom)}">${choix.map(([k, v]) => `<option value="${k}" ${k === o ? 'selected' : ''}>${v}</option>`).join('')}</select></div>`;
        }).join('') || 'Aucune entreprise partenaire.';
      }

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
        const { actif, copier } = e.target.dataset;
        if (actif) {
          await lire(sb.from('setters').update({ actif: !setters.find((s) => s.id === actif).actif }).eq('id', actif));
          return renderAdminSetters();
        }
        if (!copier) return;
        const f = facturation(rdvs, $('sd-mois').value)[copier];
        const texte = `${entreprises.find((x) => x.id === copier)?.nom} — ${$('sd-mois').value}\n`
          + f.lignes.map((r) => `- ${r.prospect}, ${r.telephone}, rendez-vous du ${quand(r.rdv_le)}${r.statut === 'vendu' ? ' (vendu)' : ''} : ${argent(r.prix)}`).join('\n') + `\nTotal avant taxes : ${argent(f.total)}`;
        try { await navigator.clipboard.writeText(texte); toast('Liste copiée ✓'); } catch { prompt('Copiez la liste :', texte); }
      });
      $('sd-ajout').addEventListener('submit', async (e) => {
        e.preventDefault();
        const courriel = $('sd-courriel').value.trim().toLowerCase();
        const fiche = { nom: $('sd-nom').value.trim(), courriel, prime_rdv: Number($('sd-prime-rdv').value), prime_vente: Number($('sd-prime-vente').value) };
        // Même courriel : on met à jour la fiche (les rendez-vous passés gardent leur commission).
        const existant = setters.find((s) => s.courriel.toLowerCase() === courriel);
        await lire(existant ? sb.from('setters').update(fiche).eq('id', existant.id) : sb.from('setters').insert(fiche));
        e.target.reset();
        toast('Setter enregistré ✓');
        renderAdminSetters();
      });

      window.renderSetter = renderSetter;
      window.renderAdminSetters = renderAdminSetters;
      window.korpoSetters = { facturation, commissions, moisDe };
    })();
