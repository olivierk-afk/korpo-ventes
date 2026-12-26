    // =========================================================================
    // CONNECTEUR DIRECT WAVE ACCOUNTING (SUPABASE EDGE FUNCTION `wave-sync`)
    // =========================================================================
    const WAVE_EDGE_FUNCTION_CODE = `// Supabase Edge Function : wave-sync
// Secret requis dans Supabase : WAVE_ACCESS_TOKEN (Full Access Token Wave)
import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

// Clé secrète du serveur : la clé nommée « korpo_2026_12 », sinon celle fournie par défaut par Supabase.
function serverKey(): string {
  try {
    const named = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}")["korpo_2026_12"];
    if (typeof named === "string" && named) return named;
  } catch (_e) { /* format inattendu : clé par défaut */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}

const WAVE_GQL_URL = "https://gql.waveapps.com/graphql/public";
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

async function waveGraphQL(token: string, query: string, variables: Record<string, unknown> = {}) {
  const res = await fetch(WAVE_GQL_URL, {
    method: "POST",
    headers: {
      "Authorization": \`Bearer \${token}\`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (!res.ok || json.errors) {
    throw new Error(json.errors?.[0]?.message || \`Erreur HTTP Wave (\${res.status})\`);
  }
  return json.data;
}

// Vérifie côté serveur que l'appel vient d'un administrateur connecté (table representants).
// La clé publique « anon » du site ne suffit pas : il faut une vraie session.
async function isAdminRequest(req: Request): Promise<boolean> {
  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\\s+/i, "").trim();
  if (!jwt) return false;
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, serverKey(), { auth: { persistSession: false } });
  const { data, error } = await sb.auth.getUser(jwt);
  const email = String(data?.user?.email || "").trim().toLowerCase();
  if (error || !email) return false;
  const { data: admins, error: repErr } = await sb.from("representants").select("courriel").eq("role", "admin");
  if (repErr) return false;
  return (admins || []).some((r: any) => String(r.courriel || "").trim().toLowerCase() === email);
}
serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    if (!(await isAdminRequest(req))) {
      return new Response(JSON.stringify({ error: "Accès réservé à l'administrateur." }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }
    const token = Deno.env.get("WAVE_ACCESS_TOKEN");
    if (!token) {
      return new Response(JSON.stringify({ error: "Secret WAVE_ACCESS_TOKEN manquant dans Supabase." }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }

    const body = await req.json().catch(() => ({}));
    const action = body.action || "sync_invoices";

    // 1. Lister les entreprises Wave du compte
    const bizData = await waveGraphQL(token, \`
      query {
        businesses(page: 1, pageSize: 10) {
          edges { node { id name isClassicAccounting } }
        }
      }
    \`);
    const businesses = (bizData?.businesses?.edges || []).map((e: any) => e.node);
    if (!businesses.length) throw new Error("Aucune entreprise trouvée sur ce compte Wave.");
    const businessId = body.businessId || businesses[0].id;

    if (action === "sync_invoices") {
      // 2. Récupérer les 50 dernières factures Wave avec leur statut (PAID, SENT, DRAFT, OVERDUE)
      const invData = await waveGraphQL(token, \`
        query($businessId: ID!) {
          business(id: $businessId) {
            id
            name
            invoices(page: 1, pageSize: 50, sort: [INVOICE_DATE_DESC]) {
              edges {
                node {
                  id
                  invoiceNumber
                  status
                  invoiceDate
                  dueDate
                  amountPaid { value currency { code } }
                  amountDue { value currency { code } }
                  total { value currency { code } }
                  customer { id name }
                }
              }
            }
          }
        }
      \`, { businessId });

      const invoices = (invData?.business?.invoices?.edges || []).map((e: any) => ({
        id: e.node.id,
        invoiceNumber: e.node.invoiceNumber || "",
        status: e.node.status || "",
        invoiceDate: e.node.invoiceDate || "",
        customerName: e.node.customer?.name || "",
        total: parseFloat(e.node.total?.value || "0"),
        amountPaid: parseFloat(e.node.amountPaid?.value || "0"),
        amountDue: parseFloat(e.node.amountDue?.value || "0"),
      }));

      return new Response(JSON.stringify({ ok: true, businesses, businessId, invoices }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "create_invoice") {
      // 3. Créer une facture brouillon dans Wave pour un partenaire Korpo (1 ligne par client)
      const { customerName, invoiceNumber, invoiceDate, title, description, amountHt, lineItems } = body;
      const custData = await waveGraphQL(token, \`
        query($businessId: ID!) {
          business(id: $businessId) {
            customers(page: 1, pageSize: 50) {
              edges { node { id name email } }
            }
            products(page: 1, pageSize: 20) {
              edges { node { id name isSold } }
            }
          }
        }
      \`, { businessId });

      const customers = (custData?.business?.customers?.edges || []).map((e: any) => e.node);
      let customer = customers.find((c: any) => c.name.toLowerCase().includes(String(customerName || "").toLowerCase()));
      if (!customer) {
        const createdCust = await waveGraphQL(token, \`
          mutation($input: CustomerCreateInput!) {
            customerCreate(input: $input) {
              didSucceed
              customer { id name }
            }
          }
        \`, { input: { businessId, name: customerName } });
        customer = createdCust?.customerCreate?.customer;
      }

      const soldProduct = (custData?.business?.products?.edges || []).map((e: any) => e.node).find((p: any) => p.isSold);
      if (!customer?.id || !soldProduct?.id) {
        throw new Error("Créez au moins un produit/service de vente dans Wave (ex. Commissions Korpo) avant d'exporter.");
      }

      const waveItems = Array.isArray(lineItems) && lineItems.length > 0
        ? lineItems.map((it: any) => ({
            productId: soldProduct.id,
            description: String(it.description || "Commission client"),
            quantity: 1,
            unitPrice: Number(it.unitPrice || 0).toFixed(2),
          }))
        : [{
            productId: soldProduct.id,
            description: description || "Commissions sur ventes",
            quantity: 1,
            unitPrice: Number(amountHt || 0).toFixed(2),
          }];

      const createdInv = await waveGraphQL(token, \`
        mutation($input: InvoiceCreateInput!) {
          invoiceCreate(input: $input) {
            didSucceed
            inputErrors { path message }
            invoice { id invoiceNumber viewUrl status }
          }
        }
      \`, {
        input: {
          businessId,
          customerId: customer.id,
          invoiceNumber: invoiceNumber || undefined,
          invoiceDate: invoiceDate || new Date().toISOString().slice(0, 10),
          title: title || "Facture Commissions Korpo Solutions",
          items: waveItems,
        },
      });

      if (!createdInv?.invoiceCreate?.didSucceed) {
        throw new Error(createdInv?.invoiceCreate?.inputErrors?.[0]?.message || "Échec création facture Wave");
      }

      return new Response(JSON.stringify({ ok: true, invoice: createdInv.invoiceCreate.invoice }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    throw new Error(\`Action inconnue : \${action}\`);
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err?.message || String(err) }), {
      status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});`;

    window.toggleWaveApiSetupBox = (forceState) => {
      const box = document.getElementById('fin-wave-api-setup-box');
      if (!box) return;
      if (typeof forceState === 'boolean') box.classList.toggle('hidden', !forceState);
      else box.classList.toggle('hidden');
    };

    window.saveSelectedWaveBusinessId = (bizId) => {
      try { localStorage.setItem('korpo_wave_business_id_v1', String(bizId || '')); } catch (e) {}
    };

    window.copyWaveEdgeFunctionCode = async () => {
      try {
        await navigator.clipboard.writeText(WAVE_EDGE_FUNCTION_CODE);
        toast('Code de la fonction Supabase « wave-sync » copié dans le presse-papiers 📋');
      } catch (e) {
        toast('Impossible de copier automatiquement. Ouvrez la console pour le récupérer.', 'error');
      }
    };

    window.syncWaveDirectFromPortal = async () => {
      if (currentProfile?.role !== 'admin') return;
      if (!sb) return toast('Connexion Supabase non initialisée.', 'error');

      const btn = document.getElementById('btn-wave-direct-sync');
      const iconEl = document.getElementById('wave-direct-sync-icon');
      const lblEl = document.getElementById('wave-direct-sync-label');
      const connBadge = document.getElementById('wave-api-conn-badge');
      if (btn) btn.disabled = true;
      if (iconEl) iconEl.classList.add('animate-spin');
      if (lblEl) lblEl.textContent = 'Connexion à Wave...';

      try {
        const savedBizId = localStorage.getItem('korpo_wave_business_id_v1') || '';
        const { data, error } = await sb.functions.invoke('wave-sync', {
          body: { action: 'sync_invoices', ...(savedBizId ? { businessId: savedBizId } : {}) }
        });

        if (error || data?.error) {
          const errMsg = data?.error || error?.message || 'Fonction wave-sync non déployée';
          if (connBadge) {
            connBadge.textContent = 'Configuration requise';
            connBadge.className = 'px-2 py-0.5 text-[10px] font-extrabold rounded-full bg-amber-500/20 text-amber-300';
          }
          toggleWaveApiSetupBox(true);
          return toast(`Connecteur Wave : ${errMsg}`, 'error');
        }

        if (connBadge) {
          connBadge.textContent = '✓ Connecté en direct';
          connBadge.className = 'px-2 py-0.5 text-[10px] font-extrabold rounded-full bg-emerald-500/20 text-emerald-300';
        }

        // Peupler le sélecteur d'entreprise Wave si plusieurs entreprises existent sur le compte
        const bizSel = document.getElementById('wave-business-select');
        if (bizSel && Array.isArray(data.businesses) && data.businesses.length) {
          bizSel.innerHTML = data.businesses.map(b =>
            `<option value="${esc(b.id)}" ${b.id === data.businessId ? 'selected' : ''}>${esc(b.name)}</option>`
          ).join('');
          saveSelectedWaveBusinessId(data.businessId);
        }

        const waveInvoices = Array.isArray(data.invoices) ? data.invoices : [];
        const partnerPaidStore = getFinPartnerPaidStore();
        const { months } = getFinPeriodMonths();
        const batches = buildPartnerBatchesForMonths(months);
        let autoMatched = 0;

        batches.forEach(b => {
          const match = waveInvoices.find(w => {
            const custMatch = String(w.customerName || '').toLowerCase().includes(b.entName.toLowerCase()) ||
              String(w.invoiceNumber || '').toLowerCase().startsWith(getWaveCompanyPrefix(b.entName).toLowerCase());
            if (!custMatch) return false;
            const isPaidStatus = String(w.status || '').toUpperCase() === 'PAID' || (w.amountPaid > 0 && w.amountDue <= 0.05);
            const amtRef = w.amountPaid > 0 ? w.amountPaid : w.total;
            const amtMatchesHt = Math.abs(amtRef - b.grossHt) <= 2.5;
            const amtMatchesTtc = Math.abs(amtRef - b.grossTtc) <= 2.5;
            return isPaidStatus && (amtMatchesHt || amtMatchesTtc);
          });

          if (match && !partnerPaidStore[b.batchKey]?.paid) {
            partnerPaidStore[b.batchKey] = {
              paid: true,
              paidAt: match.invoiceDate || localYmd(),
              waveRef: match.invoiceNumber || 'API Wave',
              by: 'Sync Directe Wave'
            };
            autoMatched++;
          }
        });

        if (autoMatched > 0) saveFinPartnerPaidStore(partnerPaidStore);
        const paidWaveInvoices = waveInvoices.filter(w => String(w.status || '').toUpperCase() === 'PAID');
        waveReconcileResults = {
          filename: `API Wave Directe (${data.businesses?.find(x => x.id === data.businessId)?.name || 'Wave'})`,
          totalRows: waveInvoices.length,
          autoMatched,
          totalWaveAmt: paidWaveInvoices.reduce((s, r) => s + Number(r.amountPaid || r.total || 0), 0)
        };
        window._lastSyncedWaveInvoices = waveInvoices;
        renderAdminFinances();
        renderAdminEntreprises();
        toast(autoMatched > 0
          ? `Wave synchronisé : ${autoMatched} facture(s) partenaire(s) marquée(s) encaissée(s) ✓`
          : `Wave synchronisé (${waveInvoices.length} facture(s) lue(s), tout est déjà à jour) ✓`);
      } catch (err) {
        toggleWaveApiSetupBox(true);
        toast('Erreur synchronisation Wave : ' + (err?.message || err), 'error');
      } finally {
        if (btn) btn.disabled = false;
        if (iconEl) iconEl.classList.remove('animate-spin');
        if (lblEl) lblEl.textContent = 'Synchroniser Wave';
      }
    };

    window.createDraftInvoiceInWaveForBatch = async (entName, ym, amountHt, countDossiers) => {
      if (currentProfile?.role !== 'admin') return;
      if (!sb) return;

      // Extraire tous les dossiers confirmés facturables par Korpo de cette entreprise pour ce mois (1 ligne = 1 client + montant)
      const matchingSales = (state.ventes || [])
        .filter(v => {
          if (v.statut_depot !== 'depot_recu') return false;
          if (getSaleStatsMonth(v) !== ym) return false;
          const vEnt = state.entreprises.find(e => String(e.id) === String(v.entreprise_id))?.nom || resolveSaleArchivedEntName(v) || 'Autre';
          if (vEnt !== entName) return false;
          return isSaleBillableByKorpoToPartner(v, vEnt);
        })
        .sort((a, b) => String(a.date_vente || '').localeCompare(String(b.date_vente || '')));

      const lineItems = matchingSales.map(v => {
        const cliNom = state.clients.find(c => String(c.id) === String(v.client_id))?.nom || v.client_nom || 'Client';
        const noteClean = cleanDisplaySaleNote(v.note || '');
        const contractTag = noteClean ? ` (${noteClean})` : '';
        const dateTag = v.date_vente ? ` — ${v.date_vente}` : '';
        const itemAmt = computeKorpoGrossRevenueForSale(v);
        return {
          clientNom: cliNom,
          description: `${cliNom}${contractTag}${dateTag}`,
          unitPrice: itemAmt
        };
      });

      const previewLines = lineItems.length
        ? '\n• ' + lineItems.map(li => `${li.clientNom} : ${fmtMoney(li.unitPrice)}`).join('\n• ')
        : '';

      const ok = await askConfirm(
        `Créer une facture dans Wave (${lineItems.length || countDossiers} ligne(s)) ?`,
        `Générer une facture brouillon dans Wave pour ${entName} (${formatYearMonthLabelFr(ym)}) — Total : ${fmtMoney(amountHt)} + taxes :${previewLines}`
      );
      if (!ok) return;

      try {
        toast('Création de la facture détaillée dans Wave...');
        const seqMap = getWaveCompanySeqMap();
        const nextNum = Number(seqMap[entName] || 100) + 1;
        const invNumber = `${getWaveCompanyPrefix(entName)}${nextNum}`;
        const savedBizId = localStorage.getItem('korpo_wave_business_id_v1') || '';

        const { data, error } = await sb.functions.invoke('wave-sync', {
          body: {
            action: 'create_invoice',
            ...(savedBizId ? { businessId: savedBizId } : {}),
            customerName: entName,
            invoiceNumber: invNumber,
            invoiceDate: localYmd(),
            title: `Commissions Korpo Solutions — ${formatYearMonthLabelFr(ym)}`,
            description: `Commissions sur ventes confirmées (${countDossiers} dossier(s) — ${formatYearMonthLabelFr(ym)})`,
            amountHt: Number(amountHt || 0),
            lineItems
          }
        });

        if (error || data?.error) {
          toggleWaveApiSetupBox(true);
          return toast(`Erreur Wave : ${data?.error || error?.message}`, 'error');
        }

        seqMap[entName] = nextNum;
        await saveWaveCompanySeqMap(seqMap);
        renderAdminEntreprises();
        toast(`Facture ${invNumber} créée dans Wave avec ${lineItems.length || 1} ligne(s) client ✓`);
        if (data?.invoice?.viewUrl) {
          window.open(data.invoice.viewUrl, '_blank', 'noopener');
        }
      } catch (err) {
        toast('Erreur création facture Wave : ' + (err?.message || err), 'error');
      }
    };

    window.handleWaveReconcileCsvUpload = async (inputEl) => {
      const file = inputEl?.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const lines = text.split(/\r?\n/).filter(l => l.trim());
        if (lines.length < 2) return toast('Fichier CSV Wave vide.', 'error');
        const sep = lines[0].includes(';') ? ';' : ',';
        const headers = parseCsvLine(lines[0], sep).map(h => h.toLowerCase().trim());

        const idxCustomer = headers.findIndex(h => h.includes('customer') || h.includes('client') || h.includes('contact') || h.includes('description'));
        const idxAmount = headers.findIndex(h => h.includes('amount') || h.includes('total') || h.includes('montant') || h.includes('paid'));
        const idxStatus = headers.findIndex(h => h.includes('status') || h.includes('statut') || h.includes('state'));
        const idxInvNum = headers.findIndex(h => h.includes('invoice') || h.includes('facture') || h.includes('number'));

        const waveRows = [];
        for (let i = 1; i < lines.length; i++) {
          const cols = parseCsvLine(lines[i], sep);
          const amt = idxAmount >= 0 ? Math.abs(parseAmount(cols[idxAmount])) : NaN;
          if (isNaN(amt) || amt <= 0) continue;
          waveRows.push({
            customer: idxCustomer >= 0 ? String(cols[idxCustomer] || '').trim() : '',
            invoiceNum: idxInvNum >= 0 ? String(cols[idxInvNum] || '').trim() : '',
            status: idxStatus >= 0 ? String(cols[idxStatus] || '').trim() : '',
            amount: Math.round(amt * 100) / 100
          });
        }

        const partnerPaidStore = getFinPartnerPaidStore();
        const { months } = getFinPeriodMonths();
        const batches = buildPartnerBatchesForMonths(months);
        let autoMatched = 0;

        batches.forEach(b => {
          const match = waveRows.find(w => {
            const custMatch = w.customer.toLowerCase().includes(b.entName.toLowerCase()) ||
              w.invoiceNum.toLowerCase().startsWith(getWaveCompanyPrefix(b.entName).toLowerCase());
            if (!custMatch) return false;
            const isPaidStatus = !w.status || /paid|pay[eé]|complet|deposit|d[eé]p[oô]t/i.test(w.status);
            const amtMatchesHt = Math.abs(w.amount - b.grossHt) <= 2.0;
            const amtMatchesTtc = Math.abs(w.amount - b.grossTtc) <= 2.0;
            return isPaidStatus && (amtMatchesHt || amtMatchesTtc);
          });
          if (match && !partnerPaidStore[b.batchKey]?.paid) {
            partnerPaidStore[b.batchKey] = {
              paid: true,
              paidAt: localYmd(),
              waveRef: match.invoiceNum || 'Import CSV Wave',
              by: 'Rapprochement Wave'
            };
            autoMatched++;
          }
        });

        if (autoMatched > 0) saveFinPartnerPaidStore(partnerPaidStore);
        waveReconcileResults = {
          filename: file.name,
          totalRows: waveRows.length,
          autoMatched,
          totalWaveAmt: waveRows.reduce((s, r) => s + r.amount, 0)
        };
        renderAdminFinances();
        toast(`Rapprochement Wave terminé : ${autoMatched} lot(s) partenaire(s) rapproché(s) ✓`);
      } catch (err) {
        toast('Erreur lecture CSV Wave : ' + err.message, 'error');
      } finally {
        inputEl.value = '';
      }
    };

    function buildPartnerBatchesForMonths(monthsList) {
      const partnerPaidStore = getFinPartnerPaidStore();
      const map = new Map();
      (state.ventes || []).forEach(v => {
        if (v.statut_depot !== 'depot_recu') return;
        const ym = getSaleStatsMonth(v);
        if (monthsList && monthsList.length && !monthsList.includes(ym)) return;
        const entName = state.entreprises.find(e => String(e.id) === String(v.entreprise_id))?.nom || resolveSaleArchivedEntName(v) || 'Autre';
        if (!isSaleBillableByKorpoToPartner(v, entName)) return;
        const batchKey = getPartnerBatchKey(entName, ym);
        const cur = map.get(batchKey) || {
          batchKey,
          entName,
          ym,
          count: 0,
          salesVolume: 0,
          grossHt: 0,
          grossTtc: 0,
          repComm: 0,
          paidInfo: partnerPaidStore[batchKey] || null
        };
        const gross = computeKorpoGrossRevenueForSale(v);
        cur.count += 1;
        cur.salesVolume += Number(v.valeur || 0);
        cur.grossHt = Math.round((cur.grossHt + gross) * 100) / 100;
        cur.grossTtc = Math.round(cur.grossHt * (1 + QC_TAX_RATE) * 100) / 100;
        cur.repComm = Math.round((cur.repComm + Number(v.commission_rep || 0)) * 100) / 100;
        map.set(batchKey, cur);
      });
      return Array.from(map.values()).sort((a, b) => b.ym.localeCompare(a.ym) || b.grossHt - a.grossHt);
    }

    function renderAdminFinances() {
      if (currentProfile?.role !== 'admin') return;
      const expDateIn = document.getElementById('fin-exp-date');
      if (expDateIn && !expDateIn.value) expDateIn.value = localYmd();
      const recTargetIn = document.getElementById('fin-recurring-target-month');
      if (recTargetIn) {
        const periodMode = document.getElementById('fin-filter-period')?.value || 'this_month';
        if (periodMode === 'last_month') {
          recTargetIn.value = getPreviousYearMonth(currentMonthStr);
        } else if (periodMode === 'specific_month') {
          const spVal = document.getElementById('fin-filter-month')?.value;
          if (isValidYearMonth(spVal)) recTargetIn.value = spVal;
        } else if (!recTargetIn.value) {
          recTargetIn.value = currentMonthStr;
        }
      }

      window.KorpoRevenus?.charger();
      const { label: periodLabel, months } = getFinPeriodMonths();
      const partnerPaidStore = getFinPartnerPaidStore();
      const expensesStore = getFinExpensesStore();
      const taxMult = finTaxMode === 'ttc' ? (1 + QC_TAX_RATE) : 1;
      const modeTag = finTaxMode === 'ttc' ? 'TTC' : 'HT';

      // 1. Calcul des revenus, encaissements, commissions à recevoir et à payer sur la période
      const periodSales = (state.ventes || []).filter(v => {
        const ym = getSaleStatsMonth(v);
        return !months.length || months.includes(ym);
      });
      const confirmedSales = periodSales.filter(v => v.statut_depot === 'depot_recu');

      let totalFacturableHt = 0;
      let totalEncaisseHt = 0;
      let totalARecevoirPartenairesHt = 0;
      let totalCommRepsPayees = 0;
      let totalCommRepsAPayer = 0;

      confirmedSales.forEach(v => {
        const ym = getSaleStatsMonth(v);
        const entName = state.entreprises.find(e => String(e.id) === String(v.entreprise_id))?.nom || resolveSaleArchivedEntName(v) || 'Autre';
        const billableByKorpo = isSaleBillableByKorpoToPartner(v, entName);
        if (!billableByKorpo) return;
        const isPartnerPaid = Boolean(partnerPaidStore[getPartnerBatchKey(entName, ym)]?.paid);
        const grossHt = computeKorpoGrossRevenueForSale(v);
        const cRep = Number(v.commission_rep || 0);

        totalFacturableHt += grossHt;
        if (isPartnerPaid) totalEncaisseHt += grossHt;
        else totalARecevoirPartenairesHt += grossHt;

        if (v.statut_paiement === 'paye') totalCommRepsPayees += cRep;
        else totalCommRepsAPayer += cRep;
      });

      // Frais de gestion et rendez-vous des setters : des revenus de plus, avec la paie des setters en coût
      const fixes = window.KorpoRevenus?.revenus(months) || [];
      const primes = window.KorpoRevenus?.primes(months.filter(m => m <= currentMonthStr)) || { total: 0, du: 0 };
      const cleFixe = l => 'fixe__' + getPartnerBatchKey(l.nom, l.ym);
      const somme = liste => liste.reduce((t, l) => t + l.montant, 0);
      const totalFraisHt = somme(fixes.filter(l => l.type === 'frais'));
      const totalRdvHt = somme(fixes.filter(l => l.type === 'rdv'));
      const totalVentesHt = totalFacturableHt;
      totalFacturableHt += totalFraisHt + totalRdvHt;
      fixes.forEach(l => {
        if (partnerPaidStore[cleFixe(l)]?.paid) totalEncaisseHt += l.montant;
        else totalARecevoirPartenairesHt += l.montant;
      });

      const periodExpenses = Object.values(expensesStore)
        .filter(e => e && (!months.length || months.includes(e.ym)))
        .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
      const totalExpensesHt = periodExpenses.reduce((s, e) => s + Number(e.amountHt || 0), 0);

      const totalCommRepsAll = totalCommRepsPayees + totalCommRepsAPayer;
      const profitReelEncaisseHt = totalEncaisseHt - totalCommRepsAll - primes.total - totalExpensesHt;
      const profitProjetePeriodHt = totalFacturableHt - totalCommRepsAll - primes.total - totalExpensesHt;

      const tpsTvqPercue = Math.round(totalEncaisseHt * QC_TAX_RATE * 100) / 100;
      const tpsTvqPayeeDepenses = Math.round(totalExpensesHt * QC_TAX_RATE * 100) / 100;
      const tpsTvqNetARemettre = Math.max(0, Math.round((tpsTvqPercue - tpsTvqPayeeDepenses) * 100) / 100);

      // Le profit de la période, en un seul chiffre
      const cardsEl = document.getElementById('fin-kpi-cards');
      if (cardsEl) {
        cardsEl.innerHTML = `
          <div class="kx-fin-profit">
            <span>Profit · ${esc(periodLabel)}</span>
            <strong>${fmtMoney(profitProjetePeriodHt)}</strong>
            <div>
              <span>Revenus <b>${fmtMoney(totalFacturableHt * taxMult)}</b> ${modeTag}</span>
              <span>Commissions <b>${fmtMoney(totalCommRepsAll + primes.total)}</b></span>
              <span>Dépenses <b>${fmtMoney(totalExpensesHt * taxMult)}</b></span>
            </div>
            <small>Encaissé : ${fmtMoney(totalEncaisseHt * taxMult)} · profit sur l’encaissé : ${fmtMoney(profitReelEncaisseHt)}</small>
          </div>`;
      }

      const revEl = document.getElementById('fin-revenus');
      if (revEl) {
        const nbFrais = new Set(fixes.filter(l => l.type === 'frais').map(l => l.nom)).size;
        const nbRdv = fixes.filter(l => l.type === 'rdv').length;
        const ligne = (titre, detail, montant) => `
          <div class="kx-fin-ligne">
            <div><b>${titre}</b><small>${detail}</small><i><em style="width:${totalFacturableHt > 0 ? Math.round(montant / totalFacturableHt * 100) : 0}%"></em></i></div>
            <strong>${fmtMoney(montant * taxMult)}</strong>
          </div>`;
        revEl.innerHTML = ligne('Commission sur les ventes', 'Ventes confirmées', totalVentesHt)
          + ligne('Frais de gestion', `${nbFrais} entente(s) facturée(s)`, totalFraisHt)
          + ligne('Rendez-vous setters', `${nbRdv} rendez-vous facturé(s)`, totalRdvHt);
      }
      const entEl = document.getElementById('fin-ententes');
      if (entEl && !entEl.contains(document.activeElement)) entEl.innerHTML = window.KorpoRevenus?.listeEntentes() || '';

      const taxBanner = document.getElementById('fin-tax-cash-banner');
      if (taxBanner) {
        taxBanner.innerHTML = `
          <div class="flex flex-wrap items-center gap-4">
            <span><strong>Provision TPS/TVQ (14,975 %) :</strong></span>
            <span class="text-slate-600 tabular-nums">Perçue sur encaissements : <strong>${fmtMoney(tpsTvqPercue)}</strong></span>
            <span class="text-slate-600 tabular-nums">CTI/RTI sur dépenses : <strong>− ${fmtMoney(tpsTvqPayeeDepenses)}</strong></span>
          </div>
          <div class="px-3 py-1 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 font-extrabold tabular-nums">
            Solde TPS/TVQ à mettre de côté : ${fmtMoney(tpsTvqNetARemettre)}
          </div>
        `;
      }

      // 2. À encaisser : une ligne par partenaire et par mois
      const lignes = new Map();
      const ligneDe = (nom, ym) => {
        const cle = getPartnerBatchKey(nom, ym);
        if (!lignes.has(cle)) lignes.set(cle, { nom, ym, ventes: 0, frais: 0, rdv: 0, cles: new Set() });
        return lignes.get(cle);
      };
      buildPartnerBatchesForMonths(months).forEach(b => { const l = ligneDe(b.entName, b.ym); l.ventes += b.grossHt; l.cles.add(b.batchKey); });
      fixes.forEach(f => { const l = ligneDe(f.nom, f.ym); l[f.type] += f.montant; l.cles.add(cleFixe(f)); });

      const zonePartenaires = document.getElementById('tbody-fin-partners');
      if (zonePartenaires) {
        const triees = [...lignes.values()].map(l => ({ ...l, cles: [...l.cles], total: l.ventes + l.frais + l.rdv }))
          .map(l => ({ ...l, paye: l.cles.every(k => partnerPaidStore[k]?.paid) }))
          .sort((a, b) => Number(a.paye) - Number(b.paye) || b.ym.localeCompare(a.ym) || b.total - a.total);
        zonePartenaires.innerHTML = triees.map(l => `
          <div class="kx-fin-ligne">
            <div><b>${esc(l.nom)}</b><small>${esc(formatYearMonthLabelFr(l.ym))} · ${[['Ventes', l.ventes], ['Frais', l.frais], ['Rendez-vous', l.rdv]].filter(([, v]) => v).map(([t, v]) => `${t} ${fmtMoney(v * taxMult)}`).join(' · ')}</small></div>
            <div class="kx-fin-action"><strong>${fmtMoney(l.total * taxMult)}</strong>
              <button type="button" class="${l.paye ? 'fait' : ''}" onclick="encaisserLigneFin('${encodeURIComponent(JSON.stringify(l.cles))}')">${l.paye ? '✓ Encaissé' : 'Encaisser'}</button></div>
          </div>`).join('') || '<p class="py-6 text-center text-xs text-slate-400">Rien à encaisser sur cette période.</p>';
      }

      const zoneSetters = document.getElementById('fin-setters');
      if (zoneSetters) {
        zoneSetters.innerHTML = primes.total ? `
          <div class="kx-fin-ligne">
            <div><b>Setters</b><small>Gagné sur la période : ${fmtMoney(primes.total)}</small></div>
            <div class="kx-fin-action"><strong>${fmtMoney(primes.du)}</strong><button type="button" onclick="switchTab('tab-admin-equipe')">Voir les relevés</button></div>
          </div>` : '';
      }

      const waveBox = document.getElementById('fin-wave-reconcile-box');
      if (waveBox) {
        if (!waveReconcileResults) {
          waveBox.classList.add('hidden');
        } else {
          waveBox.classList.remove('hidden');
          waveBox.innerHTML = `
            <div class="flex items-center justify-between gap-2">
              <div class="text-xs font-extrabold text-emerald-950">✓ Fichier Wave analysé : ${esc(waveReconcileResults.filename)}</div>
              <button type="button" onclick="waveReconcileResults=null; renderAdminFinances();" class="text-xs font-bold text-slate-500 hover:text-slate-800">✕</button>
            </div>
            <div class="text-[11px] text-emerald-900 tabular-nums">
              ${waveReconcileResults.totalRows} transaction(s) lue(s) (${fmtMoney(waveReconcileResults.totalWaveAmt)}) • <strong>${waveReconcileResults.autoMatched} lot(s) partenaire(s) rapproché(s) automatiquement</strong>.
            </div>
          `;
        }
      }

      // 3. Tableau Commissions à payer aux représentants
      const tbodyPayouts = document.getElementById('tbody-fin-rep-payouts');
      if (tbodyPayouts) {
        const repRows = (state.representants || [])
          .filter(r => r.role !== 'admin')
          .map(rep => {
            const repSales = confirmedSales.filter(v => String(v.representant_id) === String(rep.id) && v.statut_paiement !== 'paye');
            let readyAmt = 0;
            let waitingPartnerAmt = 0;
            repSales.forEach(v => {
              const ym = getSaleStatsMonth(v);
              const entName = state.entreprises.find(e => String(e.id) === String(v.entreprise_id))?.nom || resolveSaleArchivedEntName(v) || '';
              if (!isSaleBillableByKorpoToPartner(v, entName)) return;
              const isPartnerPaid = Boolean(partnerPaidStore[getPartnerBatchKey(entName, ym)]?.paid);
              if (isPartnerPaid) readyAmt += Number(v.commission_rep || 0);
              else waitingPartnerAmt += Number(v.commission_rep || 0);
            });
            return { rep, readyAmt, waitingPartnerAmt };
          });

        const monthsEncoded = encodeURIComponent(JSON.stringify(months));
        tbodyPayouts.innerHTML = repRows.map(({ rep, readyAmt, waitingPartnerAmt }) => `
          <tr class="hover:bg-slate-50">
            <td class="py-3 px-3.5 font-extrabold text-slate-900">${esc(rep.nom)}</td>
            <td class="py-3 px-2.5 text-right font-extrabold text-emerald-700 tabular-nums">${fmtMoney(readyAmt)}</td>
            <td class="py-3 px-2.5 text-right font-semibold text-amber-700 tabular-nums">${fmtMoney(waitingPartnerAmt)}</td>
            <td class="py-3 px-3.5 text-right">
              ${readyAmt > 0
                ? `<button type="button" onclick="payAllReadyForRepInFinances('${escJs(rep.id)}', '${escJs(monthsEncoded)}')" class="px-2.5 py-1 text-[11px] font-extrabold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition cursor-pointer">Verser</button>`
                : `<span class="text-[11px] text-slate-400">—</span>`}
            </td>
          </tr>
        `).join('');
      }

      // 4. Tableau Dépenses & frais fixes
      const tbodyExp = document.getElementById('tbody-fin-expenses');
      if (tbodyExp) {
        if (!periodExpenses.length) {
          tbodyExp.innerHTML = `<tr><td colspan="8" class="py-6 text-center text-xs text-slate-400">Aucune dépense enregistrée sur cette période.</td></tr>`;
        } else {
          tbodyExp.innerHTML = periodExpenses.map(exp => {
            const ht = Number(exp.amountHt || 0);
            const tax = Math.round(ht * QC_TAX_RATE * 100) / 100;
            const ttc = Math.round((ht + tax) * 100) / 100;
            return `
              <tr class="hover:bg-slate-50">
                <td class="py-2.5 px-4 whitespace-nowrap text-slate-600 tabular-nums">${esc(exp.date)}</td>
                <td class="py-2.5 px-3 font-semibold text-slate-700">${esc(exp.category)}</td>
                <td class="py-2.5 px-3 font-bold text-slate-900">${esc(exp.label)}</td>
                <td class="py-2.5 px-3 text-center">
                  ${exp.recurring
                    ? '<span class="px-2 py-0.5 text-[10px] font-extrabold rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">Fixe mensuel</span>'
                    : '<span class="px-2 py-0.5 text-[10px] font-semibold rounded-full bg-slate-100 text-slate-600">Ponctuelle</span>'}
                </td>
                <td class="py-2.5 px-3 text-right font-bold text-slate-800 tabular-nums">${fmtMoney(ht)}</td>
                <td class="py-2.5 px-3 text-right text-slate-500 tabular-nums">${fmtMoney(tax)}</td>
                <td class="py-2.5 px-4 text-right font-extrabold text-slate-900 tabular-nums">${fmtMoney(ttc)}</td>
                <td class="py-2.5 px-3 text-right">
                  <button type="button" onclick="deleteFinExpense('${escJs(exp.id)}')" class="px-2 py-1 text-[11px] font-bold text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer">✕</button>
                </td>
              </tr>
            `;
          }).join('');
        }
      }

      // 5. Prévisions financières mensuelles & annuelles (12 mois de l'année en cours)
      const curYear = String(today.getFullYear());
      const months12 = Array.from({ length: 12 }, (_, idx) => `${curYear}-${String(idx + 1).padStart(2, '0')}`);

      // Moyennes historiques pour projeter les mois futurs sans ventes
      const activeRepsCount = Math.max(1, getActiveKpiReps().length);
      const teamMonthlySalesObj = ALL_KPI_REPS.reduce((s, rn) => s + getSalesTargetForRep(rn, currentMonthStr), 0);
      const avgGrossRate = 0.10; // ~10 % marge brute globale Korpo (Rep + Olivier)
      const avgRepShareRatio = 0.58; // ~58 % reversé aux reps, ~42 % conservé par Korpo
      const recurringMonthlyFixed = Object.values(expensesStore)
        .filter(e => e && e.recurring)
        .reduce((acc, e) => {
          acc.set(`${e.category}__${String(e.label || '').trim().toLowerCase()}`, Number(e.amountHt || 0));
          return acc;
        }, new Map());
      const baseRecurringSum = Array.from(recurringMonthlyFixed.values()).reduce((s, v) => s + v, 0);

      let annualRev = 0;
      let annualRepComm = 0;
      let annualExp = 0;
      let annualNet = 0;

      const forecastRows = months12.map(ym => {
        const mSales = (state.ventes || []).filter(v => getSaleStatsMonth(v) === ym);
        const mExp = Object.values(expensesStore).filter(e => e && e.ym === ym).reduce((s, e) => s + Number(e.amountHt || 0), 0);
        const isPast = ym < currentMonthStr;
        const isCurrent = ym === currentMonthStr;

        let revHt = mSales.reduce((s, v) => s + computeKorpoGrossRevenueForSale(v), 0);
        let repComm = mSales.reduce((s, v) => s + (isSaleBillableByKorpoToPartner(v) ? Number(v.commission_rep || 0) : 0), 0);
        let expHt = mExp > 0 ? mExp : (!isPast ? baseRecurringSum : 0);
        let statusTag = '';

        if (isPast) {
          statusTag = '<span class="px-2 py-0.5 rounded-full bg-white/10 text-slate-300 text-[10px] font-bold">Réel</span>';
        } else if (isCurrent) {
          const dayRatio = Math.min(1, Math.max(0.15, today.getDate() / 30));
          const projectedRestRev = Math.max(0, (teamMonthlySalesObj * avgGrossRate) * (1 - dayRatio));
          revHt = Math.round((revHt + projectedRestRev) * 100) / 100;
          repComm = Math.round((repComm + projectedRestRev * avgRepShareRatio) * 100) / 100;
          statusTag = '<span class="px-2 py-0.5 rounded-full bg-amber-500/25 text-amber-300 text-[10px] font-extrabold">En cours + Proj.</span>';
        } else {
          // Mois futur : inclut le pipeline futur déjà vendu + projection à 85 % des objectifs
          const targetProjectedRev = Math.round(teamMonthlySalesObj * avgGrossRate * 0.85);
          if (revHt < targetProjectedRev) {
            const addRev = targetProjectedRev - revHt;
            revHt += addRev;
            repComm += Math.round(addRev * avgRepShareRatio);
          }
          statusTag = mSales.length > 0
            ? `<span class="px-2 py-0.5 rounded-full bg-indigo-500/30 text-indigo-200 text-[10px] font-extrabold">Pipeline (${mSales.length}) + Proj.</span>`
            : '<span class="px-2 py-0.5 rounded-full bg-white/10 text-slate-400 text-[10px] font-semibold">Prévisionnel</span>';
        }

        revHt += (window.KorpoRevenus?.revenus([ym], true) || []).reduce((s, l) => s + l.montant, 0);
        repComm += window.KorpoRevenus?.primes([ym]).total || 0;
        const netProfit = Math.round((revHt - repComm - expHt) * 100) / 100;
        annualRev += revHt;
        annualRepComm += repComm;
        annualExp += expHt;
        annualNet += netProfit;

        return { ym, label: formatYearMonthLabelFr(ym, true), fullLabel: formatYearMonthLabelFr(ym), statusTag, revHt, repComm, expHt, netProfit, isCurrent };
      });

      const annualPill = document.getElementById('fin-annual-summary-pill');
      if (annualPill) {
        annualPill.innerHTML = `
          <div class="text-[11px] uppercase tracking-wider text-indigo-300 font-semibold">Profit net annuel projeté (${curYear})</div>
          <div class="text-2xl sm:text-3xl font-extrabold ${annualNet >= 0 ? 'text-emerald-400' : 'text-rose-400'} tabular-nums">${fmtMoney0(annualNet)}</div>
          <div class="text-[11px] text-slate-300 tabular-nums">Revenus Korpo : ${fmtMoney0(annualRev)} • Charges : ${fmtMoney0(annualExp)}</div>
        `;
      }

      const maxNet = Math.max(1, ...forecastRows.map(r => Math.abs(r.netProfit)));
      const chartEl = document.getElementById('fin-forecast-chart');
      if (chartEl) {
        chartEl.innerHTML = forecastRows.map(r => {
          const hPct = Math.max(12, Math.round((Math.abs(r.netProfit) / maxNet) * 100));
          const barColor = r.netProfit >= 0
            ? (r.isCurrent ? 'bg-amber-400' : 'bg-emerald-400')
            : 'bg-rose-500';
          return `
            <div class="flex flex-col items-center gap-1.5">
              <div class="text-[10px] font-extrabold tabular-nums ${r.netProfit >= 0 ? 'text-emerald-300' : 'text-rose-300'}">${fmtMoney0(r.netProfit)}</div>
              <div class="w-full h-24 bg-white/5 rounded-xl flex items-end p-1 border border-white/10">
                <div class="w-full ${barColor} rounded-lg transition-all" style="height: ${hPct}%"></div>
              </div>
              <div class="text-[10px] font-bold ${r.isCurrent ? 'text-amber-300' : 'text-slate-300'}">${esc(r.label)}</div>
            </div>
          `;
        }).join('');
      }

      const tbodyForecast = document.getElementById('tbody-fin-forecast');
      if (tbodyForecast) {
        tbodyForecast.innerHTML = forecastRows.map(r => `
          <tr class="${r.isCurrent ? 'bg-white/10' : 'hover:bg-white/5'} transition">
            <td class="py-2.5 px-4 font-bold text-white">${esc(r.fullLabel)}</td>
            <td class="py-2.5 px-3">${r.statusTag}</td>
            <td class="py-2.5 px-3 text-right tabular-nums text-slate-200">${fmtMoney0(r.revHt)}</td>
            <td class="py-2.5 px-3 text-right tabular-nums text-amber-300">− ${fmtMoney0(r.repComm)}</td>
            <td class="py-2.5 px-3 text-right tabular-nums text-rose-300">− ${fmtMoney0(r.expHt)}</td>
            <td class="py-2.5 px-4 text-right tabular-nums font-extrabold ${r.netProfit >= 0 ? 'text-emerald-300' : 'text-rose-400'}">${fmtMoney0(r.netProfit)}</td>
          </tr>
        `).join('') + `
          <tr class="bg-indigo-950/90 font-extrabold border-t-2 border-indigo-400/40">
            <td colspan="2" class="py-3 px-4 text-white">TOTAL ANNUEL PROJETÉ (${curYear})</td>
            <td class="py-3 px-3 text-right tabular-nums text-white">${fmtMoney0(annualRev)}</td>
            <td class="py-3 px-3 text-right tabular-nums text-amber-300">− ${fmtMoney0(annualRepComm)}</td>
            <td class="py-3 px-3 text-right tabular-nums text-rose-300">− ${fmtMoney0(annualExp)}</td>
            <td class="py-3 px-4 text-right tabular-nums text-emerald-400 text-sm">${fmtMoney0(annualNet)}</td>
          </tr>
        `;
      }
    }


