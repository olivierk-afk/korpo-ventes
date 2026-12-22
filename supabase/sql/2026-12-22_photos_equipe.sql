-- Les membres de l'équipe peuvent VOIR les photos et les logos (lecture seulement).
create policy korpo_store_photos_equipe on public.korpo_store
  for select to authenticated
  using (
    store in ('profile_photo', 'admin_photos')
    and exists (select 1 from public.representants r where lower(r.courriel) = lower(auth.jwt() ->> 'email'))
  );
