/* Accès aux services : routage (Valhalla, profil cyclomoteur), géocodage (IGN Géoplateforme),
 * stations et prix carburants (data.economie.gouv.fr) */
(function () {
  const DEFAULT_VALHALLA = 'https://valhalla1.openstreetmap.de';
  let VALHALLA = DEFAULT_VALHALLA;
  try { VALHALLA = localStorage.getItem('scootway.valhalla') || DEFAULT_VALHALLA; } catch (e) { /* hors navigateur */ }
  const GEOCODER = 'https://data.geopf.fr/geocodage';
  const FUEL_DS = 'https://data.economie.gouv.fr/api/explore/v2.1/catalog/datasets/prix-des-carburants-en-france-flux-instantane-v2';
  // Distance à vol d'oiseau au-delà de laquelle un trajet est calculé par étapes.
  // Serveur public FOSSGIS : 200 km max par calcul. Serveur dédié (dossier server/) : 1 500 km,
  // donc tout trajet en France passe en un seul calcul. Si un serveur personnalisé a une limite
  // plus basse, sa réponse (erreur 154) la donne et on revient au calcul par étapes.
  const PUBLIC_MAX_DIRECT_KM = 165;
  const CUSTOM_MAX_DIRECT_KM = 1400;
  const SPLIT_KM = 135;      // longueur d'une étape pour les longs trajets
  const isCustomServer = () => VALHALLA !== DEFAULT_VALHALLA;
  let maxDirectKm = isCustomServer() ? CUSTOM_MAX_DIRECT_KM : PUBLIC_MAX_DIRECT_KM;
  const splitKm = () => Math.min(maxDirectKm - 30, Math.max(SPLIT_KM, maxDirectKm * 0.8));

  // ---------- utilitaires réseau ----------
  async function fetchJSON(url, opts = {}, timeout = 25000, retries = 1) {
    for (let attempt = 0; ; attempt++) {
      const t0 = Date.now();
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeout);
      try {
        const r = await fetch(url, { ...opts, signal: ctrl.signal });
        const j = await r.json().catch(() => ({}));
        if (r.status === 429 && attempt < retries + 2) { await sleep(800 * (attempt + 1)); continue; }
        if (!r.ok) {
          const err = new Error(j.error || j.message || 'HTTP ' + r.status);
          err.code = j.error_code; err.status = r.status;
          throw err;
        }
        return j;
      } catch (e) {
        if (e.name === 'AbortError') { e.message = 'Délai dépassé'; e.network = true; }
        else if (e instanceof TypeError) { e.message = 'Serveur injoignable'; e.network = true; }
        // nouvel essai seulement après un échec rapide : si le serveur a mis longtemps à ne pas
        // répondre (panne, blocage), réessayer doublerait l'attente pour rien
        const quick = Date.now() - t0 < 8000;
        if (attempt < retries && quick && !(e.status >= 400 && e.status < 500)) { await sleep(600); continue; }
        throw e;
      } finally { clearTimeout(timer); }
    }
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function pool(items, size, fn) {
    const out = new Array(items.length);
    let next = 0, failed = false; // après un échec, les autres ne lancent plus de nouvelles tâches
    const workers = Array.from({ length: Math.min(size, items.length) }, async () => {
      while (!failed && next < items.length) {
        const i = next++;
        try { out[i] = await fn(items[i], i); } catch (e) { failed = true; throw e; }
      }
    });
    await Promise.all(workers);
    return out;
  }

  // ---------- routage ----------
  // Le serveur public est partagé : 2 requêtes simultanées max, espacées d'au moins 150 ms
  const lim = { active: 0, queue: [], max: 2, gap: 150, next: 0, seq: 0 };
  function limited(fn, server) {
    return new Promise((resolve, reject) => { lim.queue.push({ fn, resolve, reject, server, seq: ++lim.seq }); drain(); });
  }
  function drain() {
    while (lim.active < lim.max && lim.queue.length) {
      const job = lim.queue.shift();
      lim.active++;
      const wait = Math.max(0, lim.next - Date.now());
      lim.next = Date.now() + wait + lim.gap;
      setTimeout(() => {
        const lastQueued = lim.seq;
        job.fn().then(job.resolve, (e) => {
          // serveur injoignable ou muet : inutile de faire attendre les requêtes déjà en file pour
          // ce serveur (celles ajoutées depuis, par un nouvel essai, tentent leur chance)
          if (e && e.network) {
            lim.queue = lim.queue.filter((j) => {
              if (j.server !== job.server || j.seq > lastQueued) return true;
              j.reject(e);
              return false;
            });
          }
          job.reject(e);
        }).finally(() => { lim.active--; drain(); });
      }, wait);
    }
  }
  function valhalla(body) {
    const server = VALHALLA;
    // un serveur dédié calcule les longs trajets d'un seul coup : on lui laisse plus de temps
    const timeout = isCustomServer() ? 60000 : 25000;
    return limited(() => fetchJSON(server + '/route', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }, timeout), server);
  }
  function setServer(url) {
    VALHALLA = (url || DEFAULT_VALHALLA).replace(/\/+$/, '');
    maxDirectKm = isCustomServer() ? CUSTOM_MAX_DIRECT_KM : PUBLIC_MAX_DIRECT_KM;
    try { if (url) localStorage.setItem('scootway.valhalla', VALHALLA); else localStorage.removeItem('scootway.valhalla'); } catch (e) { /* */ }
  }
  const getServer = () => VALHALLA;

  // Erreur 154 « Path distance exceeds the max distance limit: 200000 meters » :
  // on retient la limite du serveur pour découper les trajets suivants. Renvoie true si elle a baissé.
  function learnLimit(e) {
    if (!e || e.code !== 154) return false;
    const m = /(\d+)\s*meters/.exec(e.message || '');
    const km = m ? Math.max(40, (+m[1] / 1000) * 0.82) : PUBLIC_MAX_DIRECT_KM;
    if (km >= maxDirectKm) return false;
    maxDirectKm = km;
    return true;
  }
  // Relance le calcul, par étapes cette fois, si le serveur a refusé la distance
  async function withDistanceLimit(fn) {
    try { return await fn(); } catch (e) {
      if (learnLimit(e)) return fn();
      throw e;
    }
  }

  // Variantes de profil : "standard" (le plus rapide), "calme" (évite les grands axes)
  function costing(scooter, variant, prefs) {
    const o = {
      top_speed: Math.max(20, Math.min(scooter.v || 45, 45)),
      use_primary: variant === 'calm' ? 0.0 : variant === 'fast' ? 0.9 : 0.5,
      use_hills: prefs.avoidHills ? 0.05 : 0.5,
      use_living_streets: variant === 'calm' ? 0.6 : 0.2,
      use_ferry: 0.3,
    };
    return { motor_scooter: o };
  }

  const loc = (p, extra = {}) => ({ lon: p.lon, lat: p.lat, radius: 60, ...extra });

  async function rawRoute(a, b, scooter, variant, prefs, alternates = 0) {
    const body = {
      locations: [loc(a), loc(b)], costing: 'motor_scooter', costing_options: costing(scooter, variant, prefs),
      language: 'fr-FR', units: 'kilometers', alternates,
    };
    try {
      const j = await valhalla(body);
      return [j.trip, ...(j.alternates || []).map((x) => x.trip)];
    } catch (e) {
      if (e.code === 442 || e.code === 171) { // pas de chemin : élargir la zone d'accroche
        body.locations = [loc(a, { radius: 250 }), loc(b, { radius: 250 })];
        body.alternates = 0;
        const j = await valhalla(body);
        return [j.trip];
      }
      throw e;
    }
  }

  // Squelette "voiture sans autoroute" pour découper un long trajet en étapes sous la limite du serveur
  const skeletonCache = new Map();
  function skeletons(a, b) {
    const step = splitKm();
    const key = [a.lon, a.lat, b.lon, b.lat].map((x) => x.toFixed(4)).join(',') + '@' + Math.round(step);
    if (!skeletonCache.has(key)) {
      const p = valhalla({
        locations: [loc(a), loc(b)], costing: 'auto',
        costing_options: { auto: { use_highways: 0, use_tolls: 0, top_speed: 80 } },
        directions_type: 'none', units: 'kilometers', alternates: 2,
      }).then((j) => [j.trip, ...(j.alternates || []).map((x) => x.trip)].map((trip) => {
        const coords = Geo.decodePolyline(trip.legs[0].shape);
        const route = { coords, cum: Geo.cumulative(coords) };
        const total = route.cum[route.cum.length - 1];
        const n = Math.ceil(total / step);
        const pts = [];
        for (let k = 1; k < n; k++) {
          const q = Geo.pointAlong(route, (total * k) / n).point;
          pts.push({ lon: q[0], lat: q[1] });
        }
        return pts;
      }));
      skeletonCache.set(key, p);
      p.catch(() => skeletonCache.delete(key));
    }
    return skeletonCache.get(key);
  }

  // Calcule un itinéraire complet passant par points[] (départ, étapes..., arrivée)
  // corridor : indice du couloir alternatif à suivre pour les longues étapes
  async function routeThrough(points, scooter, variant, prefs, corridor = 0) {
    const segs = []; // {a, b, endKind}
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i], b = points[i + 1];
      const endKind = i === points.length - 2 ? 'end' : 'via';
      const crow = Geo.haversine([a.lon, a.lat], [b.lon, b.lat]);
      if (crow < maxDirectKm) { segs.push({ a, b, endKind, via: b }); continue; }
      const all = await skeletons(a, b);
      if (corridor >= all.length) throw Object.assign(new Error('Pas de couloir alternatif'), { code: 'noalt' });
      const chain = [a, ...all[corridor], b];
      for (let k = 0; k < chain.length - 1; k++)
        segs.push({ a: chain[k], b: chain[k + 1], endKind: k === chain.length - 2 ? endKind : 'split', via: b });
    }
    const trips = await pool(segs, 2, async (s) => (await rawRoute(s.a, s.b, scooter, variant, prefs, 0))[0]);
    return stitch(trips.map((t, i) => ({ trip: t, endKind: segs[i].endKind, via: segs[i].via })), variant);
  }

  // Fusionne des trajets Valhalla en un seul objet itinéraire normalisé
  function stitch(parts, variant) {
    const coords = [];
    const maneuvers = [];
    let duration = 0, distance = 0;
    parts.forEach((part, pi) => {
      part.trip.legs.forEach((leg, li) => {
        const shape = Geo.decodePolyline(leg.shape);
        const offset = coords.length ? coords.length - 1 : 0;
        if (coords.length) shape.shift();
        coords.push(...shape);
        const isLastLeg = li === part.trip.legs.length - 1;
        leg.maneuvers.forEach((m) => {
          const isStart = m.type >= 1 && m.type <= 3;
          const isEnd = m.type >= 4 && m.type <= 6;
          if (isStart && maneuvers.length) { // jonction entre deux étapes de calcul : silencieuse
            const afterSplit = pi > 0 && li === 0 && parts[pi - 1].endKind === 'split';
            maneuvers.push({ ...pick(m), idx: m.begin_shape_index + offset, silent: afterSplit });
            return;
          }
          if (isEnd && !(pi === parts.length - 1 && isLastLeg)) {
            if (part.endKind === 'via' && isLastLeg) {
              maneuvers.push({ ...pick(m), idx: m.begin_shape_index + offset, via: true,
                instruction: 'Étape : ' + (part.via.label || 'station essence'),
                verbal: 'Vous arrivez à votre étape.' });
            }
            return;
          }
          maneuvers.push({ ...pick(m), idx: m.begin_shape_index + offset });
        });
      });
      duration += part.trip.summary.time;
      distance += part.trip.summary.length;
    });
    const route = { coords, cum: Geo.cumulative(coords), maneuvers, duration, distance, variant };
    finalize(route);
    return route;
  }

  function pick(m) {
    return {
      type: m.type, instruction: m.instruction, length: m.length, time: m.time,
      names: m.street_names || m.begin_street_names || [],
      alert: m.verbal_transition_alert_instruction || m.verbal_pre_transition_instruction || m.instruction,
      verbal: m.verbal_pre_transition_instruction || m.instruction,
      exit: m.roundabout_exit_count,
    };
  }

  // Ajoute km/temps cumulés par manœuvre et les indicateurs de fréquentation
  function finalize(route) {
    let t = 0;
    route.maneuvers.forEach((m) => {
      m.km = route.cum[Math.min(m.idx, route.cum.length - 1)];
      m.t0 = t; t += m.time || 0;
    });
    route.distance = route.cum[route.cum.length - 1];
    route.index = Geo.buildSegmentIndex(route.coords);
    let tot = 0, w = 0, major = 0;
    route.maneuvers.forEach((m) => {
      const len = m.length || 0; if (!len) return;
      const rw = roadWeight(m.names);
      tot += len; w += len * rw; if (rw >= 0.65) major += len;
    });
    route.traffic = tot ? w / tot : 0.35;
    route.majorShare = tot ? major / tot : 0;
    route.sig = route.maneuvers.map((m) => m.names[0] || '').filter(Boolean).slice(0, 40).join('|');
  }

  function roadWeight(names) {
    const s = (names || []).join(' ');
    if (/(^|\s)N\s?\d+/.test(s)) return 1.0;
    if (/(^|\s)D\s?\d+/.test(s)) return 0.65;
    if (/^(Avenue|Boulevard|Bd|Cours|Route|Quai|Pont|Rocade)\b/i.test(s)) return 0.5;
    if (/^(Rue|Chemin|Allée|Impasse|Place|Voie|Sentier|Passage|Square|Villa|Cité|Résidence|Lotissement|Hameau|Ruelle|Sente)/i.test(s)) return 0.2;
    return 0.35;
  }

  // Deux itinéraires sont des doublons s'ils se superposent presque entièrement
  function isDuplicate(a, b) {
    if (a.sig && a.sig === b.sig) return true;
    if (Math.abs(a.distance - b.distance) / a.distance > 0.08) return false;
    const N = 80;
    let shared = 0;
    for (let k = 1; k < N; k++) {
      const p = Geo.pointAlong(b, (b.distance * k) / N).point;
      const n = Geo.nearestOnRoute(p, a, a.index);
      if (n && n.dist < 0.04) shared++;
    }
    return shared / (N - 1) > 0.9;
  }

  // Point d'entrée : propose plusieurs itinéraires autorisés aux 50cc
  async function planRoutes(start, end, scooter, prefs, vias = []) {
    const points = [start, ...vias, end];
    const crow = points.slice(1).reduce((s, p, i) => s + Geo.haversine([points[i].lon, points[i].lat], [p.lon, p.lat]), 0);
    const mainVariant = prefs.calm ? 'calm' : 'std';
    const otherVariant = prefs.calm ? 'fast' : 'calm';

    let routes = await withDistanceLimit(async () => {
      const found = [];
      if (!vias.length && crow < maxDirectKm) {
        const [main, other] = await Promise.allSettled([
          rawRoute(start, end, scooter, mainVariant, prefs, 2),
          rawRoute(start, end, scooter, otherVariant, prefs, 0),
        ]);
        if (main.status === 'rejected' && other.status === 'rejected') throw main.reason;
        if (main.status === 'fulfilled') main.value.forEach((t) => found.push(stitch([{ trip: t, endKind: 'end' }], mainVariant)));
        if (other.status === 'fulfilled') other.value.forEach((t) => found.push(stitch([{ trip: t, endKind: 'end' }], otherVariant)));
      } else {
        const jobs = [
          routeThrough(points, scooter, mainVariant, prefs, 0),
          routeThrough(points, scooter, otherVariant, prefs, 0),
        ];
        if (!vias.length) jobs.push(routeThrough(points, scooter, mainVariant, prefs, 1));
        const res = await Promise.allSettled(jobs);
        res.forEach((r) => r.status === 'fulfilled' && found.push(r.value));
        if (!found.length) throw res[0].reason;
      }
      return found;
    });

    const uniq = [];
    routes.forEach((r) => { if (!uniq.some((u) => isDuplicate(u, r))) uniq.push(r); });
    routes = uniq;
    if (prefs.calm) routes.sort((a, b) => a.traffic - b.traffic || a.duration - b.duration);
    else routes.sort((a, b) => a.duration - b.duration);
    routes = routes.slice(0, 3);

    const fastest = routes.reduce((m, r) => (r.duration < m.duration ? r : m), routes[0]);
    const calmest = routes.reduce((m, r) => (r.traffic < m.traffic ? r : m), routes[0]);
    routes.forEach((r, i) => {
      r.id = 'r' + i + '_' + Date.now();
      r.tags = [];
      if (r === fastest) r.tags.push('fast');
      if (r === calmest && routes.length > 1 && calmest.traffic < fastest.traffic - 0.03) r.tags.push('calm');
      r.start = start; r.end = end; r.vias = vias;
    });
    return routes;
  }

  // Itinéraire unique (recalcul pendant la navigation)
  async function reroute(points, scooter, prefs, variant) {
    const r = await withDistanceLimit(() => routeThrough(points, scooter, variant || (prefs.calm ? 'calm' : 'std'), prefs));
    r.id = 'rr_' + Date.now(); r.tags = []; r.start = points[0]; r.end = points[points.length - 1];
    return r;
  }

  // ---------- géocodage ----------
  async function geocode(q, near) {
    const params = new URLSearchParams({ q, limit: '8', autocomplete: '1', index: 'address,poi' });
    if (near) { params.set('lat', near.lat.toFixed(5)); params.set('lon', near.lon.toFixed(5)); }
    const j = await fetchJSON(GEOCODER + '/search?' + params, {}, 8000, 0);
    const out = [];
    (j.features || []).forEach((f) => {
      const [lon, lat] = f.geometry.coordinates;
      if (!Geo.inFrance(lon, lat)) return;
      const p = f.properties;
      let label, sub, kind;
      if (p._type === 'poi' || p.toponym) {
        label = p.toponym || (p.name && p.name[0]) || q;
        const city = Array.isArray(p.city) ? p.city[p.city.length - 1] : p.city;
        sub = [(p.category || [])[0], city, (p.postcode || [])[0]].filter(Boolean).join(' · ');
        kind = 'poi';
      } else {
        label = p.name || p.label;
        sub = [p.postcode, p.city].filter(Boolean).join(' ');
        if (p.type === 'municipality') { label = p.city || p.label; sub = p.context || p.postcode; }
        kind = p.type;
      }
      const key = label + sub;
      if (!out.some((o) => o.key === key)) out.push({ key, label, sub, lon, lat, kind, full: p.label || [label, sub].join(', ') });
    });
    return out.slice(0, 7);
  }

  async function reverse(lon, lat) {
    try {
      const j = await fetchJSON(GEOCODER + '/reverse?' + new URLSearchParams({ lon, lat, limit: '1' }), {}, 6000, 0);
      const f = j.features && j.features[0];
      if (!f) return null;
      return { label: f.properties.name || f.properties.label, sub: [f.properties.postcode, f.properties.city].filter(Boolean).join(' '), full: f.properties.label };
    } catch (e) { return null; }
  }

  // ---------- stations carburant ----------
  const FIELDS = 'id,geom,adresse,ville,cp,pop,sp95_prix,e10_prix,sp98_prix,sp95_maj,e10_maj,sp98_maj,horaires_automate_24_24,carburants_rupture_temporaire';
  const bboxCache = new Map();

  function normStation(s) {
    const lon = s.geom && s.geom.lon, lat = s.geom && s.geom.lat;
    if (lon == null || lat == null) return null;
    const rupt = String(s.carburants_rupture_temporaire || '');
    const price = (v, name) => (v != null && !rupt.includes(name) ? v : null);
    return {
      id: s.id, lon, lat,
      addr: titleCase(s.adresse || ''), city: titleCase(s.ville || ''), cp: s.cp,
      highway: s.pop === 'A',
      prices: { E10: price(s.e10_prix, 'E10'), SP95: price(s.sp95_prix, 'SP95'), SP98: price(s.sp98_prix, 'SP98') },
      maj: { E10: s.e10_maj, SP95: s.sp95_maj, SP98: s.sp98_maj },
      h24: s.horaires_automate_24_24 === 'Oui',
    };
  }

  function titleCase(s) {
    return s.toLowerCase().replace(/(^|[\s\-'’,(])([a-zàâäéèêëîïôöùûüç])/g, (m, a, b) => a + b.toUpperCase())
      .replace(/\b(De|Du|Des|La|Le|Les|Et|D'|L'|Sur|En|Aux?)\b/g, (m) => m.toLowerCase());
  }

  async function stationsInBBox([minLon, minLat, maxLon, maxLat]) {
    const key = [minLon, minLat, maxLon, maxLat].map((x) => x.toFixed(3)).join(',');
    if (bboxCache.has(key)) return bboxCache.get(key);
    const where = `in_bbox(geom, ${minLat.toFixed(5)}, ${minLon.toFixed(5)}, ${maxLat.toFixed(5)}, ${maxLon.toFixed(5)})`;
    const url = FUEL_DS + '/exports/json?' + new URLSearchParams({ select: FIELDS, where });
    const p = fetchJSON(url, {}, 20000, 1).then((arr) => arr.map(normStation).filter(Boolean));
    bboxCache.set(key, p);
    p.catch(() => bboxCache.delete(key));
    return p;
  }

  // Stations à proximité d'un itinéraire (hors aires d'autoroute, interdites aux 50cc)
  async function stationsAlongRoute(route, maxOffsetKm = 1.0) {
    if (route._stations) return route._stations;
    const chunks = [];
    const step = 30;
    const pad = Math.max(0.012, maxOffsetKm / 80);
    for (let s = 0; s < route.distance; s += step) {
      const from = Geo.pointAlong(route, s).seg;
      const to = Geo.pointAlong(route, Math.min(route.distance, s + step)).seg + 1;
      chunks.push(Geo.bboxOf(route.coords.slice(from, to + 1), pad));
    }
    const res = await pool(chunks, 4, (b) => stationsInBBox(b).catch(() => []));
    const seen = new Map();
    res.flat().forEach((st) => { if (!seen.has(st.id)) seen.set(st.id, st); });
    const out = [];
    seen.forEach((st) => {
      if (st.highway) return;
      const n = Geo.nearestOnRoute([st.lon, st.lat], route, route.index);
      if (n && n.dist <= maxOffsetKm) out.push({ ...st, along: n.along, offset: n.dist });
    });
    out.sort((a, b) => a.along - b.along);
    route._stations = out;
    return out;
  }

  async function stationsAround(lon, lat, radiusKm = 5) {
    const dLat = radiusKm / 111, dLon = radiusKm / (111 * Math.cos((lat * Math.PI) / 180));
    const list = await stationsInBBox([lon - dLon, lat - dLat, lon + dLon, lat + dLat]);
    return list.filter((s) => !s.highway).map((s) => ({ ...s, dist: Geo.haversine([lon, lat], [s.lon, s.lat]) }))
      .filter((s) => s.dist <= radiusKm).sort((a, b) => a.dist - b.dist);
  }

  window.API = {
    setServer, getServer, DEFAULT_VALHALLA, planRoutes, reroute, geocode, reverse, stationsInBBox, stationsAlongRoute, stationsAround,
    get MAX_DIRECT_KM() { return maxDirectKm; }, // dépend du serveur configuré
  };
})();
