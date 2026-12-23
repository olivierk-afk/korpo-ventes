-- Annule 2026-12-23_pipeline.sql. ATTENTION : efface tous les leads saisis.
begin;
drop table if exists public.pipeline_leads;
drop table if exists public.pipeline_etapes;
drop table if exists public.pipeline_script;
commit;
