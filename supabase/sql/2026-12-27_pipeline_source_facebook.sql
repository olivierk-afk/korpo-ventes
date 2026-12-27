-- Demande du site venue d'une publicité (provenance = facebook) : source « Facebook » au lieu de « Site web ».
do $migration$
declare
  d text := pg_get_functiondef('public.korpo_demande_site(jsonb)'::regprocedure);
  avant text := '''Site web'', case v_interet';
  apres text := 'case when p ->> ''provenance'' = ''facebook'' then ''Facebook'' else ''Site web'' end, case v_interet';
begin
  if position(avant in d) = 0 then raise exception 'korpo_demande_site a changé : rien n''est modifié'; end if;
  execute replace(d, avant, apres);
end
$migration$;
