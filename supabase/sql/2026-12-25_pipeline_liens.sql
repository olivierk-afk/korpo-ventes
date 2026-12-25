-- Le Pipeline de Korpo se remplit seul : inscriptions au CRM, suivi des essais gratuits, demandes du site web.
-- Appliqué le 2026-12-25, après la mise à jour de la fonction « send-mention-push » (alerte « pipeline_lead »).
-- Annulation : 2026-12-25_pipeline_liens_annulation.sql
begin;
set local lock_timeout = '3s';

-- Quel essai du CRM correspond à quel lead, et quels rappels sont déjà faits. Le serveur seulement.
create table public.pipeline_essais (
  compagnie_id uuid primary key references public.crm_compagnies (id) on delete cascade,
  lead_id uuid references public.pipeline_leads (id) on delete set null,
  rappel_le timestamptz, -- l'essai achève
  fin_le timestamptz,    -- l'essai est terminé
  abonne_le timestamptz  -- l'entreprise paie
);
create index pipeline_essais_lead on public.pipeline_essais (lead_id);
alter table public.pipeline_essais enable row level security;
revoke all on public.pipeline_essais from anon, authenticated;

-- L'heure au format de l'historique du portail
create function public.korpo_pipeline_ligne(texte text, genre text default 'note', plus jsonb default '{}'::jsonb)
returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object('le', to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'par', 'Automatique', 'type', genre, 'texte', texte, 'auto', true) || plus;
$$;

-- Le prochain moment pour appeler : aujourd'hui avant 16 h, sinon le jour ouvrable suivant
create function public.korpo_pipeline_jour(moment timestamptz default now())
returns date language sql stable set search_path = ''
as $$
  with d as (select (moment at time zone 'America/Toronto') + interval '8 hours' as ici)
  select ici::date + case extract(isodow from ici) when 6 then 2 when 7 then 1 else 0 end from d;
$$;

-- Une alerte qui échoue n'empêche jamais une inscription ni une demande
create function public.korpo_pipeline_alerter(titre text, texte text, lead uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform public.korpo_appeler_fonction('send-mention-push',
    jsonb_build_object('eventType', 'pipeline_lead', 'titre', left(titre, 80), 'texte', left(texte, 160), 'lead', lead));
exception when others then raise warning 'Alerte du Pipeline : %', sqlerrm;
end $$;

-- Crée le lead, ou complète celui qui a déjà ce courriel. Rien de ce que la direction a écrit n'est remplacé.
create function public.korpo_pipeline_recevoir(p_entreprise text, p_contact text, p_courriel text, p_telephone text,
  p_source text, p_service text, p_texte text, p_consentement boolean)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  l public.pipeline_leads;
  v_courriel text := lower(trim(coalesce(p_courriel, '')));
  v_services jsonb := case when p_service in ('crm', 'formation', 'representant') then jsonb_build_array(p_service) else '[]'::jsonb end;
  v_ajout jsonb := jsonb_build_array(public.korpo_pipeline_ligne(p_texte));
begin
  -- Deux demandes au même instant ne font pas deux fiches
  perform pg_advisory_xact_lock(hashtext('pipeline:' || v_courriel));
  if v_courriel <> '' then
    select * into l from public.pipeline_leads
      where organisation = 'korpo' and lower(trim(courriel)) = v_courriel
      order by (etape = 'perdu'), maj_le desc limit 1 for update;
  end if;
  if l.id is null then
    insert into public.pipeline_leads (entreprise, contact, telephone, courriel, source, services, consentement, activite, relance_le, historique)
      values (left(trim(p_entreprise), 160), left(trim(coalesce(p_contact, '')), 120), left(trim(coalesce(p_telephone, '')), 30), v_courriel,
        p_source, v_services, coalesce(p_consentement, false), 'Appel', public.korpo_pipeline_jour(),
        jsonb_build_array(public.korpo_pipeline_ligne('Lead créé', 'creation', '{"etape":"nouveau"}'::jsonb)) || v_ajout)
      returning * into l;
    return l.id;
  end if;
  -- Un lead perdu qui revient reprend sa place dans « Nouveau »
  if l.etape = 'perdu' then
    v_ajout := jsonb_build_array(public.korpo_pipeline_ligne('Revenu dans le pipeline', 'etape', '{"etape":"nouveau"}'::jsonb)) || v_ajout;
  end if;
  update public.pipeline_leads set
    contact = case when trim(contact) = '' then left(trim(coalesce(p_contact, '')), 120) else contact end,
    telephone = case when trim(telephone) = '' then left(trim(coalesce(p_telephone, '')), 30) else telephone end,
    services = case when services @> v_services then services else services || v_services end,
    consentement = consentement or coalesce(p_consentement, false),
    perdu_raison = case when etape = 'perdu' then '' else perdu_raison end,
    etape_depuis = case when etape = 'perdu' then now() else etape_depuis end,
    etape = case when etape = 'perdu' then 'nouveau' else etape end,
    -- Une activité déjà prévue reste là
    activite = case when relance_le is null and not ne_pas_appeler then 'Appel' else activite end,
    relance_heure = case when relance_le is null then '' else relance_heure end,
    relance_le = case when relance_le is null and not ne_pas_appeler then public.korpo_pipeline_jour() else relance_le end,
    historique = historique || v_ajout, maj_le = now()
    where id = l.id;
  return l.id;
end $$;

-- ---------- 1. Une entreprise ouvre son essai gratuit du CRM ----------
create function public.korpo_pipeline_inscription()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare c public.crm_compagnies; v_lead uuid;
begin
  select * into c from public.crm_compagnies where id = new.compagnie_id;
  if c.abonnement <> 'essai' or exists (select 1 from public.pipeline_essais where compagnie_id = c.id)
    -- Les essais faits par l'équipe de Korpo ne sont pas des leads
    or exists (select 1 from public.representants r where lower(trim(r.courriel)) = lower(trim(new.courriel))) then return null; end if;
  v_lead := public.korpo_pipeline_recevoir(c.nom, to_jsonb(new) ->> 'nom', new.courriel, c.telephone, 'Essai du CRM', 'crm',
    'Compte CRM ouvert. Essai gratuit jusqu’au ' || to_char(c.essai_fin, 'YYYY-MM-DD') || '.', false);
  insert into public.pipeline_essais (compagnie_id, lead_id) values (c.id, v_lead);
  perform public.korpo_pipeline_alerter('Nouvel essai du CRM', c.nom || ' vient d’ouvrir son compte.', v_lead);
  return null;
exception when others then -- l'inscription du client passe avant tout
  raise warning 'Pipeline, inscription au CRM : %', sqlerrm;
  return null;
end $$;
create trigger korpo_pipeline_inscription after insert on public.crm_membres
  for each row when (new.role = 'proprietaire') execute function public.korpo_pipeline_inscription();

-- ---------- 2. L'essai achève, se termine, ou devient un abonnement : une fois par jour, une seule alerte chacun ----------
create function public.korpo_pipeline_essais()
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  x record; v_auj date := (now() at time zone 'America/Toronto')::date; v_texte text; v_titre text; v_quoi text; n integer := 0;
begin
  for x in select e.*, c.nom, c.abonnement, c.essai_fin, l.etape, l.ne_pas_appeler, l.services_vendus
    from public.pipeline_essais e join public.crm_compagnies c on c.id = e.compagnie_id
    join public.pipeline_leads l on l.id = e.lead_id
    where e.abonne_le is null and c.actif
  loop
    v_quoi := case
      when x.abonnement = 'actif' then 'abonne'
      when x.abonnement <> 'essai' or x.essai_fin is null then null
      when x.essai_fin < v_auj and x.fin_le is null then 'fin'
      when x.essai_fin between v_auj and v_auj + 4 and x.rappel_le is null then 'rappel' end;
    continue when v_quoi is null;
    begin
      if v_quoi = 'abonne' then
        v_titre := 'Nouvel abonné au CRM'; v_texte := x.nom || ' s’est abonné au CRM.';
        update public.pipeline_leads set
          services = case when services ? 'crm' then services else services || '["crm"]'::jsonb end,
          services_vendus = case when services_vendus ? 'crm' then services_vendus else services_vendus || '["crm"]'::jsonb end,
          historique = historique || jsonb_build_array(public.korpo_pipeline_ligne('Abonné au CRM.'))
            || case when etape = 'service' then '[]'::jsonb else jsonb_build_array(public.korpo_pipeline_ligne('Abonné au CRM : passé à « Client »', 'etape', '{"etape":"service"}'::jsonb)) end,
          etape_depuis = case when etape = 'service' then etape_depuis else now() end, perdu_raison = '', etape = 'service', maj_le = now()
          where id = x.lead_id;
        update public.pipeline_essais set abonne_le = now() where compagnie_id = x.compagnie_id;
      else
        v_titre := case v_quoi when 'fin' then 'Essai du CRM terminé' else 'Un essai du CRM achève' end;
        v_texte := case when v_quoi = 'fin' then 'L’essai de ' || x.nom || ' est terminé, sans abonnement.'
          when x.essai_fin = v_auj then 'L’essai de ' || x.nom || ' finit aujourd’hui.'
          else 'L’essai de ' || x.nom || ' finit dans ' || (x.essai_fin - v_auj) || case when x.essai_fin - v_auj = 1 then ' jour.' else ' jours.' end end;
        update public.pipeline_leads set
          activite = case when relance_le is null and not ne_pas_appeler and etape not in ('service', 'perdu') then 'Appel' else activite end,
          relance_le = case when relance_le is null and not ne_pas_appeler and etape not in ('service', 'perdu') then public.korpo_pipeline_jour() else relance_le end,
          historique = historique || jsonb_build_array(public.korpo_pipeline_ligne(v_texte)), maj_le = now()
          where id = x.lead_id;
        update public.pipeline_essais set rappel_le = coalesce(rappel_le, now()), fin_le = case when v_quoi = 'fin' then now() end where compagnie_id = x.compagnie_id;
      end if;
      -- Un lead perdu ou à ne plus appeler garde sa note, sans déranger la direction
      if v_quoi = 'abonne' or (x.etape <> 'perdu' and not x.ne_pas_appeler) then perform public.korpo_pipeline_alerter(v_titre, v_texte, x.lead_id); end if;
      n := n + 1;
    exception when others then raise warning 'Pipeline, essai de % : %', x.compagnie_id, sqlerrm; -- les autres essais continuent
    end;
  end loop;
  return n;
end $$;

-- ---------- 3. Une demande envoyée par le formulaire du site web ----------
-- Seule fonction ouverte au public : elle ajoute une demande et ne montre jamais ce qui est dans le Pipeline.
create function public.korpo_demande_site(p jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_nom text; v_entreprise text; v_courriel text; v_tel text; v_message text; v_interet text; v_ip text; v_lead uuid;
  v_noms constant jsonb := '{"representant":"Représentant sur la route","formation":"Formation en vente","trousse":"Trousse de formation","crm":"CRM","rdv":"Prise de rendez-vous","autre":"Autre question"}';
begin
  if p is null or jsonb_typeof(p) <> 'object' or length(p::text) > 6000 then return '{"ok":false,"message":"La demande est trop longue."}'; end if;
  if coalesce(p ->> 'site_web', '') <> '' then return '{"ok":true}'; end if; -- champ caché : seul un robot le remplit
  if coalesce(p ->> 'duree', '') !~ '^\d{1,9}$' or (p ->> 'duree')::bigint < 3000 then return '{"ok":false,"message":"Un instant : réessayez dans quelques secondes."}'; end if;
  v_nom := left(trim(regexp_replace(coalesce(p ->> 'nom', ''), '\s+', ' ', 'g')), 120);
  v_entreprise := left(trim(regexp_replace(coalesce(p ->> 'entreprise', ''), '\s+', ' ', 'g')), 120);
  v_courriel := lower(trim(coalesce(p ->> 'courriel', '')));
  v_tel := right(regexp_replace(coalesce(p ->> 'telephone', ''), '\D', '', 'g'), 11);
  v_message := left(trim(coalesce(p ->> 'message', '')), 1000);
  v_interet := coalesce(p ->> 'interet', '');
  if length(v_tel) = 11 and left(v_tel, 1) = '1' then v_tel := right(v_tel, 10); end if;
  if length(v_nom) < 2 then return '{"ok":false,"message":"Inscrivez votre nom."}'; end if;
  if length(v_entreprise) < 2 then return '{"ok":false,"message":"Inscrivez le nom de votre entreprise."}'; end if;
  if not v_noms ? v_interet then return '{"ok":false,"message":"Choisissez ce qui vous intéresse."}'; end if;
  if length(v_tel) <> 10 then return '{"ok":false,"message":"Vérifiez votre numéro de téléphone : il faut 10 chiffres."}'; end if;
  if length(v_courriel) > 160 or v_courriel !~ '^[^\s@<>"'',;]+@[^\s@<>"'',;]+\.[^\s@<>"'',;]{2,}$' then return '{"ok":false,"message":"Vérifiez votre courriel."}'; end if;
  if (p -> 'consentement') is distinct from 'true'::jsonb then return '{"ok":false,"message":"Cochez la case pour que nous puissions vous rappeler."}'; end if;

  -- Limites : 5 demandes par heure par connexion, 3 par jour par courriel, 40 par heure en tout. L'adresse n'est gardée que brouillée, un jour.
  begin
    v_ip := split_part(coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'cf-connecting-ip', nullif(current_setting('request.headers', true), '')::json ->> 'x-forwarded-for', ''), ',', 1);
  exception when others then v_ip := ''; end;
  v_ip := 'site:ip:' || left(encode(sha256(convert_to(trim(v_ip), 'UTF8')), 'hex'), 32);
  perform pg_advisory_xact_lock(hashtext('korpo_demande_site'));
  delete from public.crm_essais where cle like 'site:%' and le < now() - interval '1 day';
  if (select count(*) from public.crm_essais where cle = v_ip and le > now() - interval '1 hour') >= 5
    or (select count(*) from public.crm_essais where cle = 'site:tous' and le > now() - interval '1 hour') >= 40 then
    return '{"ok":false,"message":"Trop de demandes en ce moment. Appelez-nous ou réessayez dans une heure."}';
  end if;
  if (select count(*) from public.crm_essais where cle = 'site:courriel:' || md5(v_courriel)) >= 3 then return '{"ok":true}'; end if; -- déjà reçue
  insert into public.crm_essais (cle) values (v_ip), ('site:tous'), ('site:courriel:' || md5(v_courriel));

  v_lead := public.korpo_pipeline_recevoir(v_entreprise, v_nom, v_courriel,
    left(v_tel, 3) || ' ' || substr(v_tel, 4, 3) || '-' || right(v_tel, 4), 'Site web', case v_interet when 'trousse' then 'formation' else v_interet end,
    'Demande du site web : ' || (v_noms ->> v_interet) || '.' || case when v_message = '' then '' else E'\n' || v_message end, true);
  perform public.korpo_pipeline_alerter('Nouvelle demande du site', v_entreprise || ' : ' || (v_noms ->> v_interet) || '.', v_lead);
  return '{"ok":true}';
exception when others then
  raise warning 'Demande du site : %', sqlerrm;
  return '{"ok":false,"message":"La demande n’a pas pu partir. Appelez-nous ou réessayez plus tard."}';
end $$;

-- Tout est fermé, sauf le formulaire du site
revoke all on function public.korpo_pipeline_ligne(text, text, jsonb), public.korpo_pipeline_jour(timestamptz), public.korpo_pipeline_alerter(text, text, uuid),
  public.korpo_pipeline_recevoir(text, text, text, text, text, text, text, boolean), public.korpo_pipeline_inscription(), public.korpo_pipeline_essais(),
  public.korpo_demande_site(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.korpo_demande_site(jsonb) to anon, authenticated;

-- Chaque matin : 9 h l'été, 8 h l'hiver
select cron.schedule('korpo-pipeline-essais', '5 13 * * *', $$ select public.korpo_pipeline_essais(); $$);
commit;
