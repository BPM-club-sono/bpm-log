#!/usr/bin/env bash
#
# Sauvegarde PostgreSQL de BPM Log.
#
# Fait un pg_dump compressé du conteneur `bpm_log_db` vers $BACKUP_DIR,
# vérifie l'archive, puis purge les sauvegardes plus vieilles que $RETENTION_DAYS jours.
#
# Les identifiants ne sont pas lus sur l'hôte : pg_dump tourne dans le conteneur
# avec ses propres POSTGRES_USER / POSTGRES_DB.
#
# En prod, lancé chaque nuit par le timer systemd `bpm-log-backup.timer`
# (deploy/systemd/, installé par scripts/deploy-prod.sh), et avant chaque déploiement.
#
# Restaurer (base vide, API arrêtée) :
#   gunzip -c bpm_log_AAAAMMJJ_HHMMSS.sql.gz \
#     | docker exec -i bpm_log_db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
#
set -euo pipefail

DB_CONTAINER="${DB_CONTAINER:-bpm_log_db}"
BACKUP_DIR="${BACKUP_DIR:-$HOME/bpm-backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"

# Le dump contient les emails des membres : lisible par le propriétaire seul.
umask 077
mkdir -p "$BACKUP_DIR"
STAMP="$(date +%Y%m%d_%H%M%S)"
OUT="$BACKUP_DIR/bpm_log_${STAMP}.sql.gz"
TMP="$OUT.partial"

echo "→ Dump de $DB_CONTAINER vers $OUT"
if ! docker exec "$DB_CONTAINER" sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner' \
  | gzip > "$TMP"; then
  echo "✗ ÉCHEC : pg_dump a échoué" >&2
  rm -f "$TMP"
  exit 1
fi

# Un dump tronqué passe le test « non vide » : on vérifie l'archive et la fin du dump.
if ! gzip -t "$TMP" || ! gunzip -c "$TMP" | tail -n 5 | grep -q "PostgreSQL database dump complete"; then
  echo "✗ ÉCHEC : dump incomplet, suppression de $TMP" >&2
  rm -f "$TMP"
  exit 1
fi
mv "$TMP" "$OUT"
echo "✓ Sauvegarde OK ($(du -h "$OUT" | cut -f1))"

echo "→ Purge des sauvegardes > ${RETENTION_DAYS} jours"
find "$BACKUP_DIR" -name 'bpm_log_*.sql.gz' -type f -mtime +"$RETENTION_DAYS" -print -delete
