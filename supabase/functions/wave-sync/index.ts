// Supabase Edge Function : wave-sync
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
      "Authorization": `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (!res.ok || json.errors) {
    throw new Error(json.errors?.[0]?.message || `Erreur HTTP Wave (${res.status})`);
  }
  return json.data;
}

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
    const bizData = await waveGraphQL(token, `
      query {
        businesses(page: 1, pageSize: 10) {
          edges { node { id name isClassicAccounting } }
        }
      }
    `);
    const businesses = (bizData?.businesses?.edges || []).map((e: any) => e.node);
    if (!businesses.length) throw new Error("Aucune entreprise trouvée sur ce compte Wave.");
    const businessId = body.businessId || businesses[0].id;

    if (action === "sync_invoices") {
      // 2. Récupérer les 50 dernières factures Wave avec leur statut (PAID, SENT, DRAFT, OVERDUE)
      const invData = await waveGraphQL(token, `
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
                  viewUrl
                  customer { id name }
                }
              }
            }
          }
        }
      `, { businessId });

      const invoices = (invData?.business?.invoices?.edges || []).map((e: any) => ({
        id: e.node.id,
        invoiceNumber: e.node.invoiceNumber || "",
        status: e.node.status || "",
        invoiceDate: e.node.invoiceDate || "",
        customerName: e.node.customer?.name || "",
        total: parseFloat(e.node.total?.value || "0"),
        amountPaid: parseFloat(e.node.amountPaid?.value || "0"),
        amountDue: parseFloat(e.node.amountDue?.value || "0"),
        viewUrl: e.node.viewUrl || "",
      }));

      return new Response(JSON.stringify({ ok: true, businesses, businessId, invoices }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "create_invoice") {
      // 3. Créer une facture brouillon dans Wave pour un partenaire Korpo (1 ligne par client)
      const { customerName, invoiceNumber, invoiceDate, title, description, amountHt, lineItems } = body;
      const custData = await waveGraphQL(token, `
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
      `, { businessId });

      const customers = (custData?.business?.customers?.edges || []).map((e: any) => e.node);
      let customer = customers.find((c: any) => c.name.toLowerCase().includes(String(customerName || "").toLowerCase()));
      if (!customer) {
        const createdCust = await waveGraphQL(token, `
          mutation($input: CustomerCreateInput!) {
            customerCreate(input: $input) {
              didSucceed
              customer { id name }
            }
          }
        `, { input: { businessId, name: customerName } });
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

      const createdInv = await waveGraphQL(token, `
        mutation($input: InvoiceCreateInput!) {
          invoiceCreate(input: $input) {
            didSucceed
            inputErrors { path message }
            invoice { id invoiceNumber viewUrl status }
          }
        }
      `, {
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

    throw new Error(`Action inconnue : ${action}`);
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err?.message || String(err) }), {
      status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
