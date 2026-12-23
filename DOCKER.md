# TaskD — Docker

Documentation complète pour l'environnement Docker du projet TaskD.

## Architecture

```
                    Internet / Host
                          │
                          │ :4000 (gateway)
                          ▼
              ┌─────────────────────┐
              │   taskd-gateway     │  NestJS API Gateway
              │   (NestJS/Express)  │  Proxy /api/v1/* → backend
              └─────────┬───────────┘
                        │ :3000 (interne, réseau taskd-network)
                        ▼
              ┌─────────────────────┐
              │   taskd-backend     │  NestJS identity-service
              │  (identity-service) │  API REST + Auth + 2FA + TOTP
              └─────────┬───────────┘
                        │ :5432 (interne, réseau taskd-network)
                        ▼
              ┌─────────────────────┐
              │     taskd-postgres  │  PostgreSQL 15
              │   (database: taskd) │  Schemas: identity, offer,
              └─────────────────────┘  execution, payments, communication
```

Le service `migrations` exécute une fois les scripts SQL avant le démarrage
de l'backend. Il utilise le même contexte de build mais une image dédiée
(stage `migrations` du Dockerfile backend).

## Services

| Service          | Image / Build          | Port hôte | Port interne | Description                              |
|------------------|------------------------|-----------|--------------|------------------------------------------|
| `postgres`       | `postgres:15-alpine`   | 5432      | 5432         | Base de données PostgreSQL               |
| `migrations`     | `taskd-backend` (stage) | —        | —            | Applique les migrations SQL (one-shot)    |
| `backend`        | `taskd-backend`        | 3000      | 3000         | API NestJS identity-service              |
| `gateway`        | `taskd-gateway`        | 4000      | 4000         | API Gateway NestJS (proxy)               |

Aucun service frontend (Next.js) n'existe dans l'archive actuelle.

## Volumes et réseaux

- **Volume** `taskd_postgres_data` : persiste les données PostgreSQL.
- **Réseau** `taskd_taskd-network` : réseau bridge interne
  (nom Docker `taskd-taskd-network`) permettant la communication
  entre conteneurs (ex. `backend:3000`, `postgres:5432`).

## Variables d'environnement

Toutes les valeurs sont injectées via `docker-compose.yml` à partir
du fichier `.env` à la racine (copier `.env.example` → `.env` et
remplacer les secrets).

### PostgreSQL

- `POSTGRES_DB` (défaut `taskd`)
- `POSTGRES_USER` (défaut `taskd_identity`)
- `POSTGRES_PASSWORD` **obligatoire**
- `POSTGRES_PORT` (défaut `5432`)

### Backend (NestJS identity-service)

- `BACKEND_PORT` (défaut `3000`)
- `BACKEND_DATABASE_URL` — URI PostgreSQL complète
- `BACKEND_DB_POOL_MAX`, `BACKEND_DB_IDLE_TIMEOUT`, `BACKEND_DB_CONNECTION_TIMEOUT`
- `BACKEND_BCRYPT_SALT_ROUNDS` (défaut `12`)
- `BACKEND_SESSION_SECRET`, `BACKEND_SESSION_COOKIE_NAME`, `BACKEND_SESSION_MAX_AGE`
- `BACKEND_JWT_SECRET`, `BACKEND_JWT_EXPIRES_IN`
- `BACKEND_TOTP_ENCRYPTION_KEY` (32+ caractères)
- `BACKEND_CORS_ORIGIN` (origines CORS séparées par virgule)
- `BACKEND_NODE_ENV` (`production` par défaut)
- `BACKEND_OBSERVE_APP_KEY`, `BACKEND_OBSERVE_APP_SECRET` (observabilité NestJS Observe)

### Gateway (NestJS)

- `GATEWAY_PORT` (défaut `4000`)
- `GATEWAY_BACKEND_URL` (défaut `http://backend:3000` en Docker)
- `GATEWAY_CORS_ORIGIN`
- `GATEWAY_NODE_ENV`

> **Ne pas mettre de secrets réels** dans `docker-compose.yml` ni
> dans les Dockerfiles. Utiliser `.env` (non versionné) et
> `.env.example` (versionné, sans secrets).

## Démarrage / Arrêt

```powershell
# Démarrer tout (build si nécessaire)
docker compose up -d

# Voir l'état
docker compose ps

# Arrêter (conserve les volumes / données)
docker compose down

# Arrêter et supprimer les volumes (⚠️ perte de données)
docker compose down -v
```

## Reconstruction des images

```powershell
# Rebuild complet (sans cache)
docker compose build --no-cache

# Rebuild un service précis
docker compose build backend
docker compose build gateway

# Recréer un conteneur après modification du compose
docker compose up -d --force-recreate
```

## Logs

```powershell
# Logs de tous les services (suivi)
docker compose logs -f

# Logs d'un service précis
docker compose logs -f backend
docker compose logs -f gateway
docker compose logs -f postgres
docker compose logs -f migrations
```

## Sauvegarde / restauration PostgreSQL

### Sauvegarde (dump logique)

```powershell
docker exec taskd-postgres pg_dump -U taskd_identity -d taskd -Fc -f /tmp/taskd.dump
docker cp taskd-postgres:/tmp/taskd.dump .\taskd-backup.dump
```

Ou en une commande :

```powershell
docker exec taskd-postgres pg_dump -U taskd_identity -d taskd -Fc > taskd-backup.dump
```

### Restauration

```powershell
# Restaurer un dump custom format
docker exec -i taskd-postgres pg_restore -U taskd_identity -d taskd --clean --if-exists < taskd-backup.dump
```

### Sauvegarde du volume brut (physique)

```powershell
docker run --rm -v taskd_postgres_data:/data -v ${PWD}:/backup alpine `
  tar czf /backup/postgres-data.tar.gz -C /data .
```

Restauration :

```powershell
docker compose down
docker run --rm -v taskd_postgres_data:/data -v ${PWD}:/backup alpine `
  tar xzf /backup/postgres-data.tar.gz -C /data
docker compose up -d
```

## Diagnostic

### Vérifier la syntaxe du compose

```powershell
docker compose config
```

### Vérifier l'état des conteneurs

```powershell
docker compose ps
docker inspect --format '{{.State.Health.Status}}' taskd-backend
```

### Vérifier la connexion backend → PostgreSQL

```powershell
docker exec taskd-backend node -e "const {Client}=require('pg');const c=new Client({connectionString:process.env.DATABASE_URL});c.connect().then(()=>{console.log('DB OK');return c.end()}).catch(e=>{console.error(e.message);process.exit(1)})"
```

### Vérifier les migrations

```powershell
docker exec taskd-postgres psql -U taskd_identity -d taskd -c "SELECT version,name FROM identity.schema_migrations ORDER BY version;"
```

### Vérifier les endpoints de santé

```powershell
Invoke-WebRequest http://localhost:3000/health -UseBasicParsing | Select-Object -ExpandProperty Content
Invoke-WebRequest http://localhost:4000/health -UseBasicParsing | Select-Object -ExpandProperty Content
```

### Redémarrer un service

```powershell
docker compose restart backend
docker compose restart gateway
```

### Voir les logs en direct d'un service

```powershell
docker compose logs -f --tail=100 backend
```

### Vérifier les volumes et réseaux

```powershell
docker volume ls
docker network ls
docker volume inspect taskd_postgres_data
```

## Bonnes pratiques / sécurité

- Aucun secret en dur dans `Dockerfile` ou `docker-compose.yml`.
- Le backend s'exécute en utilisateur non-root (`nestjs`, uid 1001).
- Le gateway s'exécute en utilisateur non-root (`nestjs`, uid 1001).
- Les ports 3000 et 4000 sont publiés pour l'accès hôte ; 5432 peut
  être publié pour un accès direct (désactiver en production si non
  nécessaire).
- Utiliser `docker compose down` (sans `-v`) pour arrêter sans
  supprimer les données.
- Remplacer tous les `change-me-in-production-min-32-chars` par des
  secrets forts dans `.env` avant toute mise en production.
