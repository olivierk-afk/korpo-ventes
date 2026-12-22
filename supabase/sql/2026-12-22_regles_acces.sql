-- Resserre les règles d'accès (RLS). Ne modifie et ne supprime aucune donnée.
-- Annulation : 2026-12-22_regles_acces_annulation.sql
begin;
set local lock_timeout = '3s';

-- KPI, objectifs, chat : fin de l'accès complet pour tout compte connecté
drop policy if exists "Ecriture kpi_hebdo authentifies" on public.kpi_hebdo;
drop policy if exists "Lecture kpi_hebdo authentifies" on public.kpi_hebdo;
drop policy if exists kpi_read_all on public.kpi_hebdo;
alter policy kpi_hebdo_select on public.kpi_hebdo
  using (is_korpo_admin() or semaine_index <> -3);
alter policy kpi_hebdo_delete on public.kpi_hebdo
  using (is_korpo_admin() or semaine_index in (-4, -5, -12));

-- Dépenses, paiements partenaires, profils : administrateur seulement
drop policy if exists korpo_store_read_all on public.korpo_store;
drop policy if exists korpo_store_select on public.korpo_store;

-- Preuves de vente : chacun son dossier, l'administrateur voit tout
create policy korpo_proofs_admin_all on storage.objects for all to authenticated
  using (bucket_id = 'preuves-ventes' and is_korpo_admin())
  with check (bucket_id = 'preuves-ventes' and is_korpo_admin());
drop policy if exists preuves_ventes_auth_select on storage.objects;
drop policy if exists preuves_ventes_auth_insert on storage.objects;
drop policy if exists preuves_ventes_auth_update on storage.objects;
drop policy if exists preuves_ventes_auth_delete on storage.objects;
commit;
