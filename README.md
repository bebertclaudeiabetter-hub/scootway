# ScootWay — le GPS des scooters 50cc

Application web responsive (mobile et ordinateur) de navigation pour cyclomoteurs 50cc, en France métropolitaine.

## Fonctionnalités

- **Choix du scooter** parmi ~125 modèles 50cc (Peugeot, MBK, Yamaha, Piaggio, Vespa, Kymco, Sym, Aprilia, Derbi, mobylettes…), ou un modèle personnalisé. La consommation, le réservoir, le carburant et la vitesse max sont modifiables.
- **Itinéraires autorisés aux 50cc** : profil cyclomoteur (pas d'autoroute ni de voie rapide), vitesse limitée à 45 km/h (ou moins selon le modèle).
- **Plusieurs itinéraires** proposés, avec les étiquettes « Le plus rapide » et « Le plus calme », une estimation de fréquentation et la part de grands axes.
- **Préférence de routes** : « Sans préférence » ou « Peu fréquentées ». Option « Éviter les fortes côtes ».
- **Trajets courts et longs** : avec le serveur public, au-delà de ~165 km, le trajet est calculé par étapes automatiquement (Paris → Lyon, etc.). Avec un serveur dédié (dossier `server/`), tout trajet en France passe en un seul calcul.
- **Plan carburant** : selon ton niveau d'essence, la consommation et une réserve de sécurité, l'appli place les arrêts essence sur le trajet, avec les **prix officiels en temps réel**. Les stations d'autoroute sont exclues, et le coût est estimé.
- **Intégrer les arrêts essence** au guidage (les stations deviennent des étapes).
- **Carte des stations** avec les prix (les moins chères en vert) et une liste « Stations proches ».
- **Navigation guidée** : bandeau de manœuvre, voix en français, recalcul si tu sors de l'itinéraire, compteur de vitesse (rouge au-delà de 45 km/h), jauge d'essence estimée, alertes réserve et station, écran maintenu allumé.
- **Mode simulation** pour tester un trajet sans rouler (x1 / x4 / x12).
- Sur la carte, les autoroutes et voies rapides (interdites aux 50cc) sont signalées en pointillés rouges.
- Installable comme appli (PWA).

## Lancer l'application

Il faut [Node.js](https://nodejs.org) (aucune dépendance à installer) :

```powershell
node serve.mjs
```

Puis ouvre http://localhost:8642.

Sur téléphone, la géolocalisation exige une connexion **HTTPS**. Publie le dossier sur un hébergement statique (GitHub Pages, Netlify, Cloudflare Pages…) : c'est un site 100 % statique, sans build.

## Services utilisés (gratuits, sans clé)

| Besoin | Service |
|---|---|
| Carte | OpenFreeMap (style Liberty, recoloré) + MapLibre GL |
| Itinéraires | Valhalla, profil `motor_scooter` (serveur public FOSSGIS) |
| Adresses / lieux | IGN Géoplateforme (BAN + points d'intérêt) |
| Stations & prix | data.economie.gouv.fr — flux instantané des prix des carburants |

### Limite importante : le serveur d'itinéraires public

Le serveur Valhalla public de FOSSGIS est partagé et **bloque temporairement les adresses IP qui envoient trop de requêtes**. L'appli limite déjà ses appels (2 requêtes en parallèle, espacées), mais pour une vraie mise en service il faut **héberger son propre serveur Valhalla**. Le dossier [`server/`](server/README.md) contient tout le nécessaire : `docker compose` avec les images officielles de Valhalla, l'extrait OpenStreetMap de la France, CORS et HTTPS. Tu renseignes ensuite son adresse (en `https://`) dans **Menu → Serveur d'itinéraires**.

## Structure

```
index.html          interface
css/app.css         styles (mobile d'abord, panneau latéral sur ordinateur)
js/scooters.js      base des modèles 50cc (valeurs indicatives)
js/geo.js           outils géographiques (polyline, distances, projection)
js/api.js           routage, découpage des longs trajets, géocodage, stations
js/fuel.js          planification des arrêts essence
js/app.js           carte, vues, recherche, itinéraires, stations
js/nav.js           navigation guidée, voix, recalcul, simulation
sw.js               cache hors ligne de l'application
serve.mjs           petit serveur local
server/             serveur d'itinéraires Valhalla dédié (Docker), voir server/README.md
```

## À savoir

- Les consommations des modèles sont **indicatives**. Ajuste-les dans la fiche de ton scooter.
- La « fréquentation » est une estimation tirée du type de routes (nationales, départementales, rues), **pas du trafic en temps réel**.
- La signalisation sur place prime toujours sur les indications de l'appli.
