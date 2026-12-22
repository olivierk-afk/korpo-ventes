-- Remet le calcul des commissions d'avant 2026-12-22_bonus_objectif.sql (aucun bonus à la déclaration).

create or replace function public.calculer_commissions_vente()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_taux_rep numeric(6,4) := 0;
  v_taux_olivier numeric(6,4) := 0;
begin
  select taux, taux_olivier into v_taux_rep, v_taux_olivier
    from public.taux_commission
   where representant_id = new.representant_id and entreprise_id = new.entreprise_id and client_id = new.client_id
   limit 1;

  if not found then
    select taux, taux_olivier into v_taux_rep, v_taux_olivier
      from public.taux_commission
     where representant_id = new.representant_id and entreprise_id = new.entreprise_id and client_id is null
     limit 1;
  end if;

  new.taux_rep_applique := coalesce(v_taux_rep, 0);
  new.taux_olivier_applique := coalesce(v_taux_olivier, 0);
  new.commission_rep := round(new.valeur * new.taux_rep_applique, 2);
  new.commission_olivier := round(new.valeur * new.taux_olivier_applique, 2);

  return new;
end;
$function$;

drop function if exists public.korpo_bonus_objectif(uuid, text);
