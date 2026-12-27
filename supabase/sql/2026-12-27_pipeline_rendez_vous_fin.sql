-- Pipeline : heure de fin d'un rendez-vous (vide = non précisée).
alter table public.pipeline_leads add column if not exists relance_fin text not null default ''
  check (relance_fin = '' or relance_fin ~ '^[0-2][0-9]:[0-5][0-9]$');
