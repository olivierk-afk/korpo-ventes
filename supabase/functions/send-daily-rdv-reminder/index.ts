// Supabase Edge Function : send-daily-rdv-reminder
// Désactivée : la tâche planifiée de 19 h appelle maintenant send-mention-push directement.
// Peut être supprimée dans Supabase > Edge Functions.
import { serve } from "https://deno.land/std@0.177.0/http/server.ts";

serve(() => new Response(JSON.stringify({ ok: false, error: "Fonction désactivée." }), {
  status: 410,
  headers: { "Content-Type": "application/json" },
}));
