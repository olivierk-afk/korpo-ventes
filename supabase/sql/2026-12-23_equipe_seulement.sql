-- Aucun accès pour un compte connecté qui ne fait pas partie de l'équipe
-- (représentant ou direction dans « representants », ou setter actif dans « setters »).
-- Règle restrictive : elle s'ajoute aux règles existantes, elle n'ouvre jamais rien.
-- Pour annuler : drop policy equipe_seulement sur chaque table.

create or replace function public.korpo_est_membre() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from public.representants r where lower(r.courriel) = lower(coalesce(auth.jwt() ->> 'email', '')))
      or exists (select 1 from public.setters s where lower(s.courriel) = lower(coalesce(auth.jwt() ->> 'email', '')) and s.actif);
$$;
revoke all on function public.korpo_est_membre() from public, anon;
grant execute on function public.korpo_est_membre() to authenticated, service_role;

do $$
declare t text;
begin
  for t in select format('%I.%I', n.nspname, c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where (n.nspname = 'public' and c.relkind = 'r') or (n.nspname = 'storage' and c.relname = 'objects')
  loop
    execute format('drop policy if exists equipe_seulement on %s', t);
    execute format('create policy equipe_seulement on %s as restrictive for all to authenticated using ((select public.korpo_est_membre())) with check ((select public.korpo_est_membre()))', t);
  end loop;
end $$;
