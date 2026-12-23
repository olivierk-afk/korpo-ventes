-- Pipeline des leads de Korpo (onglet « Pipeline »).
-- Chaque lead appartient à une organisation : seule « korpo » existe aujourd'hui. Pour vendre le CRM,
-- il faudra remplacer la condition organisation = 'korpo' par l'organisation de la personne connectée.
-- Accès : la direction seulement (entreprises partenaires possibles). Ni setters, ni représentants, ni public.
-- Annulation : 2026-12-23_pipeline_annulation.sql
begin;
set local lock_timeout = '3s';

create table public.pipeline_leads (
  id uuid primary key default gen_random_uuid(),
  organisation text not null default 'korpo',
  entreprise text not null check (length(trim(entreprise)) between 1 and 160),
  contact text not null default '',
  telephone text not null default '',
  courriel text not null default '',
  source text not null default '',
  -- 'x_…' : colonne ajoutée par la direction
  etape text not null default 'nouveau' check (etape in ('nouveau', 'appele', 'rendez_vous', 'formation', 'service', 'perdu') or etape ~ '^x_[a-z0-9]+$'),
  relance_le date,
  relance_heure text not null default '' check (relance_heure = '' or relance_heure ~ '^[0-2][0-9]:[0-5][0-9]$'),
  ne_pas_appeler boolean not null default false,
  consentement boolean not null default false,
  valeur numeric(12,2) not null default 0 check (valeur >= 0), -- montant payé une fois
  mensuel numeric(12,2) not null default 0 check (mensuel >= 0),
  activite text not null default '',
  perdu_raison text not null default '',
  etape_depuis timestamptz not null default now(),
  publicite text not null default '' check (publicite in ('', 'crm', 'formation', 'representant')),
  services jsonb not null default '[]'::jsonb,
  services_vendus jsonb not null default '[]'::jsonb,
  entente_ids jsonb not null default '[]'::jsonb,
  historique jsonb not null default '[]'::jsonb,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now()
);

alter table public.pipeline_leads enable row level security;
revoke all on public.pipeline_leads from anon;
grant select, insert, update, delete on public.pipeline_leads to authenticated;

create policy pipeline_direction on public.pipeline_leads for all to authenticated
  using (organisation = 'korpo' and public.korpo_is_admin())
  with check (organisation = 'korpo' and public.korpo_is_admin());

-- Colonnes du pipeline : titres choisis par la direction et colonnes ajoutées (la clé de l’étape ne change pas)
create table public.pipeline_etapes (
  organisation text not null default 'korpo',
  etape text not null check (etape in ('nouveau', 'appele', 'rendez_vous', 'formation', 'service') or etape ~ '^x_[a-z0-9]+$'),
  rang bigint not null default 0,
  nom text not null check (length(trim(nom)) between 1 and 30),
  primary key (organisation, etape)
);

alter table public.pipeline_etapes enable row level security;
revoke all on public.pipeline_etapes from anon;
grant select, insert, update, delete on public.pipeline_etapes to authenticated;

create policy pipeline_etapes_direction on public.pipeline_etapes for all to authenticated
  using (organisation = 'korpo' and public.korpo_is_admin())
  with check (organisation = 'korpo' and public.korpo_is_admin());

-- Script d'appel et réponses aux objections, modifiable par la direction
create table public.pipeline_script (
  organisation text primary key default 'korpo',
  texte text not null check (length(texte) <= 4000)
);

alter table public.pipeline_script enable row level security;
revoke all on public.pipeline_script from anon;
grant select, insert, update on public.pipeline_script to authenticated;

create policy pipeline_script_direction on public.pipeline_script for all to authenticated
  using (organisation = 'korpo' and public.korpo_is_admin())
  with check (organisation = 'korpo' and public.korpo_is_admin());

commit;
