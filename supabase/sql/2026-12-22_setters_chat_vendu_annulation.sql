-- Annule 2026-12-22_setters_chat_vendu.sql. Le chat redevient fermé aux setters.
drop trigger if exists korpo_ventes_9_setter on public.ventes;
drop function if exists public.korpo_vente_marque_rdv();
alter policy pas_les_setters on public.kpi_hebdo using (not public.korpo_est_setter()) with check (not public.korpo_est_setter());
-- La colonne rdv_setter.vente_id et la fonction korpo_nom_cle peuvent rester : elles ne sont plus utilisées.
alter policy pas_les_setters on storage.objects using (not public.korpo_est_setter()) with check (not public.korpo_est_setter());
