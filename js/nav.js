/* ScootWay — navigation guidée */
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const G = window.Geo;
  const App = window.App;
  const isDesktop = () => window.matchMedia('(min-width: 900px)').matches;
  const OFF_ROUTE_KM = 0.045;

  const Nav = {
    active: false, sim: false,
    start, stop, onFix,
  };
  App.Nav = Nav;

  let S = null;         // état de la session de navigation
  let simTimer = null, simMult = 1, simAlong = 0;
  let wakeLock = null;

  function prepRoute(route) {
    // temps restant cumulé depuis chaque manœuvre
    const n = route.maneuvers.length;
    const after = new Float64Array(n + 1);
    for (let i = n - 1; i >= 0; i--) after[i] = after[i + 1] + (route.maneuvers[i].time || 0);
    route._tAfter = after;
    route._viaAlong = (route.vias || []).map((v) => G.nearestOnRoute([v.lon, v.lat], route, route.index).along);
  }

  function start(route, plan, opts = {}) {
    prepRoute(route);
    const sc = App.scooter;
    S = {
      route, plan,
      manIdx: 1, seg: 0, along: 0, offCount: 0, rerouting: false,
      announced: new Map(), stopAnnounced: new Set(),
      fuelStart: App.fuelOpts().startLiters, alongBase: 0, traveledBefore: 0,
      perKm: sc.c / 100, tank: sc.t, reserve: sc.t * App.settings.reservePct,
      follow: true, followTimer: null, lastDraw: 0, lastFix: null, speedKmh: 0,
      startTime: Date.now(), arrived: false, lowWarned: false,
    };
    Nav.active = true; App.navActive = true;
    Nav.sim = !!opts.sim;
    document.body.classList.add('navigating');
    $('#nav').hidden = false;
    $('#navThen').hidden = true; hideAlert();
    $('#navSimSpeed').hidden = !Nav.sim;
    $('#navRecenter').hidden = true;
    updateVoiceBtn();
    App.clearStations();
    App.showStopMarkers(plan);
    App.setRouteLine(route.coords);
    requestWakeLock();

    const first = route.maneuvers[0];
    App.say('C\'est parti ! ' + (first ? first.verbal : ''));
    if (Nav.sim) {
      simAlong = 0; simMult = 1; $('#navSimSpeed').textContent = 'x1';
      simTimer = setInterval(simTick, 250);
      simTick();
    } else if (App.me) {
      onFix(App.me);
    }
    App.map.on('dragstart', onUserDrag);
  }

  function stop(arrived) {
    if (!Nav.active) return;
    const summary = S ? { arrived: !!arrived, fuelLeft: fuelNow() } : null;
    Nav.active = false; App.navActive = false;
    clearInterval(simTimer); simTimer = null;
    if (S && S.followTimer) clearTimeout(S.followTimer);
    App.map.off('dragstart', onUserDrag);
    if (window.speechSynthesis) speechSynthesis.cancel();
    releaseWakeLock();
    $('#nav').hidden = true;
    const card = document.querySelector('.arrive-card'); if (card) card.remove();
    S = null;
    App.afterNav(summary);
  }

  // ---------- simulation ----------
  function simTick() {
    if (!S || S.arrived) return;
    const kmh = Math.min(45, App.scooter.v || 45) * 0.92;
    simAlong += (kmh / 3600) * 0.25 * simMult;
    const r = S.route;
    const p = G.pointAlong(r, Math.min(simAlong, r.distance));
    const ahead = G.pointAlong(r, Math.min(simAlong + 0.02, r.distance)).point;
    onFix({ lon: p.point[0], lat: p.point[1], speed: kmh / 3.6, heading: G.bearing(p.point, ahead), sim: true, t: Date.now() });
  }
  $('#navSimSpeed').addEventListener('click', () => {
    simMult = simMult === 1 ? 4 : simMult === 4 ? 12 : 1;
    $('#navSimSpeed').textContent = 'x' + simMult;
  });

  // ---------- traitement d'une position ----------
  function onFix(fix) {
    if (!S || S.arrived) return;
    const r = S.route;
    const pt = [fix.lon, fix.lat];
    const snap = G.nearestOnRoute(pt, r, r.index, S.seg);
    if (!snap) return;

    // vitesse
    let kmh = fix.speed != null && fix.speed >= 0 ? fix.speed * 3.6 : null;
    if (kmh == null && S.lastFix) {
      const dt = (fix.t - S.lastFix.t) / 3600000;
      if (dt > 0) kmh = G.haversine([S.lastFix.lon, S.lastFix.lat], pt) / dt;
    }
    S.speedKmh = kmh == null ? S.speedKmh : S.speedKmh * 0.4 + kmh * 0.6;
    S.lastFix = fix;

    // hors itinéraire ?
    if (!fix.sim && snap.dist > OFF_ROUTE_KM + Math.min(0.05, (fix.acc || 0) / 1000)) {
      S.offCount++;
      if (S.offCount >= 3 && !S.rerouting) reroute(fix);
    } else S.offCount = 0;

    const onRoute = snap.dist <= OFF_ROUTE_KM * 1.5;
    S.seg = snap.seg;
    if (onRoute) S.along = Math.max(S.along - 0.03, snap.along);

    const along = S.along;
    const remain = Math.max(0, r.distance - along);

    // manœuvre suivante
    let mi = Math.max(1, S.manIdx);
    while (mi < r.maneuvers.length - 1 && r.maneuvers[mi].km <= along + 0.008) mi++;
    while (mi < r.maneuvers.length - 1 && r.maneuvers[mi].silent) mi++;
    S.manIdx = mi;
    const m = r.maneuvers[mi] || r.maneuvers[r.maneuvers.length - 1];
    const dist = Math.max(0, m.km - along);
    renderManeuver(m, dist, mi);
    speakManeuver(m, mi, dist);

    // temps restant
    const prev = r.maneuvers[mi - 1];
    const partial = prev && prev.length ? (prev.time || 0) * Math.min(1, dist / prev.length) : 0;
    const remTime = r._tAfter[mi] + partial;
    $('#navEta').textContent = G.fmtClock(new Date(Date.now() + remTime * 1000));
    $('#navRemTime').textContent = G.fmtDur(remTime);
    $('#navRemDist').textContent = G.fmtDist(remain);

    // vitesse affichée (bridage 45 km/h)
    const sp = Math.round(S.speedKmh || 0);
    $('#navSpeed b').textContent = sp;
    $('#navSpeed').classList.toggle('over', sp > (App.scooter.v || 45) + 2);

    // essence
    updateFuel(along);
    checkStops(along);

    // marqueur + caméra
    const shown = onRoute ? snap.point : pt;
    const ahead = G.pointAlong(r, Math.min(r.distance, along + 0.03)).point;
    const bearing = onRoute ? G.bearing(snap.point, ahead) : (fix.heading != null && !isNaN(fix.heading) ? fix.heading : 0);
    App.setMeMarker(shown[0], shown[1], bearing, true);
    if (S.follow) camera(shown, bearing, dist);

    // tracé restant
    const now = Date.now();
    if (now - S.lastDraw > 900) {
      S.lastDraw = now;
      App.setRouteLine([shown, ...r.coords.slice(snap.seg + 1)]);
    }

    // arrivée
    const dEnd = G.haversine(pt, r.coords[r.coords.length - 1]);
    if (remain < 0.025 || (dEnd < 0.03 && along > r.distance * 0.5)) arrive();
  }

  function camera(center, bearing, distToMan) {
    const sp = S.speedKmh || 0;
    let zoom = sp < 18 ? 17.4 : sp < 35 ? 16.9 : 16.5;
    if (distToMan < 0.15) zoom += 0.4;
    const h = window.innerHeight;
    App.map.easeTo({
      center, bearing, pitch: 52, zoom,
      padding: isDesktop() ? { top: h * 0.35, bottom: 60, left: 0, right: 0 } : { top: h * 0.42, bottom: 90, left: 0, right: 0 },
      duration: Nav.sim ? 260 : 950, easing: (t) => t,
    });
  }

  function onUserDrag() {
    if (!S) return;
    S.follow = false;
    $('#navRecenter').hidden = false;
    clearTimeout(S.followTimer);
    S.followTimer = setTimeout(recenter, 12000);
  }
  function recenter() {
    if (!S) return;
    S.follow = true; $('#navRecenter').hidden = true;
  }
  $('#navRecenter').addEventListener('click', recenter);

  // ---------- bandeau de manœuvre ----------
  function streetOf(m) {
    if (m.via) return m.instruction;
    if (m.type >= 4 && m.type <= 6) return 'Destination : ' + (S.route.end && S.route.end.label || 'arrivée');
    if (m.names && m.names.length) return m.names[0];
    return m.instruction.replace(/\.$/, '');
  }
  function renderManeuver(m, dist, mi) {
    $('#navIcon').innerHTML = App.manIcon(m, '#fff', '#33ccff');
    $('#navDist').textContent = dist < 0.015 ? 'Maintenant' : G.fmtDist(dist);
    $('#navStreet').textContent = streetOf(m);
    const next = S.route.maneuvers.slice(mi + 1).find((x) => !x.silent);
    const then = $('#navThen');
    if (next && next.km - m.km < 0.25 && (m.via || !(m.type >= 4 && m.type <= 6))) {
      then.hidden = false;
      then.innerHTML = 'Puis ' + App.manIcon(next, '#fff', '#33ccff');
    } else then.hidden = true;
  }

  function lowerFirst(s) { return s ? s.charAt(0).toLowerCase() + s.slice(1) : s; }
  function speakDist(km) {
    if (km >= 1) return (Math.round(km * 2) / 2).toString().replace('.', ',') + ' kilomètre' + (km >= 1.5 ? 's' : '');
    return Math.round(km * 10) * 100 + ' mètres';
  }
  function speakManeuver(m, mi, dist) {
    let set = S.announced.get(mi);
    if (!set) { set = new Set(); S.announced.set(mi, set); }
    const prevKm = mi > 0 ? S.route.maneuvers[mi - 1].km : 0;
    const legLen = m.km - prevKm;
    const isEnd = !m.via && m.type >= 4 && m.type <= 6;
    if (dist > 0.3 && dist < 0.55 && legLen > 0.7 && !set.has('far')) {
      set.add('far'); set.add('mid');
      App.say('Dans ' + speakDist(dist) + ', ' + lowerFirst(m.alert));
    } else if (dist <= 0.16 && dist > 0.045 && !set.has('mid') && legLen > 0.2) {
      set.add('mid');
      App.say('Dans ' + speakDist(Math.max(0.1, dist)) + ', ' + lowerFirst(m.alert));
    } else if (dist <= 0.04 && !set.has('now')) {
      set.add('now'); set.add('mid'); set.add('far');
      App.say(isEnd ? 'Vous êtes arrivé à destination.' : m.via ? 'Vous arrivez à la station essence.' : m.verbal);
    }
  }

  // ---------- essence ----------
  function fuelNow() {
    if (!S) return null;
    return S.fuelStart - (S.along - S.alongBase) * S.perKm;
  }
  function updateFuel(along) {
    const f = Math.max(0, fuelNow());
    const pct = Math.max(0, Math.min(100, (f / S.tank) * 100));
    const g = $('#navFuel');
    g.querySelector('.gauge-bar i').style.width = pct + '%';
    g.querySelector('small').textContent = Math.round(pct) + ' % · ' + Math.round((f / S.perKm)) + ' km';
    g.classList.toggle('low', f <= S.reserve);
    g.classList.toggle('mid', f > S.reserve && pct < 35);
  }
  function nextStop(along) {
    const stops = (S.plan && S.plan.stops) || [];
    return stops.find((s) => s.along > along - 0.1 && !S.stopAnnounced.has('done' + s.station.id));
  }
  // Alertes essence recalculées à chaque position (station proche, réserve)
  function checkStops(along) {
    // stations dépassées : en simulation on considère le plein fait
    ((S.plan && S.plan.stops) || []).forEach((p) => {
      if (along - p.along >= 0.1 && !S.stopAnnounced.has('done' + p.station.id)) {
        if (Nav.sim) refuel(p, true); else S.stopAnnounced.add('done' + p.station.id);
      }
    });
    const st = nextStop(along);
    const d = st ? st.along - along : Infinity;
    const f = fuelNow();
    if (st) {
      const id = st.station.id;
      if (d < 2.2 && d > 1.2 && !S.stopAnnounced.has('far' + id)) {
        S.stopAnnounced.add('far' + id);
        App.say('Arrêt essence conseillé dans 2 kilomètres, à ' + st.station.city + '.');
      }
      if (d < 0.5 && !S.stopAnnounced.has('near' + id)) {
        S.stopAnnounced.add('near' + id);
        App.say('Station essence ' + (st.offset > 0.08 ? 'à ' + speakDist(Math.max(0.1, st.offset)) + ' de votre route.' : 'sur votre route.'));
      }
    }
    if (f <= S.reserve && !S.lowWarned) {
      S.lowWarned = true;
      App.say(st ? 'Réserve atteinte. Station conseillée dans ' + speakDist(Math.max(0.1, d)) + '.' : 'Réserve atteinte : pensez à faire le plein.');
    }
    if (S.rerouting) return;
    if (st && d < 0.5) {
      const key = 'stop' + st.station.id;
      if (S.alertKey !== key) {
        S.alertKey = key;
        showAlert('<svg><use href="#i-pump"/></svg><span class="al-txt"></span><button class="btn" id="alertRefuel">Plein fait</button>', '', true);
        document.getElementById('alertRefuel').onclick = () => refuel(st);
      }
      $('#navAlert .al-txt').textContent = 'Station ' + st.station.city + ' · ' + G.fmtDist(Math.max(0, d) + st.offset) + ' · ' + G.fmtPrice(st.price);
    } else if (f <= S.reserve) {
      if (S.alertKey !== 'low') { S.alertKey = 'low'; showAlert('', 'danger'); }
      $('#navAlert').textContent = st ? 'Réserve atteinte · station conseillée dans ' + G.fmtDist(d) : 'Réserve atteinte : fais le plein dès que possible';
    } else hideAlert();
  }
  function refuel(st, silent) {
    if (!S) return;
    S.fuelStart = S.tank; S.alongBase = S.along; S.lowWarned = false;
    if (st) S.stopAnnounced.add('done' + st.station.id);
    hideAlert();
    if (!silent) App.say('Plein enregistré.');
    App.toast('Plein enregistré : réservoir à 100 %');
  }
  $('#navRefuel').addEventListener('click', () => { if (S) refuel(nextStop(S.along) && nextStop(S.along).along - S.along < 0.6 ? nextStop(S.along) : null); });

  // ---------- alertes ----------
  function showAlert(html, cls = '', raw) {
    const a = $('#navAlert');
    a.className = 'nav-alert ' + cls;
    if (raw) a.innerHTML = html; else a.textContent = html;
    a.hidden = false;
  }
  function hideAlert() { const a = $('#navAlert'); if (a) a.hidden = true; if (S) S.alertKey = null; }
  function escapeHtml(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  // ---------- recalcul ----------
  async function reroute(fix) {
    S.rerouting = true;
    S.alertKey = 'reroute';
    showAlert('Recalcul de l\'itinéraire…', 'info');
    App.say('Recalcul de l\'itinéraire.');
    const r = S.route;
    const remainingVias = (r.vias || []).filter((v, i) => (r._viaAlong[i] || 0) > S.along + 0.05);
    const pts = [{ lon: fix.lon, lat: fix.lat }, ...remainingVias, r.end];
    try {
      const nr = await API.reroute(pts, App.scooter, App.prefs(), r.variant);
      if (!S) return;
      nr.vias = remainingVias; nr.end = r.end; nr.viaStops = r.viaStops;
      prepRoute(nr);
      const fuel = fuelNow();
      S.traveledBefore += S.along;
      S.route = nr; S.seg = 0; S.along = 0; S.manIdx = 1; S.announced.clear();
      S.fuelStart = fuel; S.alongBase = 0;
      App.setRouteLine(nr.coords);
      hideAlert();
      // nouveau plan essence depuis le niveau actuel
      API.stationsAlongRoute(nr, App.settings.detourKm).then((stations) => {
        if (!S || S.route !== nr) return;
        S.plan = Fuel.plan(nr, stations, App.fuelOpts(Math.max(0, fuel)));
        App.showStopMarkers(S.plan);
      }).catch(() => {});
    } catch (e) {
      showAlert('Recalcul impossible, nouvelle tentative…', 'danger');
    } finally {
      if (S) { S.rerouting = false; S.offCount = 0; }
    }
  }

  // ---------- arrivée ----------
  function arrive() {
    if (S.arrived) return;
    S.arrived = true;
    clearInterval(simTimer); simTimer = null;
    const km = S.traveledBefore + S.route.distance;
    const mins = (Date.now() - S.startTime) / 60000;
    const used = km * S.perKm;
    App.say('Vous êtes arrivé à destination. Bonne journée !');
    const card = document.createElement('div');
    card.className = 'arrive-card';
    card.innerHTML = `<div class="big-ic"><svg><use href="#i-flag"/></svg></div><h2>Bien arrivé !</h2>
      <p>${G.fmtDist(km)}${Nav.sim ? ' (simulation)' : ' en ' + G.fmtDur(mins * 60)} · ≈ ${G.fmtNum(used)} L consommés<br>Essence restante estimée : ${Math.max(0, Math.round((fuelNow() / S.tank) * 100))} %</p>
      <button class="btn go full" id="arriveOk">Terminer</button>`;
    $('#nav').appendChild(card);
    card.querySelector('#arriveOk').addEventListener('click', () => stop(true));
  }

  // ---------- contrôles ----------
  $('#navStop').addEventListener('click', () => stop(false));
  function updateVoiceBtn() {
    $('#navVoice').innerHTML = `<svg><use href="#i-${App.settings.voice ? 'volume' : 'mute'}"/></svg>`;
  }
  $('#navVoice').addEventListener('click', () => {
    App.settings.voice = !App.settings.voice;
    try { localStorage.setItem('scootway.settings', JSON.stringify(App.settings)); } catch (e) { /* */ }
    updateVoiceBtn();
    if (App.settings.voice) App.say('Guidage vocal activé');
    else if (window.speechSynthesis) speechSynthesis.cancel();
  });

  async function requestWakeLock() {
    try { if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen'); } catch (e) { /* refusé */ }
  }
  function releaseWakeLock() { try { if (wakeLock) wakeLock.release(); } catch (e) { /* */ } wakeLock = null; }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Nav.active) requestWakeLock(); });
})();
