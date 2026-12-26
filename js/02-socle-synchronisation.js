    // =========================================================================
    // SYNCHRONISATION SUPABASE DES DONNÉES MÉTIER (audit, corbeille, taux, objectifs…)
    // Le localStorage reste un cache : chaque écriture est répliquée dans la table korpo_store,
    // et la base est relue à la connexion. Voir migration_korpo_store.sql pour la table et le RLS.
    // =========================================================================
    const KV_TABLE = 'korpo_store';
    const KV_STORES = {
      'korpo_sale_audit_v1':            { store: 'sale_audit',           shared: true,  type: 'map' },
      'korpo_sale_trash_v1':            { store: 'sale_trash',           shared: true,  type: 'trash' },
      'korpo_sale_bonus_overrides_v1':  { store: 'sale_bonus_overrides', shared: true,  type: 'map' },
      'korpo_carried_over_sales_v1':    { store: 'carried_over_sales',   shared: true,  type: 'map' },
      'korpo_rep_targets_v1':           { store: 'rep_targets',          shared: true,  type: 'map' },
      'korpo_company_targets_meta_v1':  { store: 'company_targets_meta', shared: true,  type: 'map' },
      'korpo_client_targets_v1':        { store: 'client_targets',       shared: true,  type: 'array' },
      'korpo_kpi_condensed_v1':         { store: 'kpi_condensed',        shared: true,  type: 'map' },
      'korpo_kpi_monthly_rdv_v1':       { store: 'kpi_monthly_rdv',      shared: true,  type: 'map' },
      'korpo_daily_rdv_v1':             { store: 'daily_rdv_logs',       shared: true,  type: 'map' },
      'korpo_rep_mileage_v1':           { store: 'rep_mileage_logs',     shared: true,  type: 'map' },
      'korpo_kpi_team_snapshot_v1':     { store: 'kpi_team_snapshot',    shared: true,  type: 'map' },
      'korpo_wave_company_seq_v1':      { store: 'wave_company_seq',     shared: true,  type: 'map' },
      'korpo_fin_expenses_v1':          { store: 'fin_expenses',         shared: true,  type: 'map' },
      'korpo_fin_partner_paid_v1':      { store: 'fin_partner_paid',     shared: true,  type: 'map' },
      'korpo_fin_entente_fin_v1':       { store: 'fin_entente_fin',      shared: true,  type: 'map' },
      'korpo_archived_reps_v1':         { store: 'archived_reps',        shared: true,  type: 'map' },
      'korpo_archived_entreprises_v1':  { store: 'archived_entreprises', shared: true,  type: 'map' },
      'korpo_partner_profiles_v1':      { store: 'partner_profiles',     shared: true,  type: 'map' },
      'korpo_profile_photo_v1':            { store: 'profile_photo',           shared: false, type: 'map' },
      'korpo_admin_photos_v1':             { store: 'admin_photos',            shared: true,  type: 'map' },
      'korpo_todo_tasks_v1':               { store: 'todo_tasks',              shared: false, type: 'map' },
      'korpo_rep_profiles_v1':          { store: 'rep_profiles',         shared: true,  type: 'map' },
      'korpo_personal_monthly_targets_v1': { store: 'personal_monthly_targets', shared: false, type: 'map' },
      'korpo_personal_comm_targets_v1':    { store: 'personal_comm_targets',    shared: false, type: 'map' },
      'korpo_personal_bonus_pct_v1':       { store: 'personal_bonus_pct',       shared: false, type: 'map' },
      'korpo_read_mention_ids_v1':         { store: 'read_mention_ids',         shared: false, type: 'array' },
      'korpo_chat_last_seen_v1':         { store: 'chat_last_seen',           shared: false, type: 'map' }
    };
    // Magasins qu'un représentant (non admin) peut écrire : les autres sont réservés à l'admin (voir le RLS)
    const KV_REP_SHARED = new Set(['sale_audit', 'sale_bonus_overrides', 'sale_trash', 'carried_over_sales', 'daily_rdv_logs', 'rep_mileage_logs']);
    const kvState = { ready: false, uid: null, last: {}, timers: {}, pending: {}, dirty: new Set(), ecrit: {}, lastHydrate: 0 };
    const kvOwner = (cfg) => (cfg.shared ? 'shared' : kvState.uid);
    const kvAllowed = (cfg) => !cfg.shared || currentProfile?.role === 'admin' || KV_REP_SHARED.has(cfg.store);

    function kvToEntries(cfg, raw) {
      let v; try { v = JSON.parse(raw); } catch (e) { return null; }
      const m = new Map();
      if (cfg.type === 'map') Object.keys(v && typeof v === 'object' ? v : {}).forEach(k => m.set(k, v[k]));
      else if (cfg.type === 'trash') (Array.isArray(v) ? v : []).forEach((it, i) => m.set(String(it?.sale?.id ?? ('i' + i)), it));
      else m.set('_', Array.isArray(v) ? v : []);
      return m;
    }
    function kvFromEntries(cfg, m) {
      if (cfg.type === 'map') { const o = {}; m.forEach((v, k) => { o[k] = v; }); return o; }
      if (cfg.type === 'trash') return Array.from(m.values()).sort((a, b) => String(b?.deletedAt || '').localeCompare(String(a?.deletedAt || '')));
      return m.get('_') ?? [];
    }
    function kvSchedule(lsKey, raw) {
      kvState.ecrit[lsKey] = Date.now();
      if (!kvState.ready) return;
      kvState.pending[lsKey] = raw;
      clearTimeout(kvState.timers[lsKey]);
      kvState.timers[lsKey] = setTimeout(() => { const r = kvState.pending[lsKey]; delete kvState.pending[lsKey]; kvPush(lsKey, r); }, 700);
    }
    async function kvFlush() {
      for (const k of Object.keys(kvState.pending)) {
        clearTimeout(kvState.timers[k]);
        const r = kvState.pending[k]; delete kvState.pending[k];
        await kvPush(k, r);
      }
    }
    async function kvPush(lsKey, raw) {
      const cfg = KV_STORES[lsKey];
      if (!cfg || !kvState.ready || !kvAllowed(cfg)) return;
      const next = kvToEntries(cfg, raw); if (!next) return;
      const owner = kvOwner(cfg), prev = kvState.last[lsKey] || new Map(), up = [], del = [];
      next.forEach((val, k) => { if (prev.get(k) !== JSON.stringify(val)) up.push({ store: cfg.store, item_key: k, owner, value: val, updated_at: new Date().toISOString() }); });
      prev.forEach((_, k) => { if (!next.has(k)) del.push(k); }); // on ne supprime que ce que cet appareil connaissait
      try {
        for (let i = 0; i < up.length; i += 200) {
          const { error } = await sb.from(KV_TABLE).upsert(up.slice(i, i + 200), { onConflict: 'store,item_key,owner' });
          if (error) throw error;
        }
        for (let i = 0; i < del.length; i += 200) {
          const { error } = await sb.from(KV_TABLE).delete().eq('store', cfg.store).eq('owner', owner).in('item_key', del.slice(i, i + 200));
          if (error) throw error;
        }
        const nl = new Map(prev);
        up.forEach(r => nl.set(r.item_key, JSON.stringify(r.value))); del.forEach(k => nl.delete(k));
        kvState.last[lsKey] = nl; kvState.dirty.delete(lsKey);
      } catch (e) { kvState.dirty.add(lsKey); console.warn('Synchronisation Supabase impossible :', cfg.store, e && e.message); }
    }
    function kvApplyToVariables() {
      condensedBaselineStore = lsGetJson('korpo_kpi_condensed_v1', '{}');
      monthlyRdvOverrides = lsGetJson('korpo_kpi_monthly_rdv_v1', '{}');
      dailyRdvLogsStore = lsGetJson('korpo_daily_rdv_v1', '{}');
      teamKpiSnapshotStore = lsGetJson('korpo_kpi_team_snapshot_v1', '{}');
      saleAuditStore = lsGetJson('korpo_sale_audit_v1', '{}');
      saleTrashStore = lsGetJson('korpo_sale_trash_v1', '[]');
      saleBonusOverridesStore = lsGetJson('korpo_sale_bonus_overrides_v1', '{}');
      carriedOverSalesStore = lsGetJson('korpo_carried_over_sales_v1', '{}');
      clientTargetsStore = lsGetJson('korpo_client_targets_v1', '[]');
      companyTargetsMetaStore = lsGetJson('korpo_company_targets_meta_v1', '{}');
      repTargetsOverrides = lsGetJson('korpo_rep_targets_v1', '{}');
      archivedRepsStore = lsGetJson('korpo_archived_reps_v1', '{}');
      archivedEntreprisesStore = lsGetJson('korpo_archived_entreprises_v1', '{}');
      readMentionIds = new Set(lsGetJson('korpo_read_mention_ids_v1', '[]'));
      lastSeenChatTimestamp = readSavedChatLastSeenTimestamp();
      personalMonthlyTargets = lsGetJson('korpo_personal_monthly_targets_v1', '{}');
      personalCommTargets = lsGetJson('korpo_personal_comm_targets_v1', '{}');
      personalBonusPctTargets = lsGetJson('korpo_personal_bonus_pct_v1', '{}');
      window.KorpoRoute?.renderMileageLog?.();
      if (typeof renderProfilePhoto === 'function') renderProfilePhoto();
      if (typeof renderTasks === 'function') renderTasks();
    }
    // Relit la base. Au premier passage sur un appareil, les données locales existantes sont ajoutées à la base
    // (la base l'emporte en cas de conflit) ; ensuite la base fait foi. Retourne true si les données locales ont changé.
    async function hydrateKv() {
      if (!currentUser || !currentProfile) return false;
      kvState.uid = currentUser.id;
      const debut = Date.now();
      await kvFlush();
      let rows;
      try { // Les photos et vocaux du chat (plusieurs Mo) se lisent un à un, à l'affichage : jamais ici
      rows = await fetchAllRows(() => sb.from(KV_TABLE).select('store,item_key,owner,value').neq('store', 'chat_media')); }
      catch (e) { console.warn('Table korpo_store indisponible (migration SQL non exécutée ?) :', e && e.message); return false; }
      kvState.ready = false;
      const flag = `korpo_kv_migrated_${kvState.uid}`;
      const migrated = localStorage.getItem(flag) === '1';
      let changed = false;
      for (const [lsKey, cfg] of Object.entries(KV_STORES)) {
        if (!kvAllowed(cfg)) continue;
        const owner = kvOwner(cfg), rawLocal = localStorage.getItem(lsKey);
        // Une écriture pas encore envoyée, ou faite pendant la lecture (ex. retour de l'appareil photo), n'est pas écrasée
        if (kvState.dirty.has(lsKey) || kvState.pending[lsKey] !== undefined || (kvState.ecrit[lsKey] || 0) >= debut) continue;
        const db = new Map();
        rows.forEach(r => { if (r.store === cfg.store && r.owner === owner) db.set(r.item_key, r.value); });
        const local = rawLocal ? kvToEntries(cfg, rawLocal) : new Map();
        const merged = new Map(db);
        if (!migrated && local) local.forEach((v, k) => { if (!merged.has(k)) merged.set(k, v); });
        const rawNew = JSON.stringify(kvFromEntries(cfg, merged));
        if (rawNew !== JSON.stringify(kvFromEntries(cfg, local || new Map()))) changed = true;
        try { localStorage.setItem(lsKey, rawNew); } catch (e) {}
        kvState.last[lsKey] = new Map(Array.from(db, ([k, v]) => [k, JSON.stringify(v)]));
      }
      kvApplyToVariables();
      kvState.ready = true;
      if (!migrated) {
        for (const lsKey of Object.keys(KV_STORES)) await kvPush(lsKey, localStorage.getItem(lsKey) || '{}');
        if (!kvState.dirty.size) { try { localStorage.setItem(flag, '1'); } catch (e) {} }
      }
      kvState.lastHydrate = Date.now();
      return changed;
    }
    function kvReset() {
      Object.values(kvState.timers).forEach(clearTimeout);
      kvState.ready = false; kvState.uid = null; kvState.last = {}; kvState.timers = {}; kvState.pending = {}; kvState.dirty = new Set(); kvState.ecrit = {};
      ['korpo_personal_monthly_targets_v1', 'korpo_personal_comm_targets_v1', 'korpo_personal_bonus_pct_v1', 'korpo_read_mention_ids_v1', 'korpo_chat_last_seen_v1', 'korpo_profile_photo_v1', 'korpo_todo_tasks_v1']
        .forEach(k => { try { localStorage.removeItem(k); } catch (e) {} }); // pas de fuite entre comptes sur un même appareil
    }
    document.addEventListener('visibilitychange', async () => {
      if (document.visibilityState !== 'visible' || !kvState.ready || Date.now() - kvState.lastHydrate < 60000) return;
      if (await hydrateKv()) { try { await loadAllData(); } catch (e) {} }
    });
    window.addEventListener('online', () => { kvState.dirty.forEach(k => kvPush(k, localStorage.getItem(k) || '{}')); });

