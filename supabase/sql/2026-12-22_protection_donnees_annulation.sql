-- Annule 2026-12-22_protection_donnees.sql : remet les accès exactement comme avant.
-- Attention : un représentant pourra de nouveau voir les données des autres.
-- L'application fonctionne avec ou sans ces règles.
begin;
set local lock_timeout = '3s';

drop policy if exists rep_lecture_limitee on public.ventes;
drop policy if exists rep_lecture_limitee on public.clients;
drop policy if exists rep_lecture_limitee on public.kpi_hebdo;
drop policy if exists rep_lecture_limitee on public.korpo_store;
drop policy if exists rep_chat_ajout on public.kpi_hebdo;
drop policy if exists rep_chat_modif on public.kpi_hebdo;
drop policy if exists rep_chat_suppression on public.kpi_hebdo;

create or replace view public.vue_classement_ventes with (security_invoker = true) as
  select r.id as representant_id, r.nom as representant_nom, v.mois_commission,
         coalesce(sum(v.valeur), 0)::numeric(12,2) as total_ventes
    from public.representants r
    left join public.ventes v on v.representant_id = r.id
   group by r.id, r.nom, v.mois_commission;

drop function if exists public.korpo_ventes_equipe();
drop function if exists public.korpo_client(text, uuid);
commit;
