#!/usr/bin/env bash
# Démarrage du conteneur Valhalla de ScootWay.
#  1. applique les réglages de server/valhalla.json (limites de distance) sur la
#     configuration complète /custom_files/valhalla.json, en la créant au premier lancement ;
#  2. passe la main au script officiel de l'image valhalla-scripted, qui télécharge
#     l'extrait OSM, construit les tuiles si besoin, puis lance le service HTTP.
# Le script officiel conserve les valeurs déjà présentes dans valhalla.json
# (il n'ajoute que les clés manquantes et met à jour les chemins des fichiers).
set -euo pipefail

CONFIG=/custom_files/valhalla.json
OVERRIDES=/scootway/valhalla.json

if [[ ! -s "$CONFIG" ]]; then
  echo "ScootWay : création de $CONFIG (valeurs par défaut de Valhalla)"
  valhalla_build_config > "$CONFIG"
fi

echo "ScootWay : application des réglages de server/valhalla.json"
jq -s '.[0] * .[1]' "$CONFIG" "$OVERRIDES" > "$CONFIG.tmp"
mv "$CONFIG.tmp" "$CONFIG"
echo "ScootWay : distance max (m) $(jq -c '{motor_scooter: .service_limits.motor_scooter.max_distance, auto: .service_limits.auto.max_distance}' "$CONFIG")"

exec /valhalla/scripts/docker-entrypoint.sh "$@"
