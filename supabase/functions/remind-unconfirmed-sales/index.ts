// Supabase Edge Function : remind-unconfirmed-sales
// Rappel push de fin de mois pour les ventes au dépôt non confirmé.
// Accès : tâche planifiée seulement (x-cron-secret).
import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import webpush from "npm:web-push@3.6.7";

// Clé secrète du serveur : la clé nommée « korpo_2026_12 », sinon celle fournie par défaut par Supabase.
function serverKey(): string {
  try {
    const named = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}")["korpo_2026_12"];
    if (typeof named === "string" && named) return named;
  } catch (_e) { /* format inattendu : clé par défaut */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}

const json = (obj: unknown, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json" } });

serve(async (req) => {
  try {
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, serverKey(), { auth: { persistSession: false } });

    const given = req.headers.get("x-cron-secret") || "";
    const { data: allowed, error: authErr } = given.length < 32
      ? { data: false, error: null }
      : await sb.rpc("korpo_verifier_secret_cron", { p: given });
    if (authErr || allowed !== true) return json({ ok: false, error: "Accès refusé." }, 403);

    webpush.setVapidDetails(
      Deno.env.get("VAPID_SUBJECT") || "mailto:admin@korposolutions.ca",
      Deno.env.get("VAPID_PUBLIC_KEY")!,
      Deno.env.get("VAPID_PRIVATE_KEY")!,
    );

    // Mois en cours au fuseau horaire du Québec
    const qcNow = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Toronto" }));
    const currentYm = `${qcNow.getFullYear()}-${String(qcNow.getMonth() + 1).padStart(2, "0")}`;

    const { data: sales, error: salesErr } = await sb
      .from("ventes")
      .select("id, representant_id, valeur, mois_commission, date_vente, clients(nom), entreprises(nom), representants(id, nom)")
      .eq("statut_depot", "a_confirmer")
      .eq("mois_commission", currentYm);
    if (salesErr) throw salesErr;
    if (!sales || sales.length === 0) return json({ ok: true, sent: 0, message: "Aucun dossier non confirmé." });

    const byRep = new Map<string, string[]>();
    for (const s of sales as any[]) {
      const repId = String(s.representant_id);
      const entNom = s.entreprises?.nom || "";
      const montant = new Intl.NumberFormat("fr-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 0 }).format(Number(s.valeur || 0));
      if (!byRep.has(repId)) byRep.set(repId, []);
      byRep.get(repId)!.push(`${s.clients?.nom || "Client"}${entNom ? ` (${entNom})` : ""} — ${montant}`);
    }

    const { data: subs, error: subsErr } = await sb
      .from("push_subscriptions")
      .select("id, representant_id, subscription")
      .in("representant_id", Array.from(byRep.keys()));
    if (subsErr) throw subsErr;

    let sent = 0;
    for (const row of (subs || []) as any[]) {
      const dossiers = byRep.get(String(row.representant_id));
      if (!dossiers || !row.subscription) continue;
      const preview = dossiers.slice(0, 3).join(", ") + (dossiers.length > 3 ? ` (+${dossiers.length - 3})` : "");
      try {
        await webpush.sendNotification(row.subscription, JSON.stringify({
          title: `⏳ Fin de mois demain — ${dossiers.length} dossier(s) non confirmé(s)`,
          body: `Dépôt à confirmer pour ${currentYm} : ${preview}. Ajoute la preuve avant la clôture !`,
          tag: `korpo-month-end-${currentYm}`,
          url: "./",
        }));
        sent++;
      } catch (err: any) {
        if (err?.statusCode === 404 || err?.statusCode === 410) await sb.from("push_subscriptions").delete().eq("id", row.id);
      }
    }
    return json({ ok: true, sent, repsNotified: byRep.size });
  } catch (error: unknown) {
    console.error(error);
    return json({ ok: false, error: "Erreur interne." }, 500);
  }
});
