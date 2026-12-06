#!/usr/bin/env bash
#
# Déploie BPM Log sur la VM de prod, depuis la copie git /opt/bpm-log (en root) :
#
#   sudo /opt/bpm-log/scripts/deploy-prod.sh
#
# 1. sauvegarde la base (si elle tourne) — les migrations s'appliquent au démarrage de l'API ;
# 2. git pull --ff-only de main ;
# 3. installe / met à jour le timer de sauvegarde quotidienne (deploy/systemd/) ;
# 4. rebuild + redémarre la stack (docker-compose.prod.yml) ;
# 5. attend que l'API soit « healthy », puis purge les images orphelines.
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMPOSE=(docker compose -f "$ROOT/docker-compose.prod.yml" --env-file "$ROOT/.env")
export BACKUP_DIR="${BACKUP_DIR:-/var/backups/bpm-log}"

if [ "$(id -u)" -ne 0 ]; then
  echo "À lancer en root : sudo $0" >&2
  exit 1
fi
cd "$ROOT"

# Première passe : sauvegarde + pull, puis relance du script tel qu'il est après le pull
# (il peut avoir changé). La seconde passe saute directement à la suite.
if [ -z "${BPM_DEPLOY_APRES_PULL:-}" ]; then
  if [ "$(docker inspect -f '{{.State.Running}}' bpm_log_db 2>/dev/null)" = "true" ]; then
    echo "→ Sauvegarde avant déploiement"
    "$ROOT/scripts/backup.sh"
  else
    echo "→ Base arrêtée ou absente : pas de sauvegarde préalable"
  fi

  echo "→ Mise à jour du code"
  git pull --ff-only
  echo "  $(git log -1 --oneline)"
  BPM_DEPLOY_APRES_PULL=1 exec "$ROOT/scripts/deploy-prod.sh"
fi

echo "→ Timer de sauvegarde quotidienne"
for unit in bpm-log-backup.service bpm-log-backup.timer; do
  install -m 0644 "$ROOT/deploy/systemd/$unit" "/etc/systemd/system/$unit"
done
systemctl daemon-reload
systemctl enable --now bpm-log-backup.timer >/dev/null
systemctl list-timers bpm-log-backup.timer --no-pager | sed -n 2p

echo "→ Build et redémarrage de la stack"
"${COMPOSE[@]}" up -d --build --remove-orphans

echo "→ Attente de l'API (migrations au démarrage)"
for _ in $(seq 1 40); do
  etat="$(docker inspect -f '{{.State.Health.Status}}' bpm_log_api 2>/dev/null || echo absent)"
  if [ "$etat" = "healthy" ]; then
    echo "✓ API healthy"
    docker image prune -f >/dev/null
    exit 0
  fi
  sleep 5
done
echo "✗ L'API n'est pas healthy après 200 s (état : $etat). Logs :" >&2
docker logs --tail 50 bpm_log_api >&2
exit 1
