-- Protection des données entre collègues.
-- Un représentant ne voit plus les clients, commissions, taux, notes et trajets des autres,
-- et ne peut plus modifier ni supprimer leurs messages du clavardage.
-- Il voit toujours les montants des ventes confirmées de l'équipe (classement, tableau KPI).
-- Ne modifie aucune donnée. L'administrateur n'est pas touché.
-- ORDRE : publier d'abord l'application (elle marche avec ou sans ce script), puis exécuter ce script.
-- Annulation : 2026-12-22_protection_donnees_annulation.sql
begin;
set local lock_timeout = '3s';

-- 1) Ventes de l'équipe sans colonnes confidentielles. Mêmes lignes qu'avant : toutes pour l'admin,
--    les siennes et les ventes confirmées des autres pour un représentant.
create or replace function public.korpo_ventes_equipe()
returns table (id uuid, representant_id uuid, entreprise_id uuid, valeur numeric, date_vente date,
               mois_commission text, statut_depot text, note text, created_at timestamptz)
language sql
stable
security definer
set search_path to 'public'
as $function$
  select v.id, v.representant_id, v.entreprise_id, v.valeur, v.date_vente, v.mois_commission, v.statut_depot,
         case when public.korpo_is_admin() or v.representant_id::text = public.korpo_my_rep_id() then v.note
              -- vente d'un collègue : seulement les étiquettes utiles aux statistiques, jamais le texte libre
              else (select string_agg(m[1], ' ') from regexp_matches(v.note, '(\[(?:OTS|SUIVI|SANSDEPOT|REP:[^\]]*|ENT:[^\]]*)\])', 'gi') m)
         end,
         v.created_at
    from public.ventes v
   where public.korpo_my_rep_id() is not null
     and (public.korpo_is_admin() or v.representant_id::text = public.korpo_my_rep_id() or v.statut_depot = 'depot_recu');
$function$;

-- 2) Client à partir de son nom, sans donner accès à la liste des clients
create or replace function public.korpo_client(p_nom text, p_entreprise uuid)
returns table (id uuid, nom text, entreprise_id uuid)
language plpgsql
security definer
set search_path to 'public'
as $function$
#variable_conflict use_column
declare v_nom text := trim(coalesce(p_nom, ''));
begin
  if public.korpo_my_rep_id() is null or v_nom = '' then
    raise exception 'Accès refusé ou nom de client vide.';
  end if;
  return query select c.id, c.nom, c.entreprise_id from public.clients c
    where c.entreprise_id = p_entreprise and lower(trim(c.nom)) = lower(v_nom) limit 1;
  if not found then
    insert into public.clients (nom, entreprise_id) values (v_nom, p_entreprise) on conflict do nothing;
    return query select c.id, c.nom, c.entreprise_id from public.clients c
      where c.entreprise_id = p_entreprise and c.nom = v_nom limit 1;
  end if;
end;
$function$;

revoke all on function public.korpo_ventes_equipe() from public, anon;
revoke all on function public.korpo_client(text, uuid) from public, anon;
grant execute on function public.korpo_ventes_equipe() to authenticated;
grant execute on function public.korpo_client(text, uuid) to authenticated;

create or replace view public.vue_classement_ventes with (security_invoker = true) as
  select r.id as representant_id, r.nom as representant_nom, v.mois_commission,
         coalesce(sum(v.valeur), 0)::numeric(12,2) as total_ventes
    from public.representants r
    left join public.korpo_ventes_equipe() v on v.representant_id = r.id
   group by r.id, r.nom, v.mois_commission;

-- 3) Lecture : règles « restrictives », ajoutées aux règles actuelles
-- Les « (select …) » font calculer l'identité une seule fois par requête, et non à chaque ligne.
create policy rep_lecture_limitee on public.ventes as restrictive for select to authenticated
  using ((select public.korpo_is_admin()) or representant_id::text = (select public.korpo_my_rep_id()));

create policy rep_lecture_limitee on public.clients as restrictive for select to authenticated
  using ((select public.korpo_is_admin())
    or id in (select v.client_id from public.ventes v where v.representant_id::text = (select public.korpo_my_rep_id()))
    or id in (select t.client_id from public.taux_commission t where t.representant_id::text = (select public.korpo_my_rep_id()) and t.client_id is not null));

-- KPI : journal (-2), ajustements (-4) et reports (-5) sont rattachés à une vente
create policy rep_lecture_limitee on public.kpi_hebdo as restrictive for select to authenticated
  using ((select public.korpo_is_admin()) or semaine_index not in (-2, -4, -5)
    or mois_commission::text in (select v.id::text from public.ventes v where v.representant_id::text = (select public.korpo_my_rep_id())));

create policy rep_lecture_limitee on public.korpo_store as restrictive for select to authenticated
  using ((select public.korpo_is_admin()) or case
    when store in ('sale_audit', 'sale_bonus_overrides', 'carried_over_sales')
      then item_key in (select v.id::text from public.ventes v where v.representant_id::text = (select public.korpo_my_rep_id()))
    when store = 'sale_trash' then coalesce(value -> 'sale' ->> 'representant_id' = (select public.korpo_my_rep_id()), false)
    when store = 'rep_mileage_logs' then public.korpo_trajet_a_moi(value)
    else true end);

-- 4) Clavardage (index -12) : chacun écrit, modifie et supprime seulement ses messages
create policy rep_chat_ajout on public.kpi_hebdo as restrictive for insert to authenticated
  with check (public.korpo_is_admin() or case when semaine_index = -12
    then coalesce(representant_nom::jsonb ->> 'authorId' = public.korpo_my_rep_id(), false) else true end);

create policy rep_chat_modif on public.kpi_hebdo as restrictive for update to authenticated
  using (public.korpo_is_admin() or case when semaine_index = -12
    then coalesce(representant_nom::jsonb ->> 'authorId' = public.korpo_my_rep_id(), false) else true end)
  with check (public.korpo_is_admin() or case when semaine_index = -12
    then coalesce(representant_nom::jsonb ->> 'authorId' = public.korpo_my_rep_id(), false) else true end);

create policy rep_chat_suppression on public.kpi_hebdo as restrictive for delete to authenticated
  using (public.korpo_is_admin() or case when semaine_index = -12
    then coalesce(representant_nom::jsonb ->> 'authorId' = public.korpo_my_rep_id(), false) else true end);

commit;
