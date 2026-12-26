// Supabase Edge Function : ententes (envoi et signature). Les règles sont dans coeur.js.
// Déployée avec verify_jwt = false : l'entreprise signe sans compte, avec le jeton de son lien.
// Les actions « envoyer » et « annuler » exigent la session d'un administrateur.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import webpush from "npm:web-push@3.6.7";
import { traiter } from "./coeur.js";

function serverKey(): string {
  try {
    const named = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}")["korpo_2026_12"];
    if (typeof named === "string" && named) return named;
  } catch (_e) { /* clé par défaut */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}
const FROM = Deno.env.get("KORPO_FROM_EMAIL") || "Korpo Solutions <commissions@korposolutions.com>";
const SITE = "https://ventes.korposolutions.com";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };

const base64 = (t: string) => btoa(Array.from(new TextEncoder().encode(t), (b) => String.fromCharCode(b)).join(""));

async function courriel(m: any): Promise<boolean> {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM, to: [m.to], subject: m.subject, html: m.html, attachments: (m.attachments || []).map((a: any) => ({ filename: a.filename, content: base64(a.contenu) })) }),
  });
  if (!res.ok) console.error("Resend", res.status, await res.text());
  return res.ok;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, serverKey(), { auth: { persistSession: false } });
  const ok = <T>(r: { data: T; error: any }) => { if (r.error) throw r.error; return r.data; };
  const db = {
    entreprise: async (id: string) => ok(await sb.from("entreprises").select("id, nom").eq("id", id).maybeSingle()),
    modeles: async () => ok(await sb.from("entente_modeles").select("*").order("ordre")) || [],
    entreprises: async () => ok(await sb.from("entreprises").select("id, nom")) || [],
    ajouterEntreprise: async (nom: string) => ok(await sb.from("entreprises").insert({ nom }).select("id, nom").single()),
    profil: async (nom: string) => (ok(await sb.from("korpo_store").select("value").eq("store", "partner_profiles").eq("owner", "shared").eq("item_key", nom).maybeSingle()) as any)?.value,
    enregistrerProfil: async (nom: string, value: any) => ok(await sb.from("korpo_store").upsert({ store: "partner_profiles", owner: "shared", item_key: nom, value, updated_at: new Date().toISOString() }, { onConflict: "store,item_key,owner" })),
    telephoneLead: async (id: string) => (ok(await sb.from("pipeline_leads").select("telephone").contains("entente_ids", JSON.stringify([String(id)])).limit(1)) as any[])?.[0]?.telephone,
    inserer: async (l: any) => ok(await sb.from("ententes").insert(l).select().single()),
    parJeton: async (h: string) => ok(await sb.from("ententes").select("*").eq("jeton_hash", h).maybeSingle()),
    maj: async (id: string, patch: any, depuis: string[]) => ok(await sb.from("ententes").update(patch).eq("id", id).in("statut", depuis).select().maybeSingle()),
    annulerAutres: async (entId: string | null, sauf: string, nom: string) => {
      const q = sb.from("ententes").update({ statut: "annulee" }).neq("id", sauf).in("statut", ["envoyee", "consultee"]);
      return ok(await (entId ? q.eq("entreprise_id", entId) : q.is("entreprise_id", null).eq("entreprise_nom", nom)));
    },
  };

  // Notification sur les appareils des administrateurs qui les ont activées
  const notifier = async (e: any) => {
    const publique = Deno.env.get("VAPID_PUBLIC_KEY"), privee = Deno.env.get("VAPID_PRIVATE_KEY");
    if (!publique || !privee) return;
    const chefs = ok(await sb.from("representants").select("id").eq("role", "admin")) as any[] || [];
    const abonnes = ok(await sb.from("push_subscriptions").select("id, subscription").in("representant_id", chefs.map((c) => c.id))) as any[] || [];
    webpush.setVapidDetails(Deno.env.get("VAPID_SUBJECT") || "mailto:admin@korposolutions.ca", publique, privee);
    const message = JSON.stringify({ title: "✍️ Entente signée", body: `${e.entreprise_nom} a signé l’entente.`, tag: `korpo-entente-${e.id}`, url: "./" });
    await Promise.allSettled(abonnes.map((a) => webpush.sendNotification(a.subscription, message)));
  };

  let admin: { nom: string; courriel: string } | null = null;
  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (jwt) {
    const { data } = await sb.auth.getUser(jwt);
    const email = String(data?.user?.email || "").toLowerCase();
    if (email) {
      const { data: reps } = await sb.from("representants").select("nom, courriel").eq("role", "admin");
      const moi = (reps || []).find((r: any) => String(r.courriel || "").toLowerCase() === email);
      if (moi) admin = { nom: moi.nom, courriel: email };
    }
  }

  let corps: any = null;
  try {
    const texte = await req.text();
    if (texte.length < 700000) corps = JSON.parse(texte);
  } catch (_e) { /* corps illisible */ }
  const r = await traiter(corps, {
    db, courriel, notifier, admin, site: SITE,
    ip: (req.headers.get("x-forwarded-for") || "").split(",")[0].trim(),
    agent: req.headers.get("user-agent") || "",
  });
  return new Response(JSON.stringify(r.corps), { status: r.statut, headers: { ...cors, "Content-Type": "application/json" } });
});
