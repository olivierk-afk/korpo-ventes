// Supabase Edge Function : send-mention-push
// Notifications push : mentions, ventes, téléphone rouge, rappels.
// Accès : comptes connectés de l'équipe (table representants) ou tâche planifiée (x-cron-secret).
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

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (obj: unknown, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

function getMontrealDateYmd(date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

// Membre de l'équipe qui appelle, ou null. La clé publique « anon » du site ne suffit pas.
async function getCaller(sb: any, req: Request): Promise<{ id: string; nom: string; role: string } | null> {
  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!jwt) return null;
  const { data, error } = await sb.auth.getUser(jwt);
  const email = String(data?.user?.email || "").trim().toLowerCase();
  if (error || !email) return null;
  const { data: reps, error: repErr } = await sb.from("representants").select("id,nom,courriel,role");
  if (repErr) return null;
  const me = (reps || []).find((r: any) => String(r.courriel || "").trim().toLowerCase() === email);
  return me ? { id: String(me.id), nom: String(me.nom || ""), role: String(me.role || "") } : null;
}

async function isCronRequest(sb: any, req: Request): Promise<boolean> {
  const given = req.headers.get("x-cron-secret") || "";
  if (given.length < 32) return false;
  const { data, error } = await sb.rpc("korpo_verifier_secret_cron", { p: given });
  return !error && data === true;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, serverKey(), { auth: { persistSession: false } });
    const fromCron = await isCronRequest(sb, req);
    const caller = fromCron ? null : await getCaller(sb, req);
    if (!fromCron && !caller) return json({ ok: false, error: "Connexion requise." }, 403);

    const body = await req.json().catch(() => ({}));
    const eventType = String(body.eventType || "mention");
    const isAdmin = caller?.role === "admin";
    if ((eventType === "daily_rdv_reminder" && !fromCron && !isAdmin) || (eventType === "month_end_reminder" && !isAdmin)) {
      return json({ ok: false, error: "Accès réservé à l'administrateur." }, 403);
    }
    if (fromCron && eventType !== "daily_rdv_reminder") return json({ ok: false, error: "Type d'envoi non autorisé." }, 403);

    webpush.setVapidDetails(
      Deno.env.get("VAPID_SUBJECT") || "mailto:admin@korposolutions.ca",
      Deno.env.get("VAPID_PUBLIC_KEY")!,
      Deno.env.get("VAPID_PRIVATE_KEY")!,
    );

    const sendAll = async (rows: any[], makePayload: (row: any) => string) => {
      let sent = 0;
      const expired: unknown[] = [];
      for (const row of rows) {
        try {
          await webpush.sendNotification(row.subscription, makePayload(row));
          sent++;
        } catch (err: unknown) {
          const code = (err as { statusCode?: number })?.statusCode;
          if (code === 404 || code === 410) expired.push(row.id);
        }
      }
      if (expired.length) await sb.from("push_subscriptions").delete().in("id", expired);
      return sent;
    };

    // MODE 1 : rappel quotidien de 19 h, seulement à ceux qui n'ont pas saisi leurs RDV du jour
    if (eventType === "daily_rdv_reminder") {
      const todayYmd = getMontrealDateYmd();
      const { data: reps, error: repsErr } = await sb.from("representants").select("id, nom, role").neq("role", "admin");
      if (repsErr) throw repsErr;
      const { data: logs, error: logsErr } = await sb
        .from("korpo_store").select("item_key, value").eq("store", "daily_rdv_logs").like("item_key", `${todayYmd}__%`);
      if (logsErr) throw logsErr;

      const done = new Set<string>();
      (logs || []).forEach((row: any) => {
        const val = row.value as { booke?: number; rdv?: number; rep?: string } | null;
        const name = String(val?.rep || String(row.item_key || "").split("__")[1] || "").trim().toLowerCase();
        if (name && Number(val?.booke || 0) + Number(val?.rdv || 0) > 0) done.add(name);
      });
      const missing = (reps || []).filter((r: any) => r.nom && !done.has(String(r.nom).trim().toLowerCase()));
      if (!missing.length) return json({ ok: true, sent: 0, message: "Tous les représentants ont déjà saisi leurs RDV." });

      const { data: subs, error: subsErr } = await sb
        .from("push_subscriptions").select("id, subscription, representant_nom").in("representant_id", missing.map((r: any) => r.id));
      if (subsErr) throw subsErr;
      const sent = await sendAll(subs || [], (row) => JSON.stringify({
        title: "📅 Rappel 19h — Rendez-vous du jour",
        body: `${String(row.representant_nom || "").split(" ")[0] || "Bonjour"}, n'oublie pas d'inscrire tes RDV bookés et réalisés aujourd'hui dans Korpo !`,
        tag: `korpo-daily-rdv-${todayYmd}`,
        url: "./",
      }));
      return json({ ok: true, date: todayYmd, remindedReps: missing.map((r: any) => r.nom), sent });
    }

    // MODE 2 : mentions, ventes, téléphone rouge, relance de fin de mois
    const mentionedNames: string[] = (Array.isArray(body.mentionedNames) ? body.mentionedNames : []).slice(0, 50).map(String);
    if (!mentionedNames.length) return json({ ok: true, sent: 0 });

    // L'auteur vient de la session, pas du message reçu : personne ne peut se faire passer pour un collègue
    const authorName = caller!.nom || "Équipe Korpo";
    const text = String(body.text || "");
    const msgId = String(body.msgId || Date.now()).slice(0, 120);
    const customTitle = eventType !== "mention" && body.customTitle ? String(body.customTitle).slice(0, 120) : null;

    const { data: allSubs, error: subErr } = await sb.from("push_subscriptions").select("id, representant_id, representant_nom, subscription");
    if (subErr) throw subErr;
    const targets = new Set(mentionedNames.map((n) => n.trim().toLowerCase()));
    const rows = (allSubs || []).filter((s: any) =>
      String(s.representant_id) !== caller!.id && targets.has(String(s.representant_nom || "").trim().toLowerCase()));

    const title = eventType === "red_phone" ? `☎️ TÉLÉPHONE ROUGE — ${authorName}` : customTitle || `💬 ${authorName} vous a mentionné`;
    const sent = await sendAll(rows, () => JSON.stringify({
      title,
      body: text.slice(0, 180),
      tag: `korpo-${eventType}-${msgId}`,
      msgId,
      url: "./",
    }));
    return json({ ok: true, sent });
  } catch (error: unknown) {
    console.error(error);
    return json({ ok: false, error: "Erreur interne." }, 500);
  }
});
