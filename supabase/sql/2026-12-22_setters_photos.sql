-- Photo des setters : chacun gère la sienne et voit celle que l'administrateur a mise sur sa fiche.
-- Le reste de korpo_store leur reste fermé.
alter policy pas_les_setters on public.korpo_store
  using (not public.korpo_est_setter()
         or (store = 'profile_photo' and owner = auth.uid()::text and item_key = public.korpo_setter_id()::text)
         or (store = 'admin_photos' and item_key = 'rep:' || public.korpo_setter_id()::text))
  with check (not public.korpo_est_setter()
         or (store = 'profile_photo' and owner = auth.uid()::text and item_key = public.korpo_setter_id()::text));

create policy korpo_store_photo_setter on public.korpo_store for select to authenticated
  using (store = 'admin_photos' and item_key = 'rep:' || public.korpo_setter_id()::text);

-- Annulation :
-- drop policy korpo_store_photo_setter on public.korpo_store;
-- alter policy pas_les_setters on public.korpo_store using (not public.korpo_est_setter()) with check (not public.korpo_est_setter());
