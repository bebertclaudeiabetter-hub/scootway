/* ScootWay — base de modèles 50cc (valeurs indicatives : consommation mixte bridé 45 km/h)
 * Champs : b = marque, m = modèle, e = moteur (2T/4T), c = conso L/100 km, t = réservoir (L),
 *          f = carburant conseillé, v = vitesse max (km/h), k = catégorie (scooter | cyclo | moto)
 */
(function () {
  const S = (b, m, e, c, t, o = {}) => ({
    b, m, e, c, t,
    f: o.f || (e === '2T' ? 'SP95' : 'E10'),
    v: o.v || 45,
    k: o.k || 'scooter',
  });

  const LIST = [
    // Peugeot
    S('Peugeot', 'Kisbee 50 4T', '4T', 2.2, 5.5),
    S('Peugeot', 'Kisbee 50 2T', '2T', 3.0, 5.5),
    S('Peugeot', 'Django 50 4T', '4T', 2.4, 8.5),
    S('Peugeot', 'Speedfight 4 50 2T', '2T', 3.2, 7.5),
    S('Peugeot', 'Speedfight 4 50 4T', '4T', 2.5, 7.5),
    S('Peugeot', 'Speedfight 3 50', '2T', 3.4, 7.5),
    S('Peugeot', 'Tweet 50 4T', '4T', 2.2, 6.5),
    S('Peugeot', 'Streetzone 50', '2T', 3.0, 6.5),
    S('Peugeot', 'Vivacity 3 50', '2T', 3.0, 8.5),
    S('Peugeot', 'Ludix 50', '2T', 3.0, 6.0),
    S('Peugeot', 'Trekker 50', '2T', 3.2, 6.5),
    S('Peugeot', 'Buxy 50', '2T', 3.1, 6.0),
    S('Peugeot', 'Elystar 50', '2T', 3.2, 9.0),
    S('Peugeot', '103 SP', '2T', 2.2, 3.5, { k: 'cyclo' }),
    S('Peugeot', '103 MVL', '2T', 2.2, 3.5, { k: 'cyclo' }),
    S('Peugeot', 'Fox', '2T', 1.9, 3.0, { k: 'cyclo' }),
    // MBK
    S('MBK', 'Booster 50 (Spirit / Naked)', '2T', 3.3, 6.0),
    S('MBK', 'Booster 50 4T', '4T', 2.4, 6.0),
    S('MBK', 'Nitro 50', '2T', 3.5, 7.0),
    S('MBK', 'Ovetto 50 2T', '2T', 3.0, 6.0),
    S('MBK', 'Ovetto 50 4T', '4T', 2.3, 6.0),
    S('MBK', 'Stunt 50', '2T', 3.4, 6.0),
    S('MBK', 'Mach G 50', '2T', 3.2, 7.0),
    S('MBK', 'Flipper 50', '2T', 2.9, 5.0),
    S('MBK', '51 (mobylette)', '2T', 2.0, 3.5, { k: 'cyclo' }),
    // Yamaha
    S('Yamaha', 'Aerox 50', '2T', 3.5, 7.0),
    S('Yamaha', 'Aerox 4 50', '4T', 2.5, 5.5),
    S('Yamaha', "Neo's 50 2T", '2T', 3.0, 6.0),
    S('Yamaha', "Neo's 50 4T", '4T', 2.3, 6.0),
    S('Yamaha', 'Jog R 50', '2T', 3.0, 6.0),
    S('Yamaha', "BW's 50 2T", '2T', 3.3, 6.0),
    S('Yamaha', "BW's 50 4T", '4T', 2.4, 5.5),
    S('Yamaha', 'Slider 50', '2T', 3.2, 6.0),
    S('Yamaha', 'DT 50 X', '2T', 3.6, 10.0, { k: 'moto' }),
    // Piaggio
    S('Piaggio', 'Zip 50 2T', '2T', 3.0, 7.0),
    S('Piaggio', 'Zip 50 4T', '4T', 2.2, 7.0),
    S('Piaggio', 'Liberty 50 4T', '4T', 2.3, 6.0),
    S('Piaggio', 'Liberty 50 2T', '2T', 3.0, 6.0),
    S('Piaggio', 'Typhoon 50', '2T', 3.2, 7.0),
    S('Piaggio', 'Fly 50 4T', '4T', 2.3, 7.0),
    S('Piaggio', 'NRG Power 50', '2T', 3.5, 7.0),
    S('Piaggio', 'Ciao (mobylette)', '2T', 1.8, 2.8, { k: 'cyclo' }),
    // Vespa
    S('Vespa', 'Primavera 50 4T', '4T', 2.3, 8.0),
    S('Vespa', 'Sprint 50 4T', '4T', 2.3, 8.0),
    S('Vespa', 'LX 50 4T', '4T', 2.4, 8.5),
    S('Vespa', 'LX 50 2T', '2T', 3.0, 8.5),
    S('Vespa', 'S 50 4T', '4T', 2.3, 8.5),
    S('Vespa', 'ET2 50', '2T', 3.1, 9.0),
    S('Vespa', 'PK 50 XL', '2T', 2.8, 5.8),
    // Gilera
    S('Gilera', 'Runner 50 SP', '2T', 3.6, 7.0),
    S('Gilera', 'Stalker 50', '2T', 3.3, 6.5),
    S('Gilera', 'Storm 50', '2T', 3.2, 6.5),
    S('Gilera', 'DNA 50', '2T', 3.4, 7.0),
    S('Gilera', 'SMT 50', '2T', 3.8, 10.0, { k: 'moto' }),
    // Aprilia
    S('Aprilia', 'SR 50 R', '2T', 3.4, 7.0),
    S('Aprilia', 'SR 50 Factory', '2T', 3.5, 7.0),
    S('Aprilia', 'SR Motard 50', '2T', 3.2, 7.0),
    S('Aprilia', 'Scarabeo 50 4T', '4T', 2.3, 7.5),
    S('Aprilia', 'Scarabeo 50 2T', '2T', 3.0, 7.5),
    S('Aprilia', 'RS 50', '2T', 3.8, 14.0, { k: 'moto' }),
    S('Aprilia', 'SX 50', '2T', 3.8, 7.0, { k: 'moto' }),
    // Derbi
    S('Derbi', 'Senda DRD X-Treme 50', '2T', 3.8, 7.0, { k: 'moto' }),
    S('Derbi', 'Variant 50', '2T', 2.4, 3.5, { k: 'cyclo' }),
    S('Derbi', 'GP1 50', '2T', 3.4, 7.0),
    S('Derbi', 'Atlantis 50', '2T', 3.0, 6.5),
    S('Derbi', 'Boulevard 50', '2T', 3.0, 7.0),
    // Kymco
    S('Kymco', 'Agility 50 4T', '4T', 2.3, 5.0),
    S('Kymco', 'Agility 50 2T', '2T', 3.0, 5.0),
    S('Kymco', 'Like 50 4T', '4T', 2.2, 6.0),
    S('Kymco', 'People S 50 4T', '4T', 2.3, 6.0),
    S('Kymco', 'Super 8 50 2T', '2T', 3.2, 5.5),
    S('Kymco', 'Super 8 50 4T', '4T', 2.4, 5.5),
    S('Kymco', 'Filly 50', '4T', 2.2, 5.5),
    S('Kymco', 'Vitality 50', '2T', 3.0, 6.0),
    S('Kymco', 'Sento 50', '4T', 2.3, 5.0),
    // Sym
    S('Sym', 'Orbit II 50', '4T', 2.3, 5.2),
    S('Sym', 'Orbit III 50', '4T', 2.2, 5.2),
    S('Sym', 'Fiddle II 50', '4T', 2.3, 5.5),
    S('Sym', 'Fiddle III 50', '4T', 2.2, 5.5),
    S('Sym', 'Mio 50', '4T', 2.2, 5.0),
    S('Sym', 'Jet 4 50', '4T', 2.3, 5.5),
    S('Sym', 'Jet 14 50', '4T', 2.3, 6.5),
    S('Sym', 'Crox 50', '4T', 2.4, 5.5),
    S('Sym', 'Symphony 50', '4T', 2.2, 5.5),
    S('Sym', 'X-Pro 50', '4T', 2.3, 5.5),
    // Honda
    S('Honda', 'Vision 50', '4T', 2.0, 5.0),
    S('Honda', 'Zoomer 50', '4T', 2.0, 5.0),
    S('Honda', 'SH 50 (ancien)', '2T', 3.0, 6.0),
    S('Honda', 'Dio 50', '2T', 3.0, 5.0),
    S('Honda', 'Bali 50', '2T', 3.0, 7.5),
    // Suzuki
    S('Suzuki', 'Katana 50', '2T', 3.4, 7.0),
    S('Suzuki', 'Address 50', '2T', 3.0, 5.5),
    S('Suzuki', 'Street Magic 50', '2T', 3.2, 5.0),
    // Keeway
    S('Keeway', 'Hurricane 50', '2T', 3.2, 6.5),
    S('Keeway', 'Matrix 50', '2T', 3.0, 7.0),
    S('Keeway', 'RY8 50', '2T', 3.4, 7.0),
    S('Keeway', 'F-Act 50', '2T', 3.0, 6.0),
    S('Keeway', 'Focus 50', '2T', 3.0, 6.5),
    // Chinois / divers
    S('Baotian', 'BT49QT-9 (Rocky)', '4T', 2.5, 5.5),
    S('Baotian', 'BT49QT-12 (Tanco)', '4T', 2.6, 5.5),
    S('Baotian', 'BT49QT-20 (Falcon)', '4T', 2.6, 5.5),
    S('Neco', 'Abaco 50', '4T', 2.5, 5.0),
    S('Neco', 'Azzurro 50', '4T', 2.5, 6.0),
    S('TNT Motor', 'Roma 50', '4T', 2.5, 5.0),
    S('TNT Motor', 'Sprint 50', '4T', 2.6, 5.0),
    S('Jiajue', 'Pony 50', '4T', 2.6, 4.5),
    S('Eurocka', 'Rimini 50', '4T', 2.5, 5.0),
    S('Jonway', 'Milano 50', '4T', 2.6, 5.0),
    S('Rocky', 'Sprinter 50', '4T', 2.6, 5.0),
    // Cyclos / motos 50
    S('Rieju', 'MRT 50', '2T', 3.6, 7.0, { k: 'moto' }),
    S('Rieju', 'RS3 50', '2T', 3.7, 13.0, { k: 'moto' }),
    S('Beta', 'RR 50 Enduro', '2T', 3.8, 7.0, { k: 'moto' }),
    S('Beta', 'Ark 50', '2T', 3.2, 6.0),
    S('Sherco', 'SE-R 50', '2T', 3.8, 7.0, { k: 'moto' }),
    S('Mash', 'Fifty 50', '4T', 2.2, 7.5, { k: 'moto' }),
    S('Malaguti', 'F12 Phantom 50', '2T', 3.5, 7.0),
    S('Malaguti', 'F15 Firefox 50', '2T', 3.4, 7.0),
    S('Malaguti', 'Ciak 50', '2T', 3.0, 7.0),
    S('Italjet', 'Formula 50', '2T', 3.5, 7.0),
    S('Italjet', 'Dragster 50', '2T', 3.6, 7.0),
    S('Benelli', '491 50', '2T', 3.5, 7.0),
    S('Benelli', 'Pepe 50', '2T', 3.0, 6.0),
    S('MBK', 'X-Limit 50', '2T', 3.8, 7.0, { k: 'moto' }),
    S('VéloSoleX', '3800', '2T', 1.4, 1.4, { k: 'cyclo', v: 32, f: 'SP95' }),
  ];

  LIST.forEach((s, i) => { s.id = 's' + i; });
  LIST.sort((a, b) => (a.b + a.m).localeCompare(b.b + b.m, 'fr'));

  window.SCOOTERS = LIST;
  window.makeCustomScooter = (o) => ({
    id: 'custom', b: 'Personnalisé', m: o.m || 'Mon scooter',
    e: o.e || '4T', c: +o.c || 2.5, t: +o.t || 6, f: o.f || 'E10', v: +o.v || 45, k: 'scooter',
  });
})();
