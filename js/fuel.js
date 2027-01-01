/* Planification des arrêts essence */
(function () {
  const DEFAULT_PRICE = 1.95;

  function fuelOrder(pref, e10ok) {
    const base = pref === 'SP98' ? ['SP98', 'SP95', 'E10'] : pref === 'SP95' ? ['SP95', 'SP98', 'E10'] : ['E10', 'SP95', 'SP98'];
    return e10ok ? base : base.filter((f) => f !== 'E10');
  }

  function stationPrice(st, order) {
    for (const f of order) if (st.prices[f] != null) return { fuel: f, price: st.prices[f] };
    return null;
  }

  function median(arr) {
    if (!arr.length) return null;
    const s = [...arr].sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
  }

  function refPrice(stations, order) {
    const prices = stations.map((s) => stationPrice(s, order)).filter(Boolean).map((p) => p.price);
    return median(prices) || DEFAULT_PRICE;
  }

  /**
   * @param route     itinéraire normalisé (distance en km)
   * @param stations  stations le long de la route (along, offset en km)
   * @param o         { consumption (L/100), tank (L), startLiters, reservePct (0-1), order }
   */
  function plan(route, stations, o) {
    const perKm = o.consumption / 100;
    const total = route.distance;
    const reserve = o.tank * o.reservePct;
    const usable = stations
      .map((s) => ({ s, p: stationPrice(s, o.order) }))
      .filter((x) => x.p);
    const ref = refPrice(stations, o.order);

    let fuel = o.startLiters, pos = 0;
    const stops = [];
    const warnings = [];
    let feasible = true;

    for (let guard = 0; guard < 60; guard++) {
      const safeReach = pos + Math.max(0, fuel - reserve) / perKm;
      if (safeReach >= total) break;
      let cands = usable.filter((x) => x.s.along > pos + 0.3 && x.s.along <= safeReach);
      let chosen = null;
      if (cands.length) {
        const span = Math.max(0.1, safeReach - pos);
        const late = cands.filter((x) => x.s.along >= pos + 0.55 * span);
        const pool = late.length ? late : cands;
        // Score : prix, petit malus pour le détour, bonus pour aller loin
        pool.forEach((x) => { x.score = x.p.price + x.s.offset * 0.06 - ((x.s.along - pos) / span) * 0.03; });
        chosen = late.length ? pool.reduce((m, x) => (x.score < m.score ? x : m)) : pool[pool.length - 1];
      } else {
        // On roule déjà sur la réserve : viser une station atteignable avec de la marge
        const hardReach = pos + fuel / perKm;
        const limit = Math.min(total, pos + 0.8 * (hardReach - pos));
        cands = usable.filter((x) => x.s.along > pos + 0.3 && x.s.along <= limit);
        if (!cands.length) cands = usable.filter((x) => x.s.along > pos + 0.3 && x.s.along <= Math.min(total, hardReach));
        if (cands.length) {
          cands.forEach((x) => { x.score = x.p.price + x.s.offset * 0.06 + (x.s.along - pos) * 0.002; });
          chosen = cands.reduce((m, x) => (x.score < m.score ? x : m));
          warnings.push({ type: 'reserve', km: safeReach, station: chosen.s });
        } else if (hardReach >= total) {
          warnings.push({ type: 'reserve', km: safeReach });
          break;
        } else {
          feasible = false;
          warnings.push({ type: 'dry', km: hardReach });
          break;
        }
      }
      const s = chosen.s;
      const arrive = Math.max(0, fuel - (s.along - pos + s.offset) * perKm);
      const add = Math.max(0, o.tank - arrive);
      stops.push({ station: s, along: s.along, offset: s.offset, arriveLiters: arrive, addLiters: add, fuel: chosen.p.fuel, price: chosen.p.price, cost: add * chosen.p.price });
      fuel = o.tank - s.offset * perKm;
      pos = s.along;
    }

    const arriveLiters = fuel - (total - pos) * perKm;
    const tripLiters = total * perKm;
    return {
      stops, warnings, feasible,
      tripLiters, tripCost: tripLiters * ref, refPrice: ref,
      arriveLiters, arriveRangeKm: Math.max(0, arriveLiters) / perKm,
      startRangeKm: o.startLiters / perKm,
      fullRangeKm: (o.tank * (1 - o.reservePct)) / perKm,
    };
  }

  // Estimation rapide sans stations (pour les cartes d'itinéraire)
  function quickNeeds(route, o) {
    const perKm = o.consumption / 100;
    const reserve = o.tank * o.reservePct;
    const startSafe = Math.max(0, o.startLiters - reserve) / perKm;
    if (route.distance <= startSafe) return 0;
    const fullSafe = (o.tank - reserve) / perKm;
    return Math.ceil((route.distance - startSafe) / fullSafe);
  }

  window.Fuel = { fuelOrder, stationPrice, plan, quickNeeds, refPrice, DEFAULT_PRICE };
})();
