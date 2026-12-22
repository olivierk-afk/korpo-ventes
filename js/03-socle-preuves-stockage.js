    // =========================================================================
    // PREUVES PHOTO : stockées dans Supabase Storage (bucket privé « preuves-ventes »).
    // ventes.preuve_url contient le chemin du fichier ; l'affichage passe par des URL signées (1 h).
    // Les anciennes preuves en base64 restent lisibles et sont migrées automatiquement vers Storage.
    // =========================================================================
    const PROOF_BUCKET = 'preuves-ventes';
    const proofUrlCache = new Map();          // chemin Storage -> { url, exp }
    const proofMigrationTried = new Set();    // ventes déjà tentées pendant cette session
    const isProofPath = (r) => typeof r === 'string' && r !== '' && !/^(data:|https?:|blob:)/i.test(r);
    function dataUrlToBlob(dataUrl) {
      const [head, b64] = String(dataUrl).split(',');
      const mime = (head.match(/data:([^;]+)/) || [])[1] || 'image/jpeg';
      const bin = atob(b64 || ''), u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      return new Blob([u8], { type: mime });
    }
    // Retourne le chemin Storage ; si Storage est indisponible, retourne le base64 d'origine (ancien mode)
    async function uploadProofDataUrl(dataUrl) {
      try {
        const path = `${currentUser?.id || 'anon'}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
        const { error } = await sb.storage.from(PROOF_BUCKET).upload(path, dataUrlToBlob(dataUrl), { contentType: 'image/jpeg', upsert: false });
        if (error) throw error;
        return path;
      } catch (e) { console.warn('Storage indisponible, preuve conservée en base64 :', e && e.message); return dataUrl; }
    }
    async function refreshProofUrls(rows) {
      const now = Date.now();
      const need = [...new Set((rows || []).map(v => v && v.preuve_url).filter(isProofPath))]
        .filter(p => !(proofUrlCache.get(p)?.exp > now + 60000));
      for (let i = 0; i < need.length; i += 100) {
        try {
          const { data, error } = await sb.storage.from(PROOF_BUCKET).createSignedUrls(need.slice(i, i + 100), 3600);
          if (error) throw error;
          (data || []).forEach(d => { if (d.signedUrl) proofUrlCache.set(d.path, { url: d.signedUrl, exp: now + 3600 * 1000 }); });
        } catch (e) { console.warn('URL signées indisponibles :', e && e.message); }
      }
    }
    // Valeur à écrire dans preuve_url : chemin (nouvelle photo), undefined (inchangée) ou null (supprimée)
    async function resolveProofForSave(hadProof) {
      const p = pendingProofDataUrl;
      if (p && p.startsWith('data:')) return await uploadProofDataUrl(p);
      if (p) return undefined;
      return hadProof ? null : undefined;
    }
    // Migration en arrière-plan des anciennes preuves (base64 en base ou dans le navigateur) vers Storage
    async function migrateLegacyProofs(rows) {
      let done = 0;
      const seen = new Set();
      for (const v of rows || []) {
        if (!v || seen.has(String(v.id)) || done >= 15) continue;
        seen.add(String(v.id));
        const sid = String(v.id);
        const legacy = (typeof v.preuve_url === 'string' && v.preuve_url.startsWith('data:')) ? v.preuve_url
          : (!v.preuve_url && typeof saleProofsStore[sid] === 'string' && saleProofsStore[sid].startsWith('data:') ? saleProofsStore[sid] : '');
        if (!legacy || proofMigrationTried.has(sid)) continue;
        proofMigrationTried.add(sid);
        const path = await uploadProofDataUrl(legacy);
        if (path === legacy) continue; // Storage indisponible
        const { error } = await sb.from('ventes').update({ preuve_url: path }).eq('id', v.id);
        if (error) { try { await sb.storage.from(PROOF_BUCKET).remove([path]); } catch (e) {} continue; }
        delete saleProofsStore[sid]; v.preuve_url = path; done++;
      }
      if (done) { saveSaleProofsStore(); try { await loadAllData(); } catch (e) {} }
    }

    // Date locale AAAA-MM-JJ (toISOString() donne la date UTC : le soir, au Québec, c'est déjà « demain »)
    function localYmd(d = new Date()) {
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
    // Cellule CSV : guillemets/virgules/retours à la ligne + neutralisation des formules Excel (=, +, -, @)
    function csvCell(v, isText = true) {
      let s = String(v ?? '');
      if (isText && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
      return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    }
    // Montant saisi en format FR ou EN : "1 234,56", "1,234.56", "12,345", "$1.234.567"
    function parseAmount(raw) {
      let s = String(raw ?? '').replace(/[\s\u00A0$€]/g, '').replace(/CAD/i, '');
      if (!s) return NaN;
      const neg = /^\(.*\)$/.test(s) || s.startsWith('-');
      s = s.replace(/[()\-]/g, '');
      const lastDot = s.lastIndexOf('.'), lastComma = s.lastIndexOf(',');
      if (lastDot >= 0 && lastComma >= 0) {
        const dec = lastDot > lastComma ? '.' : ',';
        const thou = dec === '.' ? ',' : '.';
        s = s.split(thou).join('').replace(dec, '.');
      } else if (lastComma >= 0) {
        s = /^\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
      } else if ((s.match(/\./g) || []).length > 1) {
        s = s.replace(/\./g, '');
      }
      const n = parseFloat(s);
      return isNaN(n) ? NaN : (neg ? -n : n);
    }
    // Lecture paginée (Supabase limite chaque requête à 1 000 lignes par défaut)
    async function fetchAllRows(buildQuery) {
      const PAGE = 1000;
      const out = [];
      let from = 0;
      for (;;) {
        const { data, error } = await buildQuery().range(from, from + PAGE - 1);
        if (error) throw error;
        if (!data || !data.length) break;
        out.push(...data);
        from += data.length;
      }
      return out;
    }

