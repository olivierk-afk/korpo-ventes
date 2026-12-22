-- Remet les règles d'accès exactement comme avant 2026-12-22_regles_acces.sql.
-- Attention : rouvre aussi les accès trop larges. À utiliser seulement si l'app ne fonctionne plus.
begin;
set local lock_timeout = '3s';

create policy "Ecriture kpi_hebdo authentifies" on public.kpi_hebdo for all to authenticated
  using (true) with check (true);
create policy "Lecture kpi_hebdo authentifies" on public.kpi_hebdo for select to authenticated
  using (true);
create policy kpi_read_all on public.kpi_hebdo for select to authenticated
  using (true);
alter policy kpi_hebdo_select on public.kpi_hebdo
  using (is_korpo_admin() or semaine_index <> all (array[-3, -14]));
alter policy kpi_hebdo_delete on public.kpi_hebdo
  using (is_korpo_admin() or semaine_index = any (array[-4, -12]));

create policy korpo_store_read_all on public.korpo_store for select to authenticated
  using (owner = 'shared' or owner = (auth.uid())::text);
create policy korpo_store_select on public.korpo_store for select to authenticated
  using (owner = 'shared' or owner = (auth.uid())::text);

drop policy if exists korpo_proofs_admin_all on storage.objects;
create policy preuves_ventes_auth_select on storage.objects for select to authenticated
  using (bucket_id = 'preuves-ventes');
create policy preuves_ventes_auth_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'preuves-ventes');
create policy preuves_ventes_auth_update on storage.objects for update to authenticated
  using (bucket_id = 'preuves-ventes') with check (bucket_id = 'preuves-ventes');
create policy preuves_ventes_auth_delete on storage.objects for delete to authenticated
  using (bucket_id = 'preuves-ventes');
commit;
