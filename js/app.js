/* ScootWay — application principale */
(function () {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const G = window.Geo;
  const isDesktop = () => window.matchMedia('(min-width: 900px)').matches;

  // ---------- état & stockage ----------
  const store = {
    get(k, d) { try { const v = localStorage.getItem('scootway.' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('scootway.' + k, JSON.stringify(v)); } catch (e) { /* quota */ } },
  };
  const DEFAULTS = { fuelPct: 75, reservePct: 0.15, detourKm: 1, voice: true, calm: false, avoidHills: false };

  const App = window.App = {
    map: null,
    me: null,
    scooter: store.get('scooter', null),
    settings: Object.assign({}, DEFAULTS, store.get('settings', {})),
    recents: store.get('recents', []),
    from: null, to: null,
    routes: [], sel: 0,
    plans: new Map(),
    view: 'home',
    stationsOn: false,
    stationIndex: new Map(),
    reqToken: 0,
  };
  const saveSettings = () => store.set('settings', App.settings);
  const saveScooter = () => store.set('scooter', App.scooter);

  App.prefs = () => ({ calm: App.settings.calm, avoidHills: App.settings.avoidHills });
  App.fuelOpts = (startLiters) => {
    const s = App.scooter;
    return {
      consumption: s.c, tank: s.t,
      startLiters: startLiters != null ? startLiters : (s.t * App.settings.fuelPct) / 100,
      reservePct: App.settings.reservePct,
      order: Fuel.fuelOrder(s.f, s.e10ok !== false),
    };
  };
  const fuelLabel = (f) => (f === 'E10' ? 'SP95-E10' : f);

  // ---------- toasts ----------
  let toastTimer;
  function toast(msg, ms = 3200) {
    const t = $('#toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, ms);
  }
  App.toast = toast;

  // ---------- voix ----------
  let frVoice = null;
  function pickVoice() {
    if (!window.speechSynthesis) return;
    const vs = speechSynthesis.getVoices();
    frVoice = vs.find((v) => v.lang === 'fr-FR' && /google|natural|online/i.test(v.name)) || vs.find((v) => v.lang && v.lang.startsWith('fr')) || null;
  }
  if (window.speechSynthesis) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
  App.say = function (text, force) {
    if ((!App.settings.voice && !force) || !window.speechSynthesis || !text) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'fr-FR'; u.rate = 1.03;
    if (frVoice) u.voice = frVoice;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  };

  // ---------- icônes de manœuvre ----------
  const KIND = { 1: 'straight', 2: 'right', 3: 'left', 4: 'dest', 5: 'dest', 6: 'dest', 7: 'straight', 8: 'straight', 9: 'slight-right', 10: 'right', 11: 'sharp-right', 12: 'uturn', 13: 'uturn', 14: 'sharp-left', 15: 'left', 16: 'slight-left', 17: 'straight', 18: 'slight-right', 19: 'slight-left', 20: 'slight-right', 21: 'slight-left', 22: 'straight', 23: 'slight-right', 24: 'slight-left', 25: 'straight', 26: 'round', 27: 'round', 28: 'ferry', 29: 'ferry', 37: 'slight-right', 38: 'slight-left' };
  App.manIcon = function (m, color = '#fff', accent = '#33ccff') {
    const type = m ? m.type : 8;
    let k = KIND[type] || 'straight';
    if (m && m.via) k = 'via';
    const s = `stroke="${color}" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"`;
    const a = `stroke="${accent}" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"`;
    const mirror = k.endsWith('left');
    const base = k.replace('-left', '-right').replace(/^left$/, 'right');
    let body = '';
    switch (base) {
      case 'right': body = `<path d="M15 43V28a8 8 0 0 1 8-8h14" ${s}/><path d="M29 11l9 9-9 9" ${a}/>`; break;
      case 'slight-right': body = `<path d="M18 43V28l14-14" ${s}/><path d="M22 12h12v12" ${a}/>`; break;
      case 'sharp-right': body = `<path d="M16 6v21c0 3 1.5 5 4 6.5L34 41" ${s}/><path d="M23 42h12V30" ${a}/>`; break;
      case 'uturn': body = `<path d="M32 43V18a8 8 0 0 0-16 0v16" ${s}/><path d="M9 27l7 8 7-8" ${a}/>`; break;
      case 'round': body = `<circle cx="24" cy="20" r="8.5" ${s}/><path d="M24 28.5V44" ${s}/><path d="M30 14l7-7" ${a}/><path d="M29.5 7H37v7.5" ${a}/>` +
        (m && m.exit ? `<text x="24" y="24.5" text-anchor="middle" font-size="12" font-weight="900" fill="${accent}" font-family="Nunito, sans-serif">${m.exit}</text>` : ''); break;
      case 'dest': body = `<path d="M15 43V7" ${s}/><path d="M15 8h20l-5 7 5 7H15z" fill="${accent}" stroke="${accent}" stroke-width="3" stroke-linejoin="round"/>`; break;
      case 'via': body = `<rect x="11" y="9" width="17" height="30" rx="3" ${s}/><path d="M15 15h9v7h-9z" fill="${accent}"/><path d="M28 20h3a3 3 0 0 1 3 3v9a3 3 0 0 0 6 0V18l-4-5" ${a}/>`; break;
      case 'ferry': body = `<path d="M8 30h32l-5 9H13z" ${s}/><path d="M14 30V20h20v10M24 20v-8" ${a}/>`; break;
      default: body = `<path d="M24 43V10" ${s}/><path d="M13 20 24 8l11 12" ${a}/>`;
    }
    if (mirror) body = `<g transform="translate(48 0) scale(-1 1)">${body}</g>`;
    return `<svg viewBox="0 0 48 48" aria-hidden="true">${body}</svg>`;
  };

  // ---------- carte ----------
  const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';

  async function buildStyle() {
    const st = await fetch(STYLE_URL).then((r) => { if (!r.ok) throw new Error('style'); return r.json(); });
    st.layers = st.layers.filter((l) => !['natural_earth', 'building-3d'].includes(l.id));
    const paint = (test, prop, val) => st.layers.forEach((l) => {
      if (!prop.startsWith(l.type + '-')) return; // propriété compatible avec le type de couche
      if (typeof test === 'string' ? l.id === test : test.test(l.id)) { l.paint = l.paint || {}; l.paint[prop] = val; }
    });
    paint('background', 'background-color', '#f0efeb');
    paint(/^water$/, 'fill-color', '#a7daf6');
    paint(/^waterway_/, 'line-color', '#a7daf6');
    paint('park', 'fill-color', '#c8ebc1');
    paint('landcover_wood', 'fill-color', '#cdeac3');
    paint('landcover_grass', 'fill-color', '#d9f1d1');
    paint('landuse_residential', 'fill-color', '#ebe9e3');
    paint('building', 'fill-color', '#e2dfd9');
    paint('building', 'fill-outline-color', '#d6d2cb');
    const roads = [
      [/^(road|bridge|tunnel)_motorway(_link)?_casing$/, '#b9bfc7'],
      [/^(road|bridge|tunnel)_motorway(_link)?$/, '#dfe2e6'],
      [/^(road|bridge|tunnel)_trunk_primary_casing$/, '#e1b64a'],
      [/^(road|bridge|tunnel)_trunk_primary$/, '#ffe07a'],
      [/^(road|bridge|tunnel)_secondary_tertiary_casing$/, '#d5ccb8'],
      [/^(road|bridge|tunnel)_secondary_tertiary$/, '#fffbf0'],
      [/^(road|bridge|tunnel)_(minor|street|link|service_track)_casing$/, '#d9d5cd'],
      [/^(road|bridge|tunnel)_(minor|street|link|service_track)$/, '#ffffff'],
    ];
    roads.forEach(([re, c]) => paint(re, 'line-color', c));
    paint(/^boundary_2$/, 'line-color', '#9aa7b8');

    // Surcouche : routes interdites aux cyclomoteurs (autoroutes, voies express)
    const firstSymbol = st.layers.findIndex((l) => l.type === 'symbol');
    st.layers.splice(firstSymbol, 0, {
      id: 'x50-forbidden', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', minzoom: 5,
      filter: ['any', ['==', ['get', 'class'], 'motorway'], ['==', ['get', 'expressway'], 1]],
      layout: { 'line-cap': 'butt', 'line-join': 'round' },
      paint: {
        'line-color': '#ff5a5f', 'line-opacity': 0.8,
        'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.8, 10, 1.6, 14, 2.6, 18, 4],
        'line-dasharray': [2, 1.6],
      },
    });
    return st;
  }

  function fallbackStyle() {
    return {
      version: 8,
      glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
      sources: { osm: { type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256, attribution: '© OpenStreetMap' } },
      layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
    };
  }

  function labelFont() {
    const s = App.map.getStyle();
    const l = s.layers.find((x) => x.layout && x.layout['text-font']);
    const f = l && l.layout['text-font'];
    if (Array.isArray(f) && typeof f[0] === 'string') return f.map((x) => x.replace('Regular', 'Bold').replace('Italic', 'Bold'));
    return ['Noto Sans Bold'];
  }

  let mapReadyResolve;
  const mapReady = new Promise((r) => { mapReadyResolve = r; });

  async function initMap() {
    let style;
    try { style = await buildStyle(); } catch (e) { style = fallbackStyle(); }
    const last = store.get('view', null);
    const map = new maplibregl.Map({
      container: 'map', style,
      center: last ? last.c : [2.35, 48.853], zoom: last ? last.z : 12,
      minZoom: 4.6, maxZoom: 19,
      maxBounds: [[-11, 38.5], [16, 54]],
      attributionControl: { compact: true, customAttribution: 'Routage Valhalla (FOSSGIS) · Prix : data.economie.gouv.fr · Adresses : IGN' },
      dragRotate: true, pitchWithRotate: false, touchPitch: false,
    });
    App.map = map;
    map.touchZoomRotate.enableRotation();
    map.on('moveend', () => { if (!App.navActive) store.set('view', { c: map.getCenter().toArray(), z: map.getZoom() }); });
    await new Promise((res) => map.once('load', res));
    setupLayers();
    mapReadyResolve();
    if (!isDesktop()) { const at = document.querySelector('.maplibregl-ctrl-attrib'); if (at) at.classList.remove('maplibregl-compact-show'); }
    map.on('click', onMapClick);
    map.on('dragstart', () => { followMe = false; $('#btnLocate').classList.remove('follow'); });
    map.on('moveend', debounce(refreshBrowseStations, 350));
  }

  function setupLayers() {
    const map = App.map;
    const empty = { type: 'FeatureCollection', features: [] };
    map.addSource('routes', { type: 'geojson', data: empty });
    map.addSource('stations', { type: 'geojson', data: empty });
    const before = map.getLayer('x50-forbidden') ? 'x50-forbidden' : undefined;
    const lineLayout = { 'line-cap': 'round', 'line-join': 'round' };
    const w = (a, b) => ['interpolate', ['linear'], ['zoom'], 6, a, 12, b, 17, b * 1.8];
    map.addLayer({ id: 'routes-alt-casing', type: 'line', source: 'routes', filter: ['==', ['get', 'sel'], 0], layout: lineLayout, paint: { 'line-color': '#7fa4c6', 'line-width': w(5, 9) } }, before);
    map.addLayer({ id: 'routes-alt', type: 'line', source: 'routes', filter: ['==', ['get', 'sel'], 0], layout: lineLayout, paint: { 'line-color': '#bcd6ee', 'line-width': w(3, 6) } }, before);
    map.addLayer({ id: 'routes-sel-casing', type: 'line', source: 'routes', filter: ['==', ['get', 'sel'], 1], layout: lineLayout, paint: { 'line-color': '#0f5fb8', 'line-width': w(6, 11) } });
    map.addLayer({ id: 'routes-sel', type: 'line', source: 'routes', filter: ['==', ['get', 'sel'], 1], layout: lineLayout, paint: { 'line-color': '#33a6ff', 'line-width': w(3.5, 7) } });
    const font = labelFont();
    map.addLayer({
      id: 'st-circle', type: 'circle', source: 'stations',
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 4, 13, 7, 16, 9],
        'circle-color': ['match', ['get', 'cls'], 'cheap', '#22c07a', 'none', '#c3ccd6', '#ffc933'],
        'circle-stroke-color': '#fff', 'circle-stroke-width': 2.5,
      },
    });
    map.addLayer({
      id: 'st-label', type: 'symbol', source: 'stations', minzoom: 11,
      layout: { 'text-field': ['get', 'label'], 'text-font': font, 'text-size': 12.5, 'text-offset': [0, -1.35], 'text-anchor': 'bottom', 'text-allow-overlap': false, 'text-padding': 1 },
      paint: { 'text-color': '#1d2a3a', 'text-halo-color': '#fff', 'text-halo-width': 2 },
    });
    ['routes-alt', 'routes-alt-casing'].forEach((id) => {
      map.on('click', id, (e) => { e.preventDefault(); const i = e.features[0].properties.i; if (!App.navActive) selectRoute(i); });
      map.on('mouseenter', id, () => { map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', id, () => { map.getCanvas().style.cursor = ''; });
    });
    map.on('click', 'st-circle', (e) => { e.preventDefault(); openStationPopup(e.features[0].properties.id); });
    map.on('mouseenter', 'st-circle', () => { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', 'st-circle', () => { map.getCanvas().style.cursor = ''; });
  }

  function fitCoords(coords, extra = {}) {
    if (!coords.length) return;
    const b = G.bboxOf(coords);
    const pad = mapPadding();
    App.map.setPadding({ top: 0, right: 0, bottom: 0, left: 0 });
    App.map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: pad, maxZoom: 16, duration: 700, ...extra });
  }
  function mapPadding() {
    if (isDesktop()) return { top: 60, bottom: 60, left: 450, right: 80 };
    const sh = $('#sheet').getBoundingClientRect();
    return { top: 90, bottom: Math.min(window.innerHeight * 0.7, window.innerHeight - sh.top) + 24, left: 36, right: 70 };
  }
  App.fitCoords = fitCoords;

  // ---------- position ----------
  let meMarker = null, followMe = false, firstFix = true, watchId = null;
  function meEl() {
    const el = document.createElement('div');
    el.className = 'me-marker';
    el.innerHTML = '<div class="me-halo"></div><div class="me-dot"><svg><use href="#i-scooter"/></svg>' +
      '<svg class="me-arrow" viewBox="0 0 48 48"><path d="M24 4 41 42 24 33 7 42z" fill="#33ccff" stroke="#fff" stroke-width="3.5" stroke-linejoin="round"/></svg></div>';
    return el;
  }
  App.setMeMarker = function (lon, lat, bearing, navMode) {
    if (!App.map) return;
    if (!meMarker) meMarker = new maplibregl.Marker({ element: meEl(), rotationAlignment: 'map', pitchAlignment: 'map' }).setLngLat([lon, lat]).addTo(App.map);
    meMarker.setLngLat([lon, lat]);
    meMarker.getElement().classList.toggle('nav', !!navMode);
    meMarker.setRotation(navMode ? bearing || 0 : 0);
  };

  function startGeo() {
    if (!navigator.geolocation) { toast('Géolocalisation indisponible sur cet appareil'); return; }
    watchId = navigator.geolocation.watchPosition(onPos, onPosErr, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
  }
  function onPos(p) {
    const fix = { lon: p.coords.longitude, lat: p.coords.latitude, acc: p.coords.accuracy, heading: p.coords.heading, speed: p.coords.speed, t: p.timestamp };
    App.me = fix;
    if (App.navActive && App.Nav && App.Nav.sim) return;
    if (App.navActive && App.Nav) { App.Nav.onFix(fix); return; }
    App.setMeMarker(fix.lon, fix.lat, 0, false);
    if (firstFix) {
      firstFix = false;
      if (G.inFrance(fix.lon, fix.lat) && !App.routes.length && App.view === 'home') App.map.easeTo({ center: [fix.lon, fix.lat], zoom: 14, duration: 900 });
      else if (!G.inFrance(fix.lon, fix.lat)) toast('Tu sembles hors de France : ScootWay couvre la France métropolitaine.');
    } else if (followMe) App.map.easeTo({ center: [fix.lon, fix.lat], duration: 600 });
  }
  function onPosErr(e) {
    if (e.code === 1) toast('Localisation refusée : indique ton point de départ dans la recherche.', 4500);
  }

  // ---------- panneau & vues ----------
  const sheet = $('#sheet');
  function setSheet(state) {
    sheet.dataset.state = state;
    updateSheetVar();
  }
  function updateSheetVar() {
    let h = 0;
    if (!isDesktop()) h = sheet.dataset.state === 'mini' ? 64 : sheet.offsetHeight;
    document.documentElement.style.setProperty('--sheet-h', h + 'px');
  }
  new ResizeObserver(updateSheetVar).observe(sheet);
  window.addEventListener('resize', updateSheetVar);

  (function gripDrag() {
    const grip = $('#sheetGrip');
    let d = null;
    grip.addEventListener('pointerdown', (e) => { d = { y: e.clientY }; grip.setPointerCapture(e.pointerId); sheet.style.transition = 'none'; });
    grip.addEventListener('pointermove', (e) => {
      if (!d) return;
      const dy = e.clientY - d.y;
      const base = sheet.dataset.state === 'mini' ? sheet.offsetHeight - 64 : 0;
      sheet.style.transform = `translateY(${Math.max(0, base + dy)}px)`;
    });
    const end = (e) => {
      if (!d) return;
      const dy = e.clientY - d.y; d = null;
      sheet.style.transition = ''; sheet.style.transform = '';
      if (Math.abs(dy) < 6) setSheet(sheet.dataset.state === 'mini' ? 'peek' : 'mini');
      else if (dy > 40) setSheet('mini');
      else if (dy < -30) setSheet('peek');
    };
    grip.addEventListener('pointerup', end);
    grip.addEventListener('pointercancel', end);
  })();

  function showView(name) {
    App.view = name;
    document.body.dataset.view = name;
    if (popup) { popup.remove(); popup = null; }
    $$('.view').forEach((v) => v.classList.toggle('active', v.dataset.view === name));
    setSheet('peek');
    $('#sheetBody').scrollTop = 0;
    $('#legend').style.opacity = name === 'home' || name === 'place' ? 1 : 0.85;
  }
  App.showView = showView;

  function goBack() {
    switch (App.view) {
      case 'search': clearRoutes(); showView('home'); renderHome(); break;
      case 'routes': clearRoutes(); openSearch('to'); break;
      case 'detail': showView('routes'); renderStationsForRoute(); break;
      case 'place': removePlace(); showView('home'); break;
      case 'nearby': clearStations(); showView('home'); break;
      default: showView('home');
    }
  }
  $$('[data-back]').forEach((b) => b.addEventListener('click', goBack));

  // ---------- accueil ----------
  function scooterCardHTML() {
    const s = App.scooter;
    if (!s) return '';
    const pct = App.settings.fuelPct;
    const liters = (s.t * pct) / 100;
    const range = Math.round((liters / s.c) * 100);
    return `<span class="sc-ic"><svg><use href="#i-scooter"/></svg></span>
      <span class="sc-txt"><b>${esc(s.b)} ${esc(s.m)}</b><small>${G.fmtNum(s.c)} L/100 km · réservoir ${G.fmtNum(s.t)} L · ${esc(fuelLabel(s.f))}</small></span>
      <span class="sc-fuel"><span>${pct} % · ~${range} km</span><span class="mini-gauge"><i style="width:${pct}%"></i></span></span>`;
  }
  function renderHome() {
    $('#homeScooter').innerHTML = scooterCardHTML();
    $('#drawerScooter').innerHTML = scooterCardHTML();
    const list = $('#recentList');
    if (!App.recents.length) {
      $('#recentTitle').hidden = true;
      list.innerHTML = `<li class="empty">Cherche une adresse, une ville ou un lieu pour démarrer. Tu peux aussi toucher la carte.</li>`;
    } else {
      $('#recentTitle').hidden = false;
      list.innerHTML = App.recents.map((r, i) => `<li><button data-recent="${i}"><span class="li-ic"><svg><use href="#i-clock"/></svg></span><span class="li-txt"><b>${esc(r.label)}</b><small>${esc(r.sub || '')}</small></span>${App.me ? `<span class="li-end">${G.fmtDist(G.haversine([App.me.lon, App.me.lat], [r.lon, r.lat]))}</span>` : ''}</button></li>`).join('');
    }
    renderRouteFuelBtn();
  }
  $('#recentList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-recent]');
    if (!b) return;
    const r = App.recents[+b.dataset.recent];
    App.from = null; App.to = r;
    computeRoutes();
  });
  $('#homeScooter').addEventListener('click', () => openSetup(App.scooter));
  $('#qFuel').addEventListener('click', () => openSetup(App.scooter));
  $('#qNearby').addEventListener('click', openNearby);

  function addRecent(p) {
    App.recents = [p, ...App.recents.filter((r) => !(Math.abs(r.lon - p.lon) < 1e-4 && Math.abs(r.lat - p.lat) < 1e-4))].slice(0, 8);
    store.set('recents', App.recents.map(({ label, sub, lon, lat }) => ({ label, sub, lon, lat })));
  }

  // ---------- choix du scooter ----------
  let pickerBrand = 'Toutes';
  const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const brandColor = (b) => { let h = 0; for (const c of b) h = (h * 31 + c.charCodeAt(0)) % 360; return `hsl(${h} 70% 52%)`; };

  function openPicker() {
    $('#picker').hidden = false;
    $('#pickerClose').hidden = !App.scooter;
    const brands = ['Toutes', ...Array.from(new Set(SCOOTERS.map((s) => s.b)))];
    $('#pickerBrands').innerHTML = brands.map((b) => `<button class="chip ${b === pickerBrand ? 'on' : ''}" data-brand="${esc(b)}">${esc(b)}</button>`).join('');
    renderPicker();
    if (isDesktop()) setTimeout(() => $('#pickerSearch').focus(), 50);
  }
  function renderPicker() {
    const q = norm($('#pickerSearch').value.trim());
    const items = SCOOTERS.filter((s) => (pickerBrand === 'Toutes' || s.b === pickerBrand) && (!q || norm(s.b + ' ' + s.m).includes(q)));
    if (!items.length) { $('#pickerList').innerHTML = `<div class="empty">Aucun modèle trouvé. Utilise « Mon modèle n'est pas dans la liste ».</div>`; return; }
    let html = '', lastB = '';
    const cur = App.scooter && App.scooter.id;
    items.forEach((s) => {
      if (s.b !== lastB) { html += `<div class="grp">${esc(s.b)}</div>`; lastB = s.b; }
      const kind = s.k === 'cyclo' ? 'Cyclomoteur' : s.k === 'moto' ? 'Moto 50' : 'Scooter';
      html += `<button class="model ${s.id === cur ? 'cur' : ''}" data-id="${s.id}">
        <span class="av" style="background:${brandColor(s.b)}">${esc(s.b.replace(/[^A-Za-zÀ-ÿ]/g, '').slice(0, 2).toUpperCase())}</span>
        <span class="mt"><b>${esc(s.m)}</b><small>${kind} · ${G.fmtNum(s.c)} L/100 km · ${G.fmtNum(s.t)} L</small></span>
        <span class="badge ${s.e === '2T' ? 't2' : 't4'}">${s.e}</span></button>`;
    });
    $('#pickerList').innerHTML = html;
  }
  $('#pickerSearch').addEventListener('input', renderPicker);
  $('#pickerBrands').addEventListener('click', (e) => {
    const b = e.target.closest('[data-brand]'); if (!b) return;
    pickerBrand = b.dataset.brand;
    $$('#pickerBrands .chip').forEach((c) => c.classList.toggle('on', c === b));
    renderPicker();
  });
  $('#pickerList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-id]'); if (!b) return;
    const s = SCOOTERS.find((x) => x.id === b.dataset.id);
    openSetup({ ...s, e10ok: s.k !== 'cyclo' });
  });
  $('#pickerCustom').addEventListener('click', () => { openSetup(makeCustomScooter({}), true); });
  $('#pickerClose').addEventListener('click', () => { $('#picker').hidden = true; });
  $('#btnScooter').addEventListener('click', openPicker);

  // ---------- fiche scooter + niveau d'essence ----------
  let setupDraft = null;
  function openSetup(s, focusName) {
    if (!s) { openPicker(); return; }
    setupDraft = { ...s };
    $('#picker').hidden = true;
    $('#setup').hidden = false;
    $('#setupBrand').textContent = s.b === 'Personnalisé' ? 'Modèle personnalisé' : s.b;
    $('#setupModel').value = s.m;
    $('#setupConso').value = s.c;
    $('#setupTank').value = s.t;
    $('#setupFuel').value = s.f;
    $('#setupSpeed').value = s.v || 45;
    $('#setupE10').checked = s.e10ok !== false;
    $('#setupLevel').value = App.settings.fuelPct;
    updateSetupGauge();
    if (focusName) setTimeout(() => { $('#setupModel').select(); }, 60);
  }
  function updateSetupGauge() {
    const pct = +$('#setupLevel').value;
    const t = parseFloat($('#setupTank').value) || 0;
    const c = parseFloat($('#setupConso').value) || 1;
    const l = (t * pct) / 100;
    $('#setupTankFill').style.width = pct + '%';
    $('#setupFuelLbl').textContent = `${pct} % · ${G.fmtNum(l)} L`;
    const full = Math.round((t / c) * 100);
    $('#setupRange').innerHTML = `Autonomie actuelle ≈ <b>${Math.round((l / c) * 100)} km</b> · réservoir plein ≈ <b>${full} km</b>.`;
  }
  ['#setupLevel', '#setupTank', '#setupConso'].forEach((id) => $(id).addEventListener('input', updateSetupGauge));
  $('#setupBack').addEventListener('click', () => { $('#setup').hidden = true; openPicker(); });
  $('#setupSave').addEventListener('click', () => {
    const c = parseFloat($('#setupConso').value), t = parseFloat($('#setupTank').value), v = parseFloat($('#setupSpeed').value);
    if (!(c > 0.5 && c < 10) || !(t > 0.5 && t < 25)) { toast('Vérifie la consommation et le réservoir'); return; }
    App.scooter = { ...setupDraft, m: $('#setupModel').value.trim() || setupDraft.m, c, t, v: Math.min(45, Math.max(25, v || 45)), f: $('#setupFuel').value, e10ok: $('#setupE10').checked };
    App.settings.fuelPct = +$('#setupLevel').value;
    saveScooter(); saveSettings();
    $('#setup').hidden = true;
    renderHome();
    onFuelSettingsChanged();
    toast('C\'est noté ! ' + App.scooter.b + ' ' + App.scooter.m);
  });

  // ---------- tiroir réglages ----------
  function openDrawer() {
    $('#drawerWrap').hidden = false;
    $('#setVoice').checked = App.settings.voice;
    $('#setReserve').value = String(App.settings.reservePct);
    $('#setDetour').value = String(App.settings.detourKm);
    $('#setServer').value = API.getServer() === API.DEFAULT_VALHALLA ? '' : API.getServer();
    renderHome();
  }
  $('#setServer').addEventListener('change', (e) => {
    const v = e.target.value.trim();
    if (v && !/^https?:\/\/.+/i.test(v)) { toast('Adresse invalide (ex : https://mon-serveur.fr)'); return; }
    API.setServer(v || null);
    toast(v ? 'Serveur d\'itinéraires personnalisé enregistré' : 'Serveur public par défaut rétabli');
  });
  $('#btnMenu').addEventListener('click', openDrawer);
  $('#drawerClose').addEventListener('click', () => { $('#drawerWrap').hidden = true; });
  $('#drawerWrap').addEventListener('click', (e) => { if (e.target.id === 'drawerWrap') $('#drawerWrap').hidden = true; });
  $('#drawerScooter').addEventListener('click', () => { $('#drawerWrap').hidden = true; openPicker(); });
  $('#setVoice').addEventListener('change', (e) => { App.settings.voice = e.target.checked; saveSettings(); if (e.target.checked) App.say('Guidage vocal activé'); });
  $('#setReserve').addEventListener('change', (e) => { App.settings.reservePct = +e.target.value; saveSettings(); onFuelSettingsChanged(); });
  $('#setDetour').addEventListener('change', (e) => {
    App.settings.detourKm = +e.target.value; saveSettings();
    App.routes.forEach((r) => { delete r._stations; }); App.plans.clear();
    onFuelSettingsChanged(true);
  });

  // ---------- recherche ----------
  let activeField = 'to', geoReq = 0, lastResults = [];
  function openSearch(field = 'to') {
    showView('search');
    $('#inFrom').value = App.from ? App.from.label : '';
    $('#inTo').value = App.to ? App.to.label : '';
    activeField = field;
    renderDefaultSuggestions();
    setTimeout(() => (field === 'from' ? $('#inFrom') : $('#inTo')).focus(), 60);
  }
  $('#searchPill').addEventListener('click', () => { App.to = null; openSearch('to'); });

  function suggestionItem(p, i, ic = 'pin') {
    return `<li><button data-res="${i}"><span class="li-ic ${ic}"><svg><use href="#i-${ic === 'me' ? 'locate' : ic === 'clock' ? 'clock' : 'pin'}"/></svg></span><span class="li-txt"><b>${esc(p.label)}</b><small>${esc(p.sub || '')}</small></span>${App.me && p.lon != null ? `<span class="li-end">${G.fmtDist(G.haversine([App.me.lon, App.me.lat], [p.lon, p.lat]))}</span>` : ''}</button></li>`;
  }
  function renderDefaultSuggestions() {
    lastResults = [];
    let html = '';
    if (activeField === 'from') {
      lastResults.push({ me: true, label: 'Ma position', sub: App.me ? 'Position GPS actuelle' : 'En attente du GPS…' });
      html += suggestionItem(lastResults[0], 0, 'me');
    }
    App.recents.forEach((r) => { lastResults.push(r); html += suggestionItem(r, lastResults.length - 1, 'clock'); });
    $('#results').innerHTML = html || `<li class="empty">Tape une adresse, une ville, un lieu…</li>`;
  }
  const runGeocode = debounce(async () => {
    const input = activeField === 'from' ? $('#inFrom') : $('#inTo');
    const q = input.value.trim();
    if (q.length < 3) { renderDefaultSuggestions(); return; }
    const id = ++geoReq;
    const c = App.map.getCenter();
    const near = App.me && G.inFrance(App.me.lon, App.me.lat) ? App.me : { lon: c.lng, lat: c.lat };
    try {
      const res = await API.geocode(q, near);
      if (id !== geoReq) return;
      lastResults = res;
      if (activeField === 'from') lastResults.unshift({ me: true, label: 'Ma position', sub: 'Position GPS actuelle' });
      $('#results').innerHTML = lastResults.length
        ? lastResults.map((r, i) => suggestionItem(r, i, r.me ? 'me' : 'pin')).join('')
        : `<li class="empty">Aucun résultat en France pour « ${esc(q)} »</li>`;
    } catch (e) {
      if (id === geoReq) $('#results').innerHTML = `<li class="empty">Recherche indisponible, réessaie dans un instant.</li>`;
    }
  }, 220);
  ['#inFrom', '#inTo'].forEach((sel) => {
    const el = $(sel);
    el.addEventListener('focus', () => { activeField = sel === '#inFrom' ? 'from' : 'to'; if (el.value.trim().length >= 3) runGeocode(); else renderDefaultSuggestions(); });
    el.addEventListener('input', () => { if (sel === '#inFrom' && !el.value.trim()) App.from = null; runGeocode(); });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { const first = lastResults.find((r) => !r.me) || lastResults[0]; if (first) chooseResult(first); }
    });
  });
  $('#results').addEventListener('click', (e) => {
    const b = e.target.closest('[data-res]'); if (!b) return;
    chooseResult(lastResults[+b.dataset.res]);
  });
  function chooseResult(r) {
    if (activeField === 'from') {
      App.from = r.me ? null : r;
      $('#inFrom').value = r.me ? '' : r.label;
      if (!App.to) { activeField = 'to'; $('#inTo').focus(); renderDefaultSuggestions(); return; }
    } else {
      App.to = r;
      $('#inTo').value = r.label;
    }
    if (App.to) { addRecent(App.to); document.activeElement && document.activeElement.blur(); computeRoutes(); }
  }
  $('#btnSwap').addEventListener('click', () => {
    const from = App.from || (App.me ? { label: 'Ma position', sub: '', lon: App.me.lon, lat: App.me.lat, isMe: true } : null);
    const to = App.to;
    App.to = from && from.isMe ? null : from;
    App.from = to;
    if (from && from.isMe) { App.to = { ...from, label: 'Ma position', sub: 'Position au moment du calcul' }; }
    $('#inFrom').value = App.from ? App.from.label : '';
    $('#inTo').value = App.to ? App.to.label : '';
    if (App.to) computeRoutes();
  });

  // ---------- itinéraires ----------
  function startPoint() {
    if (App.from) return App.from;
    if (App.me) return { lon: App.me.lon, lat: App.me.lat, label: 'Ma position', isMe: true };
    return null;
  }

  async function computeRoutes() {
    if (!App.scooter) { openPicker(); return; }
    await mapReady;
    const start = startPoint();
    if (!start) { toast('Position GPS inconnue : indique un point de départ'); openSearch('from'); return; }
    if (!G.inFrance(start.lon, start.lat) || !G.inFrance(App.to.lon, App.to.lat)) { toast('Départ et arrivée doivent être en France métropolitaine'); return; }
    if (G.haversine([start.lon, start.lat], [App.to.lon, App.to.lat]) < 0.05) { toast('Tu y es déjà ! 😉'); return; }
    clearStations(); removePlace();
    App.routes = []; App.plans.clear(); drawRoutes();
    showView('routes');
    renderPrefs();
    $('#odTo').textContent = App.to.label;
    $('#odFrom').textContent = 'Depuis ' + (start.isMe ? 'ma position' : start.label);
    const crow = G.haversine([start.lon, start.lat], [App.to.lon, App.to.lat]);
    $('#routeList').innerHTML = `<div class="skeleton"></div><div class="skeleton" style="opacity:.6"></div>
      <div class="loading-msg">Calcul des itinéraires autorisés aux 50cc${crow > API.MAX_DIRECT_KM ? ' (long trajet : calcul par étapes…)' : '…'}</div>`;
    $('#btnGo').disabled = true; $('#btnDetail').disabled = true;
    placeEndpoints(start, App.to);
    fitCoords([[start.lon, start.lat], [App.to.lon, App.to.lat]], { duration: 500 });
    const token = ++App.reqToken;
    // Si le serveur tarde, on affiche le temps écoulé pour ne pas donner l'impression d'un blocage
    const t0 = Date.now();
    const slowTimer = setInterval(() => {
      const el = $('#routeList .loading-msg');
      if (token !== App.reqToken || !el) { clearInterval(slowTimer); return; }
      const s = Math.round((Date.now() - t0) / 1000);
      if (s >= 8) el.textContent = `Le serveur d'itinéraires met du temps à répondre… (${s} s)`;
    }, 1000);
    try {
      const routes = await API.planRoutes(start, App.to, App.scooter, App.prefs());
      if (token !== App.reqToken) return;
      App.routes = routes; App.sel = 0;
      drawRoutes();
      fitCoords(routes.flatMap((r) => [r.coords[0], ...r.coords.filter((_, i) => i % 20 === 0), r.coords[r.coords.length - 1]]));
      renderRouteCards();
      $('#btnGo').disabled = false; $('#btnDetail').disabled = false;
      routes.forEach((r) => ensurePlan(r).then(() => { if (token === App.reqToken) { renderRouteCards(); if (App.view === 'detail' && r === selRoute()) renderDetail(); if (r === selRoute()) renderStationsForRoute(); } }));
    } catch (e) {
      if (token !== App.reqToken) return;
      console.error(e);
      const publicServer = API.getServer() === API.DEFAULT_VALHALLA;
      const msg = e.network
        ? (publicServer
          ? 'Le serveur public d\'itinéraires (FOSSGIS) ne répond pas : il est peut-être en panne ou limite temporairement ton adresse IP. Réessaie dans quelques minutes, ou renseigne ton propre serveur dans Menu → Serveur d\'itinéraires.'
          : 'Ton serveur d\'itinéraires (' + esc(API.getServer()) + ') ne répond pas. Vérifie qu\'il est démarré et joignable en HTTPS, ou vide le champ Menu → Serveur d\'itinéraires pour revenir au serveur public.')
        : /distance/i.test(e.message) ? 'Trajet trop long pour le serveur de calcul.'
        : e.code === 442 ? 'Aucun itinéraire autorisé aux 50cc trouvé entre ces deux points.'
        : 'Le calcul d\'itinéraire a échoué (' + esc(e.message) + ').';
      $('#routeList').innerHTML = `<div class="error-box"><div>${msg}</div><button class="btn small ghost" id="retryRoutes">Réessayer</button></div>`;
      $('#retryRoutes').addEventListener('click', computeRoutes);
    } finally {
      clearInterval(slowTimer);
    }
  }
  App.computeRoutes = computeRoutes;

  const selRoute = () => App.routes[App.sel];
  App.selRoute = selRoute;

  function drawRoutes() {
    if (!App.map || !App.map.getSource('routes')) return;
    const feats = App.routes.map((r, i) => ({ type: 'Feature', properties: { i, sel: i === App.sel ? 1 : 0 }, geometry: { type: 'LineString', coordinates: r.coords } }));
    feats.sort((a, b) => a.properties.sel - b.properties.sel);
    App.map.getSource('routes').setData({ type: 'FeatureCollection', features: feats });
  }
  App.setRouteLine = function (coords) {
    App.map.getSource('routes').setData({ type: 'FeatureCollection', features: coords ? [{ type: 'Feature', properties: { i: 0, sel: 1 }, geometry: { type: 'LineString', coordinates: coords } }] : [] });
  };

  let startMk = null, endMk = null, stopMks = [];
  function placeEndpoints(a, b) {
    if (startMk) startMk.remove(); if (endMk) endMk.remove();
    startMk = null;
    if (!a.isMe) { const e = document.createElement('div'); e.className = 'start-marker'; startMk = new maplibregl.Marker({ element: e }).setLngLat([a.lon, a.lat]).addTo(App.map); }
    const e2 = document.createElement('div'); e2.className = 'end-marker'; e2.innerHTML = '<svg viewBox="0 0 24 30"><path d="M12 29s9-8.6 9-16A9 9 0 0 0 3 13c0 7.4 9 16 9 16z" fill="#1d2a3a" stroke="#fff" stroke-width="2"/><path d="M8.5 8.5v9M8.5 9h7l-1.8 2.5 1.8 2.5h-7" fill="#ffc933" stroke="#ffc933" stroke-width="1.5" stroke-linejoin="round"/></svg>';
    endMk = new maplibregl.Marker({ element: e2, anchor: 'bottom' }).setLngLat([b.lon, b.lat]).addTo(App.map);
  }
  function clearRoutes() {
    App.reqToken++;
    App.routes = []; App.plans.clear(); drawRoutes();
    if (startMk) startMk.remove(); if (endMk) endMk.remove(); startMk = endMk = null;
    clearStopMarkers(); clearStations();
  }
  App.clearRoutes = clearRoutes;

  function selectRoute(i) {
    if (i === App.sel || !App.routes[i]) return;
    App.sel = i;
    drawRoutes(); renderRouteCards(); renderStationsForRoute();
    if (App.view === 'detail') renderDetail();
  }

  function renderPrefs() {
    $$('#segPref button').forEach((b) => b.classList.toggle('on', (b.dataset.pref === 'calm') === App.settings.calm));
    $$('#segPref button').forEach((b) => b.setAttribute('aria-checked', b.classList.contains('on')));
    $('#chkHills').checked = App.settings.avoidHills;
    renderRouteFuelBtn();
  }
  function renderRouteFuelBtn() {
    const pct = App.settings.fuelPct;
    $('#routeFuelBtn').innerHTML = `<svg><use href="#i-pump"/></svg><span class="mini-gauge"><i style="width:${pct}%"></i></span>${pct} %`;
  }
  $('#segPref').addEventListener('click', (e) => {
    const b = e.target.closest('[data-pref]'); if (!b) return;
    const calm = b.dataset.pref === 'calm';
    if (calm === App.settings.calm) return;
    App.settings.calm = calm; saveSettings(); renderPrefs(); computeRoutes();
  });
  $('#chkHills').addEventListener('change', (e) => { App.settings.avoidHills = e.target.checked; saveSettings(); computeRoutes(); });
  $('#routeFuelBtn').addEventListener('click', () => openSetup(App.scooter));

  function trafficInfo(r) {
    const lvl = r.traffic < 0.38 ? 1 : r.traffic < 0.58 ? 2 : 3;
    return { lvl, text: ['', 'Fréquentation faible', 'Fréquentation modérée', 'Fréquentation élevée'][lvl] };
  }
  function viaNames(r) {
    const by = new Map();
    r.maneuvers.forEach((m) => { const n = m.names[0]; if (n) by.set(n, (by.get(n) || 0) + (m.length || 0)); });
    return Array.from(by.entries()).sort((a, b) => b[1] - a[1]).slice(0, 2).map((x) => x[0]);
  }

  function renderRouteCards() {
    const list = $('#routeList');
    if (!App.routes.length) return;
    const now = Date.now();
    list.innerHTML = App.routes.map((r, i) => {
      const t = trafficInfo(r);
      const st = App.plans.get(r.id);
      let fuelLine;
      if (st && st.plan) {
        const p = st.plan;
        const stops = p.stops.length;
        fuelLine = `<svg class="y"><use href="#i-pump"/></svg>${G.fmtNum(p.tripLiters)} L · ~${G.fmtNum(p.tripCost, 2)} € · ` +
          (!p.feasible ? '<b style="color:var(--red)">autonomie insuffisante</b>' : stops ? `<b>${stops} arrêt${stops > 1 ? 's' : ''} essence</b>` : p.warnings.length ? '<b style="color:#b36b00">arrivée sur la réserve</b>' : 'pas de plein nécessaire');
      } else {
        const n = Fuel.quickNeeds(r, App.fuelOpts());
        fuelLine = `<svg class="y"><use href="#i-pump"/></svg>${G.fmtNum((r.distance * App.scooter.c) / 100)} L · ${n ? `≈ ${n} plein${n > 1 ? 's' : ''} à prévoir` : 'pas de plein nécessaire'}`;
      }
      const tags = [];
      if (r.tags.includes('fast')) tags.push(`<span class="tag fast"><svg><use href="#i-bolt"/></svg>Le plus rapide</span>`);
      if (r.tags.includes('calm')) tags.push(`<span class="tag calm"><svg><use href="#i-leaf"/></svg>Le plus calme</span>`);
      if (st && st.plan && st.plan.stops.length) tags.push(`<span class="tag warn"><svg><use href="#i-pump"/></svg>Plein en route</span>`);
      if (st && st.plan && !st.plan.feasible) tags.push(`<span class="tag danger"><svg><use href="#i-warn"/></svg>Attention essence</span>`);
      const via = viaNames(r);
      return `<button class="route-card ${i === App.sel ? 'sel' : ''}" data-route="${i}">
        <span class="rc-color"></span>
        <span class="rc-main">
          <span class="rc-top"><span class="rc-time">${G.fmtDur(r.duration)}</span><span class="rc-dist">${G.fmtDist(r.distance)}</span><span class="rc-eta">· arrivée ${G.fmtClock(new Date(now + r.duration * 1000))}</span></span>
          ${tags.length ? `<span class="rc-tags">${tags.join('')}</span>` : ''}
          ${via.length ? `<span class="rc-line" style="color:var(--muted)">via ${esc(via.join(', '))}</span>` : ''}
          <span class="rc-line"><span class="bars l${t.lvl}"><i></i><i></i><i></i></span>${t.text} · grands axes ${Math.round(r.majorShare * 100)} %</span>
          <span class="rc-line">${fuelLine}</span>
        </span></button>`;
    }).join('');
  }
  $('#routeList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-route]'); if (!b) return;
    const i = +b.dataset.route;
    if (i === App.sel) { openDetail(); return; }
    selectRoute(i);
  });

  // ---------- plan carburant ----------
  async function ensurePlan(r) {
    let st = App.plans.get(r.id);
    if (!st) {
      st = { status: 'loading' };
      App.plans.set(r.id, st);
      st.promise = API.stationsAlongRoute(r, App.settings.detourKm)
        .then((s) => { st.stations = s; st.status = 'ok'; })
        .catch((e) => { console.warn(e); st.stations = []; st.status = 'err'; });
    }
    await st.promise;
    st.plan = Fuel.plan(r, st.stations, App.fuelOpts());
    return st;
  }
  App.ensurePlan = ensurePlan;

  function onFuelSettingsChanged() {
    renderRouteFuelBtn();
    if (!App.routes.length) return;
    App.routes.forEach((r) => ensurePlan(r).then(() => {
      renderRouteCards();
      if (r === selRoute()) { renderStationsForRoute(); if (App.view === 'detail') renderDetail(); }
    }));
  }

  function openDetail() {
    if (!selRoute()) return;
    showView('detail');
    renderDetail();
  }
  $('#btnDetail').addEventListener('click', openDetail);

  function renderDetail() {
    const r = selRoute(); if (!r) return;
    const via = viaNames(r);
    $('#dtTitle').textContent = `${G.fmtDur(r.duration)} · ${G.fmtDist(r.distance)}`;
    $('#dtSub').textContent = (via.length ? 'via ' + via.join(', ') : '') + (r.viaStops ? ' · arrêts essence inclus' : '');
    const st = App.plans.get(r.id);
    const fp = $('#fuelPlan');
    const s = App.scooter;
    if (!st || !st.plan) {
      fp.innerHTML = `<div class="fp-head"><span class="qi y"><svg><use href="#i-pump"/></svg></span><div><b>Plan carburant</b><small>Recherche des stations sur le trajet…</small></div></div><div class="skeleton" style="height:70px"></div>`;
      $('#stationList').innerHTML = ''; $('#stCount').textContent = '…';
    } else {
      const p = st.plan;
      const startL = App.fuelOpts().startLiters;
      let html = `<div class="fp-head"><span class="qi y"><svg><use href="#i-pump"/></svg></span><div><b>Plan carburant</b><small>${esc(s.b + ' ' + s.m)} · ${G.fmtNum(s.c)} L/100 km</small></div></div>
        <div class="fp-kpis">
          <div class="kpi"><b>${G.fmtNum(p.tripLiters)} L</b><small>consommés</small></div>
          <div class="kpi"><b>~${G.fmtNum(p.tripCost, 2)} €</b><small>coût estimé</small></div>
          <div class="kpi"><b>${p.stops.length}</b><small>arrêt${p.stops.length > 1 ? 's' : ''} essence</small></div>
        </div>`;
      if (st.status === 'err') html += `<div class="fp-warn"><svg><use href="#i-warn"/></svg><div>Impossible de récupérer les stations pour le moment. Le plan ne tient pas compte des stations.</div></div>`;
      p.warnings.forEach((w) => {
        if (w.type === 'dry') html += `<div class="fp-warn danger"><svg><use href="#i-warn"/></svg><div><b>Risque de panne vers le km ${Math.round(w.km)}</b> : aucune station trouvée à portée. Fais le plein avant de partir ou augmente le détour autorisé dans les réglages.</div></div>`;
        else if (w.station && w.km < 0.5) html += `<div class="fp-warn"><svg><use href="#i-warn"/></svg><div>Ton réservoir est déjà sur la réserve : fais le plein à ${esc(w.station.city)} (km ${Math.round(w.station.along)}).</div></div>`;
        else if (w.station) html += `<div class="fp-warn"><svg><use href="#i-warn"/></svg><div>Tu devras entamer ta réserve pour atteindre la station de ${esc(w.station.city)}.</div></div>`;
        else html += `<div class="fp-warn"><svg><use href="#i-warn"/></svg><div>Tu arriveras sur la réserve : pense à faire le plein rapidement.</div></div>`;
      });
      html += `<ol class="timeline"><li><span class="tl-dot"></span><div class="tl-title">Départ</div><div class="tl-sub">${G.fmtNum(startL)} L dans le réservoir (${App.settings.fuelPct} %) · autonomie ≈ ${Math.round(p.startRangeKm)} km</div></li>`;
      p.stops.forEach((stop, i) => {
        const x = stop.station;
        html += `<li><span class="tl-dot stop"><svg><use href="#i-pump"/></svg></span>
          <div class="tl-title">Arrêt ${i + 1} · km ${Math.round(stop.along)} — ${esc(x.city)}</div>
          <div class="tl-sub">${esc(x.addr)}${x.h24 ? ' · <em>automate 24/24</em>' : ''}</div>
          <div class="tl-sub">${esc(fuelLabel(stop.fuel))} <b>${G.fmtPrice(stop.price)}</b>/L · détour ${G.fmtDist(stop.offset)} · tu arrives avec ${G.fmtNum(stop.arriveLiters)} L</div>
          <div class="tl-sub">Plein ≈ <b>${G.fmtNum(stop.addLiters)} L</b> · <b>${G.fmtNum(stop.cost, 2)} €</b></div>
          <div class="tl-actions"><button class="btn small ghost" data-show-st="${x.id}">Voir sur la carte</button></div></li>`;
      });
      if (!p.feasible) {
        const dry = p.warnings.find((w) => w.type === 'dry');
        html += `<li><span class="tl-dot dry"></span><div class="tl-title" style="color:var(--red)">Panne sèche probable vers le km ${Math.round(dry.km)}</div></li>`;
      }
      html += `<li><span class="tl-dot end"></span><div class="tl-title">Arrivée</div><div class="tl-sub">${p.feasible ? `Il te restera ≈ ${G.fmtNum(Math.max(0, p.arriveLiters))} L (${Math.round((Math.max(0, p.arriveLiters) / s.t) * 100)} %) · ≈ ${Math.round(p.arriveRangeKm)} km d'autonomie` : '—'}</div></li></ol>`;
      if (p.stops.length && !r.viaStops) html += `<button class="btn yellow full integrate" id="btnIntegrate"><svg><use href="#i-route"/></svg>Passer par ces stations dans le guidage</button>`;
      html += `<p class="fp-note">Estimation avec une réserve de sécurité de ${Math.round(App.settings.reservePct * 100)} % et un détour max de ${G.fmtDist(App.settings.detourKm)}. Prix officiels (data.economie.gouv.fr) ; les stations d'autoroute sont exclues. Prix moyen sur le trajet : ${G.fmtPrice(p.refPrice)}/L.</p>`;
      fp.innerHTML = html;
      const bi = $('#btnIntegrate'); if (bi) bi.addEventListener('click', integrateStops);
      renderStationList(st.stations, p);
    }
    const steps = r.maneuvers.filter((m) => !m.silent);
    $('#stepCount').textContent = steps.length;
    $('#stepList').innerHTML = steps.map((m) => `<li><span class="st-man">${App.manIcon(m)}</span><span class="st-txt">${esc(m.instruction)}</span><span class="st-d">${m.length ? G.fmtDist(m.length) : ''}</span></li>`).join('');
    renderStationsForRoute();
  }
  $('#fuelPlan').addEventListener('click', (e) => { const b = e.target.closest('[data-show-st]'); if (b) showStation(+b.dataset.showSt); });

  function renderStationList(stations, plan) {
    const order = App.fuelOpts().order;
    const priced = stations.map((x) => ({ x, p: Fuel.stationPrice(x, order) }));
    const prices = priced.filter((y) => y.p).map((y) => y.p.price).sort((a, b) => a - b);
    const cheapCut = prices.length >= 4 ? prices[Math.floor(prices.length * 0.25)] : -1;
    const stopIds = new Set(plan.stops.map((s) => s.station.id));
    $('#stCount').textContent = stations.length;
    $('#stationList').innerHTML = priced.length ? priced.map(({ x, p }) => {
      const cheap = p && p.price <= cheapCut;
      return `<li><button data-st="${x.id}"><span class="st-ic ${!p ? 'none' : cheap ? 'cheap' : ''}"><svg><use href="#i-pump"/></svg></span>
        <span class="li-txt"><b>${stopIds.has(x.id) ? '⭐ ' : ''}${esc(x.city)} · km ${Math.round(x.along)}</b><small>${esc(x.addr)} · détour ${G.fmtDist(x.offset)}${x.h24 ? ' · 24/24' : ''}</small></span>
        <span class="price-pill"><span class="price ${cheap ? 'cheap' : ''}">${p ? G.fmtPrice(p.price) : '—'}</span><small>${p ? esc(fuelLabel(p.fuel)) : 'pas de SP'}</small></span></button></li>`;
    }).join('') : `<li class="empty">Aucune station trouvée à moins de ${G.fmtDist(App.settings.detourKm)} du trajet.</li>`;
  }
  $('#stationList').addEventListener('click', (e) => { const b = e.target.closest('[data-st]'); if (b) showStation(+b.dataset.st); });

  async function integrateStops() {
    const r = selRoute();
    const st = App.plans.get(r.id);
    if (!st || !st.plan || !st.plan.stops.length) return;
    const vias = st.plan.stops.map((s) => ({ lon: s.station.lon, lat: s.station.lat, label: 'station ' + s.station.city }));
    const btn = $('#btnIntegrate');
    btn.disabled = true; btn.textContent = 'Calcul de l\'itinéraire avec arrêts…';
    const token = App.reqToken;
    try {
      const nr = await API.reroute([r.start, ...vias, r.end], App.scooter, App.prefs(), r.variant);
      if (token !== App.reqToken) return;
      nr.viaStops = true; nr.vias = vias; nr.tags = r.tags.slice(); nr.start = r.start; nr.end = r.end;
      App.routes[App.sel] = nr;
      drawRoutes();
      await ensurePlan(nr);
      renderRouteCards(); renderDetail();
      toast('Arrêts essence ajoutés à l\'itinéraire');
    } catch (e) {
      toast('Impossible d\'intégrer les arrêts : ' + e.message);
      btn.disabled = false; btn.textContent = 'Réessayer';
    }
  }

  // ---------- stations sur la carte ----------
  function setStations(list, opts = {}) {
    if (!App.map || !App.map.getSource('stations')) return;
    const order = App.scooter ? App.fuelOpts().order : ['E10', 'SP95', 'SP98'];
    App.stationIndex.clear();
    const priced = list.map((s) => ({ s, p: Fuel.stationPrice(s, order) }));
    const prices = priced.filter((x) => x.p).map((x) => x.p.price).sort((a, b) => a - b);
    const cut = prices.length >= 4 ? prices[Math.floor(prices.length * 0.25)] : -1;
    const feats = priced.map(({ s, p }) => {
      App.stationIndex.set(s.id, s);
      return {
        type: 'Feature', geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
        properties: { id: s.id, label: p ? p.price.toFixed(2).replace('.', ',') : '', cls: !p ? 'none' : p.price <= cut ? 'cheap' : 'norm' },
      };
    }).filter((f) => !opts.exclude || !opts.exclude.has(f.properties.id));
    App.map.getSource('stations').setData({ type: 'FeatureCollection', features: feats });
  }
  function clearStations() { if (App.map && App.map.getSource('stations')) setStations([]); }
  App.clearStations = clearStations;

  function clearStopMarkers() { stopMks.forEach((m) => m.remove()); stopMks = []; }
  App.showStopMarkers = function (plan) {
    clearStopMarkers();
    if (!plan) return;
    plan.stops.forEach((s, i) => {
      const el = document.createElement('div');
      el.className = 'stop-marker';
      el.innerHTML = `<span class="n">${i + 1}</span>${G.fmtPrice(s.price).replace(' €', '')}`;
      el.addEventListener('click', (e) => { e.stopPropagation(); openStationPopup(s.station.id, s.station); });
      stopMks.push(new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [0, -8] }).setLngLat([s.station.lon, s.station.lat]).addTo(App.map));
      App.stationIndex.set(s.station.id, s.station);
    });
  };

  function renderStationsForRoute() {
    const r = selRoute();
    if (!r) { clearStations(); clearStopMarkers(); return; }
    const st = App.plans.get(r.id);
    if (!st || !st.stations) { clearStations(); clearStopMarkers(); return; }
    const ids = new Set(st.plan ? st.plan.stops.map((s) => s.station.id) : []);
    setStations(st.stations, { exclude: ids });
    App.showStopMarkers(st.plan);
  }

  function showStation(id) {
    const s = App.stationIndex.get(id) || (App.plans.get(selRoute() && selRoute().id) || {}).stations?.find((x) => x.id === id);
    if (!s) return;
    if (!isDesktop()) setSheet('mini');
    App.map.flyTo({ center: [s.lon, s.lat], zoom: 15.5, duration: 800, padding: mapPadding() });
    openStationPopup(id, s);
  }

  let popup = null;
  function openStationPopup(id, s) {
    s = s || App.stationIndex.get(id);
    if (!s) return;
    if (popup) popup.remove();
    const order = App.fuelOpts().order;
    const rows = ['E10', 'SP95', 'SP98'].map((f) => `<tr><td>${fuelLabel(f)}${order[0] === f ? ' ★' : ''}</td><td>${s.prices[f] != null ? G.fmtPrice(s.prices[f]) : '<span style="color:#aab">—</span>'}</td></tr>`).join('');
    const maj = Object.values(s.maj || {}).filter(Boolean).sort().pop();
    const majTxt = maj ? 'Prix mis à jour le ' + new Date(maj).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
    const inRoute = App.view === 'routes' || App.view === 'detail';
    const html = `<div class="pop"><b>Station · ${esc(s.city)}</b><small>${esc(s.addr)}, ${esc(s.cp || '')}${s.h24 ? ' · automate 24/24' : ''}</small>
      <table>${rows}</table><div class="pop-meta">${esc(majTxt)}</div>
      ${!inRoute && !App.navActive ? `<button class="btn go" data-go-st="${s.id}">Y aller</button>` : ''}</div>`;
    popup = new maplibregl.Popup({ offset: 14, maxWidth: '260px', closeButton: true }).setLngLat([s.lon, s.lat]).setHTML(html).addTo(App.map);
    const b = popup.getElement().querySelector('[data-go-st]');
    if (b) b.addEventListener('click', () => {
      popup.remove();
      App.from = null; App.to = { label: 'Station ' + s.city, sub: s.addr, lon: s.lon, lat: s.lat };
      computeRoutes();
    });
  }

  // Mode "toutes les stations" (bouton pompe)
  $('#btnStations').addEventListener('click', () => {
    App.stationsOn = !App.stationsOn;
    $('#btnStations').classList.toggle('on', App.stationsOn);
    if (App.stationsOn) { if (App.map.getZoom() < 11) App.map.easeTo({ zoom: 12.5 }); else refreshBrowseStations(); toast('Prix des carburants en temps réel'); }
    else if (App.view === 'home' || App.view === 'place') clearStations();
  });
  const TILE = 0.25;
  async function refreshBrowseStations() {
    if (!App.stationsOn || App.navActive || !['home', 'place'].includes(App.view)) return;
    const map = App.map;
    if (map.getZoom() < 10.5) { clearStations(); return; }
    const b = map.getBounds();
    const x0 = Math.floor(b.getWest() / TILE), x1 = Math.floor(b.getEast() / TILE);
    const y0 = Math.floor(b.getSouth() / TILE), y1 = Math.floor(b.getNorth() / TILE);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 12) return;
    const tiles = [];
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) tiles.push([x * TILE, y * TILE, (x + 1) * TILE, (y + 1) * TILE]);
    try {
      const res = await Promise.all(tiles.map((t) => API.stationsInBBox(t).catch(() => [])));
      if (!App.stationsOn || !['home', 'place'].includes(App.view)) return;
      setStations(res.flat().filter((s) => !s.highway));
    } catch (e) { /* silencieux */ }
  }

  // ---------- stations proches ----------
  let nearbyData = [], nearbySort = 'price';
  async function openNearby() {
    const c = App.me || (() => { const m = App.map.getCenter(); return { lon: m.lng, lat: m.lat }; })();
    showView('nearby');
    $('#nbSub').textContent = App.me ? 'Autour de ta position · 5 km' : 'Autour du centre de la carte · 5 km';
    $('#nearbyList').innerHTML = `<div class="skeleton" style="height:60px"></div><div class="skeleton" style="height:60px;margin-top:8px"></div>`;
    try {
      nearbyData = await API.stationsAround(c.lon, c.lat, 5);
      renderNearby();
      setStations(nearbyData);
      if (nearbyData.length) fitCoords(nearbyData.slice(0, 15).map((s) => [s.lon, s.lat]).concat([[c.lon, c.lat]]));
    } catch (e) {
      $('#nearbyList').innerHTML = `<li class="empty">Impossible de charger les stations (${esc(e.message)}).</li>`;
    }
  }
  function renderNearby() {
    const order = App.fuelOpts().order;
    const rows = nearbyData.map((s) => ({ s, p: Fuel.stationPrice(s, order) }));
    if (nearbySort === 'price') rows.sort((a, b) => (a.p ? a.p.price : 9) - (b.p ? b.p.price : 9) || a.s.dist - b.s.dist);
    else rows.sort((a, b) => a.s.dist - b.s.dist);
    const best = rows.find((x) => x.p);
    $('#nearbyList').innerHTML = rows.length ? rows.slice(0, 40).map(({ s, p }) => `<li><button data-nb="${s.id}">
      <span class="st-ic ${!p ? 'none' : best && p.price === best.p.price ? 'cheap' : ''}"><svg><use href="#i-pump"/></svg></span>
      <span class="li-txt"><b>${esc(s.city)}</b><small>${esc(s.addr)} · ${G.fmtDist(s.dist)}${s.h24 ? ' · 24/24' : ''}</small></span>
      <span class="price-pill"><span class="price">${p ? G.fmtPrice(p.price) : '—'}</span><small>${p ? esc(fuelLabel(p.fuel)) : 'pas de SP'}</small></span></button></li>`).join('')
      : `<li class="empty">Aucune station dans un rayon de 5 km.</li>`;
  }
  $('#nbSort').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sort]'); if (!b) return;
    nearbySort = b.dataset.sort;
    $$('#nbSort button').forEach((x) => x.classList.toggle('on', x === b));
    renderNearby();
  });
  $('#nearbyList').addEventListener('click', (e) => { const b = e.target.closest('[data-nb]'); if (b) showStation(+b.dataset.nb); });

  // ---------- clic sur la carte ----------
  let placeMk = null, placeData = null;
  async function onMapClick(e) {
    if (e.defaultPrevented || App.navActive) return;
    if (!['home', 'place'].includes(App.view)) return;
    const { lng, lat } = e.lngLat;
    if (!G.inFrance(lng, lat)) { toast('ScootWay couvre uniquement la France métropolitaine pour l\'instant'); return; }
    removePlace();
    const el = document.createElement('div'); el.className = 'end-marker';
    el.innerHTML = '<svg viewBox="0 0 24 30"><path d="M12 29s9-8.6 9-16A9 9 0 0 0 3 13c0 7.4 9 16 9 16z" fill="#33ccff" stroke="#fff" stroke-width="2"/><circle cx="12" cy="12.5" r="3.5" fill="#fff"/></svg>';
    placeMk = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([lng, lat]).addTo(App.map);
    placeData = { lon: lng, lat, label: 'Point sur la carte', sub: '' };
    showView('place');
    $('#plLabel').textContent = 'Recherche de l\'adresse…'; $('#plSub').textContent = '';
    const rev = await API.reverse(lng, lat);
    if (!placeData || placeData.lon !== lng) return;
    if (rev) { placeData.label = rev.label; placeData.sub = rev.sub; }
    $('#plLabel').textContent = placeData.label;
    $('#plSub').textContent = placeData.sub + (App.me ? ' · ' + G.fmtDist(G.haversine([App.me.lon, App.me.lat], [lng, lat])) : '');
  }
  function removePlace() { if (placeMk) placeMk.remove(); placeMk = null; }
  $('#plGo').addEventListener('click', () => { if (!placeData) return; App.from = null; App.to = { ...placeData }; addRecent(App.to); removePlace(); computeRoutes(); });
  $('#plFrom').addEventListener('click', () => { if (!placeData) return; App.from = { ...placeData }; App.to = null; removePlace(); openSearch('to'); });

  // ---------- localisation ----------
  $('#btnLocate').addEventListener('click', () => {
    if (!App.me) { toast('Recherche de ta position…'); if (watchId == null) startGeo(); return; }
    followMe = true;
    $('#btnLocate').classList.add('follow');
    App.map.easeTo({ center: [App.me.lon, App.me.lat], zoom: Math.max(App.map.getZoom(), 15), bearing: 0, duration: 700, padding: isDesktop() ? { left: 420 } : { bottom: 0 } });
  });

  // ---------- navigation ----------
  function go(sim) {
    const r = selRoute(); if (!r || !App.Nav) return;
    const st = App.plans.get(r.id);
    if (!sim && !App.me) { toast('GPS indisponible : lancement en mode simulation'); sim = true; }
    App.Nav.start(r, st && st.plan, { sim });
  }
  $('#btnGo').addEventListener('click', () => go(false));
  $('#btnGo2').addEventListener('click', () => go(false));
  $('#btnSim').addEventListener('click', () => go(true));

  App.afterNav = function (summary) {
    document.body.classList.remove('navigating');
    if (summary && summary.fuelLeft != null && App.scooter) {
      App.settings.fuelPct = Math.max(0, Math.min(100, Math.round((summary.fuelLeft / App.scooter.t) * 20) * 5));
      saveSettings();
    }
    App.map.stop();
    App.map.jumpTo({ pitch: 0, bearing: 0, padding: { top: 0, right: 0, bottom: 0, left: 0 } });
    if (summary && summary.arrived) { clearRoutes(); showView('home'); renderHome(); }
    else { drawRoutes(); showView('routes'); renderRouteCards(); renderStationsForRoute(); fitCoords(selRoute() ? selRoute().coords : []); }
    if (App.me) App.setMeMarker(App.me.lon, App.me.lat, 0, false);
  };

  // ---------- utilitaires ----------
  function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

  // ---------- démarrage ----------
  async function boot() {
    showView('home');
    renderHome();
    if (!App.scooter) openPicker();
    await initMap();
    startGeo();
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  boot();
})();
