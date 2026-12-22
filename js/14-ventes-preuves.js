    // =========================================================================
    let saleProofsStore = lsGetJson('korpo_sale_proofs_v1', '{}');
    let pendingProofDataUrl = '';

    function saveSaleProofsStore() {
      try {
        lsSet('korpo_sale_proofs_v1', JSON.stringify(saleProofsStore));
      } catch (e) {
        console.warn('Stockage local saturé pour les aperçus photo');
      }
    }

    function compressImageToDataUrl(file, maxWidth = 640, quality = 0.62) {
      return new Promise((resolve, reject) => {
        const objectUrl = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
          try {
            const scale = Math.min(1, maxWidth / Math.max(img.width, img.height, 1));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(img.width * scale));
            canvas.height = Math.max(1, Math.round(img.height * scale));
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL('image/jpeg', quality);
            URL.revokeObjectURL(objectUrl);
            resolve(dataUrl);
          } catch (err) {
            URL.revokeObjectURL(objectUrl);
            reject(err);
          }
        };
        img.onerror = (err) => {
          URL.revokeObjectURL(objectUrl);
          reject(err);
        };
        img.src = objectUrl;
      });
    }

    function getDaysSince(dateStr) {
      if (!dateStr) return 0;
      const d = new Date(dateStr + 'T00:00:00');
      const now = new Date();
      return Math.max(0, Math.floor((now - d) / (1000 * 60 * 60 * 24)));
    }

    function isHitSale(v) {
      if (!v) return false;
      if (v._isHit) return true;
      if (Number(v.commission_rep) < 0 || Number(v.commission_olivier) < 0) return true;
      return /\[HIT(?::(?:REP|OLIVIER|BOTH))?\]/i.test(String(v.note || ''));
    }

    // Icônes des ventes : même taille et même alignement partout (les émojis variaient d'un appareil à l'autre)
    const VENTES_ICONES = {
      photo: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
      plus: '<path d="M12 5v14M5 12h14"/>',
      histo: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
      poubelle: '<path d="M4 7h16M10 11v6M14 11v6M5 7l1 13h12l1-13M9 7V4h6v3"/>',
      copie: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V4H4v12h4"/>',
      cadenas: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
      alerte: '<path d="M12 4 2.5 20h19z"/><path d="M12 10v4M12 17v.5"/>',
      fleche: '<path d="m15 6 5 5-5 5"/><path d="M20 11h-9a6 6 0 0 0-6 6v2"/>',
      attente: '<path d="M7 3h10M7 21h10M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9s8 4 8 9"/>',
      ok: '<path d="m4 12.5 5 5L20 6.5"/>'
    };
    function ventesIco(nom) {
      return `<svg class="v-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${VENTES_ICONES[nom]}</svg>`;
    }

    function hitBadgeHtml(v) {
      if (!isHitSale(v)) return '';
      const rawN = String(v.note || '');
      const m = rawN.match(/\[HIT:(REP|OLIVIER|BOTH)\]/i);
      const bearer = v._hitBearer || (m ? m[1].toLowerCase() : (
        Number(v.commission_rep) < 0 && Number(v.commission_olivier) >= 0 ? 'rep' :
        (Number(v.commission_olivier) < 0 && Number(v.commission_rep) >= 0 ? 'olivier' : 'both')
      ));
      const lbl = bearer === 'rep' ? 'HIT Rep' : (bearer === 'olivier' ? 'HIT Olivier' : 'HIT Rep+Oli');
      return `<span class="px-1.5 py-0.5 text-[10px] font-extrabold rounded-md bg-rose-100 text-rose-700 border border-rose-200" title="Remboursement / reprise de commission">${ventesIco('alerte')} ${lbl}</span>`;
    }

    function cleanDisplaySaleNote(noteStr) {
      return String(noteStr || '')
        .replace(/^\[(OTS|SUIVI)\]\s*/i, '').replace(/\[(REP|ENT):[^\]]+\]\s*/ig, '').replace(/\[SANSDEPOT\]\s*/ig, '')
        .replace(/\[HIT(?::(?:REP|OLIVIER|BOTH))?\]\s*/ig, '')
        .trim();
    }

    function agingBadgeForDeposit(v) {
      if (v.statut_depot === 'depot_recu') return '';
      const days = getDaysSince(v.date_vente);
      if (days >= 7) {
        return `<span class="ml-1.5 inline-flex items-center px-2 py-0.5 text-[10px] font-extrabold rounded-full bg-rose-100 text-rose-700 border border-rose-200" title="En attente depuis ${days} jours">${ventesIco('alerte')} ${days}j</span>`;
      }
      if (days >= 3) {
        return `<span class="ml-1.5 inline-flex items-center px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-amber-100 text-amber-800">${days}j</span>`;
      }
      return '';
    }

    function getProofForSale(sale) {
      const r = getProofRef(sale);
      return isProofPath(r) ? (proofUrlCache.get(r)?.url || '') : r;
    }

    // Valeur brute stockée (chemin Storage, base64 ancien format ou cache local)
    function getProofRef(sale) {
      if (sale.preuve_url) return sale.preuve_url;
      const keyById = sale.id ? String(sale.id) : '';
      if (keyById && saleProofsStore[keyById]) return saleProofsStore[keyById];
      const compositeKey = `${sale.date_vente}_${sale.client_nom || ''}_${sale.valeur}`;
      return saleProofsStore[compositeKey] || '';
    }

    window.removeProofFromSale = async (saleId) => {
      const sid = String(saleId);
      const v = state.ventes.find(x => String(x.id) === sid) || state.mesVentes.find(x => String(x.id) === sid);
      if (!v) return;
      const ok = await askConfirm('Supprimer cette preuve ?', 'La photo de preuve sera retirée de cette vente.');
      if (!ok) return;

      const oldProofRef = getProofRef(v);
      delete saleProofsStore[sid];
      const cliNom = v.client_nom || state.clients.find(c => String(c.id) === String(v.client_id))?.nom || '';
      const compositeKey = `${v.date_vente}_${cliNom}_${v.valeur}`;
      delete saleProofsStore[compositeKey];
      saveSaleProofsStore();

      if (sb && currentProfile) {
        try {
          await sb.from('ventes').update({ preuve_url: null }).eq('id', v.id);
          if (isProofPath(oldProofRef)) await sb.storage.from(PROOF_BUCKET).remove([oldProofRef]);
        } catch (e) {}
      }
      await recordSaleAudit(sid, 'Preuve photo supprimée', `Retirée par ${currentProfile?.nom || 'Utilisateur'}`, '🗑️');
      document.getElementById('proof-modal')?.classList.add('hidden');
      toast('Preuve photo supprimée ✓');
      await loadAllData();
    };

    window.openProofModal = (saleId) => {
      const v = state.ventes.find(x => String(x.id) === String(saleId)) || state.mesVentes.find(x => String(x.id) === String(saleId));
      if (!v) return;
      const cli = v.client_nom || state.clients.find(c => c.id === v.client_id)?.nom || 'Client';
      const ent = v.entreprise_nom || state.entreprises.find(e => e.id === v.entreprise_id)?.nom || '';
      const proofSrc = getProofForSale(v);
      document.getElementById('proof-modal-title').textContent = `Preuve de dépôt — ${cli}`;
      document.getElementById('proof-modal-subtitle').textContent = `${ent} • ${v.date_vente} • ${fmtMoney(v.valeur)}`;
      const body = document.getElementById('proof-modal-body');
      const delBtn = document.getElementById('btn-delete-proof-modal');
      const canRemoveProof = Boolean(proofSrc) && (
        currentProfile?.role === 'admin' ||
        (String(v.representant_id) === String(currentProfile?.id) && v.statut_paiement !== 'paye')
      );
      if (delBtn) {
        delBtn.classList.toggle('hidden', !canRemoveProof);
        delBtn.onclick = canRemoveProof ? () => removeProofFromSale(v.id) : null;
      }
      if (proofSrc) {
        body.innerHTML = `<img src="${esc(proofSrc)}" alt="Preuve de dépôt" class="max-h-[70vh] rounded-xl shadow-md object-contain" />`;
      } else {
        body.innerHTML = `<div class="text-xs text-slate-500">Aucune photo jointe à ce dossier.</div>`;
      }
      document.getElementById('proof-modal').classList.remove('hidden');
    };

    window.attachProofToExistingSale = async (saleId, file) => {
      if (!file) return;
      try {
        toast('Compression de la photo...');
        const dataUrl = await compressImageToDataUrl(file, 1280, 0.72);
        const proofRef = await uploadProofDataUrl(dataUrl);
        const { error } = await sb.from('ventes').update({ preuve_url: proofRef }).eq('id', saleId);
        await recordSaleAudit(saleId, 'Preuve photo ajoutée', 'Capture / reçu téléversé sur le dossier', '📷');
        if (error) {
          toast('Photo enregistrée localement (vérifiez la colonne preuve_url dans Supabase)', 'error');
        } else {
          toast('Preuve photo ajoutée et synchronisée ✓');
        }
        await loadAllData();
      } catch (err) {
        toast('Impossible de lire cette photo.', 'error');
      }
    };

    function initProofUploadControls() {
      const fileIn = document.getElementById('vente-proof-file');
      const btnClear = document.getElementById('btn-clear-proof');
      const prevBox = document.getElementById('vente-proof-preview-box');
      const prevImg = document.getElementById('vente-proof-preview-img');
      const btnCloseProof = document.getElementById('btn-close-proof');

      if (btnCloseProof) {
        btnCloseProof.addEventListener('click', () => document.getElementById('proof-modal').classList.add('hidden'));
      }

      const camIn = document.getElementById('vente-camera-input');
      const statusBox = document.getElementById('vente-proof-status');
      const handleProofSelected = async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        if (statusBox) {
          statusBox.textContent = 'Compression de la photo en cours...';
          statusBox.classList.remove('hidden');
        }
        try {
          pendingProofDataUrl = await compressImageToDataUrl(file, 1280, 0.72);
          const kb = Math.round((pendingProofDataUrl.length * 3) / 4 / 1024);
          prevImg.src = pendingProofDataUrl;
          prevBox.classList.remove('hidden');
          btnClear.classList.remove('hidden');
          if (statusBox) {
            statusBox.textContent = `✓ Preuve prête à enregistrer (${kb} Ko)`;
            statusBox.classList.remove('hidden');
          }
          toast(`Photo prête (${kb} Ko) ✓`);
        } catch (err) {
          pendingProofDataUrl = '';
          if (statusBox) statusBox.classList.add('hidden');
          toast('Format photo non supporté par ce navigateur. Essayez une capture d’écran.', 'error');
        }
      };
      if (fileIn) fileIn.addEventListener('change', handleProofSelected);
      if (camIn) camIn.addEventListener('change', handleProofSelected);

      if (btnClear) {
        btnClear.addEventListener('click', () => {
          pendingProofDataUrl = '';
          if (fileIn) fileIn.value = '';
          if (camIn) camIn.value = '';
          prevImg.src = '';
          prevBox.classList.add('hidden');
          btnClear.classList.add('hidden');
          if (statusBox) statusBox.classList.add('hidden');
        });
      }
    }

    // =========================================================================
    // CADENCE QUOTIDIENNE & SUIVI DES TARGETS / BONUS ÉQUIPE
