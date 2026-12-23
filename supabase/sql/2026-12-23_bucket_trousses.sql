-- Espace privé pour les trousses gratuites (PDF), direction seulement. Appliqué le 2026-12-23.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('trousses', 'trousses', false, 5242880, array['application/pdf']);
create policy trousses_direction on storage.objects for all to authenticated
using (bucket_id = 'trousses' and public.korpo_is_admin())
with check (bucket_id = 'trousses' and public.korpo_is_admin());

-- Les représentants lisent les trousses ; les setters n’y ont pas accès.
create policy trousses_lecture_equipe on storage.objects for select to authenticated
using (bucket_id = 'trousses' and public.korpo_est_membre() and not public.korpo_est_setter());

-- Annulation (après avoir vidé l'espace depuis le tableau de bord) :
-- drop policy trousses_direction on storage.objects;
-- drop policy trousses_lecture_equipe on storage.objects;
-- delete from storage.buckets where id = 'trousses';
