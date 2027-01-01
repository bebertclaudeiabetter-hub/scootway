# Serveur d'itinéraires ScootWay (Valhalla)

Ce dossier permet d'héberger **son propre serveur Valhalla** pour ScootWay, au lieu du serveur public de FOSSGIS (`https://valhalla1.openstreetmap.de`) qui :

- limite chaque calcul à **200 km** à vol d'oiseau (l'appli doit découper les longs trajets en étapes) ;
- **bloque temporairement les adresses IP** qui envoient trop de requêtes.

Le serveur dédié est construit à partir de l'extrait OpenStreetMap de la **France métropolitaine** (Geofabrik `france-latest.osm.pbf`, Corse comprise) et accepte des calculs jusqu'à **1 500 km** à vol d'oiseau : tout trajet en France passe en un seul calcul.

## Contenu du dossier

| Fichier | Rôle |
|---|---|
| `docker-compose.yml` | Lance Valhalla (image officielle `ghcr.io/valhalla/valhalla-scripted`) et le proxy Caddy (image officielle `caddy:2`) |
| `valhalla.json` | Réglages ScootWay fusionnés dans la configuration complète de Valhalla à chaque démarrage : `service_limits.motor_scooter.max_distance` et `service_limits.auto.max_distance` à 1 500 000 m |
| `start-valhalla.sh` | Applique `valhalla.json`, puis lance le script officiel de l'image (téléchargement, tuiles, service) |
| `Caddyfile` | Proxy : n'expose que `/route` et `/status`, gère CORS et HTTPS |
| `.env.example` | Modèle de réglages (nom de domaine, threads, port) à copier en `.env` |
| `custom_files/` | Créé au premier lancement : extrait OSM, tuiles, altitudes, `valhalla.json` complet. Non versionné |

Pourquoi un proxy ? Valhalla renvoie bien `Access-Control-Allow-Origin: *`, mais il **refuse les requêtes `OPTIONS`** (erreur 405). Or le navigateur en envoie une avant chaque `POST` JSON de ScootWay (pré-vérification CORS). Caddy y répond lui-même, n'autorise que le site `https://bebertclaudeiabetter-hub.github.io` (et `http://localhost:8642` pour le développement), et fournit le HTTPS.

## Prérequis

- Une machine **Linux** 64 bits (x86_64 ou ARM64) : serveur dédié, VPS ou PC à la maison allumé en permanence.
- **Docker Engine** avec le plugin **Compose v2** (`docker compose version` doit répondre).
- **RAM** : 16 Go recommandés pour la construction des tuiles. C'est possible avec 8 Go en réduisant le nombre de threads (`VALHALLA_THREADS=2`, plus lent). Une fois les tuiles construites, le service tourne confortablement avec 4 Go.
- **Disque** : prévoir **60 Go libres sur SSD**. Ordre de grandeur : extrait OSM ~5 Go, tuiles ~15 Go plus leur archive `valhalla_tiles.tar` d'une taille comparable, altitudes ~3–4 Go, et de la marge pour les mises à jour.
- **Durée de la première construction** : téléchargement de ~5 Go, puis **environ 1 à 3 heures** sur une machine 8 cœurs avec SSD (beaucoup plus sur disque dur ou avec peu de RAM), plus le téléchargement des altitudes. Les redémarrages suivants ne prennent que quelques secondes.
- Pour le HTTPS intégré : un **nom de domaine** (un sous-domaine gratuit type DuckDNS convient) qui pointe vers la machine, et les **ports 80 et 443** ouverts.

Les chiffres de RAM, de disque et de durée sont des estimations, à confirmer sur ta machine.

## Lancer le serveur

```bash
cd server
docker compose up -d
docker compose logs -f valhalla     # suivre la construction (Ctrl+C pour quitter le suivi)
```

Au premier lancement, le conteneur `valhalla` :

1. crée `custom_files/valhalla.json` (configuration complète) et y applique `valhalla.json` ;
2. télécharge `france-latest.osm.pbf` depuis Geofabrik ;
3. construit la base des frontières, la base des fuseaux horaires, le graphe, télécharge les altitudes, puis « enrichit » le graphe ;
4. crée l'archive `valhalla_tiles.tar` et démarre le service.

Le serveur est prêt quand le journal affiche `INFO: Found config file. Starting valhalla service!` et que `docker compose ps` indique `healthy`. Avant cela, le proxy répond `502`.

### Vérifier

```bash
# État du serveur
curl http://localhost:8002/status

# Paris -> Lyon en cyclomoteur, en un seul calcul : la réponse contient "trip" et pas d'"error_code" 154
curl -s -X POST http://localhost:8002/route -H "Content-Type: application/json" \
  -d '{"locations":[{"lat":48.8566,"lon":2.3522},{"lat":45.7640,"lon":4.8357}],"costing":"motor_scooter","costing_options":{"motor_scooter":{"top_speed":45}},"units":"kilometers","directions_type":"none"}' \
  | grep -o '"summary":{[^}]*}' | tail -1

# Pré-vérification CORS depuis le site ScootWay : doit répondre 204 avec Access-Control-Allow-Origin
curl -i -X OPTIONS http://localhost:8002/route \
  -H "Origin: https://bebertclaudeiabetter-hub.github.io" \
  -H "Access-Control-Request-Method: POST" -H "Access-Control-Request-Headers: content-type"
```

## Passer en HTTPS (obligatoire)

ScootWay est servi en **HTTPS** (GitHub Pages). Un navigateur **bloque** les appels d'une page HTTPS vers une adresse `http://` (« contenu mixte »), sauf vers `http://localhost` : il faut donc une adresse `https://` pour le serveur. Trois façons de faire :

### Option A — HTTPS intégré avec Caddy (recommandé)

1. Crée un enregistrement DNS (A, et AAAA si IPv6) `valhalla.mon-domaine.fr` vers l'IP publique de la machine. À la maison, redirige les ports 80 et 443 de la box vers la machine.
2. Dans `server/` :

   ```bash
   cp .env.example .env
   nano .env        # décommente et renseigne SCOOTWAY_DOMAIN, décommente COMPOSE_PROFILES=https
   docker compose up -d
   ```

3. Caddy obtient et renouvelle seul un certificat Let's Encrypt (conservé dans le volume `caddy_data`). Vérifie :

   ```bash
   curl https://valhalla.mon-domaine.fr/status
   ```

Le port HTTP 8002 reste publié pour les tests. Pour le fermer au public, bloque-le dans le pare-feu ou mets `SCOOTWAY_HTTP_PORT=127.0.0.1:8002` dans `.env`.

### Option B — derrière un reverse proxy existant (nginx, Traefik, Apache…)

Si la machine a déjà un proxy HTTPS, laisse le profil `https` désactivé et envoie le trafic vers `http://127.0.0.1:8002`. N'ajoute **pas** d'en-têtes CORS dans ce proxy : Caddy s'en charge déjà (un en-tête `Access-Control-Allow-Origin` en double fait échouer la requête). Exemple nginx :

```nginx
server {
    listen 443 ssl;
    server_name valhalla.mon-domaine.fr;
    # ssl_certificate ... ; ssl_certificate_key ... ;
    location / {
        proxy_pass http://127.0.0.1:8002;
        proxy_read_timeout 120s;
    }
}
```

### Option C — tunnel Cloudflare (serveur à la maison, sans ouvrir de port)

`cloudflared tunnel --url http://localhost:8002` donne tout de suite une adresse `https://….trycloudflare.com`. Elle est temporaire et sert à tester. Pour une adresse stable, crée un tunnel nommé rattaché à ton domaine (documentation Cloudflare Tunnel).

## Brancher ScootWay sur le serveur

Dans l'appli : **Menu → Serveur d'itinéraires**, saisis `https://valhalla.mon-domaine.fr` (sans `/route`). Avec un serveur personnalisé, ScootWay calcule en un seul appel les trajets jusqu'à 1 400 km à vol d'oiseau, au lieu de 165 km avec le serveur public. Si le serveur renseigné a une limite plus basse, l'appli la lit dans son message d'erreur (code 154) et repasse au calcul par étapes. Laisser le champ vide rétablit le serveur public.

## Mettre à jour les données OpenStreetMap

Geofabrik publie un nouvel extrait chaque jour. Une mise à jour par mois suffit largement. Le service est coupé pendant la reconstruction (1 à 3 h) : pendant ce temps, vide le champ « Serveur d'itinéraires » dans l'appli pour repasser sur le serveur public.

```bash
cd server
docker compose pull                  # dernière version de Valhalla et de Caddy (facultatif)
docker compose stop valhalla
sudo rm -rf custom_files/valhalla_tiles custom_files/valhalla_tiles.tar \
            custom_files/france-latest.osm.pbf custom_files/file_hashes.txt
docker compose up -d
docker compose logs -f valhalla
```

Les altitudes (`elevation_data/`), les bases `admins.sqlite` et `timezones.sqlite` et `valhalla.json` sont conservées. Pour tout reconstruire de zéro, supprime tout le dossier `custom_files/`. Après un `docker compose pull`, reconstruis toujours les tuiles avec la nouvelle version, comme ci-dessus.

## Modifier les réglages

- **Limites de distance** (ou toute autre clé de la configuration Valhalla) : modifie `server/valhalla.json`, puis `docker compose restart valhalla`. Pas de reconstruction des tuiles. Les clés de ce fichier écrasent celles de `custom_files/valhalla.json` à chaque démarrage.
- **Sites autorisés (CORS)** : modifie le bloc `(origines)` du `Caddyfile` (une ligne `header Origin …` par site), puis `docker compose restart proxy` (et `proxy-https` si le profil HTTPS est actif).
- **Threads / mémoire** : `VALHALLA_THREADS` dans `.env`.

## Dépannage

| Symptôme | Solution |
|---|---|
| La construction s'arrête avec `Killed` ou le code 137 | Mémoire insuffisante : mets `VALHALLA_THREADS=2` (ou 4) dans `.env`, puis `docker compose up -d`. La construction reprend de zéro automatiquement |
| Téléchargement interrompu, erreur de lecture du `.pbf` | Supprime `custom_files/france-latest.osm.pbf` et relance |
| `502` sur `/route` ou `/status` | Valhalla construit encore les tuiles ou a planté : `docker compose logs valhalla` |
| `port is already allocated` | Un autre service utilise le port : change `SCOOTWAY_HTTP_PORT` dans `.env` (ou libère 80/443 pour le HTTPS) |
| Impossible de supprimer des fichiers de `custom_files/` | Ils appartiennent à root (créés par le conteneur) : utilise `sudo` |
| Docker Desktop (Windows, macOS) très lent | Ça fonctionne, mais le dossier partagé ralentit beaucoup la construction. Préfère Linux, ou place le dossier dans le système de fichiers WSL, et donne au moins 12 Go de RAM à Docker |

## Sécurité et vie privée

- CORS empêche seulement **d'autres sites web** d'utiliser le serveur depuis un navigateur. L'API reste accessible à quiconque connaît l'adresse (comme le serveur public).
- Seules les routes `/route` et `/status` sont exposées.
- Caddy ne journalise pas les requêtes. Les journaux de Valhalla (`docker compose logs valhalla`) restent sur la machine.
