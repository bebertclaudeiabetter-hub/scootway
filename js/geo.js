/* Outils géographiques */
(function () {
  const R = 6371.0088; // km
  const rad = (d) => (d * Math.PI) / 180;
  const deg = (r) => (r * 180) / Math.PI;

  // Emprise France métropolitaine + Corse
  const FRANCE = { minLon: -5.6, maxLon: 9.7, minLat: 41.3, maxLat: 51.15 };

  function haversine(a, b) { // a, b = [lon, lat] -> km
    const dLat = rad(b[1] - a[1]);
    const dLon = rad(b[0] - a[0]);
    const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
  }

  function bearing(a, b) {
    const y = Math.sin(rad(b[0] - a[0])) * Math.cos(rad(b[1]));
    const x = Math.cos(rad(a[1])) * Math.sin(rad(b[1])) - Math.sin(rad(a[1])) * Math.cos(rad(b[1])) * Math.cos(rad(b[0] - a[0]));
    return (deg(Math.atan2(y, x)) + 360) % 360;
  }

  // Polyline Valhalla (précision 6) -> [[lon, lat], ...]
  function decodePolyline(str, precision = 6) {
    let index = 0, lat = 0, lon = 0;
    const coords = [];
    const factor = Math.pow(10, precision);
    while (index < str.length) {
      let b, shift = 0, result = 0;
      do { b = str.charCodeAt(index++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
      lat += result & 1 ? ~(result >> 1) : result >> 1;
      shift = 0; result = 0;
      do { b = str.charCodeAt(index++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
      lon += result & 1 ? ~(result >> 1) : result >> 1;
      coords.push([lon / factor, lat / factor]);
    }
    return coords;
  }

  function cumulative(coords) {
    const cum = new Float64Array(coords.length);
    for (let i = 1; i < coords.length; i++) cum[i] = cum[i - 1] + haversine(coords[i - 1], coords[i]);
    return cum;
  }

  // Projection locale équirectangulaire (précise à quelques km)
  function projectOnSegment(p, a, b) {
    const k = Math.cos(rad(p[1]));
    const ax = a[0] * k, ay = a[1], bx = b[0] * k, by = b[1], px = p[0] * k, py = p[1];
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let t = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    return { t, point: q, dist: haversine(p, q) };
  }

  // Index spatial en grille des segments d'une polyligne
  function buildSegmentIndex(coords, cell = 0.02) {
    const grid = new Map();
    const key = (x, y) => x + ':' + y;
    for (let i = 0; i < coords.length - 1; i++) {
      const a = coords[i], b = coords[i + 1];
      const x0 = Math.floor(Math.min(a[0], b[0]) / cell), x1 = Math.floor(Math.max(a[0], b[0]) / cell);
      const y0 = Math.floor(Math.min(a[1], b[1]) / cell), y1 = Math.floor(Math.max(a[1], b[1]) / cell);
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
        const k = key(x, y);
        let arr = grid.get(k);
        if (!arr) grid.set(k, (arr = []));
        arr.push(i);
      }
    }
    return {
      cell, grid,
      nearby(p, radiusCells = 1) {
        const cx = Math.floor(p[0] / cell), cy = Math.floor(p[1] / cell);
        const out = new Set();
        for (let x = cx - radiusCells; x <= cx + radiusCells; x++)
          for (let y = cy - radiusCells; y <= cy + radiusCells; y++) {
            const arr = grid.get(key(x, y));
            if (arr) arr.forEach((i) => out.add(i));
          }
        return out;
      },
    };
  }

  // Point le plus proche sur la route -> { dist (km), along (km), seg }
  function nearestOnRoute(p, route, index, segHint = null, windowSize = 80) {
    let best = null;
    const test = (i) => {
      const pr = projectOnSegment(p, route.coords[i], route.coords[i + 1]);
      if (!best || pr.dist < best.dist) {
        const segLen = route.cum[i + 1] - route.cum[i];
        best = { dist: pr.dist, along: route.cum[i] + segLen * pr.t, seg: i, point: pr.point };
      }
    };
    if (segHint != null) {
      const lo = Math.max(0, segHint - 10), hi = Math.min(route.coords.length - 2, segHint + windowSize);
      for (let i = lo; i <= hi; i++) test(i);
      if (best && best.dist < 0.08) return best;
    }
    const cands = index ? index.nearby(p, 1) : null;
    if (cands && cands.size) cands.forEach(test);
    else for (let i = 0; i < route.coords.length - 1; i++) test(i);
    return best;
  }

  // Point situé à une distance donnée le long de la route
  function pointAlong(route, km) {
    const { coords, cum } = route;
    if (km <= 0) return { point: coords[0], seg: 0 };
    const total = cum[cum.length - 1];
    if (km >= total) return { point: coords[coords.length - 1], seg: coords.length - 2 };
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= km) lo = mid; else hi = mid; }
    const segLen = cum[hi] - cum[lo];
    const t = segLen > 0 ? (km - cum[lo]) / segLen : 0;
    const a = coords[lo], b = coords[hi];
    return { point: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], seg: lo };
  }

  function bboxOf(coords, padDeg = 0) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const c of coords) {
      if (c[0] < minX) minX = c[0]; if (c[0] > maxX) maxX = c[0];
      if (c[1] < minY) minY = c[1]; if (c[1] > maxY) maxY = c[1];
    }
    return [minX - padDeg, minY - padDeg, maxX + padDeg, maxY + padDeg];
  }

  function inFrance(lon, lat) {
    return lon >= FRANCE.minLon && lon <= FRANCE.maxLon && lat >= FRANCE.minLat && lat <= FRANCE.maxLat;
  }

  // Formatage
  function fmtDist(km) {
    if (km < 0.05) return Math.max(10, Math.round(km * 100) * 10) + ' m';
    if (km < 1) return Math.round(km * 20) * 50 + ' m';
    if (km < 10) return km.toFixed(1).replace('.', ',') + ' km';
    return Math.round(km) + ' km';
  }
  function fmtDur(sec) {
    const m = Math.max(1, Math.round(sec / 60));
    if (m < 60) return m + ' min';
    const h = Math.floor(m / 60), mm = m % 60;
    return h + ' h ' + String(mm).padStart(2, '0');
  }
  function fmtClock(date) {
    return date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  }
  const fmtNum = (n, d = 1) => n.toFixed(d).replace('.', ',');
  const fmtPrice = (p) => (p == null ? '—' : p.toFixed(3).replace('.', ',') + ' €');

  window.Geo = {
    FRANCE, haversine, bearing, decodePolyline, cumulative, projectOnSegment, buildSegmentIndex,
    nearestOnRoute, pointAlong, bboxOf, inFrance, fmtDist, fmtDur, fmtClock, fmtNum, fmtPrice,
  };
})();
