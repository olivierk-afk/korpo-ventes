-- Chat d'équipe pour les setters, et rendez-vous marqué « Vendu » quand la vente du même client est déclarée.
-- Annulation : 2026-12-22_setters_chat_vendu_annulation.sql

-- ---------- Chat : un setter actif ne lit et n'écrit que les lignes du chat (semaine_index = -12) ----------
alter policy pas_les_setters on public.kpi_hebdo
  using (not public.korpo_est_setter() or (semaine_index = -12 and public.korpo_setter_id() is not null))
  with check (not public.korpo_est_setter() or (semaine_index = -12 and public.korpo_setter_id() is not null));

-- Un setter signe ses messages de son propre identifiant, comme un représentant.
do $$
declare p record; q text; c text;
begin
  for p in select policyname, qual, with_check from pg_policies
    where tablename = 'kpi_hebdo' and policyname in ('rep_chat_ajout', 'rep_chat_modif', 'rep_chat_suppression') loop
    q := replace(p.qual, '= korpo_my_rep_id())', '= coalesce(korpo_my_rep_id(), korpo_setter_id()::text))');
    c := replace(p.with_check, '= korpo_my_rep_id())', '= coalesce(korpo_my_rep_id(), korpo_setter_id()::text))');
    execute format('alter policy %I on public.kpi_hebdo', p.policyname)
      || case when q is null then '' else format(' using (%s)', q) end
      || case when c is null then '' else format(' with check (%s)', c) end;
  end loop;
end $$;


-- ---------- Vocaux et photos du chat : le dossier <utilisateur>/chat/ seulement ----------
alter policy pas_les_setters on storage.objects
  using (not public.korpo_est_setter() or (bucket_id = 'preuves-ventes' and (storage.foldername(name))[2] = 'chat' and public.korpo_setter_id() is not null))
  with check (not public.korpo_est_setter() or (bucket_id = 'preuves-ventes' and (storage.foldername(name))[2] = 'chat' and public.korpo_setter_id() is not null));

-- ---------- Ententes : moment où le document a été lu jusqu'au bout ----------
alter table public.ententes add column if not exists lue_le timestamptz;

-- ---------- Vente déclarée → rendez-vous « Vendu » ----------
alter table public.rdv_setter add column vente_id uuid;

-- « Julie  Côté » et « julie cote » désignent la même personne.
create function public.korpo_nom_cle(t text) returns text language sql immutable set search_path = public as $$
  select trim(regexp_replace(translate(lower(coalesce(t, '')), 'àâäáãéèêëíìîïóòôöõúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn'), '[^a-z0-9]+', ' ', 'g'));
$$;

create or replace function public.korpo_rdv_setter_regles() returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_admin boolean := coalesce(public.korpo_is_admin(), false);
  v_auto boolean := coalesce(current_setting('korpo.vente_auto', true), '') = '1';
  v_setter public.setters;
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
    new.vente_id := null;
  else
    new.setter_id := old.setter_id; new.entreprise_id := old.entreprise_id; new.booke_le := old.booke_le;
    new.offre := old.offre; new.prix := old.prix; new.prime := old.prime;
    if not v_auto then
      new.vente_id := old.vente_id;
      if not v_admin and new.statut not in ('a_venir', 'annule') then
        raise exception 'Seule la direction indique si un rendez-vous est tenu ou vendu.';
      end if;
    end if;
    new.vendu_le := case when new.statut = 'vendu' then coalesce(old.vendu_le, now()) end;
  end if;
  return new;
end $$;

create function public.korpo_vente_marque_rdv() returns trigger language plpgsql security definer set search_path = public as $$
declare v_nom text;
begin
  if tg_op = 'UPDATE' then
    if old.client_id is not distinct from new.client_id and old.entreprise_id is not distinct from new.entreprise_id then return null; end if;
  end if;
  perform set_config('korpo.vente_auto', '1', true);
  if tg_op <> 'INSERT' then -- vente retirée ou changée de client : le rendez-vous n'est plus vendu
    update public.rdv_setter set statut = 'tenu', vente_id = null where vente_id = old.id;
  end if;
  if tg_op <> 'DELETE' then
    select public.korpo_nom_cle(nom) into v_nom from public.clients where id = new.client_id;
    if v_nom <> '' then
      update public.rdv_setter set statut = 'vendu', vente_id = new.id where id = (
        select r.id from public.rdv_setter r
        where r.entreprise_id = new.entreprise_id and r.statut in ('a_venir', 'tenu', 'absent')
          and public.korpo_nom_cle(r.prospect) = v_nom and r.booke_le > now() - interval '12 months'
        order by r.booke_le limit 1);
    end if;
  end if;
  perform set_config('korpo.vente_auto', '', true);
  return null;
exception when others then
  -- Ce suivi ne doit jamais empêcher de déclarer une vente.
  raise warning 'korpo_vente_marque_rdv : %', sqlerrm;
  return null;
end $$;
create trigger korpo_ventes_9_setter after insert or update or delete on public.ventes
  for each row execute function public.korpo_vente_marque_rdv();

revoke all on function public.korpo_vente_marque_rdv(), public.korpo_nom_cle(text) from public, anon;

