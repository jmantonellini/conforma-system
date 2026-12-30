#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/../.."
export IMAGEN_TAG="${IMAGEN_TAG:-staging}"
PRODUCCION=/var/www/conforma-system
STAGING=(docker compose -f docker-compose.staging.yml)

echo ">>> Imagen $IMAGEN_TAG"
"${STAGING[@]}" pull app

echo ">>> Base de staging desde producción"
"${STAGING[@]}" stop app
"${STAGING[@]}" up -d --wait postgres
"${STAGING[@]}" exec -T postgres sh -c \
	'dropdb -U "$POSTGRES_USER" --if-exists --force "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" "$POSTGRES_DB"'
"${STAGING[@]}" exec -T postgres \
	sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -q' <<'SQL'
DO $$ BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'conforma_app') THEN
		CREATE ROLE conforma_app NOLOGIN NOSUPERUSER NOBYPASSRLS;
	END IF;
END $$;
GRANT conforma_app TO CURRENT_USER;
SQL
docker compose -f "$PRODUCCION/docker-compose.yml" --project-directory "$PRODUCCION" exec -T postgres \
	sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --exclude-table-data=public.sesiones --exclude-table-data=public.arca_credenciales' |
	"${STAGING[@]}" exec -T postgres \
		sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -q' >/dev/null

echo ">>> Migraciones y datos base"
"${STAGING[@]}" run --rm app sh -c 'node scripts/migrar.mjs && node scripts/seed.mjs'

echo ">>> Iniciar aplicación"
"${STAGING[@]}" up -d --no-build app
docker images ghcr.io/jmantonellini/conforma-system --format '{{.Tag}}' |
	grep -E '^[0-9a-f]{40}$' | grep -vx "$IMAGEN_TAG" |
	xargs -r -I{} docker rmi "ghcr.io/jmantonellini/conforma-system:{}" >/dev/null || true
docker image prune -f >/dev/null

echo ">>> Healthcheck"
for _ in $(seq 1 20); do
	if curl -fs -o /dev/null http://localhost:3001/salud; then
		echo ">>> Staging OK"
		exit 0
	fi
	sleep 3
done
"${STAGING[@]}" logs app --no-color | tail -40
exit 1
