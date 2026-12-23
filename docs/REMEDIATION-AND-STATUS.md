# TaskD — correctifs appliqués et état de validation

Date de révision : 23 décembre 2026
Archive de départ : `TaskD-backup-avant-synchronisation.zip`

## Correctifs appliqués dans cette révision

1. **Sessions — hachage déterministe des jetons**
   - Les nouveaux jetons de session sont stockés sous forme d'empreinte SHA-256 hexadécimale.
   - Le garde de session, la lecture de session, la déconnexion et la révocation utilisent la même empreinte.
   - Les mots de passe et les jetons de vérification à faible entropie continuent d'utiliser bcrypt.
   - Conséquence : les sessions créées avec l'ancien schéma bcrypt ne sont plus reconnues par le nouveau garde. Les utilisateurs devront se reconnecter après déploiement.

2. **Connexion avec 2FA**
   - Après validation du code 2FA, le serveur génère un nouveau jeton aléatoire, remplace l'empreinte temporaire et retourne le jeton brut uniquement pour l'établissement du cookie HTTP-only.
   - L'empreinte stockée en base n'est plus renvoyée comme si elle était le jeton de session.

3. **Révocation des sessions**
   - La révocation de toutes les autres sessions compare désormais l'identifiant de session (`id`) à l'identifiant courant, au lieu de comparer cet identifiant à une empreinte de jeton.

4. **Passerelle**
   - La passerelle ne fait plus confiance aux en-têtes `x-user-id` et `x-user-roles` fournis par un client.
   - Elle agit comme proxy transparent ; l'authentification et les autorisations restent contrôlées par le backend qui valide le cookie en base.

5. **Vérification téléphonique**
   - Le faux succès qui acceptait n'importe quel code à six chiffres a été supprimé.
   - Tant qu'un fournisseur SMS et un mécanisme persistant de challenge/expiration ne sont pas configurés, l'API répond `503 Service Unavailable` au lieu de marquer le téléphone comme vérifié.
   - La validation DTO exige exactement six chiffres.

## Points restant bloquants avant production

- L'archive reste un backend NestJS modulaire unique, et non les cinq microservices séparés prévus au cahier des charges, plus la gateway.
- L'intégration d'un fournisseur SMS n'est pas fournie/configurée.
- Le fournisseur de paiement visible dans le dépôt est un fournisseur sandbox ; aucun agrégateur Mobile Money de production n'est démontré.
- La passerelle est un proxy HTTP vers un backend unique, pas encore un routage vers cinq services indépendants.
- Les tests automatisés, les migrations sur une base réelle, les tests de bout en bout, la couverture exigée par le cahier des charges et les tests de charge/sécurité n'ont pas pu être exécutés dans cet environnement (dépendances Node non installées, aucun service PostgreSQL démarré).
- Les intégrations email/SMS, stockage de documents, antivirus de fichiers, webhooks de paiement signés et observabilité doivent être configurés et testés avec leurs fournisseurs réels.
- Les secrets par défaut présents dans certains fichiers de configuration/compose doivent être remplacés par des secrets aléatoires injectés via l'environnement avant tout déploiement.

## Vérifications à effectuer sur la machine de développement

Depuis `backend/` :

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm run build
pnpm test
pnpm run test:e2e
pnpm run lint
```

Puis démarrer PostgreSQL, appliquer les migrations et vérifier tous les parcours d'authentification, 2FA, permissions, paiement et webhooks dans un environnement de test.

**Statut honnête :** correctifs de sécurité ciblés appliqués ; backend non certifié complet et non prêt pour la production. Ce document ne remplace pas la recette fonctionnelle du cahier des charges IWEY.
