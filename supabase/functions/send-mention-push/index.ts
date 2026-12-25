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
    if (fromCron && !["daily_rdv_reminder", "pipeline_lead"].includes(eventType)) return json({ ok: false, error: "Type d'envoi non autorisé." }, 403);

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

    // MODE 1 : rappel quotidien de 19 h : RDV non saisis (représentants) et tâches à faire (toute l'équipe)
    if (eventType === "daily_rdv_reminder") {
      const todayYmd = getMontrealDateYmd();
      const { data: reps, error: repsErr } = await sb.from("representants").select("id, nom, courriel, role");
      if (repsErr) throw repsErr;
      const { data: logs, error: logsErr } = await sb
        .from("korpo_store").select("item_key, value").eq("store", "daily_rdv_logs").like("item_key", `${todayYmd}__%`);
      if (logsErr) throw logsErr;
      const { data: taches, error: tachesErr } = await sb.from("korpo_store").select("owner, value").eq("store", "todo_tasks");
      if (tachesErr) throw tachesErr;

      const done = new Set<string>();
      (logs || []).forEach((row: any) => {
        const val = row.value as { booke?: number; rdv?: number; rep?: string } | null;
        const name = String(val?.rep || String(row.item_key || "").split("__")[1] || "").trim().toLowerCase();
        if (name && Number(val?.booke || 0) + Number(val?.rdv || 0) > 0) done.add(name);
      });

      // Les tâches sont attribuées au compte qui les a écrites (owner), jamais à un identifiant fourni par l'appareil
      const aFaire = new Map<string, string[]>();
      const comptes = new Map<string, string>();
      for (const row of (taches || []) as any[]) {
        const texte = String(row.value?.texte || "").trim();
        if (!texte || row.value?.fait) continue;
        const owner = String(row.owner || "");
        if (!comptes.has(owner)) {
          const { data } = await sb.auth.admin.getUserById(owner);
          const email = String(data?.user?.email || "").trim().toLowerCase();
          const rep = (reps || []).find((r: any) => String(r.courriel || "").trim().toLowerCase() === email);
          comptes.set(owner, email && rep ? String(rep.id) : "");
        }
        const repId = comptes.get(owner)!;
        if (repId) aFaire.set(repId, [...(aFaire.get(repId) || []), texte]);
      }

      const sansRdv = new Set((reps || [])
        .filter((r: any) => r.role !== "admin" && r.nom && !done.has(String(r.nom).trim().toLowerCase()))
        .map((r: any) => String(r.id)));
      const vises = [...new Set([...sansRdv, ...aFaire.keys()])];
      if (!vises.length) return json({ ok: true, sent: 0, message: "Rien à rappeler." });

      const { data: subs, error: subsErr } = await sb
        .from("push_subscriptions").select("id, subscription, representant_id, representant_nom").in("representant_id", vises);
      if (subsErr) throw subsErr;
      const sent = await sendAll(subs || [], (row) => {
        const id = String(row.representant_id);
        const prenom = String(row.representant_nom || "").split(" ")[0] || "Bonjour";
        const liste = aFaire.get(id) || [];
        const lignes: string[] = [];
        if (sansRdv.has(id)) lignes.push(`${prenom}, inscris tes RDV d'aujourd'hui dans Korpo.`);
        if (liste.length) {
          lignes.push(`À faire : ${liste.slice(0, 4).map((t) => t.slice(0, 60)).join(" · ")}${liste.length > 4 ? ` (+${liste.length - 4})` : ""}`);
        }
        return JSON.stringify({
          title: liste.length ? "📋 Rappel 19h — À faire" : "📅 Rappel 19h — Rendez-vous du jour",
          body: lignes.join("\n"),
          tag: `korpo-daily-rdv-${todayYmd}`,
          url: "./",
        });
      });
      return json({ ok: true, date: todayYmd, reminded: vises.length, sent });
    }

    // MODE 3 : un lead arrivé seul dans le Pipeline (inscription au CRM, essai qui achève, demande du site). Direction seulement.
    if (eventType === "pipeline_lead") {
      if (!fromCron) return json({ ok: false, error: "Type d'envoi non autorisé." }, 403);
      const { data: admins, error: adminErr } = await sb.from("representants").select("id").eq("role", "admin");
      if (adminErr) throw adminErr;
      const ids = (admins || []).map((r: any) => String(r.id));
      if (!ids.length) return json({ ok: true, sent: 0 });
      const { data: subs, error: subsErr } = await sb.from("push_subscriptions").select("id, subscription").in("representant_id", ids);
      if (subsErr) throw subsErr;
      const lead = /^[0-9a-f-]{36}$/.test(String(body.lead || "")) ? String(body.lead) : "";
      const sent = await sendAll(subs || [], () => JSON.stringify({
        title: String(body.titre || "Nouveau lead").slice(0, 80),
        body: String(body.texte || "").slice(0, 160),
        msgId: `lead-${lead}`,
        url: `./?lead=${lead}`,
      }));
      return json({ ok: true, sent });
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
