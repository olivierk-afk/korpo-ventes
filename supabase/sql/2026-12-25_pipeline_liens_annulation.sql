-- Annule 2026-12-25_pipeline_liens.sql. Les leads déjà reçus restent dans le Pipeline.
begin;
select cron.unschedule('korpo-pipeline-essais');
drop trigger if exists korpo_pipeline_inscription on public.crm_membres;
drop function if exists public.korpo_demande_site(jsonb);
drop function if exists public.korpo_pipeline_essais();
drop function if exists public.korpo_pipeline_inscription();
drop function if exists public.korpo_pipeline_recevoir(text, text, text, text, text, text, text, boolean);
drop function if exists public.korpo_pipeline_alerter(text, text, uuid);
drop function if exists public.korpo_pipeline_jour(timestamptz);
drop function if exists public.korpo_pipeline_ligne(text, text, jsonb);
drop table if exists public.pipeline_essais;
commit;
