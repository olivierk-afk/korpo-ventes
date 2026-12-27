// Supabase Edge Function : envoie un courriel à un lead du Pipeline, avec mise en forme et pièces jointes.
// Direction seulement. Le destinataire vient de la fiche, jamais de la demande ; les réponses vont à la personne qui envoie.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

function serverKey(): string {
  try {
    const named = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}")["korpo_2026_12"];
    if (typeof named === "string" && named) return named;
  } catch (_e) { /* clé par défaut */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}
const FROM = Deno.env.get("KORPO_FROM_EMAIL") || "Korpo Solutions <commissions@korposolutions.com>";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const repondre = (corps: unknown) => new Response(JSON.stringify(corps), { headers: { ...cors, "Content-Type": "application/json" } });

const echapper = (t: string) => t.replace(/&(?!(#\d+|[a-z]+);)/gi, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// Seules les balises de mise en forme sortent d'ici, sans attribut, sauf l'adresse d'un lien
function propre(html: string): string {
  return html.split(/(<[^<>]*>)/).map((morceau, i) => {
    if (!(i % 2)) return echapper(morceau);
    const [, fin = "", nom = "", reste = ""] = morceau.match(/^<(\/?)([a-z0-9]+)([^>]*)>$/i) || [];
    const balise = nom.toLowerCase();
    if (!["b", "strong", "i", "em", "u", "ul", "ol", "li", "a", "br", "div", "p"].includes(balise)) return "";
    const href = balise === "a" && !fin ? reste.match(/\shref="((?:https?:\/\/|mailto:)[^"<>]*)"/i)?.[1] : "";
    return `<${fin}${balise}${href ? ` href="${href}"` : ""}>`;
  }).join("");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, serverKey(), { auth: { persistSession: false } });
  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  const courriel = String((jwt && (await sb.auth.getUser(jwt)).data?.user?.email) || "").toLowerCase();
  const { data: chefs } = await sb.from("representants").select("nom, courriel").eq("role", "admin");
  const moi = (chefs || []).find((r: any) => String(r.courriel || "").toLowerCase() === courriel);
  if (!courriel || !moi) return repondre({ erreur: "Réservé à la direction." });
  // Une adresse Korpo écrit en son nom ; le domaine est celui que Resend connaît
  const de = courriel.endsWith("@korposolutions.com") ? `${String(moi.nom || "Korpo Solutions").replace(/[<>",]/g, "")} <${courriel}>` : FROM;

  let c: any;
  try {
    const texte = await req.text();
    if (texte.length > 7_500_000) return repondre({ erreur: "5 Mo de fichiers au maximum." });
    c = JSON.parse(texte);
  } catch (_e) { return repondre({ erreur: "Demande illisible." }); }
  const objet = String(c.objet || "").replace(/[\r\n]+/g, " ").trim().slice(0, 200), texte = String(c.texte || "").trim().slice(0, 5000);
  const pieces = Array.isArray(c.pieces) ? c.pieces : [];
  if (!objet || !texte) return repondre({ erreur: "Écrivez un objet et un message." });
  if (pieces.length > 5 || pieces.reduce((n: number, p: any) => n + String(p.base64 || "").length, 0) > 7_000_000) return repondre({ erreur: "5 fichiers et 5 Mo au maximum." });
  const { data: lead } = await sb.from("pipeline_leads").select("courriel, ne_pas_appeler").eq("id", String(c.lead || "")).eq("organisation", "korpo").maybeSingle();
  if (!lead?.courriel) return repondre({ erreur: "Cette fiche n’a pas de courriel." });
  if (lead.ne_pas_appeler) return repondre({ erreur: "Cette personne a demandé de ne plus être contactée." });

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: de, to: [lead.courriel], reply_to: courriel, subject: objet, text: texte,
      html: `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.55">${propre(String(c.html || "").slice(0, 40000)) || echapper(texte).replace(/\n/g, "<br>")}</div>`,
      attachments: pieces.map((p: any) => ({ filename: String(p.nom || "fichier").slice(0, 120), content: String(p.base64 || "") })),
    }),
  });
  if (!res.ok) { console.error("Resend", res.status, await res.text()); return repondre({ erreur: "Le courriel n’est pas parti." }); }
  return repondre({ ok: true });
});
