-- Un représentant ne peut plus modifier les trajets des autres ni les ajustements de commission.
-- Ajoute seulement des règles « restrictives » (elles s'ajoutent aux règles actuelles, sans les remplacer).
-- Ne modifie et ne supprime aucune donnée. L'administrateur n'est pas touché.
-- Annulation : 2026-12-22_droits_representants_annulation.sql
begin;
set local lock_timeout = '3s';

-- Trajet du représentant connecté (identifiant ET nom : le relevé mensuel associe les trajets par l'un ou l'autre)
create or replace function public.korpo_trajet_a_moi(v jsonb)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select exists (select 1 from public.representants r
                 where r.id::text = public.korpo_my_rep_id()
                   and v ->> 'repId' = r.id::text
                   and coalesce(v ->> 'repNom', '') in ('', r.nom));
$function$;

-- Ajustement accepté d'un représentant : sa propre vente, avec exactement les montants déjà enregistrés sur la vente
create or replace function public.korpo_ajustement_conforme(p_vente text, o jsonb)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select exists (
    select 1 from public.ventes s
     where s.id::text = p_vente
       and s.representant_id::text = public.korpo_my_rep_id()
       and abs((o ->> 'cRep')::numeric - coalesce(s.commission_rep, 0)) <= 0.011
       and abs((o ->> 'cOli')::numeric - coalesce(s.commission_olivier, 0)) <= 0.011
       and abs((o ->> 'tRep')::numeric - coalesce(s.taux_rep_applique, 0)) <= 0.00001
       and abs((o ->> 'tOli')::numeric - coalesce(s.taux_olivier_applique, 0)) <= 0.00001
  );
$function$;

revoke all on function public.korpo_trajet_a_moi(jsonb) from public, anon;
revoke all on function public.korpo_ajustement_conforme(text, jsonb) from public, anon;
grant execute on function public.korpo_trajet_a_moi(jsonb) to authenticated;
grant execute on function public.korpo_ajustement_conforme(text, jsonb) to authenticated;

-- ---------- korpo_store : trajets et ajustements ----------
create policy rep_limite_ajout on public.korpo_store as restrictive for insert to authenticated
  with check (public.korpo_is_admin() or case store
    when 'rep_mileage_logs'     then public.korpo_trajet_a_moi(value)
    when 'sale_bonus_overrides' then coalesce(public.korpo_ajustement_conforme(item_key, value), false)
    else true end);

create policy rep_limite_modif on public.korpo_store as restrictive for update to authenticated
  using (public.korpo_is_admin() or case store
    when 'rep_mileage_logs'     then public.korpo_trajet_a_moi(value)
    when 'sale_bonus_overrides' then public.korpo_owns_sale(item_key)
    else true end)
  with check (public.korpo_is_admin() or case store
    when 'rep_mileage_logs'     then public.korpo_trajet_a_moi(value)
    when 'sale_bonus_overrides' then coalesce(public.korpo_ajustement_conforme(item_key, value), false)
    else true end);

create policy rep_limite_suppression on public.korpo_store as restrictive for delete to authenticated
  using (public.korpo_is_admin() or case store
    when 'rep_mileage_logs'     then public.korpo_trajet_a_moi(value)
    when 'sale_bonus_overrides' then public.korpo_owns_sale(item_key)
    else true end);

-- ---------- kpi_hebdo, index -4 : la deuxième copie des ajustements (celle que l'app relit) ----------
create policy rep_limite_ajout on public.kpi_hebdo as restrictive for insert to authenticated
  with check (public.korpo_is_admin() or case when semaine_index = -4
    then coalesce(public.korpo_ajustement_conforme(mois_commission::text, representant_nom::jsonb), false)
    else true end);

create policy rep_limite_modif on public.kpi_hebdo as restrictive for update to authenticated
  using (public.korpo_is_admin() or case when semaine_index = -4
    then public.korpo_owns_sale(mois_commission::text) else true end)
  with check (public.korpo_is_admin() or case when semaine_index = -4
    then coalesce(public.korpo_ajustement_conforme(mois_commission::text, representant_nom::jsonb), false)
    else true end);

create policy rep_limite_suppression on public.kpi_hebdo as restrictive for delete to authenticated
  using (public.korpo_is_admin() or case when semaine_index = -4
    then public.korpo_owns_sale(mois_commission::text) else true end);

commit;
