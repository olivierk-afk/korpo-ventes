-- Bonus d'objectif calculé par la base quand un représentant déclare une vente.
-- Avant : l'app montrait le bonus, mais la base enregistrait toujours le taux de base.
-- La base recalcule le bonus elle-même (réglages de l'administrateur) : le taux envoyé par l'appareil n'est pas cru.
-- Ne modifie aucune vente existante. Annulation : 2026-12-22_bonus_objectif_annulation.sql

create or replace function public.korpo_bonus_objectif(p_rep uuid, p_mois text)
returns numeric
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_nom text; v_role text;
  v_bonus numeric; v_cible numeric; v_volume numeric;
  v_courant text := to_char(now() at time zone 'America/Toronto', 'YYYY-MM');
begin
  select nom, role into v_nom, v_role from representants where id = p_rep;
  if v_nom is null or v_role = 'admin' then return 0; end if;

  -- Pourcentage : réglage du mois, sinon réglage général, sinon 1 % (comme dans l'app)
  select (k.representant_nom::jsonb ->> 'bonusPct')::numeric into v_bonus
    from kpi_hebdo k
   where k.semaine_index = -7 and k.mois_commission in (v_nom || '_' || p_mois, v_nom || '_ALL')
   order by (k.mois_commission = v_nom || '_' || p_mois) desc
   limit 1;
  if v_bonus is null then
    select (s.value ->> 'bonusPct')::numeric into v_bonus
      from korpo_store s
     where s.store = 'rep_targets' and s.owner = 'shared' and s.value ? 'bonusPct'
       and s.item_key in (p_mois || '_' || v_nom, 'ALL_' || v_nom)
     order by (s.item_key = p_mois || '_' || v_nom) desc
     limit 1;
  end if;
  v_bonus := least(coalesce(v_bonus, 0.01), 0.05);
  if v_bonus <= 0 then return 0; end if;

  -- Objectif de ventes : même ordre de priorité que l'app
  select k.booke into v_cible
    from kpi_hebdo k
   where k.semaine_index = -1 and k.representant_nom = v_nom and k.mois_commission in (p_mois, 'ALL') and k.booke > 0
   order by (k.mois_commission = p_mois) desc
   limit 1;
  if v_cible is null then
    select (s.value ->> 'dollars')::numeric into v_cible
      from korpo_store s
     where s.store = 'rep_targets' and s.owner = 'shared' and (s.value ->> 'dollars')::numeric > 0
       and s.item_key in (p_mois || '_' || v_nom, 'ALL_' || v_nom)
     order by (s.item_key = p_mois || '_' || v_nom) desc
     limit 1;
  end if;
  v_cible := coalesce(v_cible, case v_nom when 'Jean-Sébastien' then 250000 when 'Gabryel' then 180000 when 'Samuel' then 200000 else 150000 end);

  -- Volume déjà vendu dans le mois (une vente non confirmée d'un mois passé compte dans le mois courant)
  select coalesce(sum(v.valeur), 0) into v_volume
    from (
      select x.valeur,
             case when x.statut_depot = 'a_confirmer'
                    and least(to_char(x.date_vente, 'YYYY-MM'), x.mois_commission::text) < v_courant then v_courant
                  else greatest(to_char(x.date_vente, 'YYYY-MM'), x.mois_commission::text) end as mois
        from ventes x
       where x.representant_id = p_rep
    ) v
   where v.mois = p_mois;

  return case when v_volume >= v_cible then v_bonus else 0 end;
end;
$function$;

revoke all on function public.korpo_bonus_objectif(uuid, text) from public, anon, authenticated;

create or replace function public.calculer_commissions_vente()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_taux_rep numeric(6,4) := 0;
  v_taux_olivier numeric(6,4) := 0;
  v_bonus numeric := 0;
begin
  -- 1) Chercher d'abord un taux spécifique au client
  select taux, taux_olivier into v_taux_rep, v_taux_olivier
    from public.taux_commission
   where representant_id = new.representant_id and entreprise_id = new.entreprise_id and client_id = new.client_id
   limit 1;

  -- 2) Sinon, se rabattre sur le taux général de l'entreprise
  if not found then
    select taux, taux_olivier into v_taux_rep, v_taux_olivier
      from public.taux_commission
     where representant_id = new.representant_id and entreprise_id = new.entreprise_id and client_id is null
     limit 1;
  end if;

  -- 3) Bonus d'objectif, seulement pour une vente déclarée par le représentant (l'administrateur fixe ses taux dans l'app)
  if found and coalesce(auth.role(), '') = 'authenticated' and not public.is_admin() then
    v_bonus := public.korpo_bonus_objectif(new.representant_id, greatest(to_char(new.date_vente, 'YYYY-MM'), new.mois_commission::text));
  end if;

  new.taux_rep_applique := coalesce(v_taux_rep, 0) + v_bonus;
  new.taux_olivier_applique := greatest(0, coalesce(v_taux_olivier, 0) - v_bonus);
  new.commission_rep := round(new.valeur * new.taux_rep_applique, 2);
  new.commission_olivier := round(new.valeur * new.taux_olivier_applique, 2);

  return new;
end;
$function$;
