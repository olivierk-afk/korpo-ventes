-- Annule 2026-12-22_setters.sql (efface aussi les rendez-vous saisis).
do $$
declare t text;
begin
  foreach t in array array['representants','entreprises','clients','taux_commission','ventes','kpi_hebdo','korpo_store','mois_clotures','push_subscriptions'] loop
    execute format('drop policy if exists pas_les_setters on public.%I', t);
  end loop;
end $$;
drop policy if exists pas_les_setters on storage.objects;
drop table if exists public.rdv_setter, public.offres_setter, public.setters;
drop function if exists public.korpo_rdv_setter_regles(), public.korpo_setter_id(), public.korpo_est_setter(), public.korpo_entreprises_setter();
