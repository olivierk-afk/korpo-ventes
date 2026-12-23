-- Application setter : rendez-vous bookés par entreprise, facturation et commissions.
-- Offre « rdv »   : Korpo facture 25 $ par rendez-vous booké ; le setter touche sa prime « rdv ».
-- Offre « vente » : Korpo facture 100 $ par rendez-vous vendu ; le setter touche sa prime « vente ».
-- Annulation : 2026-12-22_setters_annulation.sql

create table public.setters (
  id uuid primary key default gen_random_uuid(),
  nom text not null,
  courriel text not null unique,
  prime_rdv numeric(8,2) not null check (prime_rdv >= 0),
  prime_vente numeric(8,2) not null check (prime_vente >= 0),
  actif boolean not null default true
);

create table public.offres_setter (
  entreprise_id uuid primary key references public.entreprises(id) on delete cascade,
  offre text not null check (offre in ('rdv', 'vente'))
);

create table public.rdv_setter (
  id uuid primary key default gen_random_uuid(),
  setter_id uuid not null references public.setters(id),
  entreprise_id uuid not null references public.entreprises(id),
  prospect text not null check (length(trim(prospect)) > 0),
  telephone text not null default '',
  rdv_le timestamptz not null,
  note text not null default '',
  statut text not null default 'a_venir' check (statut in ('a_venir', 'tenu', 'absent', 'annule', 'vendu')),
  -- figés à la création : changer une offre ou une prime ne touche pas les rendez-vous passés
  offre text not null,
  prix numeric(8,2) not null,
  prime numeric(8,2) not null,
  booke_le timestamptz not null default now(),
  vendu_le timestamptz
);
create index rdv_setter_setter on public.rdv_setter (setter_id, booke_le);

create function public.korpo_setter_id() returns uuid language sql stable security definer set search_path = public as $$
  select id from public.setters where lower(courriel) = lower(coalesce(auth.jwt() ->> 'email', '')) and actif;
$$;

-- Un compte setter (actif ou non) qui n'est pas aussi membre de l'équipe de vente.
create function public.korpo_est_setter() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.setters s where lower(s.courriel) = lower(coalesce(auth.jwt() ->> 'email', '')))
     and not exists (select 1 from public.representants r where lower(r.courriel) = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;

-- Le setter ne voit des entreprises que leur nom et leur offre.
create function public.korpo_entreprises_setter() returns table (id uuid, nom text, offre text)
language sql stable security definer set search_path = public as $$
  select e.id, e.nom::text, o.offre from public.entreprises e join public.offres_setter o on o.entreprise_id = e.id
  where public.korpo_setter_id() is not null or public.korpo_is_admin()
  order by e.nom;
$$;

create function public.korpo_rdv_setter_regles() returns trigger language plpgsql security definer set search_path = public as $$
declare v_admin boolean := coalesce(public.korpo_is_admin(), false); v_setter public.setters;
begin
  if tg_op = 'INSERT' then
    select o.offre into new.offre from public.offres_setter o where o.entreprise_id = new.entreprise_id;
    if new.offre is null then raise exception 'Cette entreprise n’a pas d’offre setter.'; end if;
    select * into v_setter from public.setters where id = new.setter_id;
    new.prix := case new.offre when 'rdv' then 25 else 100 end;
    new.prime := case new.offre when 'rdv' then v_setter.prime_rdv else v_setter.prime_vente end;
    new.statut := 'a_venir';
    new.booke_le := now();
    new.vendu_le := null;
  else
    new.setter_id := old.setter_id; new.entreprise_id := old.entreprise_id; new.booke_le := old.booke_le;
    new.offre := old.offre; new.prix := old.prix; new.prime := old.prime;
    if not v_admin and new.statut not in ('a_venir', 'annule') then
      raise exception 'Seule la direction indique si un rendez-vous est tenu ou vendu.';
    end if;
    new.vendu_le := case when new.statut = 'vendu' then coalesce(old.vendu_le, now()) end;
  end if;
  return new;
end $$;
create trigger korpo_rdv_setter_regles before insert or update on public.rdv_setter
  for each row execute function public.korpo_rdv_setter_regles();

revoke all on function public.korpo_setter_id(), public.korpo_est_setter(), public.korpo_entreprises_setter() from public, anon;
grant execute on function public.korpo_setter_id(), public.korpo_est_setter(), public.korpo_entreprises_setter() to authenticated;
revoke all on public.setters, public.offres_setter, public.rdv_setter from anon;

alter table public.setters enable row level security;
alter table public.offres_setter enable row level security;
alter table public.rdv_setter enable row level security;
create policy setters_admin on public.setters for all to authenticated using (public.korpo_is_admin()) with check (public.korpo_is_admin());
create policy setters_moi on public.setters for select to authenticated using (id = public.korpo_setter_id());
create policy offres_admin on public.offres_setter for all to authenticated using (public.korpo_is_admin()) with check (public.korpo_is_admin());
create policy rdv_admin on public.rdv_setter for all to authenticated using (public.korpo_is_admin()) with check (public.korpo_is_admin());
create policy rdv_voir on public.rdv_setter for select to authenticated using (setter_id = public.korpo_setter_id());
create policy rdv_booker on public.rdv_setter for insert to authenticated with check (setter_id = public.korpo_setter_id());
create policy rdv_corriger on public.rdv_setter for update to authenticated
  using (setter_id = public.korpo_setter_id() and statut = 'a_venir') with check (setter_id = public.korpo_setter_id());

-- Un setter n'a accès à AUCUNE donnée de l'équipe de vente.
do $$
declare t text;
begin
  foreach t in array array['representants','entreprises','clients','taux_commission','ventes','kpi_hebdo','korpo_store','mois_clotures','push_subscriptions'] loop
    execute format('create policy pas_les_setters on public.%I as restrictive for all to authenticated using (not public.korpo_est_setter()) with check (not public.korpo_est_setter())', t);
  end loop;
end $$;
create policy pas_les_setters on storage.objects as restrictive for all to authenticated
  using (not public.korpo_est_setter()) with check (not public.korpo_est_setter());
