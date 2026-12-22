-- Tâches planifiées sans clé secrète visible.
-- Un secret aléatoire est créé dans le Vault; les fonctions le vérifient avec korpo_verifier_secret_cron().
-- À exécuter juste après le déploiement des fonctions send-monthly-statements, remind-unconfirmed-sales
-- et send-mention-push (avec « Verify JWT » désactivé : elles vérifient elles-mêmes l'appelant).
begin;

select vault.create_secret(
  replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  'korpo_cron_secret',
  'Authentifie les tâches pg_cron auprès des Edge Functions')
where not exists (select 1 from vault.secrets where name = 'korpo_cron_secret');

create or replace function public.korpo_verifier_secret_cron(p text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select length(coalesce(p, '')) >= 32
     and exists (select 1 from vault.decrypted_secrets s where s.name = 'korpo_cron_secret' and s.decrypted_secret = p);
$$;
revoke all on function public.korpo_verifier_secret_cron(text) from public, anon, authenticated;
grant execute on function public.korpo_verifier_secret_cron(text) to service_role;

create or replace function public.korpo_appeler_fonction(slug text, corps jsonb default '{}'::jsonb)
returns bigint language sql volatile security definer set search_path = ''
as $$
  select net.http_post(
    url := 'https://fdxqmmudhhofvtuxntqu.supabase.co/functions/v1/' || slug,
    body := corps,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'korpo_cron_secret')),
    timeout_milliseconds := 60000);
$$;
revoke all on function public.korpo_appeler_fonction(text, jsonb) from public, anon, authenticated, service_role;

-- Même nom = la tâche existante est remplacée
select cron.schedule('korpo-releves-mensuels', '0 23 28-31 * *', $$
  select public.korpo_appeler_fonction('send-monthly-statements')
  where extract(day from (current_date + interval '1 day')) = 1;
$$);
select cron.schedule('remind-unconfirmed-end-of-month', '0 22 * * *', $$
  select public.korpo_appeler_fonction('remind-unconfirmed-sales')
  where extract(day from ((now() at time zone 'America/Toronto')::date + interval '2 days')) = 1;
$$);
select cron.schedule('rappel-rdv-19h', '0 0 * * *', $$
  select public.korpo_appeler_fonction('send-mention-push', '{"eventType":"daily_rdv_reminder"}'::jsonb);
$$);

commit;
