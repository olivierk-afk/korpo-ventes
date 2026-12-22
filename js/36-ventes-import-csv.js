    function parseCsvText(text, sep) {
      const rows = [];
      let row = [], cur = '', inQ = false;
      for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (inQ) {
          if (ch === '"') {
            if (text[i + 1] === '"') { cur += '"'; i++; } else { inQ = false; }
          } else { cur += ch; }
        } else if (ch === '"') {
          inQ = true;
        } else if (ch === sep) {
          row.push(cur); cur = '';
        } else if (ch === '\n') {
          row.push(cur); rows.push(row); row = []; cur = '';
        } else if (ch !== '\r') {
          cur += ch;
        }
      }
      if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
      return rows;
    }

    function parseCsvLine(line, sep) {
      return (parseCsvText(line, sep)[0] || ['']).map(c => c.trim());
    }

    // Repère les colonnes par leur en-tête (compatible avec le fichier produit par « Exporter CSV »)
    function csvHeaderIndex(headerCols) {
      const norm = s => String(s || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
      const idx = {};
      headerCols.forEach((h, i) => { if (idx[norm(h)] === undefined) idx[norm(h)] = i; });
      const pick = (...names) => { for (const n of names) if (idx[n] !== undefined) return idx[n]; return -1; };
      return {
        date: pick('date_vente', 'date'),
        mois: pick('mois_commission', 'mois'),
        rep: pick('representant', 'rep'),
        ent: pick('entreprise'),
        cli: pick('client'),
        val: pick('valeur', 'montant', 'valeur_vente'),
        note: pick('note', 'notes'),
        type: pick('type', 'kpi', 'type_kpi')
      };
    }

    document.getElementById('csv-import-input')?.addEventListener('change', async (e) => {
      const input = e.target;
      const file = input.files[0];
      if (!file) return;
      let imported = 0, skipped = 0;
      try {
        const text = (await file.text()).replace(/^\uFEFF/, '');
        const firstLine = text.split(/\r?\n/, 1)[0] || '';
        const sep = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
        const table = parseCsvText(text, sep).filter(r => r.some(c => String(c).trim()));
        if (table.length < 2) return toast('Fichier CSV vide', 'error');

        const H = csvHeaderIndex(table[0]);
        const headerMode = H.rep >= 0 && H.ent >= 0 && H.cli >= 0 && H.val >= 0;
        // Ancien format sans en-têtes reconnus : date, mois, représentant, entreprise, client, valeur, note, type
        const col = headerMode ? H : { date: 0, mois: 1, rep: 2, ent: 3, cli: 4, val: 5, note: 6, type: 7 };

        for (let i = 1; i < table.length; i++) {
          const cols = table[i].map(c => String(c).trim());
          if (!headerMode && cols.length < 6) { skipped++; continue; }
          const get = k => (col[k] >= 0 ? (cols[col[k]] || '') : '');

          const rep = state.representants.find(r => r.nom.toLowerCase() === get('rep').toLowerCase());
          const ent = state.entreprises.find(en => en.nom.toLowerCase().replace(/\s+/g, '') === get('ent').toLowerCase().replace(/\s+/g, ''));
          const cliNom = get('cli');
          if (!rep || !ent || !cliNom) { skipped++; continue; }

          let dateVente = get('date');
          const fr = dateVente.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
          if (fr) dateVente = `${fr[3]}-${fr[2].padStart(2, '0')}-${fr[1].padStart(2, '0')}`;
          if (!/^\d{4}-\d{2}-\d{2}$/.test(dateVente)) { skipped++; continue; }
          let moisComm = get('mois');
          if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(moisComm)) moisComm = dateVente.slice(0, 7);

          const cleanVal = parseAmount(get('val'));
          if (!isFinite(cleanVal)) { skipped++; continue; }

          const note = get('note');
          const rowJoined = (headerMode ? `${note} ${get('type')}` : cols.slice(6).join(' ')).toUpperCase();
          const kpiTag = rowJoined.includes('SUIVI') ? 'SUIVI' : 'OTS';
          const cleanNoteBody = note.replace(/^\[(OTS|SUIVI)\]\s*/i, '').replace(/\[(REP|ENT):[^\]]+\]\s*/ig, '').replace(/\[SANSDEPOT\]\s*/ig, '').trim();
          const finalNote = cleanNoteBody ? `[${kpiTag}] ${cleanNoteBody}` : `[${kpiTag}]`;

          try {
            const clientId = await getOrCreateClient(cliNom, ent.id);
            const { error } = await sb.from('ventes').insert({
              representant_id: rep.id,
              entreprise_id: ent.id,
              client_id: clientId,
              valeur: cleanVal,
              date_vente: dateVente,
              mois_commission: moisComm,
              note: finalNote
            });
            if (error) skipped++; else imported++;
          } catch (rowErr) {
            skipped++;
          }
        }
        toast(skipped > 0 ? `${imported} vente(s) importée(s), ${skipped} ignorée(s)` : `${imported} vente(s) importée(s)`);
      } catch (err) {
        toast(`Import impossible : ${err.message}`, 'error');
      } finally {
        input.value = '';
        await loadAllData();
      }
    });

  
