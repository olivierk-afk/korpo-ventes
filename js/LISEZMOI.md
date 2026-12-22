# Organisation du code

Les fichiers sont chargés dans l'ordre de leur numéro (voir les balises `<script>` au bas de `index.html`).
Ils partagent les mêmes variables : un fichier peut utiliser ce qu'un autre définit.

| Préfixe du nom | Contenu |
|---|---|
| `socle-` | configuration, outils, session, synchronisation, preuves (tout en dépend) |
| `app-` | connexion, navigation, chargement des données, session, filtres |
| `ventes-`, `kpi-`, `equipe-`, `finances-`, `admin-`, `accueil-`, `outils-` | un domaine chacun |
| `99-demarrage.js` | lance l'application, une fois tout le reste chargé (doit rester le dernier) |

## Règles
- Au chargement, ne pas appeler une fonction définie dans un fichier plus loin : écrire `(ev) => maFonction(ev)`.
- Pour afficher une section, passer par `korpoSafe('nomDeLaFonction', () => nomDeLaFonction())` : sa panne n'arrête pas les autres.
- Après une modification, changer le `?v=` des balises `<script>` de `index.html` (sinon les appareils gardent l'ancien fichier).

## Vérifier avant de publier
    powershell -ExecutionPolicy Bypass -File tests/serveur.ps1
puis ouvrir http://localhost:8765/tests/verification.html : tout doit être vert.
