-- Annule 2026-12-22_droits_representants.sql : remet les droits exactement comme avant.
-- Attention : un représentant pourra de nouveau modifier les trajets et les ajustements des autres.
begin;
set local lock_timeout = '3s';

drop policy if exists rep_limite_ajout on public.korpo_store;
drop policy if exists rep_limite_modif on public.korpo_store;
drop policy if exists rep_limite_suppression on public.korpo_store;
drop policy if exists rep_limite_ajout on public.kpi_hebdo;
drop policy if exists rep_limite_modif on public.kpi_hebdo;
drop policy if exists rep_limite_suppression on public.kpi_hebdo;

drop function if exists public.korpo_trajet_a_moi(jsonb);
drop function if exists public.korpo_ajustement_conforme(text, jsonb);
commit;
