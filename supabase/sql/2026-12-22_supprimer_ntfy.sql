-- Retire l'envoi de chaque nouvelle vente vers le service public ntfy.sh (remplacé par les notifications push).
-- L'ancienne définition est conservée dans sauvegarde_20261222.fonctions.
drop trigger if exists trg_notif_telephone_vente on public.ventes;
drop function if exists public.notifier_telephone_nouvelle_vente();
