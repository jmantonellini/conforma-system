#!/usr/bin/env bash
set -euo pipefail

DESTINO="$1"
MODO="$2"
DOLAR="${3:-}"
CODIGO="$(cd "$(dirname "$0")/../.." && pwd)"
COPIA="$HOME/odoo-cleangroup.dump"
ARCHIVOS="$HOME/odoo-cleangroup-archivos.tar"
TRABAJO="$HOME/odoo-cleangroup"
ORIGEN=odoo_cleangroup

case "$DESTINO" in
produccion) compose() { docker compose -f /var/www/conforma-system/docker-compose.yml --project-directory /var/www/conforma-system "$@"; } ;;
staging) compose() { docker compose -f /var/www/conforma-staging/docker-compose.staging.yml --project-directory /var/www/conforma-staging "$@"; } ;;
*) echo "Destino desconocido" && exit 1 ;;
esac
export IMAGEN_TAG="${IMAGEN_TAG:-staging}"
enPostgres() { compose exec -T postgres sh -c "$1"; }

if [ "$MODO" = limpiar ]; then
	enPostgres "dropdb -U \"\$POSTGRES_USER\" --if-exists --force $ORIGEN"
	if [ "$DESTINO" = produccion ]; then rm -rf "$COPIA" "$ARCHIVOS" "$TRABAJO"; fi
	echo ">>> Copia de Odoo eliminada de $DESTINO"
	exit 0
fi

if [ ! -s "$COPIA" ]; then
	echo ">>> FALTA la copia de Odoo en el servidor"
	exit 3
fi
umask 077
mkdir -p "$TRABAJO/filestore"
echo ">>> Copia del $(date -r "$COPIA" '+%F %H:%M'), $(du -h "$COPIA" | cut -f1). Disco libre: $(df -h --output=avail "$HOME" | tail -1)"
if [ -s "$ARCHIVOS" ] && [ "$ARCHIVOS" -nt "$TRABAJO/.extraido" ]; then
	tar xf "$ARCHIVOS" -C "$TRABAJO/filestore" --no-same-owner
	touch "$TRABAJO/.extraido"
fi

echo ">>> Restaurar la copia en una base aparte"
enPostgres "dropdb -U \"\$POSTGRES_USER\" --if-exists --force $ORIGEN && createdb -U \"\$POSTGRES_USER\" $ORIGEN"
if ! compose exec -T postgres sh -c "pg_restore -U \"\$POSTGRES_USER\" -d $ORIGEN --no-owner --no-acl" <"$COPIA" 2>"$TRABAJO/restaurar.log"; then
	echo ">>> pg_restore avisó $(grep -c 'error:' "$TRABAJO/restaurar.log" || true) problemas (detalle en el servidor)"
	grep 'error:' "$TRABAJO/restaurar.log" | cut -c1-220
fi

if [ "$MODO" = revisar ]; then
	compose exec -T postgres sh -c "psql -U \"\$POSTGRES_USER\" -d $ORIGEN -At" <"$CODIGO/scripts/odoo/revisar.sql"
	exit 0
fi

OPCIONES="--empresa cleangroup --informe /odoo/informe-$DESTINO.txt"
if [ -n "$DOLAR" ]; then OPCIONES="$OPCIONES --dolar $DOLAR"; fi
if [ "$MODO" = aplicar ]; then
	OPCIONES="$OPCIONES --aplicar"
	if [ -s "$ARCHIVOS" ]; then OPCIONES="$OPCIONES --archivos /odoo/filestore"; fi
	if [ "$DESTINO" = produccion ]; then
		echo ">>> Backup de la base"
		mkdir -p "$HOME/backups"
		RESPALDO="$HOME/backups/conforma_antes_odoo_$(date +%F_%H%M).sql.gz"
		enPostgres 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB"' | gzip >"$RESPALDO"
		gzip -t "$RESPALDO"
		ls -lh "$RESPALDO"
	fi
fi

echo ">>> Importar ($MODO en $DESTINO)"
compose run --rm --no-deps -T --user 0 \
	-v "$CODIGO/scripts/importar-odoo.mjs:/app/scripts/importar-odoo.mjs:ro" \
	-v "$CODIGO/scripts/odoo:/app/scripts/odoo:ro" \
	-v "$TRABAJO:/odoo" \
	app sh -c "ODOO_URL=\$(echo \"\$DATABASE_URL\" | sed 's#/[^/]*\$#/$ORIGEN#') node scripts/importar-odoo.mjs $OPCIONES"
echo ">>> Importación OK"
