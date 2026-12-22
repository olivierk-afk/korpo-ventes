// Supabase Edge Function : send-monthly-statements (Version complète avec kilométrage)
// Déclenchée automatiquement chaque fin de mois (pg_cron) ou depuis le portail Korpo
// Secret requis : RESEND_API_KEY. L'envoi automatique est vérifié avec le secret du Vault (voir supabase/sql/2026-12-22_taches_planifiees.sql)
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

const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY")!;
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = serverKey();
const FROM_EMAIL = Deno.env.get("KORPO_FROM_EMAIL") || "Korpo Solutions <commissions@korposolutions.com>";

const fmtMoney = (n: number) =>
  new Intl.NumberFormat("fr-CA", { style: "currency", currency: "CAD" }).format(Number(n || 0));

const fmtMoney0 = (n: number) =>
  new Intl.NumberFormat("fr-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 0 }).format(Number(n || 0));

const fmtPct = (n: number) => `${(Number(n || 0) * 100).toFixed(2).replace(/\.00$/, "")} %`;

const escHtml = (s: any) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] || c));

// Vérifie côté serveur que l'appel vient d'un administrateur connecté (table representants).
// La clé publique « anon » du site ne suffit pas : il faut une vraie session.
async function isAdminRequest(req: Request): Promise<boolean> {
  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!jwt) return false;
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, serverKey(), { auth: { persistSession: false } });
  const { data, error } = await sb.auth.getUser(jwt);
  const email = String(data?.user?.email || "").trim().toLowerCase();
  if (error || !email) return false;
  const { data: admins, error: repErr } = await sb.from("representants").select("courriel").eq("role", "admin");
  if (repErr) return false;
  return (admins || []).some((r: any) => String(r.courriel || "").trim().toLowerCase() === email);
}
// Envoi automatique (pg_cron) : l'en-tête x-cron-secret est comparé au secret gardé dans le Vault de Supabase.
async function isCronRequest(req: Request): Promise<boolean> {
  const given = req.headers.get("x-cron-secret") || "";
  if (given.length < 32) return false;
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, serverKey(), { auth: { persistSession: false } });
  const { data, error } = await sb.rpc("korpo_verifier_secret_cron", { p: given });
  return !error && data === true;
}
serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" } });
  }

  try {
    const fromCron = await isCronRequest(req);
    if (!fromCron && !(await isAdminRequest(req))) {
      return new Response(JSON.stringify({ ok: false, error: "Accès réservé à l'administrateur." }), {
        status: 403, headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
      });
    }
    const body = await req.json().catch(() => ({}));
    const now = new Date();
    const defaultYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const targetYm = body.month || defaultYm;
    const confirmedOnly = Boolean(body.confirmedOnly);
    const customStatements = !fromCron && Array.isArray(body.statements) ? body.statements : null;

    let statementsToSend = customStatements;

    // Si appelé par le déclencheur automatique (cron), lire directement toutes les données dans Supabase
    if (!statementsToSend) {
      const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
      const [{ data: reps }, { data: ventes }, { data: entreprises }, { data: clients }, { data: kpiRows }, { data: mileageRows }] = await Promise.all([
        sb.from("representants").select("*"),
        sb.from("ventes").select("*").eq("mois_commission", targetYm),
        sb.from("entreprises").select("id,nom"),
        sb.from("clients").select("id,nom"),
        sb.from("kpi_hebdo").select("*").in("semaine_index", [-1, -7]),
        sb.from("korpo_store").select("item_key,value").eq("store", "rep_mileage_logs").eq("owner", "shared"),
      ]);

      const entMap = new Map((entreprises || []).map((e: any) => [String(e.id), e.nom]));
      const cliMap = new Map((clients || []).map((c: any) => [String(c.id), c.nom]));
      const allTrips = (mileageRows || []).map((r: any) => r.value).filter(Boolean);

      statementsToSend = (reps || []).map((rep: any) => {
        const isAdmin = rep.role === "admin";
        const repSales = (ventes || []).filter((v: any) => {
          if (!isAdmin && String(v.representant_id) !== String(rep.id)) return false;
          if (confirmedOnly && v.statut_depot !== "depot_recu") return false;
          return true;
        });

        const repTrips = allTrips
          .filter((tr: any) => tr && tr.ym === targetYm && (String(tr.repId) === String(rep.id) || tr.repNom === rep.nom))
          .sort((a: any, b: any) => String(a.date || "").localeCompare(String(b.date || "")));
        const totalKm = Math.round(repTrips.reduce((s: number, tr: any) => s + Number(tr.totalKm || 0), 0) * 10) / 10;

        const totalVentes = repSales.reduce((s: number, v: any) => s + Number(v.valeur || 0), 0);
        const confirmedSales = repSales.filter((v: any) => v.statut_depot === "depot_recu");
        const totalVentesConfirme = confirmedSales.reduce((s: number, v: any) => s + Number(v.valeur || 0), 0);

        const totalComm = repSales.reduce((s: number, v: any) => s + Number(isAdmin ? v.commission_olivier : v.commission_rep), 0);
        const totalCommConfirme = confirmedSales.reduce((s: number, v: any) => s + Number(isAdmin ? v.commission_olivier : v.commission_rep), 0);
        const totalPaye = repSales.filter((v: any) => v.statut_paiement === "paye").reduce((s: number, v: any) => s + Number(isAdmin ? v.commission_olivier : v.commission_rep), 0);

        // Récupérer l'objectif mensuel du représentant
        const tRow = (kpiRows || []).find((r: any) => Number(r.semaine_index) === -1 && r.representant_nom === rep.nom && r.mois_commission === targetYm)
          || (kpiRows || []).find((r: any) => Number(r.semaine_index) === -1 && r.representant_nom === rep.nom && r.mois_commission === "ALL");
        const salesTarget = tRow && Number(tRow.booke) > 0 ? Number(tRow.booke) : 150000;
        const targetPct = salesTarget > 0 ? Math.round((totalVentes / salesTarget) * 100) : 0;

        const dossiers = repSales.map((v: any) => {
          const rawNote = String(v.note || "");
          const typeKpi = rawNote.toUpperCase().includes("[SUIVI]") ? "SUIVI" : "OTS";
          const cleanNote = rawNote.replace(/^\[(OTS|SUIVI)\]\s*/i, "").trim();
          return {
            date: v.date_vente,
            entreprise: entMap.get(String(v.entreprise_id)) || "—",
            client: cliMap.get(String(v.client_id)) || "—",
            typeKpi,
            valeur: Number(v.valeur || 0),
            taux: Number(isAdmin ? v.taux_olivier_applique : v.taux_rep_applique),
            commission: Number(isAdmin ? v.commission_olivier : v.commission_rep),
            depot: v.statut_depot === "depot_recu" ? "Confirmé" : "À confirmer",
            paiement: v.statut_paiement === "paye" ? "Payé" : "À payer",
            note: cleanNote,
          };
        });

        // Répartition par entreprise partenaire
        const byEntMap = new Map<string, { entreprise: string; count: number; ventes: number; comm: number }>();
        for (const d of dossiers) {
          const cur = byEntMap.get(d.entreprise) || { entreprise: d.entreprise, count: 0, ventes: 0, comm: 0 };
          cur.count += 1;
          cur.ventes += d.valeur;
          cur.comm += d.commission;
          byEntMap.set(d.entreprise, cur);
        }

        return {
          nom: rep.nom,
          courriel: rep.courriel,
          mois: targetYm,
          confirmedOnly,
          nbDossiers: dossiers.length,
          nbConfirmes: confirmedSales.length,
          nbOts: dossiers.filter((d: any) => d.typeKpi === "OTS").length,
          nbSuivi: dossiers.filter((d: any) => d.typeKpi === "SUIVI").length,
          totalVentes,
          totalVentesConfirme,
          totalComm,
          totalCommConfirme,
          totalPaye,
          soldeAVerser: Math.max(0, totalComm - totalPaye),
          soldeConfirmeAVerser: Math.max(0, totalCommConfirme - totalPaye),
          totalKm,
          trajets: repTrips,
          salesTarget,
          targetPct,
          parEntreprise: Array.from(byEntMap.values()).sort((a, b) => b.ventes - a.ventes),
          dossiers,
        };
      }).filter((st: any) => st.courriel && (st.dossiers.length > 0 || st.trajets.length > 0));
    }

    const csvEsc = (v: any) => {
      let s = String(v ?? "");
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
      return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const toBase64Utf8 = (str: string) => {
      const bytes = new TextEncoder().encode("\uFEFF" + str);
      let bin = "";
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      return btoa(bin);
    };

    let sentCount = 0;
    for (const st of statementsToSend || []) {
      if (!st.courriel) continue;

      const dossiers = Array.isArray(st.dossiers) ? st.dossiers : [];
      const slugNom = String(st.nom || "rep").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-");
      const invDate = new Date().toISOString().slice(0, 10);
      const edgeSeqObj: Record<string, number> = { MaClim: 107, MonSpray: 113, Toitex: 115, ...(body.companySeqMap || {}) };
      const edgeCompMap = new Map<string, string>();
      const fmtCompPrefix = (c: string) => { const s = String(c || "Korpo").replace(/[^A-Za-z0-9]/g, "") || "Korpo"; return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase(); };
      const waveCsv = st.waveCsvContent || [
        "Customer Name,Invoice Number,Invoice Date,Due Date,Item Name,Description,Quantity,Unit Price,Memo",
        ...[...dossiers].sort((a: any, b: any) => String(a.entreprise || "").localeCompare(String(b.entreprise || ""), "fr") || String(a.date || "").localeCompare(String(b.date || ""))).map((d: any) => {
          const customerCompany = d.entreprise || "Korpo Solutions";
          if (!edgeCompMap.has(customerCompany)) { const nxt = Number(edgeSeqObj[customerCompany] ?? 100) + 1; edgeSeqObj[customerCompany] = nxt; edgeCompMap.set(customerCompany, `${fmtCompPrefix(customerCompany)}${nxt}`); }
          const invNum = edgeCompMap.get(customerCompany)!;
          const desc = `${d.client}${d.note ? " (" + d.note + ")" : ""}`.replace(/[\t\r\n]+/g, " ");
          return [csvEsc(customerCompany), csvEsc(invNum), csvEsc(invDate), csvEsc(invDate), csvEsc("Commission sur vente"), csvEsc(desc), "1", Number(d.commission || 0).toFixed(2), csvEsc(`Facture mois de ${st.mois || targetYm}`)].join(",");
        })
      ].join("\n");
      const waveFilename = st.waveCsvFilename || `facture-wave-${slugNom}-${st.mois || targetYm}.csv`;
      const attachments = dossiers.length > 0 ? [{ filename: waveFilename, content: toBase64Utf8(waveCsv) }] : [];
      const parEnt = Array.isArray(st.parEntreprise) ? st.parEntreprise : [];
      const nbDossiers = st.nbDossiers ?? dossiers.length;
      const nbConfirmes = st.nbConfirmes ?? dossiers.filter((d: any) => String(d.depot).toLowerCase().includes("confirm") || String(d.depot).toLowerCase().includes("reçu")).length;
      const nbOts = st.nbOts ?? dossiers.filter((d: any) => d.typeKpi === "OTS").length;
      const nbSuivi = st.nbSuivi ?? dossiers.filter((d: any) => d.typeKpi === "SUIVI").length;
      const totVentesConf = st.totalVentesConfirme ?? st.totalVentes;
      const totCommConf = st.totalCommConfirme ?? st.totalComm;
      const soldeConf = st.soldeConfirmeAVerser ?? st.soldeAVerser;
      const salesTarget = Number(st.salesTarget || 0);
      const targetPct = Number(st.targetPct || 0);
      const resteTarget = Math.max(0, salesTarget - Number(st.totalVentes || 0));

      const entRowsHtml = parEnt.map((e: any) => `
        <tr>
          <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-weight:700;color:#0f172a;">${escHtml(e.entreprise)}</td>
          <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:center;color:#475569;">${e.count}</td>
          <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:600;">${fmtMoney(e.ventes)}</td>
          <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:700;color:#059669;">${fmtMoney(e.comm)}</td>
        </tr>
      `).join("");

      const rowsHtml = dossiers.map((d: any) => {
        const isDepotOk = String(d.depot).toLowerCase().includes("confirm") || String(d.depot).toLowerCase().includes("reçu");
        const isPaye = String(d.paiement).toLowerCase() === "payé";
        const depotBadge = isDepotOk
          ? `<span style="display:inline-block;padding:2px 8px;border-radius:999px;background:#ecfdf5;color:#065f46;font-size:11px;font-weight:700;">✓ Confirmé</span>`
          : `<span style="display:inline-block;padding:2px 8px;border-radius:999px;background:#fffbeb;color:#92400e;font-size:11px;font-weight:700;">⏳ À confirmer</span>`;
        const payeBadge = isPaye
          ? `<span style="display:inline-block;padding:2px 8px;border-radius:999px;background:#eef2ff;color:#3730a3;font-size:11px;font-weight:700;">Payé</span>`
          : `<span style="display:inline-block;padding:2px 8px;border-radius:999px;background:#f1f5f9;color:#475569;font-size:11px;font-weight:600;">À payer</span>`;
        const typeTag = d.typeKpi
          ? `<span style="display:inline-block;padding:1px 6px;border-radius:4px;background:${d.typeKpi === "SUIVI" ? "#f3e8ff" : "#e0f2fe"};color:${d.typeKpi === "SUIVI" ? "#6b21a8" : "#0369a1"};font-size:10px;font-weight:700;margin-left:4px;">${escHtml(d.typeKpi)}</span>`
          : "";
        const noteLine = d.note ? `<div style="font-size:11px;color:#64748b;margin-top:2px;">Note : ${escHtml(d.note)}</div>` : "";
        const tauxCol = d.taux ? fmtPct(d.taux) : "—";

        return `
          <tr>
            <td style="padding:9px 8px;border-bottom:1px solid #e2e8f0;white-space:nowrap;color:#334155;">${escHtml(d.date)}</td>
            <td style="padding:9px 8px;border-bottom:1px solid #e2e8f0;font-weight:700;color:#0f172a;">${escHtml(d.entreprise)}${typeTag}</td>
            <td style="padding:9px 8px;border-bottom:1px solid #e2e8f0;color:#0f172a;"><strong>${escHtml(d.client)}</strong>${noteLine}</td>
            <td style="padding:9px 8px;border-bottom:1px solid #e2e8f0;text-align:right;white-space:nowrap;">${fmtMoney(d.valeur)}</td>
            <td style="padding:9px 8px;border-bottom:1px solid #e2e8f0;text-align:right;white-space:nowrap;color:#64748b;">${tauxCol}</td>
            <td style="padding:9px 8px;border-bottom:1px solid #e2e8f0;text-align:right;white-space:nowrap;font-weight:800;color:#059669;">${fmtMoney(d.commission)}</td>
            <td style="padding:9px 8px;border-bottom:1px solid #e2e8f0;text-align:center;white-space:nowrap;">${depotBadge}</td>
            <td style="padding:9px 8px;border-bottom:1px solid #e2e8f0;text-align:center;white-space:nowrap;">${payeBadge}</td>
          </tr>
        `;
      }).join("");

      const targetSectionHtml = salesTarget > 0 ? `
        <div style="margin:18px 0;padding:14px 16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;">
          <table style="width:100%;border-collapse:collapse;">
            <tr>
              <td style="font-size:12px;font-weight:700;color:#1e293b;">🎯 Progression objectif mensuel (${fmtMoney0(st.totalVentes)} / ${fmtMoney0(salesTarget)})</td>
              <td style="text-align:right;font-size:13px;font-weight:800;color:${targetPct >= 100 ? "#059669" : "#4f46e5"};">${targetPct} %</td>
            </tr>
          </table>
          <div style="margin-top:8px;width:100%;height:10px;background:#e2e8f0;border-radius:999px;overflow:hidden;">
            <div style="height:10px;width:${Math.min(100, targetPct)}%;background:${targetPct >= 100 ? "#10b981" : "#4f46e5"};border-radius:999px;"></div>
          </div>
          <div style="margin-top:6px;font-size:11px;color:#475569;">
            ${targetPct >= 100
              ? `🔥 Objectif mensuel dépassé de + ${fmtMoney(Number(st.totalVentes || 0) - salesTarget)} !`
              : `Écart restant avant l'objectif : ${fmtMoney(resteTarget)}`}
          </div>
        </div>
      ` : "";

      const htmlEmail = `
        <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:760px;margin:0 auto;color:#0f172a;background:#ffffff;">
          <div style="background:linear-gradient(135deg,#0f172a 0%,#1e1b4b 100%);color:#fff;padding:24px 28px;border-radius:14px 14px 0 0;">
            <div style="font-size:11px;text-transform:uppercase;letter-spacing:1.2px;color:#a5b4fc;font-weight:700;">Korpo Solutions — Portail Ventes & Commissions</div>
            <h2 style="margin:6px 0 0;font-size:21px;font-weight:800;">Relevé mensuel détaillé — ${escHtml(st.mois)}</h2>
            <p style="margin:6px 0 0;font-size:13px;color:#cbd5e1;">Bonjour <strong>${escHtml(st.nom)}</strong>, voici le bilan complet de vos ventes, dépôts et commissions pour la période.</p>
          </div>

          <div style="padding:24px 28px;border:1px solid #e2e8f0;border-top:none;border-radius:0 0 14px 14px;">
            <!-- 4 CARTES RÉCAPITULATIVES -->
            <table style="width:100%;border-collapse:separate;border-spacing:8px;margin:0 -8px 14px;">
              <tr>
                <td style="width:25%;padding:12px 14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;vertical-align:top;">
                  <div style="font-size:11px;color:#64748b;font-weight:600;">Volume vendu</div>
                  <div style="font-size:16px;font-weight:800;color:#0f172a;margin-top:4px;">${fmtMoney(st.totalVentes)}</div>
                  <div style="font-size:11px;color:#059669;margin-top:4px;">Confirmé : ${fmtMoney(totVentesConf)}</div>
                </td>
                <td style="width:25%;padding:12px 14px;background:#ecfdf5;border:1px solid #a7f3d0;border-radius:10px;vertical-align:top;">
                  <div style="font-size:11px;color:#065f46;font-weight:600;">Total commissions</div>
                  <div style="font-size:16px;font-weight:800;color:#059669;margin-top:4px;">${fmtMoney(st.totalComm)}</div>
                  <div style="font-size:11px;color:#065f46;margin-top:4px;">Confirmé : ${fmtMoney(totCommConf)}</div>
                </td>
                <td style="width:25%;padding:12px 14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;vertical-align:top;">
                  <div style="font-size:11px;color:#64748b;font-weight:600;">Déjà versé</div>
                  <div style="font-size:16px;font-weight:800;color:#334155;margin-top:4px;">${fmtMoney(st.totalPaye)}</div>
                  <div style="font-size:11px;color:#64748b;margin-top:4px;">${nbConfirmes}/${nbDossiers} dépôts reçus</div>
                </td>
                <td style="width:25%;padding:12px 14px;background:#eef2ff;border:1px solid #c7d2fe;border-radius:10px;vertical-align:top;">
                  <div style="font-size:11px;color:#3730a3;font-weight:600;">Solde à verser</div>
                  <div style="font-size:16px;font-weight:800;color:#4338ca;margin-top:4px;">${fmtMoney(st.soldeAVerser)}</div>
                  <div style="font-size:11px;color:#4338ca;margin-top:4px;">Dont confirmé : ${fmtMoney(soldeConf)}</div>
                </td>
              </tr>
            </table>

            <!-- INDICATEURS ACTIVITÉ -->
            <div style="padding:10px 14px;background:#f1f5f9;border-radius:8px;font-size:12px;color:#334155;margin-bottom:16px;">
              <strong>Activité du mois :</strong> ${nbDossiers} dossier(s) signé(s) • <strong>${nbOts} OTS</strong> / <strong>${nbSuivi} Suivi</strong> • <strong>${nbConfirmes} dépôt(s) confirmé(s)</strong>${Number(st.totalKm || 0) > 0 ? ` • <strong>🧭 ${Number(st.totalKm).toLocaleString("fr-CA", { maximumFractionDigits: 1 })} km parcourus</strong>` : ""}
            </div>

            ${targetSectionHtml}

            ${parEnt.length > 0 ? `
              <h3 style="margin:20px 0 8px;font-size:13px;text-transform:uppercase;letter-spacing:0.6px;color:#334155;">Répartition par entreprise partenaire</h3>
              <table style="width:100%;border-collapse:collapse;font-size:12px;margin-bottom:20px;border:1px solid #e2e8f0;">
                <thead>
                  <tr style="background:#f8fafc;color:#475569;text-align:left;border-bottom:1px solid #e2e8f0;">
                    <th style="padding:8px 10px;">Entreprise</th>
                    <th style="padding:8px 10px;text-align:center;">Dossiers</th>
                    <th style="padding:8px 10px;text-align:right;">Volume ventes</th>
                    <th style="padding:8px 10px;text-align:right;">Commissions</th>
                  </tr>
                </thead>
                <tbody>${entRowsHtml}</tbody>
              </table>
            ` : ""}

            ${dossiers.length > 0 ? `<h3 style="margin:20px 0 8px;font-size:13px;text-transform:uppercase;letter-spacing:0.6px;color:#334155;">Détail ligne par ligne de vos dossiers</h3>
            <table style="width:100%;border-collapse:collapse;font-size:12px;border:1px solid #e2e8f0;">
              <thead>
                <tr style="background:#0f172a;color:#f8fafc;text-align:left;">
                  <th style="padding:9px 8px;">Date</th>
                  <th style="padding:9px 8px;">Entreprise</th>
                  <th style="padding:9px 8px;">Client</th>
                  <th style="padding:9px 8px;text-align:right;">Vente</th>
                  <th style="padding:9px 8px;text-align:right;">Taux</th>
                  <th style="padding:9px 8px;text-align:right;">Commission</th>
                  <th style="padding:9px 8px;text-align:center;">Dépôt</th>
                  <th style="padding:9px 8px;text-align:center;">Paiement</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
              <tfoot>
                <tr style="background:#f8fafc;font-weight:800;border-top:2px solid #cbd5e1;">
                  <td colspan="3" style="padding:10px 8px;color:#0f172a;">TOTAL (${nbDossiers} dossier(s))</td>
                  <td style="padding:10px 8px;text-align:right;color:#0f172a;">${fmtMoney(st.totalVentes)}</td>
                  <td style="padding:10px 8px;"></td>
                  <td style="padding:10px 8px;text-align:right;color:#059669;">${fmtMoney(st.totalComm)}</td>
                  <td colspan="2" style="padding:10px 8px;text-align:right;color:#4338ca;">Solde : ${fmtMoney(st.soldeAVerser)}</td>
                </tr>
              </tfoot>
            </table>` : ""}

            ${Array.isArray(st.trajets) && st.trajets.length > 0 ? `
              <h3 style="margin:22px 0 8px;font-size:13px;text-transform:uppercase;letter-spacing:0.6px;color:#334155;">🧭 Registre kilométrage & adresses visitées (${Number(st.totalKm || 0).toLocaleString("fr-CA", { maximumFractionDigits: 1 })} km)</h3>
              <table style="width:100%;border-collapse:collapse;font-size:12px;margin-bottom:18px;border:1px solid #e2e8f0;">
                <thead>
                  <tr style="background:#f0f9ff;color:#0369a1;text-align:left;border-bottom:1px solid #bae6fd;">
                    <th style="padding:8px 10px;">Date</th>
                    <th style="padding:8px 10px;">Itinéraire complet (Départ → Arrêts)</th>
                    <th style="padding:8px 10px;text-align:right;">Distance</th>
                  </tr>
                </thead>
                <tbody>
                  ${st.trajets.map((tr: any) => `
                    <tr>
                      <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;white-space:nowrap;vertical-align:top;">${escHtml(tr.date)}</td>
                      <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;color:#334155;"><strong>Départ :</strong> ${escHtml(tr.depart)} → ${(tr.arrets || []).map((a: any) => escHtml(a)).join(" → ")}${tr.retour ? ` → <em>Retour (${escHtml(tr.depart)})</em>` : ""}</td>
                      <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:700;color:#0369a1;white-space:nowrap;vertical-align:top;">${Number(tr.totalKm || 0).toLocaleString("fr-CA", { maximumFractionDigits: 1 })} km</td>
                    </tr>
                  `).join("")}
                </tbody>
              </table>
            ` : ""}

            ${dossiers.length > 0 ? `<div style="margin:18px 0 0;padding:12px 14px;background:#ecfdf5;border:1px solid #a7f3d0;border-radius:10px;font-size:12px;color:#065f46;"><strong>📎 Pièce jointe Wave Accounting :</strong> Le fichier <code>${escHtml(waveFilename)}</code> est joint à ce courriel. Importez-le directement dans <strong>Wave &gt; Ventes &gt; Factures &gt; Importer</strong> pour créer automatiquement votre facture avec une ligne par vente.</div>` : ""}
            <p style="margin:16px 0 0;font-size:11px;color:#64748b;text-align:center;">
              Relevé généré automatiquement par le portail <strong>Korpo Solutions</strong> • <a href="https://ventes.korposolutions.com" style="color:#4f46e5;text-decoration:none;">ventes.korposolutions.com</a>
            </p>
          </div>
        </div>
      `;

      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: FROM_EMAIL,
          to: [st.courriel],
          subject: `Relevé complet ventes & commissions — ${st.mois} | Korpo Solutions`,
          html: htmlEmail,
          attachments,
        }),
      });
      if (res.ok) sentCount++;
    }

    return new Response(JSON.stringify({ ok: true, sentCount }), {
      headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ ok: false, error: err.message }), {
      status: 500,
      headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
    });
  }
});
