    // =========================================================================
    // ENVOI AUTOMATIQUE DES RELEVÉS DE COMMISSIONS PAR COURRIEL
    // =========================================================================
    const SUPABASE_EDGE_FUNCTION_CODE = ["// Supabase Edge Function : send-monthly-statements (Version complète avec kilométrage)", "// Déclenchée automatiquement chaque fin de mois (pg_cron) ou depuis le portail Korpo", "// Secret requis : RESEND_API_KEY. L'envoi automatique est vérifié avec le secret du Vault (voir supabase/sql/2026-12-22_taches_planifiees.sql)", "import { serve } from \"https://deno.land/std@0.177.0/http/server.ts\";", "import { createClient } from \"https://esm.sh/@supabase/supabase-js@2.45.4\";", "", "// Clé secrète du serveur : la clé nommée « korpo_2026_12 », sinon celle fournie par défaut par Supabase.", "function serverKey(): string {", "  try {", "    const named = JSON.parse(Deno.env.get(\"SUPABASE_SECRET_KEYS\") || \"{}\")[\"korpo_2026_12\"];", "    if (typeof named === \"string\" && named) return named;", "  } catch (_e) { /* format inattendu : clé par défaut */ }", "  return Deno.env.get(\"SUPABASE_SERVICE_ROLE_KEY\")!;", "}", "", "const RESEND_API_KEY = Deno.env.get(\"RESEND_API_KEY\")!;", "const SUPABASE_URL = Deno.env.get(\"SUPABASE_URL\")!;", "const SUPABASE_SERVICE_ROLE_KEY = serverKey();", "const FROM_EMAIL = Deno.env.get(\"KORPO_FROM_EMAIL\") || \"Korpo Solutions <commissions@korposolutions.com>\";", "", "const fmtMoney = (n: number) =>", "  new Intl.NumberFormat(\"fr-CA\", { style: \"currency\", currency: \"CAD\" }).format(Number(n || 0));", "", "const fmtMoney0 = (n: number) =>", "  new Intl.NumberFormat(\"fr-CA\", { style: \"currency\", currency: \"CAD\", maximumFractionDigits: 0 }).format(Number(n || 0));", "", "const fmtPct = (n: number) => `${(Number(n || 0) * 100).toFixed(2).replace(/\\.00$/, \"\")} %`;", "", "const escHtml = (s: any) =>", "  String(s ?? \"\").replace(/[&<>\"']/g, (c) => ({ \"&\": \"&amp;\", \"<\": \"&lt;\", \">\": \"&gt;\", '\"': \"&quot;\", \"'\": \"&#39;\" }[c] || c));", "", "// Vérifie côté serveur que l'appel vient d'un administrateur connecté (table representants).", "// La clé publique « anon » du site ne suffit pas : il faut une vraie session.", "async function isAdminRequest(req: Request): Promise<boolean> {", "  const jwt = (req.headers.get(\"Authorization\") || \"\").replace(/^Bearer\\s+/i, \"\").trim();", "  if (!jwt) return false;", "  const sb = createClient(Deno.env.get(\"SUPABASE_URL\")!, serverKey(), { auth: { persistSession: false } });", "  const { data, error } = await sb.auth.getUser(jwt);", "  const email = String(data?.user?.email || \"\").trim().toLowerCase();", "  if (error || !email) return false;", "  const { data: admins, error: repErr } = await sb.from(\"representants\").select(\"courriel\").eq(\"role\", \"admin\");", "  if (repErr) return false;", "  return (admins || []).some((r: any) => String(r.courriel || \"\").trim().toLowerCase() === email);", "}", "// Envoi automatique (pg_cron) : l'en-tête x-cron-secret est comparé au secret gardé dans le Vault de Supabase.", "async function isCronRequest(req: Request): Promise<boolean> {", "  const given = req.headers.get(\"x-cron-secret\") || \"\";", "  if (given.length < 32) return false;", "  const sb = createClient(Deno.env.get(\"SUPABASE_URL\")!, serverKey(), { auth: { persistSession: false } });", "  const { data, error } = await sb.rpc(\"korpo_verifier_secret_cron\", { p: given });", "  return !error && data === true;", "}", "serve(async (req) => {", "  if (req.method === \"OPTIONS\") {", "    return new Response(\"ok\", { headers: { \"Access-Control-Allow-Origin\": \"*\", \"Access-Control-Allow-Headers\": \"authorization, x-client-info, apikey, content-type\" } });", "  }", "", "  try {", "    const fromCron = await isCronRequest(req);", "    if (!fromCron && !(await isAdminRequest(req))) {", "      return new Response(JSON.stringify({ ok: false, error: \"Accès réservé à l'administrateur.\" }), {", "        status: 403, headers: { \"Content-Type\": \"application/json\", \"Access-Control-Allow-Origin\": \"*\" },", "      });", "    }", "    const body = await req.json().catch(() => ({}));", "    const now = new Date();", "    const defaultYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, \"0\")}`;", "    const targetYm = body.month || defaultYm;", "    const confirmedOnly = Boolean(body.confirmedOnly);", "    const customStatements = !fromCron && Array.isArray(body.statements) ? body.statements : null;", "", "    let statementsToSend = customStatements;", "", "    // Si appelé par le déclencheur automatique (cron), lire directement toutes les données dans Supabase", "    if (!statementsToSend) {", "      const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);", "      const [{ data: reps }, { data: ventes }, { data: entreprises }, { data: clients }, { data: kpiRows }, { data: mileageRows }] = await Promise.all([", "        sb.from(\"representants\").select(\"*\"),", "        sb.from(\"ventes\").select(\"*\").eq(\"mois_commission\", targetYm),", "        sb.from(\"entreprises\").select(\"id,nom\"),", "        sb.from(\"clients\").select(\"id,nom\"),", "        sb.from(\"kpi_hebdo\").select(\"*\").in(\"semaine_index\", [-1, -7]),", "        sb.from(\"korpo_store\").select(\"item_key,value\").eq(\"store\", \"rep_mileage_logs\").eq(\"owner\", \"shared\"),", "      ]);", "", "      const entMap = new Map((entreprises || []).map((e: any) => [String(e.id), e.nom]));", "      const cliMap = new Map((clients || []).map((c: any) => [String(c.id), c.nom]));", "      const allTrips = (mileageRows || []).map((r: any) => r.value).filter(Boolean);", "", "      statementsToSend = (reps || []).map((rep: any) => {", "        const isAdmin = rep.role === \"admin\";", "        const repSales = (ventes || []).filter((v: any) => {", "          if (!isAdmin && String(v.representant_id) !== String(rep.id)) return false;", "          if (confirmedOnly && v.statut_depot !== \"depot_recu\") return false;", "          return true;", "        });", "", "        const repTrips = allTrips", "          .filter((tr: any) => tr && tr.ym === targetYm && (String(tr.repId) === String(rep.id) || tr.repNom === rep.nom))", "          .sort((a: any, b: any) => String(a.date || \"\").localeCompare(String(b.date || \"\")));", "        const totalKm = Math.round(repTrips.reduce((s: number, tr: any) => s + Number(tr.totalKm || 0), 0) * 10) / 10;", "", "        const totalVentes = repSales.reduce((s: number, v: any) => s + Number(v.valeur || 0), 0);", "        const confirmedSales = repSales.filter((v: any) => v.statut_depot === \"depot_recu\");", "        const totalVentesConfirme = confirmedSales.reduce((s: number, v: any) => s + Number(v.valeur || 0), 0);", "", "        const totalComm = repSales.reduce((s: number, v: any) => s + Number(isAdmin ? v.commission_olivier : v.commission_rep), 0);", "        const totalCommConfirme = confirmedSales.reduce((s: number, v: any) => s + Number(isAdmin ? v.commission_olivier : v.commission_rep), 0);", "        const totalPaye = repSales.filter((v: any) => v.statut_paiement === \"paye\").reduce((s: number, v: any) => s + Number(isAdmin ? v.commission_olivier : v.commission_rep), 0);", "", "        // Récupérer l'objectif mensuel du représentant", "        const tRow = (kpiRows || []).find((r: any) => Number(r.semaine_index) === -1 && r.representant_nom === rep.nom && r.mois_commission === targetYm)", "          || (kpiRows || []).find((r: any) => Number(r.semaine_index) === -1 && r.representant_nom === rep.nom && r.mois_commission === \"ALL\");", "        const salesTarget = tRow && Number(tRow.booke) > 0 ? Number(tRow.booke) : 150000;", "        const targetPct = salesTarget > 0 ? Math.round((totalVentes / salesTarget) * 100) : 0;", "", "        const dossiers = repSales.map((v: any) => {", "          const rawNote = String(v.note || \"\");", "          const typeKpi = rawNote.toUpperCase().includes(\"[SUIVI]\") ? \"SUIVI\" : \"OTS\";", "          const cleanNote = rawNote.replace(/^\\[(OTS|SUIVI)\\]\\s*/i, \"\").trim();", "          return {", "            date: v.date_vente,", "            entreprise: entMap.get(String(v.entreprise_id)) || \"—\",", "            client: cliMap.get(String(v.client_id)) || \"—\",", "            typeKpi,", "            valeur: Number(v.valeur || 0),", "            taux: Number(isAdmin ? v.taux_olivier_applique : v.taux_rep_applique),", "            commission: Number(isAdmin ? v.commission_olivier : v.commission_rep),", "            depot: v.statut_depot === \"depot_recu\" ? \"Confirmé\" : \"À confirmer\",", "            paiement: v.statut_paiement === \"paye\" ? \"Payé\" : \"À payer\",", "            note: cleanNote,", "          };", "        });", "", "        // Répartition par entreprise partenaire", "        const byEntMap = new Map<string, { entreprise: string; count: number; ventes: number; comm: number }>();", "        for (const d of dossiers) {", "          const cur = byEntMap.get(d.entreprise) || { entreprise: d.entreprise, count: 0, ventes: 0, comm: 0 };", "          cur.count += 1;", "          cur.ventes += d.valeur;", "          cur.comm += d.commission;", "          byEntMap.set(d.entreprise, cur);", "        }", "", "        return {", "          nom: rep.nom,", "          courriel: rep.courriel,", "          mois: targetYm,", "          confirmedOnly,", "          nbDossiers: dossiers.length,", "          nbConfirmes: confirmedSales.length,", "          nbOts: dossiers.filter((d: any) => d.typeKpi === \"OTS\").length,", "          nbSuivi: dossiers.filter((d: any) => d.typeKpi === \"SUIVI\").length,", "          totalVentes,", "          totalVentesConfirme,", "          totalComm,", "          totalCommConfirme,", "          totalPaye,", "          soldeAVerser: Math.max(0, totalComm - totalPaye),", "          soldeConfirmeAVerser: Math.max(0, totalCommConfirme - totalPaye),", "          totalKm,", "          trajets: repTrips,", "          salesTarget,", "          targetPct,", "          parEntreprise: Array.from(byEntMap.values()).sort((a, b) => b.ventes - a.ventes),", "          dossiers,", "        };", "      }).filter((st: any) => st.courriel && (st.dossiers.length > 0 || st.trajets.length > 0));", "    }", "", "    const csvEsc = (v: any) => {", "      let s = String(v ?? \"\");", "      if (/^[=+\\-@\\t\\r]/.test(s)) s = \"'\" + s;", "      return /[\",;\\n\\r]/.test(s) ? `\"${s.replace(/\"/g, '\"\"')}\"` : s;", "    };", "    const toBase64Utf8 = (str: string) => {", "      const bytes = new TextEncoder().encode(\"\\uFEFF\" + str);", "      let bin = \"\";", "      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);", "      return btoa(bin);", "    };", "", "    let sentCount = 0;", "    for (const st of statementsToSend || []) {", "      if (!st.courriel) continue;", "", "      const dossiers = Array.isArray(st.dossiers) ? st.dossiers : [];", "      const slugNom = String(st.nom || \"rep\").toLowerCase().normalize(\"NFD\").replace(/[\\u0300-\\u036f]/g, \"\").replace(/[^a-z0-9]+/g, \"-\");", "      const invDate = new Date().toISOString().slice(0, 10);", "      const edgeSeqObj: Record<string, number> = { MaClim: 107, MonSpray: 113, Toitex: 115, ...(body.companySeqMap || {}) };", "      const edgeCompMap = new Map<string, string>();", "      const fmtCompPrefix = (c: string) => { const s = String(c || \"Korpo\").replace(/[^A-Za-z0-9]/g, \"\") || \"Korpo\"; return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase(); };", "      const waveCsv = st.waveCsvContent || [", "        \"Customer Name,Invoice Number,Invoice Date,Due Date,Item Name,Description,Quantity,Unit Price,Memo\",", "        ...[...dossiers].sort((a: any, b: any) => String(a.entreprise || \"\").localeCompare(String(b.entreprise || \"\"), \"fr\") || String(a.date || \"\").localeCompare(String(b.date || \"\"))).map((d: any) => {", "          const customerCompany = d.entreprise || \"Korpo Solutions\";", "          if (!edgeCompMap.has(customerCompany)) { const nxt = Number(edgeSeqObj[customerCompany] ?? 100) + 1; edgeSeqObj[customerCompany] = nxt; edgeCompMap.set(customerCompany, `${fmtCompPrefix(customerCompany)}${nxt}`); }", "          const invNum = edgeCompMap.get(customerCompany)!;", "          const desc = `${d.client}${d.note ? \" (\" + d.note + \")\" : \"\"}`.replace(/[\\t\\r\\n]+/g, \" \");", "          return [csvEsc(customerCompany), csvEsc(invNum), csvEsc(invDate), csvEsc(invDate), csvEsc(\"Commission sur vente\"), csvEsc(desc), \"1\", Number(d.commission || 0).toFixed(2), csvEsc(`Facture mois de ${st.mois || targetYm}`)].join(\",\");", "        })", "      ].join(\"\\n\");", "      const waveFilename = st.waveCsvFilename || `facture-wave-${slugNom}-${st.mois || targetYm}.csv`;", "      const attachments = dossiers.length > 0 ? [{ filename: waveFilename, content: toBase64Utf8(waveCsv) }] : [];", "      const parEnt = Array.isArray(st.parEntreprise) ? st.parEntreprise : [];", "      const nbDossiers = st.nbDossiers ?? dossiers.length;", "      const nbConfirmes = st.nbConfirmes ?? dossiers.filter((d: any) => String(d.depot).toLowerCase().includes(\"confirm\") || String(d.depot).toLowerCase().includes(\"reçu\")).length;", "      const nbOts = st.nbOts ?? dossiers.filter((d: any) => d.typeKpi === \"OTS\").length;", "      const nbSuivi = st.nbSuivi ?? dossiers.filter((d: any) => d.typeKpi === \"SUIVI\").length;", "      const totVentesConf = st.totalVentesConfirme ?? st.totalVentes;", "      const totCommConf = st.totalCommConfirme ?? st.totalComm;", "      const soldeConf = st.soldeConfirmeAVerser ?? st.soldeAVerser;", "      const salesTarget = Number(st.salesTarget || 0);", "      const targetPct = Number(st.targetPct || 0);", "      const resteTarget = Math.max(0, salesTarget - Number(st.totalVentes || 0));", "", "      const entRowsHtml = parEnt.map((e: any) => `", "        <tr>", "          <td style=\"padding:8px 10px;border-bottom:1px solid #e2e8f0;font-weight:700;color:#0f172a;\">${escHtml(e.entreprise)}</td>", "          <td style=\"padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:center;color:#475569;\">${e.count}</td>", "          <td style=\"padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:600;\">${fmtMoney(e.ventes)}</td>", "          <td style=\"padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:700;color:#059669;\">${fmtMoney(e.comm)}</td>", "        </tr>", "      `).join(\"\");", "", "      const rowsHtml = dossiers.map((d: any) => {", "        const isDepotOk = String(d.depot).toLowerCase().includes(\"confirm\") || String(d.depot).toLowerCase().includes(\"reçu\");", "        const isPaye = String(d.paiement).toLowerCase() === \"payé\";", "        const depotBadge = isDepotOk", "          ? `<span style=\"display:inline-block;padding:2px 8px;border-radius:999px;background:#ecfdf5;color:#065f46;font-size:11px;font-weight:700;\">✓ Confirmé</span>`", "          : `<span style=\"display:inline-block;padding:2px 8px;border-radius:999px;background:#fffbeb;color:#92400e;font-size:11px;font-weight:700;\">⏳ À confirmer</span>`;", "        const payeBadge = isPaye", "          ? `<span style=\"display:inline-block;padding:2px 8px;border-radius:999px;background:#eef2ff;color:#3730a3;font-size:11px;font-weight:700;\">Payé</span>`", "          : `<span style=\"display:inline-block;padding:2px 8px;border-radius:999px;background:#f1f5f9;color:#475569;font-size:11px;font-weight:600;\">À payer</span>`;", "        const typeTag = d.typeKpi", "          ? `<span style=\"display:inline-block;padding:1px 6px;border-radius:4px;background:${d.typeKpi === \"SUIVI\" ? \"#f3e8ff\" : \"#e0f2fe\"};color:${d.typeKpi === \"SUIVI\" ? \"#6b21a8\" : \"#0369a1\"};font-size:10px;font-weight:700;margin-left:4px;\">${escHtml(d.typeKpi)}</span>`", "          : \"\";", "        const noteLine = d.note ? `<div style=\"font-size:11px;color:#64748b;margin-top:2px;\">Note : ${escHtml(d.note)}</div>` : \"\";", "        const tauxCol = d.taux ? fmtPct(d.taux) : \"—\";", "", "        return `", "          <tr>", "            <td style=\"padding:9px 8px;border-bottom:1px solid #e2e8f0;white-space:nowrap;color:#334155;\">${escHtml(d.date)}</td>", "            <td style=\"padding:9px 8px;border-bottom:1px solid #e2e8f0;font-weight:700;color:#0f172a;\">${escHtml(d.entreprise)}${typeTag}</td>", "            <td style=\"padding:9px 8px;border-bottom:1px solid #e2e8f0;color:#0f172a;\"><strong>${escHtml(d.client)}</strong>${noteLine}</td>", "            <td style=\"padding:9px 8px;border-bottom:1px solid #e2e8f0;text-align:right;white-space:nowrap;\">${fmtMoney(d.valeur)}</td>", "            <td style=\"padding:9px 8px;border-bottom:1px solid #e2e8f0;text-align:right;white-space:nowrap;color:#64748b;\">${tauxCol}</td>", "            <td style=\"padding:9px 8px;border-bottom:1px solid #e2e8f0;text-align:right;white-space:nowrap;font-weight:800;color:#059669;\">${fmtMoney(d.commission)}</td>", "            <td style=\"padding:9px 8px;border-bottom:1px solid #e2e8f0;text-align:center;white-space:nowrap;\">${depotBadge}</td>", "            <td style=\"padding:9px 8px;border-bottom:1px solid #e2e8f0;text-align:center;white-space:nowrap;\">${payeBadge}</td>", "          </tr>", "        `;", "      }).join(\"\");", "", "      const targetSectionHtml = salesTarget > 0 ? `", "        <div style=\"margin:18px 0;padding:14px 16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;\">", "          <table style=\"width:100%;border-collapse:collapse;\">", "            <tr>", "              <td style=\"font-size:12px;font-weight:700;color:#1e293b;\">🎯 Progression objectif mensuel (${fmtMoney0(st.totalVentes)} / ${fmtMoney0(salesTarget)})</td>", "              <td style=\"text-align:right;font-size:13px;font-weight:800;color:${targetPct >= 100 ? \"#059669\" : \"#4f46e5\"};\">${targetPct} %</td>", "            </tr>", "          </table>", "          <div style=\"margin-top:8px;width:100%;height:10px;background:#e2e8f0;border-radius:999px;overflow:hidden;\">", "            <div style=\"height:10px;width:${Math.min(100, targetPct)}%;background:${targetPct >= 100 ? \"#10b981\" : \"#4f46e5\"};border-radius:999px;\"></div>", "          </div>", "          <div style=\"margin-top:6px;font-size:11px;color:#475569;\">", "            ${targetPct >= 100", "              ? `🔥 Objectif mensuel dépassé de + ${fmtMoney(Number(st.totalVentes || 0) - salesTarget)} !`", "              : `Écart restant avant l'objectif : ${fmtMoney(resteTarget)}`}", "          </div>", "        </div>", "      ` : \"\";", "", "      const htmlEmail = `", "        <div style=\"font-family:'Segoe UI',Arial,sans-serif;max-width:760px;margin:0 auto;color:#0f172a;background:#ffffff;\">", "          <div style=\"background:linear-gradient(135deg,#0f172a 0%,#1e1b4b 100%);color:#fff;padding:24px 28px;border-radius:14px 14px 0 0;\">", "            <div style=\"font-size:11px;text-transform:uppercase;letter-spacing:1.2px;color:#a5b4fc;font-weight:700;\">Korpo Solutions — Portail Ventes & Commissions</div>", "            <h2 style=\"margin:6px 0 0;font-size:21px;font-weight:800;\">Relevé mensuel détaillé — ${escHtml(st.mois)}</h2>", "            <p style=\"margin:6px 0 0;font-size:13px;color:#cbd5e1;\">Bonjour <strong>${escHtml(st.nom)}</strong>, voici le bilan complet de vos ventes, dépôts et commissions pour la période.</p>", "          </div>", "", "          <div style=\"padding:24px 28px;border:1px solid #e2e8f0;border-top:none;border-radius:0 0 14px 14px;\">", "            <!-- 4 CARTES RÉCAPITULATIVES -->", "            <table style=\"width:100%;border-collapse:separate;border-spacing:8px;margin:0 -8px 14px;\">", "              <tr>", "                <td style=\"width:25%;padding:12px 14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;vertical-align:top;\">", "                  <div style=\"font-size:11px;color:#64748b;font-weight:600;\">Volume vendu</div>", "                  <div style=\"font-size:16px;font-weight:800;color:#0f172a;margin-top:4px;\">${fmtMoney(st.totalVentes)}</div>", "                  <div style=\"font-size:11px;color:#059669;margin-top:4px;\">Confirmé : ${fmtMoney(totVentesConf)}</div>", "                </td>", "                <td style=\"width:25%;padding:12px 14px;background:#ecfdf5;border:1px solid #a7f3d0;border-radius:10px;vertical-align:top;\">", "                  <div style=\"font-size:11px;color:#065f46;font-weight:600;\">Total commissions</div>", "                  <div style=\"font-size:16px;font-weight:800;color:#059669;margin-top:4px;\">${fmtMoney(st.totalComm)}</div>", "                  <div style=\"font-size:11px;color:#065f46;margin-top:4px;\">Confirmé : ${fmtMoney(totCommConf)}</div>", "                </td>", "                <td style=\"width:25%;padding:12px 14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;vertical-align:top;\">", "                  <div style=\"font-size:11px;color:#64748b;font-weight:600;\">Déjà versé</div>", "                  <div style=\"font-size:16px;font-weight:800;color:#334155;margin-top:4px;\">${fmtMoney(st.totalPaye)}</div>", "                  <div style=\"font-size:11px;color:#64748b;margin-top:4px;\">${nbConfirmes}/${nbDossiers} dépôts reçus</div>", "                </td>", "                <td style=\"width:25%;padding:12px 14px;background:#eef2ff;border:1px solid #c7d2fe;border-radius:10px;vertical-align:top;\">", "                  <div style=\"font-size:11px;color:#3730a3;font-weight:600;\">Solde à verser</div>", "                  <div style=\"font-size:16px;font-weight:800;color:#4338ca;margin-top:4px;\">${fmtMoney(st.soldeAVerser)}</div>", "                  <div style=\"font-size:11px;color:#4338ca;margin-top:4px;\">Dont confirmé : ${fmtMoney(soldeConf)}</div>", "                </td>", "              </tr>", "            </table>", "", "            <!-- INDICATEURS ACTIVITÉ -->", "            <div style=\"padding:10px 14px;background:#f1f5f9;border-radius:8px;font-size:12px;color:#334155;margin-bottom:16px;\">", "              <strong>Activité du mois :</strong> ${nbDossiers} dossier(s) signé(s) • <strong>${nbOts} OTS</strong> / <strong>${nbSuivi} Suivi</strong> • <strong>${nbConfirmes} dépôt(s) confirmé(s)</strong>${Number(st.totalKm || 0) > 0 ? ` • <strong>🧭 ${Number(st.totalKm).toLocaleString(\"fr-CA\", { maximumFractionDigits: 1 })} km parcourus</strong>` : \"\"}", "            </div>", "", "            ${targetSectionHtml}", "", "            ${parEnt.length > 0 ? `", "              <h3 style=\"margin:20px 0 8px;font-size:13px;text-transform:uppercase;letter-spacing:0.6px;color:#334155;\">Répartition par entreprise partenaire</h3>", "              <table style=\"width:100%;border-collapse:collapse;font-size:12px;margin-bottom:20px;border:1px solid #e2e8f0;\">", "                <thead>", "                  <tr style=\"background:#f8fafc;color:#475569;text-align:left;border-bottom:1px solid #e2e8f0;\">", "                    <th style=\"padding:8px 10px;\">Entreprise</th>", "                    <th style=\"padding:8px 10px;text-align:center;\">Dossiers</th>", "                    <th style=\"padding:8px 10px;text-align:right;\">Volume ventes</th>", "                    <th style=\"padding:8px 10px;text-align:right;\">Commissions</th>", "                  </tr>", "                </thead>", "                <tbody>${entRowsHtml}</tbody>", "              </table>", "            ` : \"\"}", "", "            ${dossiers.length > 0 ? `<h3 style=\"margin:20px 0 8px;font-size:13px;text-transform:uppercase;letter-spacing:0.6px;color:#334155;\">Détail ligne par ligne de vos dossiers</h3>", "            <table style=\"width:100%;border-collapse:collapse;font-size:12px;border:1px solid #e2e8f0;\">", "              <thead>", "                <tr style=\"background:#0f172a;color:#f8fafc;text-align:left;\">", "                  <th style=\"padding:9px 8px;\">Date</th>", "                  <th style=\"padding:9px 8px;\">Entreprise</th>", "                  <th style=\"padding:9px 8px;\">Client</th>", "                  <th style=\"padding:9px 8px;text-align:right;\">Vente</th>", "                  <th style=\"padding:9px 8px;text-align:right;\">Taux</th>", "                  <th style=\"padding:9px 8px;text-align:right;\">Commission</th>", "                  <th style=\"padding:9px 8px;text-align:center;\">Dépôt</th>", "                  <th style=\"padding:9px 8px;text-align:center;\">Paiement</th>", "                </tr>", "              </thead>", "              <tbody>${rowsHtml}</tbody>", "              <tfoot>", "                <tr style=\"background:#f8fafc;font-weight:800;border-top:2px solid #cbd5e1;\">", "                  <td colspan=\"3\" style=\"padding:10px 8px;color:#0f172a;\">TOTAL (${nbDossiers} dossier(s))</td>", "                  <td style=\"padding:10px 8px;text-align:right;color:#0f172a;\">${fmtMoney(st.totalVentes)}</td>", "                  <td style=\"padding:10px 8px;\"></td>", "                  <td style=\"padding:10px 8px;text-align:right;color:#059669;\">${fmtMoney(st.totalComm)}</td>", "                  <td colspan=\"2\" style=\"padding:10px 8px;text-align:right;color:#4338ca;\">Solde : ${fmtMoney(st.soldeAVerser)}</td>", "                </tr>", "              </tfoot>", "            </table>` : \"\"}", "", "            ${Array.isArray(st.trajets) && st.trajets.length > 0 ? `", "              <h3 style=\"margin:22px 0 8px;font-size:13px;text-transform:uppercase;letter-spacing:0.6px;color:#334155;\">🧭 Registre kilométrage & adresses visitées (${Number(st.totalKm || 0).toLocaleString(\"fr-CA\", { maximumFractionDigits: 1 })} km)</h3>", "              <table style=\"width:100%;border-collapse:collapse;font-size:12px;margin-bottom:18px;border:1px solid #e2e8f0;\">", "                <thead>", "                  <tr style=\"background:#f0f9ff;color:#0369a1;text-align:left;border-bottom:1px solid #bae6fd;\">", "                    <th style=\"padding:8px 10px;\">Date</th>", "                    <th style=\"padding:8px 10px;\">Itinéraire complet (Départ → Arrêts)</th>", "                    <th style=\"padding:8px 10px;text-align:right;\">Distance</th>", "                  </tr>", "                </thead>", "                <tbody>", "                  ${st.trajets.map((tr: any) => `", "                    <tr>", "                      <td style=\"padding:8px 10px;border-bottom:1px solid #e2e8f0;white-space:nowrap;vertical-align:top;\">${escHtml(tr.date)}</td>", "                      <td style=\"padding:8px 10px;border-bottom:1px solid #e2e8f0;color:#334155;\"><strong>Départ :</strong> ${escHtml(tr.depart)} → ${(tr.arrets || []).map((a: any) => escHtml(a)).join(\" → \")}${tr.retour ? ` → <em>Retour (${escHtml(tr.depart)})</em>` : \"\"}</td>", "                      <td style=\"padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:700;color:#0369a1;white-space:nowrap;vertical-align:top;\">${Number(tr.totalKm || 0).toLocaleString(\"fr-CA\", { maximumFractionDigits: 1 })} km</td>", "                    </tr>", "                  `).join(\"\")}", "                </tbody>", "              </table>", "            ` : \"\"}", "", "            ${dossiers.length > 0 ? `<div style=\"margin:18px 0 0;padding:12px 14px;background:#ecfdf5;border:1px solid #a7f3d0;border-radius:10px;font-size:12px;color:#065f46;\"><strong>📎 Pièce jointe Wave Accounting :</strong> Le fichier <code>${escHtml(waveFilename)}</code> est joint à ce courriel. Importez-le directement dans <strong>Wave &gt; Ventes &gt; Factures &gt; Importer</strong> pour créer automatiquement votre facture avec une ligne par vente.</div>` : \"\"}", "            <p style=\"margin:16px 0 0;font-size:11px;color:#64748b;text-align:center;\">", "              Relevé généré automatiquement par le portail <strong>Korpo Solutions</strong> • <a href=\"https://ventes.korposolutions.com\" style=\"color:#4f46e5;text-decoration:none;\">ventes.korposolutions.com</a>", "            </p>", "          </div>", "        </div>", "      `;", "", "      const res = await fetch(\"https://api.resend.com/emails\", {", "        method: \"POST\",", "        headers: {", "          \"Authorization\": `Bearer ${RESEND_API_KEY}`,", "          \"Content-Type\": \"application/json\",", "        },", "        body: JSON.stringify({", "          from: FROM_EMAIL,", "          to: [st.courriel],", "          subject: `Relevé complet ventes & commissions — ${st.mois} | Korpo Solutions`,", "          html: htmlEmail,", "          attachments,", "        }),", "      });", "      if (res.ok) sentCount++;", "    }", "", "    return new Response(JSON.stringify({ ok: true, sentCount }), {", "      headers: { \"Content-Type\": \"application/json\", \"Access-Control-Allow-Origin\": \"*\" },", "    });", "  } catch (err: any) {", "    return new Response(JSON.stringify({ ok: false, error: err.message }), {", "      status: 500,", "      headers: { \"Content-Type\": \"application/json\", \"Access-Control-Allow-Origin\": \"*\" },", "    });", "  }", "});"].join('\n');

    const DEFAULT_WAVE_COMPANY_SEQ = {
      'MaClim': 107,
      'MonSpray': 113,
      'Toitex': 115
    };

    function getWaveCompanyPrefix(companyName) {
      const clean = String(companyName || 'Korpo').trim().replace(/[^A-Za-z0-9]/g, '');
      if (!clean) return 'Korpo';
      return clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase();
    }

    function getWaveCompanySeqMap() {
      const stored = lsGetJson('korpo_wave_company_seq_v1', 'null');
      const base = { ...DEFAULT_WAVE_COMPANY_SEQ };
      if (stored && typeof stored === 'object') {
        Object.entries(stored).forEach(([k, v]) => {
          const n = parseInt(v, 10);
          if (!isNaN(n) && n >= 0) base[k] = n;
        });
      }
      (state.entreprises || []).forEach(e => {
        if (e && e.nom && base[e.nom] === undefined) {
          base[e.nom] = 100;
        }
      });
      return base;
    }

    async function saveWaveCompanySeqMap(seqMap) {
      if (!seqMap || typeof seqMap !== 'object') return;
      lsSet('korpo_wave_company_seq_v1', JSON.stringify(seqMap));
      if (sb && currentProfile) {
        try {
          await safeUpsertKpiHebdoRow({
            mois_commission: 'wave_company_seq_v1',
            semaine_index: -12,
            representant_nom: JSON.stringify(seqMap),
            booke: 0,
            rdv_realise: 0,
            updated_at: new Date().toISOString()
          });
        } catch (e) {}
      }
    }

    function renderAutoEmailCompanySeqInputs() {
      const grid = document.getElementById('auto-email-company-seq-grid');
      if (!grid) return;
      const seqMap = getWaveCompanySeqMap();
      const companies = Object.keys(seqMap);
      grid.innerHTML = companies.map(comp => {
        const curNum = Number(seqMap[comp] || 100);
        const prefix = getWaveCompanyPrefix(comp);
        const nextCode = `${prefix}${curNum + 1}`;
        return `
          <div class="inline-flex items-center gap-1.5 bg-white border border-indigo-200/90 rounded-xl px-2.5 py-1.5 shadow-2xs">
            <span class="text-[11px] font-extrabold text-slate-800">${esc(comp)} :</span>
            <input type="number" min="0" step="1" data-wave-seq-company="${esc(comp)}" value="${curNum}" class="w-16 px-1.5 py-0.5 text-xs font-extrabold text-indigo-950 bg-slate-50 border border-slate-200 rounded-lg tabular-nums text-center" />
            <span class="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded-md tabular-nums">→ ${esc(nextCode)}</span>
          </div>
        `;
      }).join('');

      grid.querySelectorAll('input[data-wave-seq-company]').forEach(inp => {
        inp.addEventListener('input', () => {
          const comp = inp.dataset.waveSeqCompany;
          const val = parseInt(inp.value, 10);
          const mapNow = getWaveCompanySeqMap();
          if (!isNaN(val) && val >= 0) {
            mapNow[comp] = val;
            lsSet('korpo_wave_company_seq_v1', JSON.stringify(mapNow));
            const badge = inp.parentElement?.querySelector('span:last-child');
            if (badge) badge.textContent = `→ ${getWaveCompanyPrefix(comp)}${val + 1}`;
            renderAutoEmailPreviewList();
          }
        });
        inp.addEventListener('change', () => {
          saveWaveCompanySeqMap(getWaveCompanySeqMap());
        });
      });
    }

    function buildStatementForRep(rep, ym, confirmedOnly = false) {
      const isOlivier = rep.role === 'admin';
      const sales = (state.ventes || []).filter(v => {
        if (!isOlivier && String(v.representant_id) !== String(rep.id)) return false;
        if (ym && getSaleStatsMonth(v) !== ym) return false;
        if (confirmedOnly && v.statut_depot !== 'depot_recu') return false;
        return true;
      });
      const confirmedSales = sales.filter(v => v.statut_depot === 'depot_recu');
      const totalVentes = sales.reduce((s, v) => s + Number(v.valeur || 0), 0);
      const totalVentesConfirme = confirmedSales.reduce((s, v) => s + Number(v.valeur || 0), 0);
      const totalComm = sales.reduce((s, v) => s + Number(isOlivier ? v.commission_olivier : v.commission_rep), 0);
      const totalCommConfirme = confirmedSales.reduce((s, v) => s + Number(isOlivier ? v.commission_olivier : v.commission_rep), 0);
      const totalPaye = sales.filter(v => v.statut_paiement === 'paye').reduce((s, v) => s + Number(isOlivier ? v.commission_olivier : v.commission_rep), 0);
      const soldeAVerser = Math.max(0, totalComm - totalPaye);
      const soldeConfirmeAVerser = Math.max(0, totalCommConfirme - totalPaye);

      const salesTarget = getSalesTargetForRep(rep.nom, ym || currentMonthStr);
      const targetPct = salesTarget > 0 ? Math.round((totalVentes / salesTarget) * 100) : 0;

      const dossiers = sales.map(v => {
        const ent = state.entreprises.find(e => String(e.id) === String(v.entreprise_id))?.nom || '—';
        const cli = state.clients.find(c => String(c.id) === String(v.client_id))?.nom || '—';
        const comm = Number(isOlivier ? v.commission_olivier : v.commission_rep);
        const taux = Number(isOlivier ? v.taux_olivier_applique : v.taux_rep_applique);
        const rawNote = String(v.note || '');
        const typeKpi = rawNote.toUpperCase().includes('[SUIVI]') ? 'SUIVI' : 'OTS';
        const cleanNote = rawNote.replace(/^\[(OTS|SUIVI)\]\s*/i, '').replace(/\[(REP|ENT):[^\]]+\]\s*/ig, '').replace(/\[SANSDEPOT\]\s*/ig, '').trim();
        return {
          date: v.date_vente,
          entreprise: ent,
          client: cli,
          typeKpi,
          valeur: Number(v.valeur || 0),
          taux,
          commission: comm,
          depot: v.statut_depot === 'depot_recu' ? 'Confirmé' : 'À confirmer',
          paiement: v.statut_paiement === 'paye' ? 'Payé' : 'À payer',
          note: cleanNote
        };
      });

      const byEntMap = new Map();
      dossiers.forEach(d => {
        const cur = byEntMap.get(d.entreprise) || { entreprise: d.entreprise, count: 0, ventes: 0, comm: 0 };
        cur.count += 1;
        cur.ventes += d.valeur;
        cur.comm += d.commission;
        byEntMap.set(d.entreprise, cur);
      });
      const parEntreprise = Array.from(byEntMap.values()).sort((a, b) => b.ventes - a.ventes);

      const nbOts = dossiers.filter(d => d.typeKpi === 'OTS').length;
      const nbSuivi = dossiers.filter(d => d.typeKpi === 'SUIVI').length;

      // Génération du fichier CSV au format exact Wave Connect (1 facture par entreprise partenaire : ex. Maclim108, Monspray114, Toitex116)
      const invDate = localYmd();
      const workingCompanySeq = getWaveCompanySeqMap();
      const waveCsvHeaders = [
        'Customer Name',
        'Invoice Number',
        'Invoice Date',
        'Due Date',
        'Item Name',
        'Description',
        'Quantity',
        'Unit Price',
        'Memo'
      ];
      const sortedDossiersForWave = [...dossiers].sort((a, b) =>
        String(a.entreprise || '').localeCompare(String(b.entreprise || ''), 'fr') ||
        String(a.date || '').localeCompare(String(b.date || ''))
      );
      const assignedInvoiceCodeByCompany = new Map();
      const waveCsvRows = sortedDossiersForWave.map(d => {
        const customerCompany = d.entreprise || 'Korpo Solutions';
        if (!assignedInvoiceCodeByCompany.has(customerCompany)) {
          const prevNum = Number(workingCompanySeq[customerCompany] ?? 100);
          const nextNum = prevNum + 1;
          workingCompanySeq[customerCompany] = nextNum;
          assignedInvoiceCodeByCompany.set(customerCompany, `${getWaveCompanyPrefix(customerCompany)}${nextNum}`);
        }
        const invNumber = assignedInvoiceCodeByCompany.get(customerCompany);
        const clientDesc = `${d.client}${d.note ? ' (' + d.note + ')' : ''}`.replace(/[\t\r\n]+/g, ' ');
        const commAmt = Number(d.commission || 0).toFixed(2);
        return [
          csvCell(customerCompany),
          csvCell(invNumber),
          csvCell(invDate),
          csvCell(invDate),
          csvCell('Commission sur vente'),
          csvCell(clientDesc),
          '1',
          commAmt,
          csvCell(`Facture mois de ${ym || invDate.slice(0, 7)}`)
        ].join(',');
      });
      const waveCsvContent = [waveCsvHeaders.join(','), ...waveCsvRows].join('\n');
      const generatedInvoiceCodes = Array.from(assignedInvoiceCodeByCompany.values());

      const mileageInfo = getRepMonthlyMileage(rep, ym || currentMonthStr);
      const totalKmFmt = mileageInfo.totalKm.toLocaleString('fr-CA', { maximumFractionDigits: 1 });
      const mileageSectionLines = mileageInfo.entries.length > 0 ? [
        ``,
        `Registre kilométrage validé (${totalKmFmt} km au total sur ${mileageInfo.entries.length} trajet(s)) :`,
        ...mileageInfo.entries.map(tr => `- ${tr.date} (${Number(tr.totalKm || 0).toLocaleString('fr-CA', { maximumFractionDigits: 1 })} km) : Départ ${tr.depart} -> ${(tr.arrets || []).join(' -> ')}${tr.retour ? ' -> Retour départ' : ''}`)
      ] : [];

      const lines = [
        `Bonjour ${rep.nom},`,
        ``,
        `Voici votre relevé mensuel complet des ventes et commissions (${ym}) chez Korpo Solutions :`,
        ``,
        `• Dossiers signés : ${dossiers.length} (${nbOts} OTS / ${nbSuivi} Suivi) • Dépôts confirmés : ${confirmedSales.length}/${dossiers.length}`,
        `• Volume total vendu : ${fmtMoney(totalVentes)} (Confirmé : ${fmtMoney(totalVentesConfirme)})`,
        `• Objectif mensuel : ${fmtMoney0(salesTarget)} (${targetPct} % atteint)`,
        `• Total des commissions : ${fmtMoney(totalComm)} (Confirmées : ${fmtMoney(totalCommConfirme)})`,
        `• Déjà payé : ${fmtMoney(totalPaye)}`,
        `• Solde à verser : ${fmtMoney(soldeAVerser)} (Dont confirmé : ${fmtMoney(soldeConfirmeAVerser)})`,
        `• Kilométrage validé du mois : ${totalKmFmt} km (${mileageInfo.entries.length} trajet(s))`,
        ``,
        `💡 ASTUCE WAVE : Connectez-vous au portail Korpo > Mes ventes & commissions et cliquez sur « 📄 Facture Wave (CSV) » pour télécharger votre fichier prêt à importer dans Wave (Ventes > Factures > Importer) avec une ligne par vente.`,
        ``,
        `Répartition par entreprise :`,
        ...parEntreprise.map(e => `- ${e.entreprise} (${e.count} dossier(s)) : Ventes ${fmtMoney(e.ventes)} | Comm. ${fmtMoney(e.comm)}`),
        ``,
        `Détail de vos dossiers :`,
        ...dossiers.map(d => `- ${d.date} | ${d.entreprise} [${d.typeKpi}] | ${d.client} : Vente ${fmtMoney(d.valeur)} (${fmtPct(d.taux)}) -> Comm. ${fmtMoney(d.commission)} (${d.depot} / ${d.paiement})${d.note ? ' — ' + d.note : ''}`),
        ...mileageSectionLines,
        ``,
        `Cordialement,`,
        `L'équipe Korpo Solutions`
      ];

      return {
        repId: rep.id,
        nom: rep.nom,
        courriel: rep.courriel,
        mois: ym,
        confirmedOnly,
        nbDossiers: dossiers.length,
        nbConfirmes: confirmedSales.length,
        nbOts,
        nbSuivi,
        totalVentes,
        totalVentesConfirme,
        totalComm,
        totalCommConfirme,
        totalPaye,
        soldeAVerser,
        soldeConfirmeAVerser,
        totalKm: mileageInfo.totalKm,
        trajets: mileageInfo.entries,
        salesTarget,
        targetPct,
        parEntreprise,
        dossiers,
        updatedCompanySeqMap: workingCompanySeq,
        generatedInvoiceCodes,
        waveCsvContent,
        waveCsvFilename: `facture-wave-${String(rep.nom || 'rep').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-')}-${ym}.csv`,
        subject: `Relevé complet ventes & commissions — ${ym} | Korpo Solutions`,
        bodyText: lines.join('\n')
      };
    }

    async function sendStatementsForReps(repsList, ym, confirmedOnly = false) {
      if (!repsList || !repsList.length) return toast('Aucun représentant sélectionné.', 'error');
      const startingSeqMap = getWaveCompanySeqMap();
      const statements = [];

      for (const r of repsList) {
        const st = buildStatementForRep(r, ym, confirmedOnly);
        if (st.dossiers && st.dossiers.length > 0 && st.updatedCompanySeqMap) {
          lsSet('korpo_wave_company_seq_v1', JSON.stringify(st.updatedCompanySeqMap));
        }
        statements.push(st);
      }
      const finalSeqMap = getWaveCompanySeqMap();
      await saveWaveCompanySeqMap(finalSeqMap);
      renderAutoEmailCompanySeqInputs();

      const shouldAutoClose = Boolean(document.getElementById('auto-email-auto-close-month')?.checked);
      const sentRepIds = new Set(repsList.map(r => String(r.id)));
      const missingReps = (state.representants || []).filter(r => r.role !== 'admin' && !sentRepIds.has(String(r.id))
        && (state.ventes || []).some(v => String(v.representant_id) === String(r.id) && v.mois_commission === ym));
      // La clôture verrouille le mois de toute l'équipe : seulement si tous les relevés sont partis, et après confirmation
      const finalizeAutoCloseIfNeeded = async () => {
        if (!shouldAutoClose || !isValidYearMonth(ym) || missingReps.length) return false;
        if (typeof isMonthClosed === 'function' && isMonthClosed(ym)) return true;
        const okClose = await askConfirm(`Clôturer ${ym} pour toute l'équipe ?`, 'Tous les relevés ont été envoyés. Après la clôture, les ventes de ce mois ne pourront plus être modifiées sans rouvrir le mois.');
        if (!okClose) return false;
        try {
          const { error: clErr } = await sb.from('mois_clotures').insert({
            ym,
            closed_by_nom: currentProfile?.nom || 'Admin',
            note: 'Clôturé automatiquement après envoi des relevés par courriel'
          });
          if (!clErr && typeof closedMonths !== 'undefined') {
            closedMonths.add(ym);
            korpoSafe('renderMesVentes', () => renderMesVentes());
            korpoSafe('renderAdminVentes', () => renderAdminVentes());
            return true;
          }
        } catch (e) {}
        return false;
      };

      // 1. Tenter d'abord l'envoi automatique côté serveur via Supabase Edge Function (`send-monthly-statements`)
      try {
        const { data, error } = await sb.functions.invoke('send-monthly-statements', {
          body: { month: ym, confirmedOnly, companySeqMap: startingSeqMap, statements }
        });
        const sentCount = Number(data?.sentCount || 0);
        if (!error && data && data.ok && sentCount > 0) {
          if (sentCount < statements.length) {
            toast(`Seulement ${sentCount} relevé(s) sur ${statements.length} envoyé(s) : vérifiez les courriels de l'équipe. Le mois ${ym} reste ouvert.`, 'error');
            return true;
          }
          const lockedNow = await finalizeAutoCloseIfNeeded();
          toast(lockedNow
            ? `✉️ ${sentCount} relevé(s) envoyé(s) et mois ${ym} clôturé 🔒`
            : `✉️ ${sentCount} relevé(s) envoyé(s) par courriel ✓ Le mois ${ym} reste ouvert.`);
          return true;
        }
      } catch (e) {}

      // 2. Fallback immédiat : télécharger automatiquement le fichier CSV Wave + ouvrir le brouillon courriel
      statements.forEach((st, idx) => {
        setTimeout(() => {
          if (st.dossiers && st.dossiers.length > 0 && st.waveCsvContent) {
            triggerWaveCsvDownload(st.waveCsvContent, st.waveCsvFilename || `facture-wave-${ym}.csv`);
          }
          const mailtoUrl = `mailto:${encodeURIComponent(st.courriel)}?subject=${encodeURIComponent(st.subject)}&body=${encodeURIComponent(st.bodyText)}`;
          window.open(mailtoUrl, idx === 0 ? '_self' : '_blank');
        }, idx * 450);
      });
      toast(`L'envoi automatique n'a pas fonctionné : ${statements.length} brouillon(s) préparé(s), à envoyer vous-même. Le mois ${ym} reste ouvert.`, 'error');
      return false;
    }

    function renderAutoEmailPreviewList() {
      const ym = document.getElementById('auto-email-month')?.value || currentMonthStr;
      const confirmedOnly = Boolean(document.getElementById('auto-email-confirmed-only')?.checked);
      const listBox = document.getElementById('auto-email-reps-list');
      const sumEl = document.getElementById('auto-email-summary-label');
      if (!listBox) return;

      const statements = state.representants.map(r => buildStatementForRep(r, ym, confirmedOnly));
      const activeCount = statements.filter(s => s.dossiers.length > 0).length;
      if (sumEl) sumEl.textContent = `${activeCount} représentant(s) avec ventes sur ${ym}`;

      listBox.innerHTML = statements.map(st => {
        const hasSales = st.dossiers.length > 0 || (st.trajets && st.trajets.length > 0);
        return `
          <label class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-2xl border ${hasSales ? 'bg-white border-slate-200/90' : 'bg-slate-50/70 border-slate-200/60 opacity-65'} cursor-pointer hover:border-indigo-300 transition">
            <div class="flex items-center gap-3 min-w-0">
              <input type="checkbox" data-auto-email-rep-id="${esc(st.repId)}" ${hasSales ? 'checked' : ''} class="rounded border-slate-300 text-indigo-600 focus:ring-indigo-600" />
              <div class="min-w-0">
                <div class="text-xs font-extrabold text-slate-900 truncate">${esc(st.nom)} <span class="font-normal text-slate-500">(${esc(st.courriel)})</span></div>
                <div class="text-[11px] text-slate-500 tabular-nums mt-0.5">
                  ${st.dossiers.length} dossier(s) • Ventes : <strong class="text-slate-800">${fmtMoney(st.totalVentes)}</strong> • Comm. : <strong class="text-emerald-700">${fmtMoney(st.totalComm)}</strong> • Solde : <strong class="text-indigo-700">${fmtMoney(st.soldeAVerser)}</strong> • Route : <strong class="text-sky-700">${Number(st.totalKm || 0).toLocaleString('fr-CA', { maximumFractionDigits: 1 })} km</strong>
                </div>
              </div>
            </div>
            <div class="self-end sm:self-center flex items-center gap-1.5 shrink-0">
              <button type="button" onclick="event.preventDefault(); downloadWaveCsvForRep('${escJs(st.repId)}')" title="Télécharger le fichier CSV prêt à importer dans Wave Accounting (1 ligne par vente)" class="px-2.5 py-1.5 text-[11px] font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl transition">
                📄 CSV Wave
              </button>
              <button type="button" onclick="event.preventDefault(); sendSingleRepStatementById('${escJs(st.repId)}')" class="px-3 py-1.5 text-[11px] font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-xl transition">
                ✉️ Envoyer seul
              </button>
            </div>
          </label>
        `;
      }).join('');
    }

    function triggerWaveCsvDownload(csvContent, filename) {
      const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8;' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      a.click();
    }

    window.downloadWaveCsvForRep = (repId) => {
      const rep = state.representants.find(r => String(r.id) === String(repId));
      if (!rep) return;
      const ym = document.getElementById('auto-email-month')?.value || currentMonthStr;
      const confirmedOnly = Boolean(document.getElementById('auto-email-confirmed-only')?.checked);
      const st = buildStatementForRep(rep, ym, confirmedOnly);
      if (!st.dossiers.length) return toast('Aucune commission à exporter pour ce mois.', 'error');
      if (st.updatedCompanySeqMap) {
        saveWaveCompanySeqMap(st.updatedCompanySeqMap);
        renderAutoEmailCompanySeqInputs();
      }
      const codesSummary = (st.generatedInvoiceCodes || []).join(', ');
      const slug = rep.nom.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-');
      triggerWaveCsvDownload(st.waveCsvContent, `facture-wave-${slug}-${ym}.csv`);
      toast(`📄 Fichier Wave téléchargé (${codesSummary || st.dossiers.length + ' ligne(s)'}) pour ${rep.nom} ✓`);
    };

    window.sendSingleRepStatementById = async (repId) => {
      const rep = state.representants.find(r => String(r.id) === String(repId));
      if (!rep) return;
      const ym = document.getElementById('auto-email-month')?.value || currentMonthStr;
      const confirmedOnly = Boolean(document.getElementById('auto-email-confirmed-only')?.checked);
      await sendStatementsForReps([rep], ym, confirmedOnly);
    };

    document.getElementById('btn-open-auto-email-modal')?.addEventListener('click', () => {
      const dashPeriod = readPeriodFilterState('dash-filter');
      const mIn = document.getElementById('auto-email-month');
      if (mIn) mIn.value = dashPeriod.singleMonth || currentMonthStr;
      renderAutoEmailCompanySeqInputs();
      const confIn = document.getElementById('auto-email-confirmed-only');
      if (confIn) confIn.checked = commDisplayMode === 'confirme';
      renderAutoEmailPreviewList();
      document.getElementById('auto-email-modal').classList.remove('hidden');
    });

    document.getElementById('auto-email-month')?.addEventListener('change', renderAutoEmailPreviewList);
    document.getElementById('auto-email-confirmed-only')?.addEventListener('change', renderAutoEmailPreviewList);
    document.getElementById('btn-close-auto-email')?.addEventListener('click', () => document.getElementById('auto-email-modal').classList.add('hidden'));
    document.getElementById('btn-cancel-auto-email')?.addEventListener('click', () => document.getElementById('auto-email-modal').classList.add('hidden'));
    document.getElementById('auto-email-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'auto-email-modal') document.getElementById('auto-email-modal').classList.add('hidden');
    });
    document.getElementById('btn-toggle-edge-guide')?.addEventListener('click', () => {
      document.getElementById('auto-email-edge-guide')?.classList.toggle('hidden');
    });
    document.getElementById('btn-copy-edge-fn-code')?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(SUPABASE_EDGE_FUNCTION_CODE);
        toast('Code de la fonction Supabase copié dans le presse-papiers 📋');
      } catch (e) {
        toast('Impossible de copier automatiquement.', 'error');
      }
    });
    document.getElementById('btn-send-all-statements-now')?.addEventListener('click', async () => {
      const ym = document.getElementById('auto-email-month')?.value || currentMonthStr;
      const confirmedOnly = Boolean(document.getElementById('auto-email-confirmed-only')?.checked);
      const checkedIds = Array.from(document.querySelectorAll('#auto-email-reps-list input[data-auto-email-rep-id]:checked')).map(el => String(el.dataset.autoEmailRepId));
      const selectedReps = state.representants.filter(r => checkedIds.includes(String(r.id)));
      if (!selectedReps.length) return toast('Cochez au moins un représentant.', 'error');
      const btn = document.getElementById('btn-send-all-statements-now');
      btn.disabled = true;
      btn.textContent = 'Envoi en cours...';
      try {
        await sendStatementsForReps(selectedReps, ym, confirmedOnly);
        document.getElementById('auto-email-modal').classList.add('hidden');
      } finally {
        btn.disabled = false;
        btn.innerHTML = '<span>🚀</span> Envoyer à tous les représentants sélectionnés';
      }
    });

    function renderAdminTaux() {
      // Grille des taux désormais intégrée directement dans chaque fiche Entreprise partenaire
      if (document.getElementById('admin-entreprises-cards-grid')) {
        renderAdminEntreprises();
      }
    }

    function getPartnerProfilesStore() {
      return lsGetJson('korpo_partner_profiles_v1', '{}');
    }
    function savePartnerProfilesStore(store) {
      lsSet('korpo_partner_profiles_v1', JSON.stringify(store || {}));
    }
    function getRepProfilesStore() {
      return lsGetJson('korpo_rep_profiles_v1', '{}');
    }
    function saveRepProfilesStore(store) {
      lsSet('korpo_rep_profiles_v1', JSON.stringify(store || {}));
    }

    function getAdminSubTabMonths(periodMode, specificYm = '') {
      const allMonths = Array.from(new Set([
        currentMonthStr,
        ...Object.keys(kpiStore || {}).filter(isValidYearMonth),
        ...(state.ventes || []).map(v => getSaleStatsMonth(v)).filter(isValidYearMonth)
      ])).sort();
      if (periodMode === 'this_month') return [currentMonthStr];
      if (periodMode === 'last_month') return [getPreviousYearMonth(currentMonthStr)];
      if (periodMode === 'specific_month' && isValidYearMonth(specificYm)) return [specificYm];
      if (periodMode === 'this_quarter') {
        const q = getQuarterForMonth(currentMonthStr);
        return allMonths.filter(m => getQuarterForMonth(m) === q);
      }
      if (periodMode === 'this_year') {
        const y = currentMonthStr.slice(0, 4);
        return allMonths.filter(m => m.startsWith(y));
      }
      return allMonths;
    }

    function getAdminEntPeriodLabel(periodMode, months) {
      if (periodMode === 'this_month') return formatYearMonthLabelFr(currentMonthStr);
      if (periodMode === 'last_month') return formatYearMonthLabelFr(getPreviousYearMonth(currentMonthStr));
      if (periodMode === 'specific_month' && months.length === 1) return formatYearMonthLabelFr(months[0]);
      if (periodMode === 'this_quarter') return `Trimestre ${getQuarterForMonth(currentMonthStr).replace('-Q', ' T')}`;
      if (periodMode === 'this_year') return `Année ${currentMonthStr.slice(0, 4)}`;
      return 'Cumul complet';
    }

    window.addRateForEntrepriseCard = async (entId) => {
      if (currentProfile?.role !== 'admin') return;
      const card = document.getElementById(`partner-card-${entId}`);
      if (!card) return;
      const repId = card.querySelector('[data-rate-field="repId"]')?.value || '';
      const clientId = card.querySelector('[data-rate-field="clientId"]')?.value || null;
      const tauxRep = parseFloat(card.querySelector('[data-rate-field="tauxRep"]')?.value || '') / 100;
      const tauxOlivier = parseFloat(card.querySelector('[data-rate-field="tauxOli"]')?.value || '') / 100;

      if (!repId) return toast('Sélectionnez un représentant.', 'error');
      if (!isFinite(tauxRep) || !isFinite(tauxOlivier) || tauxRep < 0 || tauxOlivier < 0 || tauxRep > 1 || tauxOlivier > 1) {
        return toast('Entrez des pourcentages valides entre 0 et 100.', 'error');
      }

      let selQuery = sb.from('taux_commission').select('*').eq('representant_id', repId).eq('entreprise_id', entId);
      selQuery = clientId ? selQuery.eq('client_id', clientId) : selQuery.is('client_id', null);
      const { data: backupRows } = await selQuery;

      let delQuery = sb.from('taux_commission').delete().eq('representant_id', repId).eq('entreprise_id', entId);
      delQuery = clientId ? delQuery.eq('client_id', clientId) : delQuery.is('client_id', null);
      await delQuery;

      const { error } = await sb.from('taux_commission').insert({
        representant_id: repId,
        entreprise_id: entId,
        client_id: clientId,
        taux: tauxRep,
        taux_olivier: tauxOlivier
      });
      if (error) {
        if (backupRows && backupRows.length) await sb.from('taux_commission').insert(backupRows);
        return toast(`${error.message} (ancien taux conservé)`, 'error');
      }
      toast('Taux enregistré sur la fiche partenaire ✓');
      await loadAllData();
    };

    window.savePartnerProfileDetails = async (entId) => {
      if (currentProfile?.role !== 'admin') return;
      const ent = (state.entreprises || []).find(e => String(e.id) === String(entId));
      if (!ent) return;
      const card = document.getElementById(`partner-card-${entId}`);
      if (!card) return;

      const contactName = card.querySelector('[data-field="contactName"]')?.value.trim() || '';
      const billingEmail = card.querySelector('[data-field="billingEmail"]')?.value.trim() || '';
      const phone = card.querySelector('[data-field="phone"]')?.value.trim() || '';
      const notes = card.querySelector('[data-field="notes"]')?.value.trim() || '';
      const waveSeqVal = parseInt(card.querySelector('[data-field="waveSeq"]')?.value || '', 10);
      const monthlyObjVal = parseFloat(card.querySelector('[data-field="monthlyObj"]')?.value || '');

      const pStore = getPartnerProfilesStore();
      pStore[ent.nom] = {
        ...pStore[ent.nom], // garde la commission, les frais et le début venus de l'entente
        contactName,
        billingEmail,
        phone,
        notes,
        updatedAt: new Date().toISOString()
      };
      savePartnerProfilesStore(pStore);

      if (!isNaN(waveSeqVal) && waveSeqVal >= 0) {
        const seqMap = getWaveCompanySeqMap();
        seqMap[ent.nom] = waveSeqVal;
        await saveWaveCompanySeqMap(seqMap);
      }

      if (!isNaN(monthlyObjVal) && monthlyObjVal >= 0) {
        if (monthlyObjVal > 0) {
          await saveCompanyTargetMeta(ent.nom, 'ALL', {
            periodicity: 'monthly',
            monthlyAmount: monthlyObjVal,
            annualAmount: monthlyObjVal * 12
          }, 'ALL');
        } else {
          await removeCompanyTargetMeta(`${ent.nom}__ALL`);
        }
      }

      renderAdminEntreprises();
      korpoSafe('renderKpiDashboard', () => renderKpiDashboard());
      toast(`Fiche partenaire enregistrée pour ${ent.nom} ✓`);
    };

    window.openRatesForEntreprise = (entId) => {
      switchTab('tab-admin-entreprises');
      setTimeout(() => {
        const card = document.getElementById(`partner-card-${entId}`);
        if (card) {
          card.scrollIntoView({ behavior: 'smooth', block: 'center' });
          card.classList.add('ring-2', 'ring-indigo-500');
          setTimeout(() => card.classList.remove('ring-2', 'ring-indigo-500'), 2000);
          card.querySelector('[data-rate-field="tauxRep"]')?.focus();
        }
      }, 60);
    };

    window.openPartnerStatementModal = (entId) => {
      if (currentProfile?.role !== 'admin') return;
      const ent = (state.entreprises || []).find(e => String(e.id) === String(entId));
      if (!ent) return;

      const periodMode = document.getElementById('admin-ent-period-filter')?.value || 'this_month';
      const specificYm = document.getElementById('admin-ent-specific-month')?.value || currentMonthStr;
      const months = getAdminSubTabMonths(periodMode, specificYm);
      const periodLabel = getAdminEntPeriodLabel(periodMode, months);

      const pProfiles = getPartnerProfilesStore();
      const prof = pProfiles[ent.nom] || {};
      const seqMap = getWaveCompanySeqMap();
      const wavePrefix = getWaveCompanyPrefix(ent.nom);
      const waveSeq = seqMap[ent.nom] ?? 100;
      const nextInvNum = `${wavePrefix}${waveSeq + 1}`;
      const isToitexSpecial = normalizeMentionStr(ent.nom).includes('toitex');

      // Dossiers confirmés facturables à ce partenaire sur la période choisie
      const allEntSalesPeriod = (state.ventes || [])
        .filter(v => String(v.entreprise_id) === String(ent.id) && (!months.length || months.includes(getSaleStatsMonth(v))))
        .sort((a, b) => String(a.date_vente || '').localeCompare(String(b.date_vente || '')));

      const billableSales = allEntSalesPeriod.filter(v =>
        v.statut_depot === 'depot_recu' && isSaleBillableByKorpoToPartner(v, ent.nom)
      );
      const unconfirmedSales = allEntSalesPeriod.filter(v =>
        v.statut_depot !== 'depot_recu' && isSaleBillableByKorpoToPartner(v, ent.nom)
      );

      const totalSalesVolume = billableSales.reduce((s, v) => s + Number(v.valeur || 0), 0);
      const subtotalHt = Math.round(billableSales.reduce((s, v) => s + computeKorpoGrossRevenueForSale(v), 0) * 100) / 100;
      const tpsAmt = Math.round(subtotalHt * 0.05 * 100) / 100;
      const tvqAmt = Math.round(subtotalHt * 0.09975 * 100) / 100;
      const totalTtc = Math.round((subtotalHt + tpsAmt + tvqAmt) * 100) / 100;

      const rowsHtml = billableSales.length
        ? billableSales.map((v, idx) => {
            const cliNom = state.clients.find(c => String(c.id) === String(v.client_id))?.nom || v.client_nom || 'Client';
            const repNom = state.representants.find(r => String(r.id) === String(v.representant_id))?.nom || resolveSaleArchivedRepName(v) || '—';
            const noteClean = cleanDisplaySaleNote(v.note || '');
            const lineHt = computeKorpoGrossRevenueForSale(v);
            const effPct = Number(v.valeur || 0) > 0 ? ((lineHt / Number(v.valeur || 0)) * 100).toFixed(2) : '0.00';
            return `
              <tr class="border-b border-slate-100">
                <td class="py-2.5 px-2 text-xs text-slate-500 tabular-nums">${idx + 1}</td>
                <td class="py-2.5 px-2 text-xs text-slate-700 tabular-nums whitespace-nowrap">${esc(v.date_vente || '—')}</td>
                <td class="py-2.5 px-2 text-xs font-extrabold text-slate-900">${esc(cliNom)}${noteClean ? ` <span class="font-normal text-slate-500">(${esc(noteClean)})</span>` : ''}</td>
                <td class="py-2.5 px-2 text-xs text-slate-600">${esc(repNom)}</td>
                <td class="py-2.5 px-2 text-xs text-right tabular-nums text-slate-700">${fmtMoney(v.valeur)}</td>
                <td class="py-2.5 px-2 text-xs text-right tabular-nums text-slate-500">${effPct} %</td>
                <td class="py-2.5 px-2 text-xs text-right tabular-nums font-extrabold text-slate-900">${fmtMoney(lineHt)}</td>
              </tr>
            `;
          }).join('')
        : `<tr><td colspan="7" class="py-6 text-center text-xs text-slate-400">Aucun dossier confirmé facturable sur cette période.</td></tr>`;

      document.getElementById('payslip-print-area').innerHTML = `
        <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b-2 border-slate-900 pb-5">
          <div>
            <div class="text-xl font-extrabold text-slate-900 tracking-tight">Korpo Solutions</div>
            <div class="text-xs font-bold text-indigo-700 mt-0.5">Annexe détaillée de facturation — ${esc(ent.nom)}</div>
            <div class="text-[11px] text-slate-500 mt-1">Référence facture Wave : <strong>${esc(nextInvNum)}</strong> • Période : <strong>${esc(periodLabel)}</strong></div>
            ${isToitexSpecial ? '<div class="text-[11px] font-bold text-amber-800 mt-1">★ Modalité Toitex : ventes directes Olivier uniquement (10 %)</div>' : ''}
          </div>
          <div class="sm:text-right text-xs space-y-0.5">
            <div class="text-sm font-extrabold text-slate-900">${esc(ent.nom)}</div>
            ${prof.contactName ? `<div class="text-slate-700 font-semibold">Attn : ${esc(prof.contactName)}</div>` : ''}
            ${prof.billingEmail ? `<div class="text-slate-500">${esc(prof.billingEmail)}</div>` : ''}
            ${prof.phone ? `<div class="text-slate-500">${esc(prof.phone)}</div>` : ''}
            <div class="text-[11px] text-slate-400 pt-1">Émis le ${localYmd()}</div>
          </div>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div class="bg-slate-50 p-3.5 rounded-xl border border-slate-200">
            <div class="text-[11px] text-slate-500 font-semibold">Dossiers facturés</div>
            <div class="text-lg font-extrabold text-slate-900 mt-0.5 tabular-nums">${billableSales.length}</div>
          </div>
          <div class="bg-slate-50 p-3.5 rounded-xl border border-slate-200">
            <div class="text-[11px] text-slate-500 font-semibold">Volume des ventes</div>
            <div class="text-lg font-extrabold text-slate-900 mt-0.5 tabular-nums">${fmtMoney(totalSalesVolume)}</div>
          </div>
          <div class="bg-indigo-50 p-3.5 rounded-xl border border-indigo-200">
            <div class="text-[11px] text-indigo-800 font-semibold">Sous-total HT</div>
            <div class="text-lg font-extrabold text-indigo-950 mt-0.5 tabular-nums">${fmtMoney(subtotalHt)}</div>
          </div>
          <div class="bg-emerald-50 p-3.5 rounded-xl border border-emerald-200">
            <div class="text-[11px] text-emerald-800 font-semibold">Total avec taxes (TTC)</div>
            <div class="text-lg font-extrabold text-emerald-700 mt-0.5 tabular-nums">${fmtMoney(totalTtc)}</div>
          </div>
        </div>

        <div class="border border-slate-200 rounded-xl overflow-hidden">
          <table class="w-full text-left border-collapse">
            <thead>
              <tr class="bg-slate-900 text-white text-[10.5px] font-bold uppercase tracking-wider">
                <th class="py-2.5 px-2">#</th>
                <th class="py-2.5 px-2">Date</th>
                <th class="py-2.5 px-2">Client / Contrat</th>
                <th class="py-2.5 px-2">Rep</th>
                <th class="py-2.5 px-2 text-right">Vente</th>
                <th class="py-2.5 px-2 text-right">Taux</th>
                <th class="py-2.5 px-2 text-right">Commission HT</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>

        <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pt-1">
          <div class="text-xs text-slate-500 space-y-1 max-w-md">
            ${prof.notes ? `<div><strong>Modalités :</strong> ${esc(prof.notes)}</div>` : ''}
            ${unconfirmedSales.length > 0 ? `<div class="text-amber-700 font-semibold">Note : ${unconfirmedSales.length} dossier(s) supplémentaire(s) sont encore en attente de dépôt et seront facturés dès confirmation.</div>` : ''}
          </div>
          <div class="w-full sm:w-72 bg-slate-50 rounded-xl border border-slate-200 p-3.5 space-y-1.5 text-xs tabular-nums">
            <div class="flex justify-between text-slate-600">
              <span>Sous-total commissions (HT) :</span>
              <strong class="text-slate-900">${fmtMoney(subtotalHt)}</strong>
            </div>
            <div class="flex justify-between text-slate-500">
              <span>TPS (5 %) :</span>
              <span>${fmtMoney(tpsAmt)}</span>
            </div>
            <div class="flex justify-between text-slate-500">
              <span>TVQ (9,975 %) :</span>
              <span>${fmtMoney(tvqAmt)}</span>
            </div>
            <div class="pt-1.5 border-t border-slate-300 flex justify-between text-sm font-extrabold text-emerald-700">
              <span>Total à payer (TTC) :</span>
              <span>${fmtMoney(totalTtc)}</span>
            </div>
          </div>
        </div>
      `;

      const btnSendSingleEmail = document.getElementById('btn-send-payslip-email');
      if (btnSendSingleEmail) {
        btnSendSingleEmail.onclick = () => {
          const toEmail = prof.billingEmail || '';
          const subject = `Relevé détaillé commissions Korpo Solutions — ${ent.nom} (${periodLabel}) — Facture ${nextInvNum}`;
          const linesText = billableSales.map((v, i) => {
            const cliNom = state.clients.find(c => String(c.id) === String(v.client_id))?.nom || v.client_nom || 'Client';
            const noteClean = cleanDisplaySaleNote(v.note || '');
            const lineHt = computeKorpoGrossRevenueForSale(v);
            return `${i + 1}. ${v.date_vente || ''} | ${cliNom}${noteClean ? ` (${noteClean})` : ''} | Vente: ${fmtMoney(v.valeur)} | Commission HT: ${fmtMoney(lineHt)}`;
          }).join('\n');

          const bodyText =
`Bonjour${prof.contactName ? ` ${prof.contactName}` : ''},

Veuillez trouver ci-dessous le détail complet des commissions Korpo Solutions pour ${ent.nom} (${periodLabel}) accompagnant la facture ${nextInvNum} :

${linesText || 'Aucun dossier sur cette période.'}

----------------------------------------
Sous-total commissions (HT) : ${fmtMoney(subtotalHt)}
TPS (5 %) : ${fmtMoney(tpsAmt)}
TVQ (9,975 %) : ${fmtMoney(tvqAmt)}
TOTAL À PAYER (TTC) : ${fmtMoney(totalTtc)}
----------------------------------------

Merci et bonne journée,
Olivier — Korpo Solutions`;

          window.location.href = `mailto:${encodeURIComponent(toEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(bodyText)}`;
        };
      }

      document.getElementById('btn-export-payslip-csv').onclick = () => {
        const headers = ['No', 'Date', 'Partenaire', 'Periode', 'Client', 'Note_Contrat', 'Representant', 'Valeur_Vente', 'Taux_Pct', 'Commission_HT', 'TPS_5pct', 'TVQ_9_975pct', 'Total_TTC'];
        const rows = billableSales.map((v, idx) => {
          const cliNom = state.clients.find(c => String(c.id) === String(v.client_id))?.nom || v.client_nom || 'Client';
          const repNom = state.representants.find(r => String(r.id) === String(v.representant_id))?.nom || resolveSaleArchivedRepName(v) || '';
          const noteClean = cleanDisplaySaleNote(v.note || '');
          const lineHt = computeKorpoGrossRevenueForSale(v);
          const effPct = Number(v.valeur || 0) > 0 ? ((lineHt / Number(v.valeur || 0)) * 100).toFixed(2) : '0.00';
          const lTps = Math.round(lineHt * 0.05 * 100) / 100;
          const lTvq = Math.round(lineHt * 0.09975 * 100) / 100;
          const lTtc = Math.round((lineHt + lTps + lTvq) * 100) / 100;
          return [
            idx + 1,
            v.date_vente || '',
            csvCell(ent.nom),
            csvCell(periodLabel),
            csvCell(cliNom),
            csvCell(noteClean),
            csvCell(repNom),
            Number(v.valeur || 0).toFixed(2),
            effPct,
            lineHt.toFixed(2),
            lTps.toFixed(2),
            lTvq.toFixed(2),
            lTtc.toFixed(2)
          ].join(',');
        });
        rows.push(['', '', csvCell(`TOTAL ${ent.nom}`), csvCell(periodLabel), '', '', '', totalSalesVolume.toFixed(2), '', subtotalHt.toFixed(2), tpsAmt.toFixed(2), tvqAmt.toFixed(2), totalTtc.toFixed(2)].join(','));
        const blob = new Blob(['﻿' + [headers.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `fiche-facturation-${ent.nom.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${periodLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`;
        a.click();
      };

      document.getElementById('payslip-modal').classList.remove('hidden');
    };

    window.createWaveInvoiceFromPartnerCard = async (entId) => {
      if (currentProfile?.role !== 'admin') return;
      const ent = (state.entreprises || []).find(e => String(e.id) === String(entId));
      if (!ent) return;
      const card = document.getElementById(`partner-card-${entId}`);
      if (!card) return;

      const targetYm = card.querySelector('[data-wave-field="targetYm"]')?.value || currentMonthStr;
      const customSeqRaw = parseInt(card.querySelector('[data-field="waveSeq"]')?.value || '', 10);
      const seqMap = getWaveCompanySeqMap();
      if (!isNaN(customSeqRaw) && customSeqRaw >= 0) {
        seqMap[ent.nom] = customSeqRaw;
        await saveWaveCompanySeqMap(seqMap);
      }

      const billableSales = (state.ventes || []).filter(v => {
        if (v.statut_depot !== 'depot_recu') return false;
        if (getSaleStatsMonth(v) !== targetYm) return false;
        if (String(v.entreprise_id) !== String(ent.id)) return false;
        return isSaleBillableByKorpoToPartner(v, ent.nom);
      });

      const amountHt = Math.round(billableSales.reduce((s, v) => s + computeKorpoGrossRevenueForSale(v), 0) * 100) / 100;
      if (!billableSales.length || amountHt <= 0) {
        return toast(`Aucun dossier confirmé facturable pour ${ent.nom} en ${formatYearMonthLabelFr(targetYm)}.`, 'error');
      }

      await createDraftInvoiceInWaveForBatch(ent.nom, targetYm, amountHt, billableSales.length);
      renderAdminEntreprises();
    };

    window.applyWaveInvoiceChoiceOnPartnerCard = async (entId) => {
      if (currentProfile?.role !== 'admin') return;
      const ent = (state.entreprises || []).find(e => String(e.id) === String(entId));
      if (!ent) return;
      const card = document.getElementById(`partner-card-${entId}`);
      if (!card) return;

      const targetYm = card.querySelector('[data-wave-field="targetYm"]')?.value || currentMonthStr;
      const chosenInvRef = card.querySelector('[data-wave-field="chosenInvoiceRef"]')?.value.trim() || '';
      const chosenStatus = card.querySelector('[data-wave-field="chosenInvoiceStatus"]')?.value || 'sent';

      if (!chosenInvRef) {
        return toast('Saisissez ou sélectionnez un numéro de facture Wave.', 'error');
      }

      const partnerPaidStore = getFinPartnerPaidStore();
      const batchKey = getPartnerBatchKey(ent.nom, targetYm);
      if (chosenStatus === 'paid') {
        partnerPaidStore[batchKey] = {
          paid: true,
          paidAt: localYmd(),
          waveRef: chosenInvRef,
          by: currentProfile.nom || 'Admin'
        };
      } else {
        partnerPaidStore[batchKey] = {
          paid: false,
          paidAt: '',
          waveRef: chosenInvRef,
          by: currentProfile.nom || 'Admin'
        };
      }
      saveFinPartnerPaidStore(partnerPaidStore);
      renderAdminEntreprises();
      renderAdminFinances();
      toast(`Facture Wave ${chosenInvRef} associée à ${ent.nom} (${formatYearMonthLabelFr(targetYm)}) ✓`);
    };

    window.updatePartnerCardWavePreview = (entId) => {
      const ent = (state.entreprises || []).find(e => String(e.id) === String(entId));
      const card = document.getElementById(`partner-card-${entId}`);
      if (!ent || !card) return;
      const targetYm = card.querySelector('[data-wave-field="targetYm"]')?.value || currentMonthStr;
      const partnerPaidStore = getFinPartnerPaidStore();
      const batchInfo = partnerPaidStore[getPartnerBatchKey(ent.nom, targetYm)] || {};
      const waveMonthSales = (state.ventes || []).filter(v =>
        String(v.entreprise_id) === String(ent.id) &&
        v.statut_depot === 'depot_recu' &&
        getSaleStatsMonth(v) === targetYm &&
        isSaleBillableByKorpoToPartner(v, ent.nom)
      );
      const waveMonthHt = Math.round(waveMonthSales.reduce((s, v) => s + computeKorpoGrossRevenueForSale(v), 0) * 100) / 100;

      const badgeEl = card.querySelector('[data-wave-role="statusBadge"]');
      if (badgeEl) {
        badgeEl.className = `px-2.5 py-0.5 text-[11px] font-extrabold rounded-full tabular-nums ${
          batchInfo.paid
            ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
            : 'bg-white text-slate-700 border border-slate-200'
        }`;
        badgeEl.textContent = batchInfo.paid
          ? `✓ Encaissée (${batchInfo.waveRef || 'Wave'})`
          : `${waveMonthSales.length} dossier(s) • ${fmtMoney(waveMonthHt)} HT`;
      }
      const refIn = card.querySelector('[data-wave-field="chosenInvoiceRef"]');
      if (refIn) refIn.value = batchInfo.waveRef || '';
      const stSel = card.querySelector('[data-wave-field="chosenInvoiceStatus"]');
      if (stSel) stSel.value = batchInfo.paid ? 'paid' : 'sent';
    };

    window.updatePartnerCardNextBtnLabel = (entId, prefix) => {
      const card = document.getElementById(`partner-card-${entId}`);
      if (!card) return;
      const seqVal = parseInt(card.querySelector('[data-field="waveSeq"]')?.value || '100', 10);
      const btn = card.querySelector('[data-wave-role="createBtn"]');
      if (btn && !isNaN(seqVal) && seqVal >= 0) {
        btn.textContent = `📤 Créer ${prefix}${seqVal + 1}`;
      }
    };

    function renderAdminEntreprises() {
      const summaryEl = document.getElementById('admin-ent-summary-cards');
      const gridEl = document.getElementById('admin-entreprises-cards-grid');
      if (!summaryEl || !gridEl) return;
      if (currentProfile?.role !== 'admin') return;

      const periodMode = document.getElementById('admin-ent-period-filter')?.value || 'this_month';
      const specificYm = document.getElementById('admin-ent-specific-month')?.value || currentMonthStr;
      const months = getAdminSubTabMonths(periodMode, specificYm);
      const periodLabel = getAdminEntPeriodLabel(periodMode, months);
      const partnerPaidStore = getFinPartnerPaidStore();
      const pProfiles = getPartnerProfilesStore();
      const seqMap = getWaveCompanySeqMap();

      const periodSales = (state.ventes || []).filter(v => !months.length || months.includes(getSaleStatsMonth(v)));
      const activeEnts = (state.entreprises || []).filter(e => !isEntrepriseArchived(e.nom));
      const activeRepsList = (state.representants || []).filter(r => !isRepArchived(r.nom));

      let totVolumeAll = 0;
      let totKorpoGrossAll = 0;
      let totKorpoNetAll = 0;
      let totUnbilledOrPendingPartnerAll = 0;

      const entCardsData = activeEnts.map(e => {
        const entSales = periodSales.filter(v => String(v.entreprise_id) === String(e.id));
        const confirmedSales = entSales.filter(v => v.statut_depot === 'depot_recu');
        const pendingSales = entSales.filter(v => v.statut_depot !== 'depot_recu');

        const volumeSigned = entSales.reduce((s, v) => s + Number(v.valeur || 0), 0);
        const volumeConfirmed = confirmedSales.reduce((s, v) => s + Number(v.valeur || 0), 0);
        const avgTicket = entSales.length > 0 ? Math.round(volumeSigned / entSales.length) : 0;

        const korpoGross = confirmedSales.reduce((s, v) => s + computeKorpoGrossRevenueForSale(v), 0);
        const repCommBillable = confirmedSales.reduce((s, v) => s + (isSaleBillableByKorpoToPartner(v, e.nom) ? Number(v.commission_rep || 0) : 0), 0);
        const korpoNetMargin = Math.round((korpoGross - repCommBillable) * 100) / 100;

        let partnerPendingToCollect = 0;
        confirmedSales.forEach(v => {
          if (!isSaleBillableByKorpoToPartner(v, e.nom)) return;
          const ym = getSaleStatsMonth(v);
          const isPaid = Boolean(partnerPaidStore[getPartnerBatchKey(e.nom, ym)]?.paid);
          if (!isPaid) partnerPendingToCollect += computeKorpoGrossRevenueForSale(v);
        });

        totVolumeAll += volumeSigned;
        totKorpoGrossAll += korpoGross;
        totKorpoNetAll += korpoNetMargin;
        totUnbilledOrPendingPartnerAll += partnerPendingToCollect;

        const baseMonthlyObj = Number(
          companyTargetsMetaStore[`${e.nom}__ALL`]?.monthlyAmount ||
          kpiStore[currentMonthStr]?.entreprises?.[e.nom]?.total?.objectif ||
          0
        );
        const periodObj = periodMode === 'all' ? 0 : (baseMonthlyObj * Math.max(1, months.length));
        const objPct = periodObj > 0 ? Math.round((volumeSigned / periodObj) * 100) : 0;

        const repBreakdown = {};
        entSales.forEach(v => {
          const rNom = state.representants.find(r => String(r.id) === String(v.representant_id))?.nom || resolveSaleArchivedRepName(v) || 'Autre';
          repBreakdown[rNom] = (repBreakdown[rNom] || 0) + Number(v.valeur || 0);
        });
        const topReps = Object.entries(repBreakdown).sort((a, b) => b[1] - a[1]);

        const entRates = (state.taux || []).filter(t => String(t.entreprise_id) === String(e.id));
        const entClients = uniqueClientsByName((state.clients || []).filter(c => String(c.entreprise_id) === String(e.id)));
        const prof = pProfiles[e.nom] || {};
        const wavePrefix = getWaveCompanyPrefix(e.nom);
        const waveSeq = seqMap[e.nom] ?? 100;

        return {
          e, entSales, confirmedSales, pendingSales, volumeSigned, volumeConfirmed, avgTicket,
          korpoGross, korpoNetMargin, partnerPendingToCollect, baseMonthlyObj, periodObj, objPct,
          topReps, entRates, entClients, prof, wavePrefix, waveSeq
        };
      }).sort((a, b) => b.volumeSigned - a.volumeSigned);

      summaryEl.innerHTML = `
        <div class="korpo-subpanel bg-slate-50 p-4 rounded-2xl border border-slate-200/80 text-left flex flex-col justify-between min-h-[104px]">
          <div class="text-[11px] font-bold text-slate-500 truncate">Partenaires actifs</div>
          <div class="text-2xl font-extrabold text-slate-900 tabular-nums leading-tight my-1">${activeEnts.length}</div>
          <div class="text-[11px] text-slate-400 truncate">Compagnies représentées</div>
        </div>
        <div class="korpo-subpanel bg-slate-50 p-4 rounded-2xl border border-slate-200/80 text-left flex flex-col justify-between min-h-[104px]">
          <div class="text-[11px] font-bold text-slate-500 truncate">Volume (${esc(periodLabel)})</div>
          <div class="text-2xl font-extrabold text-indigo-700 tabular-nums leading-tight my-1">${fmtMoney0(totVolumeAll)}</div>
          <div class="text-[11px] text-slate-400 truncate">Total contrats signés</div>
        </div>
        <div class="korpo-subpanel bg-slate-50 p-4 rounded-2xl border border-slate-200/80 text-left flex flex-col justify-between min-h-[104px]">
          <div class="text-[11px] font-bold text-slate-500 truncate">Marge nette Korpo</div>
          <div class="text-2xl font-extrabold text-emerald-700 tabular-nums leading-tight my-1">${fmtMoney(totKorpoNetAll)}</div>
          <div class="text-[11px] text-slate-400 tabular-nums truncate">Facturable : ${fmtMoney(totKorpoGrossAll)} HT</div>
        </div>
        <div class="korpo-subpanel bg-slate-50 p-4 rounded-2xl border border-slate-200/80 text-left flex flex-col justify-between min-h-[104px]">
          <div class="text-[11px] font-bold text-slate-500 truncate">À encaisser (Wave HT)</div>
          <div class="text-2xl font-extrabold ${totUnbilledOrPendingPartnerAll > 0 ? 'text-amber-700' : 'text-slate-900'} tabular-nums leading-tight my-1">${fmtMoney(totUnbilledOrPendingPartnerAll)}</div>
          <div class="text-[11px] text-slate-400 truncate">Dossiers confirmés non réglés</div>
        </div>
      `;

      const waveBox = document.getElementById('fin-wave-reconcile-box');
      if (waveBox) {
        if (!waveReconcileResults) {
          waveBox.classList.add('hidden');
        } else {
          waveBox.classList.remove('hidden');
          waveBox.innerHTML = `
            <div class="flex items-center justify-between gap-2">
              <div class="text-xs font-extrabold text-emerald-950">✓ Wave synchronisé : ${esc(waveReconcileResults.filename)}</div>
              <button type="button" onclick="waveReconcileResults=null; renderAdminEntreprises();" class="text-xs font-bold text-slate-500 hover:text-slate-800 cursor-pointer">✕</button>
            </div>
            <div class="text-[11px] text-emerald-900 tabular-nums">
              ${waveReconcileResults.totalRows} facture(s) lue(s) (${fmtMoney(waveReconcileResults.totalWaveAmt)}) • <strong>${waveReconcileResults.autoMatched} lot(s) rapproché(s) automatiquement</strong>.
            </div>
          `;
        }
      }

      if (!entCardsData.length) {
        gridEl.innerHTML = `<div class="col-span-full bg-white rounded-3xl border border-slate-200 p-10 text-center text-xs text-slate-400">Aucune entreprise partenaire active. Ouvrez le panneau ci-dessus pour en ajouter une.</div>`;
        return;
      }

      const repSelectOpts = activeRepsList.map(r => `<option value="${esc(r.id)}">${esc(r.nom)}</option>`).join('');

      gridEl.innerHTML = entCardsData.map(item => {
        const { e, entSales, confirmedSales, pendingSales, volumeSigned, avgTicket, korpoGross, korpoNetMargin, partnerPendingToCollect, baseMonthlyObj, periodObj, objPct, topReps, entRates, entClients, prof, wavePrefix, waveSeq } = item;
        const isToitexSpecial = normalizeMentionStr(e.nom).includes('toitex');

        const repPillsHtml = topReps.length
          ? topReps.map(([rn, val]) => `<span class="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-slate-100 text-slate-700 tabular-nums">${esc(rn)} · ${fmtMoney0(val)}</span>`).join('')
          : '<span class="text-[11px] text-slate-400 italic">Aucune vente sur cette période</span>';

        const clientSelectOpts = `<option value="">Toute l'entreprise</option>` +
          entClients.map(c => `<option value="${esc(c.id)}">${esc(c.nom)}</option>`).join('');

        const ratesRowsHtml = entRates.length
          ? entRates.map(tr => {
              const rNom = state.representants.find(r => String(r.id) === String(tr.representant_id))?.nom || '—';
              const cNom = tr.client_id ? (state.clients.find(c => String(c.id) === String(tr.client_id))?.nom || 'Client') : 'Général';
              const totPct = Math.round((Number(tr.taux || 0) + Number(tr.taux_olivier || 0)) * 10000) / 100;
              return `
                <tr class="hover:bg-slate-50/80 transition">
                  <td class="py-2 px-3 font-bold text-slate-800">${esc(rNom)}</td>
                  <td class="py-2 px-2.5"><span class="px-2 py-0.5 text-[10px] font-semibold rounded-md ${tr.client_id ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-100 text-slate-600'}">${esc(cNom)}</span></td>
                  <td class="py-2 px-2.5 text-right font-bold text-slate-800 tabular-nums">${fmtPct(tr.taux)}</td>
                  <td class="py-2 px-2.5 text-right font-bold text-emerald-700 tabular-nums">${fmtPct(tr.taux_olivier)}</td>
                  <td class="py-2 px-2.5 text-right font-extrabold text-indigo-700 tabular-nums">${totPct.toFixed(2)} %</td>
                  <td class="py-2 px-2.5 text-right"><button type="button" onclick="deleteTaux('${escJs(tr.id)}')" title="Supprimer ce taux" class="text-xs font-bold text-slate-400 hover:text-rose-600 cursor-pointer">✕</button></td>
                </tr>
              `;
            }).join('')
          : `<tr><td colspan="6" class="py-3.5 px-3 text-center text-[11px] text-slate-400 italic">Aucun taux configuré. Ajoutez une règle ci-dessous.</td></tr>`;

        const defaultWaveYm = (periodMode === 'specific_month' && isValidYearMonth(specificYm))
          ? specificYm
          : (periodMode === 'last_month' ? getPreviousYearMonth(currentMonthStr) : currentMonthStr);
        const availWaveMonths = Array.from(new Set([
          currentMonthStr,
          getPreviousYearMonth(currentMonthStr),
          defaultWaveYm,
          ...(state.ventes || []).filter(v => String(v.entreprise_id) === String(e.id)).map(v => getSaleStatsMonth(v)).filter(isValidYearMonth)
        ])).sort().reverse();

        const waveMonthSales = (state.ventes || []).filter(v =>
          String(v.entreprise_id) === String(e.id) &&
          v.statut_depot === 'depot_recu' &&
          getSaleStatsMonth(v) === defaultWaveYm &&
          isSaleBillableByKorpoToPartner(v, e.nom)
        );
        const waveMonthHt = Math.round(waveMonthSales.reduce((s, v) => s + computeKorpoGrossRevenueForSale(v), 0) * 100) / 100;
        const batchInfo = partnerPaidStore[getPartnerBatchKey(e.nom, defaultWaveYm)] || {};
        const syncedList = Array.isArray(window._lastSyncedWaveInvoices)
          ? window._lastSyncedWaveInvoices.filter(w =>
              String(w.customerName || '').toLowerCase().includes(e.nom.toLowerCase()) ||
              String(w.invoiceNumber || '').toLowerCase().startsWith(wavePrefix.toLowerCase())
            )
          : [];
        const datalistId = `wave-inv-list-${e.id}`;
        const syncedOpts = syncedList.map(w =>
          `<option value="${esc(w.invoiceNumber || '')}">${esc(w.invoiceNumber || '')} — ${fmtMoney(w.total || 0)} (${esc(w.status || '')})</option>`
        ).join('');

        return `
          <div id="partner-card-${esc(e.id)}" class="korpo-entity-card h-full bg-white rounded-3xl border border-slate-200/90 p-5 sm:p-6 shadow-xs flex flex-col justify-between space-y-4 text-left">
            <div class="space-y-4">
              <!-- 1. EN-TÊTE ÉPURÉ & UNIFORME -->
              <div class="flex items-center justify-between gap-2 pb-3.5 border-b border-slate-100 min-h-[3.25rem]">
                <div class="flex flex-wrap items-center gap-1.5 min-w-0">
                  ${entityPhotoHtml('ent', e.id, e.nom)}
                  ${entBadge(e.nom)}
                  <button type="button" onclick="toggleEntrepriseDepot('${escJs(e.id)}')" title="Basculer l'exigence de dépôt" class="text-[11px] font-bold px-2.5 py-1 rounded-xl border transition cursor-pointer whitespace-nowrap ${e.depot_requis === false ? 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'}">${e.depot_requis === false ? '🚫 Sans dépôt' : '💵 Dépôt exigé'}</button>
                  ${isToitexSpecial ? '<span class="px-2 py-1 text-[10px] font-bold rounded-xl bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap" title="Seules les ventes d’Olivier (10 %) sont facturées à Toitex">★ 10 % Oli</span>' : ''}
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                  <button type="button" onclick="openEntentes('${escJs(e.id)}')" title="Envoyer les documents à signer" class="h-8 px-3 text-xs font-extrabold bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl transition cursor-pointer whitespace-nowrap">Ententes</button>
                  <button type="button" onclick="openPartnerStatementModal('${escJs(e.id)}')" title="Générer le relevé détaillé PDF / CSV / Courriel" class="h-8 px-3 text-xs font-extrabold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl shadow-2xs transition cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap">
                    <span>🧾</span><span>Relevé</span>
                  </button>
                  <button type="button" onclick="deleteEntreprise('${escJs(e.id)}')" title="Supprimer cette entreprise" class="h-8 w-8 text-xs font-bold text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition cursor-pointer flex items-center justify-center">✕</button>
                </div>
              </div>

              <!-- 2. 4 INDICATEURS CHIFFRÉS DE TAILLE STRICTEMENT IDENTIQUE -->
              <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div class="korpo-subpanel h-[74px] bg-slate-50/90 rounded-2xl border border-slate-200/70 p-3 flex flex-col justify-between">
                  <span class="text-[10.5px] font-bold text-slate-400 truncate">Volume signé</span>
                  <strong class="text-sm font-extrabold text-slate-900 tabular-nums leading-tight truncate">${fmtMoney0(volumeSigned)}</strong>
                </div>
                <div class="korpo-subpanel h-[74px] bg-slate-50/90 rounded-2xl border border-slate-200/70 p-3 flex flex-col justify-between">
                  <span class="text-[10.5px] font-bold text-slate-400 truncate">Dossiers</span>
                  <div class="leading-tight truncate">
                    <strong class="text-sm font-extrabold text-slate-900 tabular-nums">${entSales.length}</strong>
                    <span class="text-[10px] text-emerald-700 font-semibold ml-1">${confirmedSales.length} conf.</span>
                  </div>
                </div>
                <div class="korpo-subpanel h-[74px] bg-slate-50/90 rounded-2xl border border-slate-200/70 p-3 flex flex-col justify-between">
                  <span class="text-[10.5px] font-bold text-slate-400 truncate">Panier moyen</span>
                  <strong class="text-sm font-extrabold text-slate-900 tabular-nums leading-tight truncate">${fmtMoney0(avgTicket)}</strong>
                </div>
                <div class="korpo-subpanel h-[74px] bg-slate-50/90 rounded-2xl border border-slate-200/70 p-3 flex flex-col justify-between">
                  <span class="text-[10.5px] font-bold text-emerald-700 truncate">Marge Korpo</span>
                  <strong class="text-sm font-extrabold text-emerald-700 tabular-nums leading-tight truncate">${fmtMoney(korpoNetMargin)}</strong>
                </div>
              </div>

              <!-- 3. PROGRESSION OBJECTIF & RÉPARTITION ÉQUIPE (HAUTEURS FIXES UNIFORMES) -->
              <div class="min-h-[36px] flex flex-col justify-center">
                ${periodObj > 0 ? `
                  <div class="space-y-1.5">
                    <div class="flex items-center justify-between text-[11px] font-bold tabular-nums">
                      <span class="text-slate-600">Objectif : ${fmtMoney0(volumeSigned)} / ${fmtMoney0(periodObj)}</span>
                      <span class="${objPct >= 100 ? 'text-emerald-600' : 'text-indigo-700'} font-extrabold">${objPct} %</span>
                    </div>
                    <div class="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div class="h-full ${progressColor(objPct)} rounded-full transition-all duration-500" style="width: ${Math.min(100, objPct)}%"></div>
                    </div>
                  </div>
                ` : `
                  <div class="flex items-center justify-between text-[11px] text-slate-400 px-3 py-1.5 rounded-xl bg-slate-50/80 border border-slate-200/60">
                    <span>Objectif mensuel : non défini</span>
                    <span class="text-[10px] font-semibold">Configurer ci-dessous</span>
                  </div>
                `}
              </div>

              <div class="min-h-[54px] flex flex-wrap items-center content-start gap-1.5">
                <span class="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-400 mr-1">Équipe :</span>
                ${repPillsHtml}
              </div>

              <!-- 4. FACTURATION & CHOIX DE FACTURE WAVE (ALIGNÉ ET FLUIDE) -->
              <div class="korpo-wave-box rounded-2xl bg-indigo-50/60 border border-indigo-200/80 p-4 space-y-3">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div class="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                    <span>🌊</span>
                    <span>Facturation Wave</span>
                  </div>
                  <span data-wave-role="statusBadge" class="px-2.5 py-0.5 text-[11px] font-extrabold rounded-full ${batchInfo.paid ? 'bg-emerald-100 text-emerald-800 border border-emerald-300' : 'bg-white text-slate-700 border border-slate-200'} tabular-nums">
                    ${batchInfo.paid ? `✓ Encaissée (${esc(batchInfo.waveRef || 'Wave')})` : `${waveMonthSales.length} dossier(s) • ${fmtMoney(waveMonthHt)} HT`}
                  </span>
                </div>

                <!-- Ligne 1 : Créer la facture brouillon -->
                <div class="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                  <div class="sm:col-span-5">
                    <label class="block text-[10.5px] font-bold text-slate-600 mb-1">Mois à facturer</label>
                    <select data-wave-field="targetYm" onchange="updatePartnerCardWavePreview('${escJs(e.id)}')" class="w-full px-3 text-xs font-bold bg-white border border-slate-200">
                      ${availWaveMonths.map(m => `<option value="${esc(m)}" ${m === defaultWaveYm ? 'selected' : ''}>${esc(formatYearMonthLabelFr(m))}</option>`).join('')}
                    </select>
                  </div>
                  <div class="sm:col-span-3">
                    <label class="block text-[10.5px] font-bold text-slate-600 mb-1">Dernier n°</label>
                    <input type="number" min="0" data-field="waveSeq" value="${waveSeq}" oninput="updatePartnerCardNextBtnLabel('${escJs(e.id)}', '${escJs(wavePrefix)}')" class="w-full px-3 text-xs font-extrabold bg-white border border-slate-200 tabular-nums" />
                  </div>
                  <div class="sm:col-span-4">
                    <button type="button" data-wave-role="createBtn" onclick="createWaveInvoiceFromPartnerCard('${escJs(e.id)}')" class="korpo-card-btn w-full px-3 bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white text-xs font-extrabold rounded-xl shadow-2xs transition cursor-pointer">
                      📤 Créer ${esc(wavePrefix)}${waveSeq + 1}
                    </button>
                  </div>
                </div>

                <!-- Ligne 2 : Choisir / lier une facture Wave existante -->
                <div class="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end pt-2 border-t border-indigo-200/60">
                  <div class="sm:col-span-5">
                    <label class="block text-[10.5px] font-bold text-slate-600 mb-1">Choisir facture Wave</label>
                    <input type="text" list="${esc(datalistId)}" data-wave-field="chosenInvoiceRef" value="${esc(batchInfo.waveRef || '')}" placeholder="Ex. ${esc(wavePrefix)}${waveSeq + 1}" class="w-full px-3 text-xs font-bold bg-white border border-slate-200" />
                    <datalist id="${esc(datalistId)}">${syncedOpts}</datalist>
                  </div>
                  <div class="sm:col-span-4">
                    <label class="block text-[10.5px] font-bold text-slate-600 mb-1">Statut Wave</label>
                    <select data-wave-field="chosenInvoiceStatus" class="w-full px-3 text-xs font-bold bg-white border border-slate-200">
                      <option value="sent" ${!batchInfo.paid ? 'selected' : ''}>⏳ En attente</option>
                      <option value="paid" ${batchInfo.paid ? 'selected' : ''}>✓ Encaissée</option>
                    </select>
                  </div>
                  <div class="sm:col-span-3">
                    <button type="button" onclick="applyWaveInvoiceChoiceOnPartnerCard('${escJs(e.id)}')" class="korpo-card-btn w-full px-3 bg-slate-900 hover:bg-emerald-600 text-white text-xs font-extrabold rounded-xl transition cursor-pointer">
                      ✓ Associer
                    </button>
                  </div>
                </div>
              </div>

              <!-- 5. GRILLE DES TAUX DE COMMISSION INTÉGRÉE -->
              <div class="space-y-2.5">
                <div class="flex items-center justify-between">
                  <span class="text-xs font-extrabold text-slate-800">⚙️ Grille des taux (${entRates.length})</span>
                  <span class="text-[10.5px] text-slate-400">Client spécifique prioritaire</span>
                </div>
                <div class="h-[136px] overflow-y-auto border border-slate-200/80 rounded-2xl overflow-x-auto">
                  <table class="w-full text-left border-collapse text-xs">
                    <thead class="sticky top-0 z-10">
                      <tr class="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500">
                        <th class="py-2 px-3">Rep</th>
                        <th class="py-2 px-2.5">Portée</th>
                        <th class="py-2 px-2.5 text-right">Rep %</th>
                        <th class="py-2 px-2.5 text-right">Olivier %</th>
                        <th class="py-2 px-2.5 text-right text-indigo-700">Total</th>
                        <th class="py-2 px-2.5 text-right"></th>
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-slate-100">${ratesRowsHtml}</tbody>
                  </table>
                </div>
                <div class="korpo-subpanel grid grid-cols-2 sm:grid-cols-12 gap-2 items-center bg-slate-50 p-2.5 rounded-2xl border border-slate-200/80">
                  <select data-rate-field="repId" class="col-span-1 sm:col-span-3 px-2.5 text-xs font-bold bg-white border border-slate-200">${repSelectOpts}</select>
                  <select data-rate-field="clientId" class="col-span-1 sm:col-span-3 px-2.5 text-xs bg-white border border-slate-200">${clientSelectOpts}</select>
                  <input type="number" step="0.01" min="0" max="100" data-rate-field="tauxRep" placeholder="Rep %" class="col-span-1 sm:col-span-2 px-2.5 text-xs font-bold bg-white border border-slate-200 tabular-nums" />
                  <input type="number" step="0.01" min="0" max="100" data-rate-field="tauxOli" placeholder="Oli %" class="col-span-1 sm:col-span-2 px-2.5 text-xs font-bold bg-white border border-slate-200 tabular-nums" />
                  <button type="button" onclick="addRateForEntrepriseCard('${escJs(e.id)}')" class="korpo-card-btn col-span-2 sm:col-span-2 px-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold rounded-xl transition cursor-pointer">+ Taux</button>
                </div>
              </div>

              <!-- 6. COORDONNÉES, OBJECTIF & NOTES (ACCORDÉON COMPACT) -->
              <details class="korpo-card-accordion korpo-subpanel rounded-2xl bg-slate-50/80 border border-slate-200/80 overflow-hidden">
                <summary class="px-3.5 py-2.5 flex items-center justify-between text-xs font-bold text-slate-700 hover:text-indigo-700 transition">
                  <span>📋 Coordonnées, objectif mensuel &amp; notes${prof.billingEmail ? ` (${esc(prof.billingEmail)})` : ''}</span>
                  <span class="korpo-acc-chevron text-[10px] text-slate-400 transition-transform duration-200">▼</span>
                </summary>
                <div class="p-3.5 pt-2 border-t border-slate-200/70 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  <div>
                    <label class="block text-[10.5px] font-bold text-slate-500 mb-1">Personne-contact</label>
                    <input type="text" data-field="contactName" value="${esc(prof.contactName || '')}" placeholder="Nom du contact..." class="w-full px-3 text-xs bg-white border border-slate-200" />
                  </div>
                  <div>
                    <label class="block text-[10.5px] font-bold text-slate-500 mb-1">Courriel de facturation</label>
                    <input type="email" data-field="billingEmail" value="${esc(prof.billingEmail || '')}" placeholder="factures@partenaire.ca" class="w-full px-3 text-xs bg-white border border-slate-200" />
                  </div>
                  <div>
                    <label class="block text-[10.5px] font-bold text-slate-500 mb-1">Objectif mensuel ($ CAD)</label>
                    <input type="number" step="1000" min="0" data-field="monthlyObj" value="${baseMonthlyObj || ''}" placeholder="0" class="w-full px-3 text-xs font-bold bg-white border border-slate-200 tabular-nums" />
                  </div>
                  <div>
                    <label class="block text-[10.5px] font-bold text-slate-500 mb-1">Modalités / Notes</label>
                    <input type="text" data-field="notes" value="${esc(prof.notes || '')}" placeholder="Ex. Paiement net 15 jours..." class="w-full px-3 text-xs bg-white border border-slate-200" />
                  </div>
                </div>
              </details>
            </div>

            <!-- PIED DE CARTE HARMONISÉ -->
            <div class="pt-3.5 border-t border-slate-100 flex items-center justify-between gap-2">
              <span class="text-xs font-bold ${partnerPendingToCollect > 0 ? 'text-amber-700' : 'text-emerald-700'} tabular-nums">
                ${partnerPendingToCollect > 0 ? `⏳ ${fmtMoney(partnerPendingToCollect)} HT à encaisser` : '✓ Aucun solde en attente'}
              </span>
              <button type="button" onclick="savePartnerProfileDetails('${escJs(e.id)}')" class="h-9 px-4 text-xs font-extrabold text-white bg-slate-900 hover:bg-indigo-600 rounded-xl shadow-2xs transition cursor-pointer">
                ✓ Enregistrer la fiche
              </button>
            </div>
          </div>
        `;
      }).join('');
    }

    window.saveRepProfileDetails = async (repId) => {
      if (currentProfile?.role !== 'admin') return;
      const rep = (state.representants || []).find(r => String(r.id) === String(repId));
      if (!rep) return;
      const card = document.getElementById(`rep-profile-card-${repId}`);
      if (!card) return;

      const phone = card.querySelector('[data-field="phone"]')?.value.trim() || '';
      const notes = card.querySelector('[data-field="notes"]')?.value.trim() || '';
      const commGoal = parseFloat(card.querySelector('[data-field="commGoal"]')?.value || '');
      const salesGoal = parseFloat(card.querySelector('[data-field="salesGoal"]')?.value || '');
      const bonusPctInput = parseFloat(card.querySelector('[data-field="bonusPct"]')?.value || '');

      const rStore = getRepProfilesStore();
      rStore[String(rep.id)] = {
        phone,
        notes,
        updatedAt: new Date().toISOString()
      };
      saveRepProfilesStore(rStore);

      const safeComm = isNaN(commGoal) ? getCommissionTargetForRep(rep.nom, currentMonthStr) : Math.max(0, commGoal);
      const safeSales = isNaN(salesGoal) ? getSalesTargetForRep(rep.nom, currentMonthStr) : Math.max(0, salesGoal);
      const safeBonusDec = isNaN(bonusPctInput) ? getBonusPctForRep(rep.nom, currentMonthStr) : Math.max(0, bonusPctInput / 100);

      await saveRepTargetsToStorageAndCloud(rep.nom, currentMonthStr, safeSales, safeComm, true, safeBonusDec);

      const existingOv = repTargetsOverrides[`ALL_${rep.nom}`] || {};
      repTargetsOverrides[`ALL_${rep.nom}`] = {
        ...existingOv,
        dollars: safeSales,
        comm: safeComm,
        bonusPct: safeBonusDec,
        booke: existingOv.booke ?? 80,
        rdv: existingOv.rdv ?? 60,
        ots: existingOv.ots ?? 10,
        suivi: existingOv.suivi ?? 20,
        close: existingOv.close ?? 35
      };
      lsSet('korpo_rep_targets_v1', JSON.stringify(repTargetsOverrides));

      rebuildKpiStore();
      korpoSafe('renderAdminEquipe', () => renderAdminEquipe());
      korpoSafe('renderKpiDashboard', () => renderKpiDashboard());
      korpoSafe('renderMesVentes', () => renderMesVentes());
      toast(`Fiche et objectifs enregistrés pour ${rep.nom} ✓`);
    };

    function renderAdminEquipe() {
      if (typeof loadTeamPhotos === 'function') loadTeamPhotos();
      syncRedPhoneUI();
      renderEquipeTargetsTable();

      const summaryEl = document.getElementById('admin-rep-summary-cards');
      const gridEl = document.getElementById('admin-reps-cards-grid');
      if (!summaryEl || !gridEl) return;
      if (currentProfile?.role !== 'admin') return;

      const periodMode = document.getElementById('admin-rep-period-filter')?.value || 'this_month';
      const months = getAdminSubTabMonths(periodMode);
      const rProfiles = getRepProfilesStore();
      const periodSales = (state.ventes || []).filter(v => !months.length || months.includes(getSaleStatsMonth(v)));
      const activeReps = (state.representants || []).filter(r => !isRepArchived(r.nom));

      let totTeamSales = 0;
      let totCommToPay = 0;
      let totCommPaid = 0;
      let unlockedBonusCount = 0;

      const repCardsData = activeReps.map(r => {
        const isAdminRep = r.role === 'admin';
        const repSales = periodSales.filter(v => isAdminRep ? true : String(v.representant_id) === String(r.id));
        const directSales = periodSales.filter(v => String(v.representant_id) === String(r.id));
        const confirmedSales = repSales.filter(v => v.statut_depot === 'depot_recu');
        const pendingDepositSales = directSales.filter(v => v.statut_depot !== 'depot_recu');

        const volumeSigned = directSales.reduce((s, v) => s + Number(v.valeur || 0), 0);
        const commEarnedTotal = repSales.reduce((s, v) => s + Number(isAdminRep ? v.commission_olivier : v.commission_rep), 0);
        const commPaid = repSales.filter(v => v.statut_paiement === 'paye').reduce((s, v) => s + Number(isAdminRep ? v.commission_olivier : v.commission_rep), 0);
        const commUnpaid = Math.max(0, Math.round((commEarnedTotal - commPaid) * 100) / 100);

        totTeamSales += volumeSigned;
        if (!isAdminRep) {
          totCommToPay += commUnpaid;
          totCommPaid += commPaid;
        }

        let sumRdv = 0;
        let sumBooke = 0;
        let sumVentesCount = 0;
        months.forEach(ym => {
          const rKpi = kpiStore[ym]?.reps?.[r.nom];
          if (rKpi) {
            sumBooke += Number(rKpi['Booké']?.cumul || 0);
            sumRdv += Number(rKpi['RDV Réalisé']?.cumul || 0);
            sumVentesCount += Number(rKpi['Ventes OTS']?.cumul || 0) + Number(rKpi['Ventes SUIVI']?.cumul || 0);
          }
        });
        const closeRate = sumRdv > 0 ? ((sumVentesCount / sumRdv) * 100) : 0;

        const monthlyCommGoal = getCommissionTargetForRep(r.nom, currentMonthStr);
        const monthlySalesGoal = getSalesTargetForRep(r.nom, currentMonthStr);
        const bonusDec = getBonusPctForRep(r.nom, currentMonthStr);
        const bonusPctVal = Math.round(bonusDec * 10000) / 100;

        const periodSalesGoal = periodMode === 'all' ? 0 : (monthlySalesGoal * Math.max(1, months.length));
        const goalPct = periodSalesGoal > 0 ? Math.round((volumeSigned / periodSalesGoal) * 100) : 0;
        const isBonusUnlocked = !isAdminRep && periodSalesGoal > 0 && volumeSigned >= periodSalesGoal;
        if (isBonusUnlocked) unlockedBonusCount++;

        const ratesList = (state.taux || []).filter(t => String(t.representant_id) === String(r.id) && !t.client_id);
        const prof = rProfiles[String(r.id)] || {};

        return {
          r, isAdminRep, directSales, confirmedSales, pendingDepositSales,
          volumeSigned, commEarnedTotal, commPaid, commUnpaid,
          sumRdv, sumBooke, closeRate,
          monthlyCommGoal, monthlySalesGoal, bonusPctVal, periodSalesGoal, goalPct, isBonusUnlocked,
          ratesList, prof
        };
      }).sort((a, b) => b.volumeSigned - a.volumeSigned);

      summaryEl.innerHTML = `
        <div class="korpo-subpanel bg-slate-50 p-4 rounded-2xl border border-slate-200/80 text-left space-y-1">
          <div class="text-[11px] font-bold text-slate-500">Membres actifs</div>
          <div class="text-2xl font-extrabold text-slate-900 tabular-nums">${activeReps.length}</div>
          <div class="text-[11px] text-slate-400">${activeReps.filter(r => r.role !== 'admin').length} rep(s) • ${activeReps.filter(r => r.role === 'admin').length} admin</div>
        </div>
        <div class="korpo-subpanel bg-slate-50 p-4 rounded-2xl border border-slate-200/80 text-left space-y-1">
          <div class="text-[11px] font-bold text-slate-500">Volume équipe</div>
          <div class="text-2xl font-extrabold text-indigo-700 tabular-nums">${fmtMoney0(totTeamSales)}</div>
          <div class="text-[11px] text-slate-400">Total signé sur la période</div>
        </div>
        <div class="korpo-subpanel bg-slate-50 p-4 rounded-2xl border border-slate-200/80 text-left space-y-1">
          <div class="text-[11px] font-bold text-slate-500">Commissions reps à verser</div>
          <div class="text-2xl font-extrabold ${totCommToPay > 0 ? 'text-amber-700' : 'text-slate-900'} tabular-nums">${fmtMoney(totCommToPay)}</div>
          <div class="text-[11px] text-slate-400 tabular-nums">Déjà versé : ${fmtMoney(totCommPaid)}</div>
        </div>
        <div class="korpo-subpanel bg-slate-50 p-4 rounded-2xl border border-slate-200/80 text-left space-y-1">
          <div class="text-[11px] font-bold text-slate-500">Bonus Target débloqués</div>
          <div class="text-2xl font-extrabold text-emerald-700 tabular-nums">${unlockedBonusCount} / ${activeReps.filter(r => r.role !== 'admin').length}</div>
          <div class="text-[11px] text-slate-400">Atteinte à 100 %+</div>
        </div>
      `;

      gridEl.innerHTML = repCardsData.map(item => {
        const { r, isAdminRep, directSales, pendingDepositSales, volumeSigned, commEarnedTotal, commPaid, commUnpaid, sumRdv, sumBooke, closeRate, monthlyCommGoal, monthlySalesGoal, bonusPctVal, periodSalesGoal, goalPct, isBonusUnlocked, ratesList, prof } = item;

        const rateChipsHtml = isAdminRep
          ? '<span class="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-slate-100 text-slate-700">Part direction sur toutes les ventes</span>'
          : (ratesList.length
            ? ratesList.map(tr => {
                const eNom = state.entreprises.find(e => String(e.id) === String(tr.entreprise_id))?.nom || '—';
                return `<span class="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-slate-100 text-slate-700 tabular-nums">${esc(eNom)} · ${(Number(tr.taux || 0) * 100).toFixed(1)}%</span>`;
              }).join('')
            : `<button type="button" onclick="openRatesForRep('${escJs(r.id)}')" class="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 transition cursor-pointer">⚠️ Configurer taux →</button>`);

        return `
          <div id="rep-profile-card-${esc(r.id)}" class="korpo-entity-card bg-white rounded-3xl border border-slate-200/90 p-5 sm:p-6 shadow-xs flex flex-col justify-between space-y-5 text-left">
            <div class="space-y-4">
              <!-- 1. EN-TÊTE ÉPURÉ -->
              <div class="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-slate-100">
                <div class="flex items-center gap-3 min-w-0">
                  ${entityPhotoHtml('rep', r.id, r.nom)}
                  <div class="min-w-0">
                    <div class="flex flex-wrap items-center gap-1.5">
                      <h4 class="text-base font-extrabold text-slate-900 truncate">${esc(r.nom)}</h4>
                      <span class="text-[10.5px] font-bold px-2 py-0.5 rounded-lg ${isAdminRep ? 'bg-slate-900 text-white' : 'bg-indigo-50 text-indigo-700 border border-indigo-200'}">${isAdminRep ? 'Admin' : 'Rep'}</span>
                      ${isBonusUnlocked ? `<span class="text-[10.5px] font-extrabold px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 border border-emerald-300">🔥 +${bonusPctVal}%</span>` : ''}
                    </div>
                    <div class="text-xs text-slate-500 truncate">${esc(r.courriel)}</div>
                  </div>
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                  <button type="button" onclick="openPayslipModal('${escJs(r.id)}')" title="Relevé de paie" class="h-8 px-3 text-xs font-extrabold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl shadow-2xs transition cursor-pointer">🧾 Relevé</button>
                  <button type="button" onclick="openRatesForRep('${escJs(r.id)}')" title="Grille des taux" class="h-8 px-3 text-xs font-bold bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 border border-slate-200 rounded-xl transition cursor-pointer">⚙️ Taux</button>
                  ${r.id !== currentProfile.id ? `<button type="button" onclick="deleteRepresentant('${escJs(r.id)}')" title="Retirer de l'équipe" class="h-8 w-8 text-xs font-bold text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition cursor-pointer flex items-center justify-center">✕</button>` : ''}
                </div>
              </div>

              <!-- 2. 4 INDICATEURS CHIFFRÉS ALIGNÉS -->
              <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div class="korpo-subpanel bg-slate-50/90 rounded-2xl border border-slate-200/70 p-3 flex flex-col justify-between">
                  <span class="text-[10.5px] font-bold text-slate-400">Ventes signées</span>
                  <div class="mt-1">
                    <strong class="text-sm font-extrabold text-slate-900 tabular-nums">${fmtMoney0(volumeSigned)}</strong>
                    <span class="text-[10px] text-slate-500 block">${directSales.length} dossier(s)</span>
                  </div>
                </div>
                <div class="korpo-subpanel bg-slate-50/90 rounded-2xl border border-slate-200/70 p-3 flex flex-col justify-between">
                  <span class="text-[10.5px] font-bold text-slate-400">Taux de close</span>
                  <div class="mt-1">
                    <strong class="text-sm font-extrabold text-slate-900 tabular-nums">${closeRate.toFixed(1)} %</strong>
                    <span class="text-[10px] text-slate-500 block">${esc(sumRdv)}/${esc(sumBooke)} RDV</span>
                  </div>
                </div>
                <div class="korpo-subpanel bg-slate-50/90 rounded-2xl border border-slate-200/70 p-3 flex flex-col justify-between">
                  <span class="text-[10.5px] font-bold text-emerald-700">Commissions</span>
                  <div class="mt-1">
                    <strong class="text-sm font-extrabold text-emerald-700 tabular-nums">${fmtMoney(commEarnedTotal)}</strong>
                    <span class="text-[10px] text-slate-500 block">Versé ${fmtMoney0(commPaid)}</span>
                  </div>
                </div>
                <div class="korpo-subpanel bg-slate-50/90 rounded-2xl border border-slate-200/70 p-3 flex flex-col justify-between">
                  <span class="text-[10.5px] font-bold text-amber-700">Solde à verser</span>
                  <div class="mt-1">
                    <strong class="text-sm font-extrabold ${commUnpaid > 0 ? 'text-amber-700' : 'text-slate-600'} tabular-nums">${fmtMoney(commUnpaid)}</strong>
                    <span class="text-[10px] text-slate-500 block">${pendingDepositSales.length} dépôt(s) att.</span>
                  </div>
                </div>
              </div>

              <!-- 3. PROGRESSION TARGET & TAUX ACTIFS -->
              ${periodSalesGoal > 0 ? `
                <div class="space-y-1.5">
                  <div class="flex items-center justify-between text-[11px] font-bold tabular-nums">
                    <span class="text-slate-600">Target : ${fmtMoney0(volumeSigned)} / ${fmtMoney0(periodSalesGoal)}</span>
                    <span class="${goalPct >= 100 ? 'text-emerald-600' : 'text-indigo-700'} font-extrabold">${goalPct} %</span>
                  </div>
                  <div class="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div class="h-full ${progressColor(goalPct)} rounded-full transition-all duration-500" style="width: ${Math.min(100, goalPct)}%"></div>
                  </div>
                </div>
              ` : ''}

              <div class="flex flex-wrap items-center gap-1.5">
                <span class="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-400 mr-1">Taux :</span>
                ${rateChipsHtml}
              </div>

              <!-- 4. OBJECTIFS MENSUELS ALIGNÉS -->
              <div class="korpo-subpanel rounded-2xl bg-slate-50/90 border border-slate-200/80 p-3.5 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <div>
                  <label class="block text-[10.5px] font-bold text-slate-600 mb-1">Obj. Comm. ($/mois)</label>
                  <input type="number" step="100" min="0" data-field="commGoal" value="${monthlyCommGoal}" class="w-full px-3 text-xs font-extrabold text-emerald-800 bg-white border border-slate-200 tabular-nums" />
                </div>
                <div>
                  <label class="block text-[10.5px] font-bold text-slate-600 mb-1">Obj. Ventes ($/mois)</label>
                  <input type="number" step="500" min="0" data-field="salesGoal" value="${monthlySalesGoal}" class="w-full px-3 text-xs font-bold bg-white border border-slate-200 tabular-nums" />
                </div>
                <div>
                  <label class="block text-[10.5px] font-bold text-slate-600 mb-1">Bonus Target (%)</label>
                  <input type="number" step="0.25" min="0" max="50" data-field="bonusPct" value="${bonusPctVal}" class="w-full px-3 text-xs font-extrabold text-indigo-700 bg-white border border-slate-200 tabular-nums" />
                </div>
              </div>

              <!-- 5. COORDONNÉES & NOTES DE PAIE (ACCORDÉON COMPACT) -->
              <details class="korpo-card-accordion korpo-subpanel rounded-2xl bg-slate-50/80 border border-slate-200/80 overflow-hidden">
                <summary class="px-3.5 py-2.5 flex items-center justify-between text-xs font-bold text-slate-700 hover:text-indigo-700 transition">
                  <span>📱 Téléphone &amp; notes de paie${prof.phone ? ` (${esc(prof.phone)})` : ''}</span>
                  <span class="korpo-acc-chevron text-[10px] text-slate-400 transition-transform duration-200">▼</span>
                </summary>
                <div class="p-3.5 pt-2 border-t border-slate-200/70 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  <div>
                    <label class="block text-[10.5px] font-bold text-slate-500 mb-1">Téléphone cellulaire</label>
                    <input type="tel" data-field="phone" value="${esc(prof.phone || '')}" placeholder="Ex. 514-555-0199" class="w-full px-3 text-xs bg-white border border-slate-200 tabular-nums" />
                  </div>
                  <div>
                    <label class="block text-[10.5px] font-bold text-slate-500 mb-1">Entité / Notes de paie</label>
                    <input type="text" data-field="notes" value="${esc(prof.notes || '')}" placeholder="Ex. Inc. inscrit aux taxes..." class="w-full px-3 text-xs bg-white border border-slate-200" />
                  </div>
                </div>
              </details>
            </div>

            <!-- PIED DE CARTE HARMONISÉ -->
            <div class="pt-3.5 border-t border-slate-100 flex items-center justify-between gap-2">
              <span class="text-xs text-slate-400">
                ${r.id === currentProfile.id ? '✓ Session active' : 'Profil synchronisé'}
              </span>
              <button type="button" onclick="saveRepProfileDetails('${escJs(r.id)}')" class="h-9 px-4 text-xs font-extrabold text-white bg-slate-900 hover:bg-indigo-600 rounded-xl shadow-2xs transition cursor-pointer">
                ✓ Enregistrer le profil
              </button>
            </div>
          </div>
        `;
      }).join('');
    }

    const pendingClientCreations = new Map();
    async function getOrCreateClient(nom, entrepriseId) {
      const clean = nom.trim();
      const lower = clean.toLowerCase();
      const existing = state.clients.find(c => String(c.entreprise_id) === String(entrepriseId) && c.nom.toLowerCase() === lower);
      if (existing) return existing.id;

      const key = `${entrepriseId}::${lower}`;
      if (pendingClientCreations.has(key)) return pendingClientCreations.get(key);
      const p = (async () => {
        // La fonction korpo_client retrouve ou crée le client sans exposer la liste des clients des autres
        let { data, error } = await sb.rpc('korpo_client', { p_nom: clean, p_entreprise: entrepriseId }).single();
        if (error?.code === 'PGRST202') { // base pas encore mise à jour
          ({ data, error } = await sb.from('clients').insert({ nom: clean, entreprise_id: entrepriseId }).select().single());
        }
        if (error) throw error;
        state.clients.push(data);
        return data.id;
      })();
      pendingClientCreations.set(key, p);
      try { return await p; } finally { pendingClientCreations.delete(key); }
    }

    function normClientKey(name) {
      return String(name || '')
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\bsainte\b/g, 'st')
        .replace(/\bsaint\b/g, 'st')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
    }

    function getResolvedClientNameForSale(v) {
      if (!v) return '';
      return v.client_nom || state.clients.find(c => String(c.id) === String(v.client_id))?.nom || '';
    }

    function areSameClientSales(v1, v2) {
      if (!v1 || !v2) return false;
      const sameRep = String(v1.representant_id || '') === String(v2.representant_id || '');
      const sameEnt = String(v1.entreprise_id || '') === String(v2.entreprise_id || '');
      if (!sameRep || !sameEnt) return false;
      const n1 = normClientKey(getResolvedClientNameForSale(v1));
      const n2 = normClientKey(getResolvedClientNameForSale(v2));
      if (!n1 || !n2) return false;
      if (n1 === n2) return true;
      // Correspondance tolérante si un nom complet inclut l'autre (ex. "Benoit St-Marie" vs "Benoit Sainte-Marie" ou note/prénom)
      const tokens1 = n1.split(' ').filter(t => t.length >= 3);
      const tokens2 = n2.split(' ').filter(t => t.length >= 3);
      if (tokens1.length >= 2 && tokens2.length >= 2 && tokens1.every(t => tokens2.includes(t))) return true;
      return false;
    }

    function findAllHistoricalDuplicates() {
      const sales = Array.isArray(state.ventes) ? state.ventes : [];
      const candidates = []; // [{ dup, kept, reason, defaultChecked }]
      const seenDupIds = new Set();

      const confirmedRows = sales.filter(v => v.statut_depot === 'depot_recu');
      const unconfirmedRows = sales.filter(v => v.statut_depot === 'a_confirmer');

      // 1. Toute entrée `a_confirmer` qui a un dossier `depot_recu` pour le même client + entreprise + rep
      confirmedRows.forEach(confV => {
        unconfirmedRows.forEach(cand => {
          const cid = String(cand.id);
          if (cid === String(confV.id) || seenDupIds.has(cid)) return;
          if (!areSameClientSales(confV, cand)) return;
          // Montant différent = nouveau contrat du même client, pas un doublon
          if (Math.abs(Number(confV.valeur || 0) - Number(cand.valeur || 0)) >= 0.01) return;
          seenDupIds.add(cid);
          candidates.push({
            dup: cand,
            kept: confV,
            reason: 'Même client et même montant qu’un dossier déjà confirmé (vérifiez s’il s’agit d’un 2e contrat distinct)',
            defaultChecked: false
          });
        });
      });

      // 2. Plusieurs entrées `a_confirmer` pour le même client + entreprise + rep + montant (ex. reporté/ressaisi sur plusieurs mois)
      unconfirmedRows.forEach(newerV => {
        const nKey = `${newerV.date_vente || newerV.mois_commission || ''}_${newerV.created_at || ''}_${newerV.id || ''}`;
        unconfirmedRows.forEach(olderV => {
          const oid = String(olderV.id);
          if (oid === String(newerV.id) || seenDupIds.has(oid)) return;
          if (!areSameClientSales(newerV, olderV)) return;
          if (Math.abs(Number(newerV.valeur || 0) - Number(olderV.valeur || 0)) >= 0.01) return;
          const oKey = `${olderV.date_vente || olderV.mois_commission || ''}_${olderV.created_at || ''}_${olderV.id || ''}`;
          if (nKey > oKey) {
            seenDupIds.add(oid);
            candidates.push({
              dup: olderV,
              kept: newerV,
              reason: 'Même client et même montant qu’une entrée plus récente (vérifiez s’il s’agit d’un 2e contrat distinct)',
              defaultChecked: false
            });
          }
        });
      });

      // 3. Doublons exacts déjà marqués `depot_recu` (même client + entreprise + rep + exactement le même montant, sur des mois différents ou la même date)
      for (let i = 0; i < confirmedRows.length; i++) {
        for (let j = i + 1; j < confirmedRows.length; j++) {
          const a = confirmedRows[i];
          const b = confirmedRows[j];
          if (!areSameClientSales(a, b)) continue;
          if (Math.abs(Number(a.valeur || 0) - Number(b.valeur || 0)) >= 0.01) continue;
          const aKey = `${a.date_vente || a.mois_commission || ''}_${a.created_at || ''}_${a.id || ''}`;
          const bKey = `${b.date_vente || b.mois_commission || ''}_${b.created_at || ''}_${b.id || ''}`;
          const [kept, dup] = aKey >= bKey ? [a, b] : [b, a];
          const did = String(dup.id);
          if (seenDupIds.has(did)) continue;
          seenDupIds.add(did);
          candidates.push({
            dup,
            kept,
            reason: 'Doublon confirmé avec exactement le même montant (vérifiez s’il s’agit d’un 2e contrat distinct)',
            defaultChecked: a.date_vente === b.date_vente
          });
        }
      }

      return candidates;
    }

    function updateDedupBadge() {
      const badge = document.getElementById('dedup-badge-count');
      if (!badge) return;
      const list = findAllHistoricalDuplicates();
      badge.textContent = String(list.length);
      badge.className = list.length > 0
        ? 'px-1.5 py-0.2 text-[10px] font-extrabold rounded-full bg-rose-600 text-white'
        : 'px-1.5 py-0.2 text-[10px] font-extrabold rounded-full bg-amber-200/80 text-amber-950';
    }

    async function executeDuplicateCleanup(pairsToClean) {
      if (!sb || !Array.isArray(pairsToClean) || !pairsToClean.length) return 0;
      const dupsOnly = pairsToClean.map(x => x.dup);
      await moveSalesToTrash(dupsOnly);
      for (const { dup, kept } of pairsToClean) {
        const dupYm = dup.date_vente ? dup.date_vente.slice(0, 7) : dup.mois_commission;
        const keptYm = kept.mois_commission || (kept.date_vente ? kept.date_vente.slice(0, 7) : '');
        await recordSaleAudit(
          String(kept.id),
          'Doublon précédent retiré',
          `L'entrée de ${dupYm} (${fmtMoney(dup.valeur)}) a été retirée pour ne compter ce dossier qu'une seule fois en ${keptYm}`,
          '🔗'
        );
        await sb.from('ventes').delete().eq('id', dup.id);
        state.ventes = state.ventes.filter(x => String(x.id) !== String(dup.id));
        state.mesVentes = state.mesVentes.filter(x => String(x.id) !== String(dup.id));
      }
      updateDedupBadge();
      return pairsToClean.length;
    }

    // Signale un doublon possible lié aux ventes confirmées, sans jamais retirer une vente automatiquement
    function warnPossibleDuplicateSales(saleIds) {
      if (currentProfile?.role !== 'admin') return;
      const idSet = new Set((saleIds || []).map(x => String(x)));
      const found = findAllHistoricalDuplicates().filter(item =>
        item.dup.statut_depot === 'a_confirmer' && (idSet.has(String(item.kept.id)) || idSet.has(String(item.dup.id))));
      if (found.length) toast(`Doublon possible (${found.length}) : même client et même montant. Vérifiez dans « Ménage doublons ».`, 'error');
    }

    window.openDedupAuditModal = () => {
      if (currentProfile?.role !== 'admin') return;
      const list = findAllHistoricalDuplicates();
      window._currentDedupCandidates = list;

      const sumEl = document.getElementById('dedup-count-summary');
      const btnClean = document.getElementById('btn-dedup-clean-selected');
      const body = document.getElementById('dedup-modal-body');

      sumEl.textContent = list.length > 0
        ? `${list.length} doublon(s) potentiel(s) détecté(s) dans l'historique`
        : 'Aucun doublon détecté : votre base est 100 % propre !';
      if (btnClean) btnClean.classList.toggle('hidden', list.length === 0);

      if (!list.length) {
        body.innerHTML = `<div class="py-12 text-center text-xs text-slate-500">✅ Aucun client en double détecté dans vos ventes historiques.</div>`;
      } else {
        body.innerHTML = list.map((item, idx) => {
          const { dup, kept, reason, defaultChecked } = item;
          const repN = state.representants.find(r => String(r.id) === String(dup.representant_id))?.nom || '—';
          const entN = state.entreprises.find(e => String(e.id) === String(dup.entreprise_id))?.nom || '—';
          const cliN = getResolvedClientNameForSale(dup) || 'Client';
          return `
            <label class="block bg-white rounded-2xl border border-slate-200/90 p-4 shadow-2xs cursor-pointer hover:border-indigo-300 transition">
              <div class="flex items-start gap-3">
                <input type="checkbox" data-dedup-idx="${idx}" ${defaultChecked ? 'checked' : ''} class="mt-1 rounded border-slate-300 text-indigo-600 focus:ring-indigo-600" />
                <div class="flex-1 min-w-0 space-y-2">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex items-center flex-wrap gap-2">
                      ${entBadge(entN)}
                      <span class="font-extrabold text-sm text-slate-900">${esc(cliN)}</span>
                      <span class="text-xs font-bold text-indigo-600">(${esc(repN)})</span>
                    </div>
                    <span class="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">${esc(reason)}</span>
                  </div>

                  <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    <div class="rounded-xl bg-rose-50/70 border border-rose-200 p-2.5">
                      <div class="text-[10px] font-extrabold uppercase text-rose-700">🗑️ Entrée à retirer (mise en corbeille)</div>
                      <div class="font-bold text-slate-900 mt-0.5 tabular-nums">${esc(dup.date_vente)} (Mois : ${esc(dup.mois_commission)}) — ${fmtMoney(dup.valeur)}</div>
                      <div class="text-[11px] text-slate-600">Statut : ${dup.statut_depot === 'depot_recu' ? 'Dépôt reçu' : 'À confirmer'} • ${dup.statut_paiement === 'paye' ? 'Payé' : 'Non payé'}</div>
                    </div>
                    <div class="rounded-xl bg-emerald-50/70 border border-emerald-200 p-2.5">
                      <div class="text-[10px] font-extrabold uppercase text-emerald-700">✅ Dossier conservé dans les stats</div>
                      <div class="font-bold text-slate-900 mt-0.5 tabular-nums">${esc(kept.date_vente)} (Mois : ${esc(kept.mois_commission)}) — ${fmtMoney(kept.valeur)}</div>
                      <div class="text-[11px] text-slate-600">Statut : ${kept.statut_depot === 'depot_recu' ? 'Dépôt reçu' : 'À confirmer'} • ${kept.statut_paiement === 'paye' ? 'Payé' : 'Non payé'}</div>
                    </div>
                  </div>
                </div>
              </div>
            </label>
          `;
        }).join('');
      }
      document.getElementById('dedup-modal').classList.remove('hidden');
    };

    document.getElementById('btn-close-dedup')?.addEventListener('click', () => {
      document.getElementById('dedup-modal').classList.add('hidden');
    });
    document.getElementById('dedup-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'dedup-modal') document.getElementById('dedup-modal').classList.add('hidden');
    });
    document.getElementById('btn-dedup-clean-selected')?.addEventListener('click', async () => {
      const list = window._currentDedupCandidates || [];
      const checkedBoxes = Array.from(document.querySelectorAll('#dedup-modal-body input[data-dedup-idx]:checked'));
      if (!checkedBoxes.length) return toast('Sélectionnez au moins un doublon à nettoyer.', 'error');
      const selectedPairs = checkedBoxes.map(cb => list[Number(cb.dataset.dedupIdx)]).filter(Boolean);
      const count = await executeDuplicateCleanup(selectedPairs);
      document.getElementById('dedup-modal').classList.add('hidden');
      toast(`🧹 ${count} doublon(s) retiré(s) et déplacé(s) dans la corbeille ! Statistiques mises à jour ✓`);
      await loadAllData();
    });

    window.toggleVenteStatut = async (id, field, newVal) => {
      const { error } = await sb.from('ventes').update({ [field]: newVal }).eq('id', id);
      if (error) return toast(error.message, 'error');
      const label = field === 'statut_depot'
        ? (newVal === 'depot_recu' ? 'Dépôt confirmé (Reçu)' : 'Dépôt remis À confirmer')
        : (newVal === 'paye' ? 'Commission marquée Payée' : 'Commission remise Non payée');
      await recordSaleAudit(id, label, '', field === 'statut_depot' ? '✅' : '💳');
      toast('Statut mis à jour');
      await loadAllData();
      if (field === 'statut_depot' && newVal === 'depot_recu') warnPossibleDuplicateSales([id]);
    };

    window.toggleVenteKpiType = async (id) => {
      const v = state.ventes.find(x => String(x.id) === String(id));
      if (!v) return;
      const rawNote = v.note || '';
      const isCurrentlySuivi = rawNote.toUpperCase().includes('[SUIVI]');
      const nextTag = isCurrentlySuivi ? 'OTS' : 'SUIVI';
      const cleanBody = rawNote.replace(/^\[(OTS|SUIVI)\]\s*/i, '').replace(/\[(REP|ENT):[^\]]+\]\s*/ig, '').replace(/\[SANSDEPOT\]\s*/ig, '').trim();
      const updatedNote = cleanBody ? `[${nextTag}] ${cleanBody}` : `[${nextTag}]`;

      const { error } = await sb.from('ventes').update({ note: updatedNote }).eq('id', id);
      if (error) return toast(error.message, 'error');
      await recordSaleAudit(id, `Type KPI basculé en ${nextTag}`, '', '🏷️');
      toast(`Dossier classé en ${nextTag} ✓`);
      await loadAllData();
    };

    window.deleteVente = async (id) => {
      if (currentProfile?.role !== 'admin') return toast('Seule la direction peut supprimer une vente. Demandez-lui de la retirer.', 'error');
      const ok = await askConfirm('Mettre cette vente à la corbeille ?', 'La vente sera retirée des totaux et conservée dans la corbeille pendant 30 jours pour restauration.');
      if (!ok) return;
      const targetSale = state.ventes.find(v => String(v.id) === String(id)) || state.mesVentes.find(v => String(v.id) === String(id));
      // Sans copie possible dans la corbeille, ne jamais supprimer
      if (!targetSale) return toast('Cette vente n’est pas encore chargée : actualisez, puis réessayez.', 'error');
      const trashOk = await moveSalesToTrash([targetSale]);
      if (!trashOk) toast('Attention : la corbeille n’a pu être sauvegardée que sur cet appareil.', 'error');
      const { error } = await sb.from('ventes').delete().eq('id', id);
      if (error) {
        // La vente existe toujours : ne pas laisser de copie dans la corbeille
        saleTrashStore = saleTrashStore.filter(x => String(x.sale?.id) !== String(id));
        lsSet('korpo_sale_trash_v1', JSON.stringify(saleTrashStore));
        await sb.from('kpi_hebdo').delete().eq('mois_commission', String(id)).eq('semaine_index', -3);
        updateTrashBadges();
        return toast(error.message, 'error');
      }
      toast('Vente déplacée dans la corbeille 🗑️');
      await loadAllData();
    };

    window.deleteTaux = async (id) => {
      const { error } = await sb.from('taux_commission').delete().eq('id', id);
      if (error) return toast(error.message, 'error');
      toast('Taux supprimé');
      await loadAllData();
    };

    window.toggleEntrepriseDepot = async (id) => {
      if (currentProfile?.role !== 'admin') return;
      const ent = (state.entreprises || []).find(e => String(e.id) === String(id));
      if (!ent) return;
      const nextRequired = ent.depot_requis === false; // bascule
      const { error } = await sb.from('entreprises').update({ depot_requis: nextRequired }).eq('id', id);
      if (error) {
        return toast(/depot_requis/i.test(error.message || '')
          ? 'Colonne « depot_requis » absente de Supabase : exécutez le SQL fourni.'
          : error.message, 'error');
      }
      toast(`${ent.nom} : ${nextRequired ? 'dépôt exigé' : 'aucun dépôt requis'} (ventes futures)`);
      await loadAllData();
    };

    window.deleteEntreprise = async (id) => {
      const entObj = state.entreprises.find(x => String(x.id) === String(id));
      const nom = entObj?.nom || 'cette entreprise';
      const matchingSales = state.ventes.filter(v => String(v.entreprise_id) === String(id));
      const hasPastSales = matchingSales.length > 0;
      const ok = await askConfirm(
        `Supprimer ${nom} des entreprises actives ?`,
        hasPastSales
          ? `Ses statistiques et ventes antérieures seront conservées dans l'historique global et ses objectifs du mois en cours seront ajustés au prorata.`
          : `Cette entreprise, ses taux et tous ses objectifs seront retirés des KPI.`
      );
      if (!ok) return;

      const curMonthEntObj = Number(kpiStore[currentMonthStr]?.entreprises?.[nom]?.total?.objectif || 0);
      const archiveKey = String(id || nom);
      archivedEntreprisesStore[archiveKey] = {
        id: String(id || ''),
        nom,
        archivedAt: new Date().toISOString(),
        saleIds: matchingSales.map(v => String(v.id)),
        monthlyObjective: curMonthEntObj
      };
      saveArchivedEntreprisesStore();

      const metaKeysToRemove = Object.keys(companyTargetsMetaStore || {}).filter(k => {
        const m = companyTargetsMetaStore[k];
        const entN = m?.entNom || k.split('__')[0];
        return String(entN || '').trim().toLowerCase() === nom.toLowerCase();
      });
      for (const k of metaKeysToRemove) {
        await removeCompanyTargetMeta(k);
      }

      if (Array.isArray(clientTargetsStore)) {
        const beforeLen = clientTargetsStore.length;
        clientTargetsStore = clientTargetsStore.filter(t => String(t.entNom || '').trim().toLowerCase() !== nom.toLowerCase());
        if (clientTargetsStore.length !== beforeLen) saveClientTargetsStore();
      }

      if (sb) {
        try {
          await sb.from('taux_commission').delete().eq('entreprise_id', id);
        } catch (e) {}

        if (hasPastSales) {
          for (const v of matchingSales) {
            const curNote = String(v.note || '').trim();
            const taggedNote = /\[ENT:/i.test(curNote) ? curNote : `${curNote} [ENT:${nom}]`.trim();
            try {
              await sb.from('ventes').update({ entreprise_id: null, note: taggedNote }).eq('id', v.id);
            } catch (e) {}
          }
          try {
            await sb.from('clients').update({ entreprise_id: null }).eq('entreprise_id', id);
          } catch (e) {}
        }

        const { error } = await sb.from('entreprises').delete().eq('id', id);
        if (error) return toast(error.message, 'error');
      }

      toast(`${nom} retirée (ventes antérieures conservées et objectifs ajustés au prorata) ✓`);
      await loadAllData();
    };

    window.deleteRepresentant = async (id) => {
      const repObj = state.representants.find(x => String(x.id) === String(id));
      const nom = repObj?.nom || 'ce membre';
      const matchingSales = state.ventes.filter(v => String(v.representant_id) === String(id));
      const hasPastSales = matchingSales.length > 0;
      const ok = await askConfirm(
        `Supprimer ${nom} de l'équipe active ?`,
        hasPastSales
          ? `Ses statistiques et ventes antérieures seront conservées dans l'historique global et ses objectifs du mois en cours seront calculés au prorata.`
          : `Ce membre et tous ses objectifs seront retirés de l'équipe et des KPI.`
      );
      if (!ok) return;

      const curRepKpi = kpiStore[currentMonthStr]?.reps?.[nom] || {};
      const snapTargets = {
        dollars: getSalesTargetForRep(nom, currentMonthStr),
        comm: getCommissionTargetForRep(nom, currentMonthStr),
        booke: Number(curRepKpi['Booké']?.objectif || 80),
        rdv: Number(curRepKpi['RDV Réalisé']?.objectif || 60),
        ots: Number(curRepKpi['Ventes OTS']?.objectif || 10),
        suivi: Number(curRepKpi['Ventes SUIVI']?.objectif || 20)
      };

      const archiveKey = String(id || nom);
      archivedRepsStore[archiveKey] = {
        id: String(id || ''),
        nom,
        archivedAt: new Date().toISOString(),
        saleIds: matchingSales.map(v => String(v.id)),
        targets: snapTargets
      };
      saveArchivedRepsStore();

      Object.keys(repTargetsOverrides || {}).forEach(k => {
        if (k.endsWith(`_${nom}`)) delete repTargetsOverrides[k];
      });
      lsSet('korpo_rep_targets_v1', JSON.stringify(repTargetsOverrides));

      Object.keys(personalMonthlyTargets || {}).forEach(k => {
        if (k.startsWith(`${nom}_`)) delete personalMonthlyTargets[k];
      });
      lsSet('korpo_personal_monthly_targets_v1', JSON.stringify(personalMonthlyTargets));

      Object.keys(personalCommTargets || {}).forEach(k => {
        if (k.startsWith(`${nom}_`)) delete personalCommTargets[k];
      });
      lsSet('korpo_personal_comm_targets_v1', JSON.stringify(personalCommTargets));

      Object.keys(personalBonusPctTargets || {}).forEach(k => {
        if (k === nom || k.startsWith(`${nom}_`)) delete personalBonusPctTargets[k];
      });
      lsSet('korpo_personal_bonus_pct_v1', JSON.stringify(personalBonusPctTargets));

      if (sb) {
        try {
          await sb.from('kpi_hebdo').delete().eq('representant_nom', nom).eq('semaine_index', -1);
          await sb.from('kpi_hebdo').delete().eq('mois_commission', nom).eq('semaine_index', -7);
          await sb.from('taux_commission').delete().eq('representant_id', id);
        } catch (e) {}

        if (hasPastSales) {
          for (const v of matchingSales) {
            const curNote = String(v.note || '').trim();
            const taggedNote = /\[REP:/i.test(curNote) ? curNote : `${curNote} [REP:${nom}]`.trim();
            try {
              await sb.from('ventes').update({ representant_id: null, note: taggedNote }).eq('id', v.id);
            } catch (e) {}
          }
        }

        const { error } = await sb.from('representants').delete().eq('id', id);
        if (error) return toast(error.message, 'error');
      }

      syncAllKpiRepsFromState();
      toast(`${nom} retiré de l'équipe (ventes antérieures conservées et objectifs ajustés au prorata) ✓`);
      await loadAllData();
    };

    document.getElementById('btn-recalc-all-rates')?.addEventListener('click', async () => {
      if (!state.ventes.length) return toast('Aucune vente à recalculer.', 'error');
      const ok = await askConfirm(
        `Recalculer les ${state.ventes.length} ventes ?`,
        'Les taux et commissions seront mis à jour selon votre grille des taux actuelle. Les déductions HIT sont conservées; les mois clôturés et les ventes sans taux configuré ne sont pas touchés.'
      );
      if (!ok) return;

      const chronoVentes = [...state.ventes].sort((a, b) => {
        const cmpD = String(a.date_vente || '').localeCompare(String(b.date_vente || ''));
        if (cmpD !== 0) return cmpD;
        return String(a.created_at || a.id || '').localeCompare(String(b.created_at || b.id || ''));
      });
      const runningRepMonthVol = new Map();
      let updated = 0;
      for (const v of chronoVentes) {
        const ym = v.mois_commission || (v.date_vente ? v.date_vente.slice(0, 7) : currentMonthStr);
        const key = `${v.representant_id}_${ym}`;
        const priorVol = runningRepMonthVol.get(key) || 0;
        const eff = getEffectiveRatesWithTargetBonus(v.representant_id, v.entreprise_id, v.client_id, ym, v.id, priorVol);
        runningRepMonthVol.set(key, priorVol + Number(v.valeur || 0));

        const existingOv = saleBonusOverridesStore[String(v.id)];
        if (existingOv && (existingOv.customManual || existingOv.noBonus)) {
          continue;
        }
        // Mois clôturé : la base refuse la modification. Sans règle de taux : ne jamais mettre à 0.
        if (isMonthClosed(v.mois_commission) || !eff.hasRule) continue;

        const { tRep, tOli } = eff;
        // Déduction HIT : ce qui manquait par rapport à montant × taux d'origine reste déduit
        const isHit = isHitSale(v) || Boolean(existingOv?.isHit);
        const deduction = (comm, taux) => isHit ? Math.max(0, Math.round((Math.round(Number(v.valeur) * Number(taux || 0) * 100) / 100 - Number(comm || 0)) * 100) / 100) : 0;
        const cRep = Math.round((Number(v.valeur) * tRep - deduction(v.commission_rep, v.taux_rep_applique)) * 100) / 100;
        const cOli = Math.round((Number(v.valeur) * tOli - deduction(v.commission_olivier, v.taux_olivier_applique)) * 100) / 100;

        if (isHit) {
          await saveSaleBonusOverride(v.id, { ...existingOv, tRep, tOli, cRep, cOli, isHit: true });
        } else if (eff.bonusActive) {
          await saveSaleBonusOverride(v.id, { tRep, tOli, cRep, cOli });
        } else if (existingOv) {
          await saveSaleBonusOverride(v.id, null);
        }
        if (Number(v.taux_rep_applique) !== tRep || Number(v.taux_olivier_applique) !== tOli || Number(v.commission_rep) !== cRep || Number(v.commission_olivier) !== cOli) {
          const { error } = await sb.from('ventes').update({
            taux_rep_applique: tRep,
            taux_olivier_applique: tOli,
            commission_rep: cRep,
            commission_olivier: cOli
          }).eq('id', v.id);
          if (!error) updated++;
        }
      }
      toast(`${updated} vente(s) recalculée(s)`);
      await loadAllData();
    });

