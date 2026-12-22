// =========================================================================
    // CONFIGURATION SUPABASE (la clé « anon » est publique par conception :
    // la sécurité repose sur les politiques RLS de la base, voir les notes de livraison)
    // =========================================================================
    const SUPABASE_URL = "https://fdxqmmudhhofvtuxntqu.supabase.co";
    const SUPABASE_ANON_KEY = "sb_publishable_3O9kZKQw37CbTWvqM__9Rw_EneiNPpo";

    // Session partagée par tous les modules : déclarée ici pour exister même si un autre fichier ne charge pas.
    let sb = null;
    let currentUser = null;
    let currentProfile = null;

    // Isole une section de l'écran : son erreur est signalée, les autres sections s'affichent quand même.
    const KORPO_SECTIONS = {
      renderAdminVentes: 'Ventes (admin)', renderAdminDashboard: 'Tableau de bord', renderAdminTaux: 'Taux',
      renderAdminEquipe: 'Équipe', renderAdminNotifications: 'Notifications', renderMesVentes: 'Mes ventes',
      renderClassement: 'Classement', renderKpiDashboard: 'Tableau KPI', renderOverviewDashboard: 'Accueil',
      populateAdminSelects: 'Filtres', populateDrawerSelects: 'Formulaire de vente',
      subscribeToNewSalesRealtime: 'Ventes en direct', subscribeToTeamChatRealtime: 'Clavardage', initKpiControls: 'Commandes KPI'
    };
    const korpoSectionsKo = new Set();
    function korpoSafe(name, fn) {
      const fail = (err) => {
        console.error(`Section « ${name} » en erreur :`, err);
        if (korpoSectionsKo.has(name)) return;
        korpoSectionsKo.add(name);
        if (typeof toast === 'function') toast(`La section « ${KORPO_SECTIONS[name] || name} » n’a pas pu s’afficher. Le reste de l’application fonctionne.`, 'error');
      };
      try {
        const out = fn();
        if (out && typeof out.catch === 'function') out.catch(fail);
        return out;
      } catch (err) { fail(err); }
    }

    // =========================================================================
    // UTILITAIRES : échappement HTML, stockage local sûr, dates locales, CSV, pagination
    // =========================================================================
    let _xlsxLoadPromise = null;
    function ensureXlsxLoaded() {
      if (window.XLSX) return Promise.resolve(window.XLSX);
      if (_xlsxLoadPromise) return _xlsxLoadPromise;
      _xlsxLoadPromise = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';
        s.async = true;
        s.onload = () => resolve(window.XLSX);
        s.onerror = () => { _xlsxLoadPromise = null; reject(new Error('Impossible de charger le lecteur Excel')); };
        document.head.appendChild(s);
      });
      return _xlsxLoadPromise;
    }

    function esc(s) {
      return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }
    // Valeur placée dans une chaîne JS d'un attribut on…="fn('…')" : esc() n'y protège pas, car le navigateur
    // décode les entités HTML avant d'exécuter le JS. Tout caractère spécial est donc encodé en \uXXXX.
    function escJs(s) {
      return String(s ?? '').replace(/[^A-Za-z0-9_-]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
    }
    function lsSet(key, value) {
      try { localStorage.setItem(key, value); }
      catch (e) { console.warn('localStorage indisponible ou plein :', key, e && e.message); }
      if (KV_STORES[key]) kvSchedule(key, value);
    }
    function lsGetJson(key, fallbackJson) {
      try { return JSON.parse(localStorage.getItem(key) || fallbackJson); }
      catch (e) { return JSON.parse(fallbackJson); }
    }
