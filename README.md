# TaskD — dépôt backend (archive de travail)

Cette archive contient le backend NestJS, la passerelle API, les migrations SQL et le cahier des charges IWEY.

## Structure

- `backend/` : API NestJS modulaire, accès PostgreSQL, migrations et tests existants.
- `gateway/` : passerelle HTTP vers le backend.
- `docs/` : cahier des charges et rapports d'audit/correctifs.

## Démarrage du backend

1. Installer Node.js compatible avec les dépendances du dépôt et Corepack.
2. Copier `backend/.env.example` vers `backend/.env` et remplacer tous les secrets et mots de passe d'exemple.
3. Démarrer PostgreSQL et créer la base configurée dans `DATABASE_URL`.
4. Depuis `backend/` : `corepack enable`, `pnpm install --frozen-lockfile`, `pnpm run db:migrate`, `pnpm run build`, `pnpm start:prod`.
5. Démarrer la gateway séparément depuis `gateway/` après configuration de `BACKEND_URL`, `PORT` et `CORS_ORIGIN`.

Consulter `docs/REMEDIATION-AND-STATUS.md` avant toute mise en production. Cette archive est une base de développement corrigée, pas une version certifiée production : l'architecture microservices complète, les intégrations externes et la recette du cahier des charges restent à terminer.
