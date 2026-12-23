-- Ententes à signer : modèles rédigés par l'administrateur et ententes envoyées.
-- Seule la fonction « ententes » (clé du serveur) écrit les ententes.
create table public.entente_modeles (
  id uuid primary key default gen_random_uuid(),
  nom text not null,
  ordre int not null default 0,
  blocs jsonb not null default '[]',
  actif boolean not null default true,
  modifie_le timestamptz not null default now()
);
create table public.ententes (
  id uuid primary key default gen_random_uuid(),
  entreprise_id uuid,
  entreprise_nom text not null,
  courriel text not null,
  documents jsonb not null,
  caution boolean not null default false,
  statut text not null default 'envoyee' check (statut in ('envoyee','consultee','signee','annulee')),
  jeton_hash text not null unique,
  expire_le timestamptz not null,
  code_hash text,
  code_expire_le timestamptz,
  code_envoye_le timestamptz,
  code_essais int not null default 0,
  code_envois int not null default 0,
  korpo_signataire jsonb not null,
  signature jsonb,
  caution_signature jsonb,
  empreinte text,
  cree_le timestamptz not null default now(),
  vue_le timestamptz,
  signee_le timestamptz
);
alter table public.entente_modeles enable row level security;
alter table public.ententes enable row level security;
revoke all on public.entente_modeles, public.ententes from anon;
revoke insert, update, delete, truncate on public.ententes from authenticated;
create policy entente_modeles_admin on public.entente_modeles for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy ententes_admin_lecture on public.ententes for select to authenticated using (public.is_admin());

-- Une entente signée ne se modifie plus et ne s'efface plus.
create function public.korpo_entente_figee() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.statut = 'signee' then raise exception 'Une entente signée ne peut plus être modifiée.'; end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger ententes_figees before update or delete on public.ententes for each row execute function public.korpo_entente_figee();
