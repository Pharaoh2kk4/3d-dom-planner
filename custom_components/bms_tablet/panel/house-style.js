/**
 * Стиль дома BMS: тёплый орех, светлая штукатурка, графитовый металл, латунь.
 *
 * Здесь только палитра, материалы и детали с размерами: дверь, окно, ступень, перила, панель.
 * Дом собирается из них по любому плану, поэтому этот же файл - основа для редактора.
 * Размеры в метрах, низ детали стоит на y = 0. Картинки не нужны: рисунок делается на лету.
 */
export const PALETTE = {
  plaster: 0xece4d6, ceiling: 0xf1ece2, graphite: 0x2a2d32, steel: 0x8d949e,
  walnut: 0x80573a, walnutDark: 0x553826, oak: 0xb68c60, brass: 0xcba468,
  stone: 0xc9bfae, plinth: 0x5d5a56, concrete: 0x8b8a87, linen: 0xcfc3b0, white: 0xf5f2ec,
};

/** Какой пол положить: по названию комнаты. Порядок важен: сначала техпомещения. */
export const floorFor = (name) => {
  const n = String(name).toLowerCase();
  if (/котельн|гараж|техн|склад|boiler|garage/.test(n)) return "concrete";
  if (/сануз|ванн|туалет|душ|прачеч|bath|toilet|laundry/.test(n)) return "terrazzo";
  if (/кухн|прихож|холл|корид|тамбур|kitchen|hall/.test(n)) return "stone";
  return "parquet";
};

export function houseStyle(THREE, RoundedBoxGeometry, { aniso = 8 } = {}) {
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const tint = new THREE.Color();
  const shade = (hex, k) => "#" + tint.set(hex).multiplyScalar(k).getHexString();

  // ---------- рисунки ----------
  const canvas = (size, paint) => {
    const c = document.createElement("canvas");
    c.width = c.height = size; paint(c.getContext("2d"), size);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso;
    return t;
  };
  // волокна дерева вдоль вертикали; рисунок сходится сам с собой на краях
  const veneer = (hex, soft = 1) => (g, s) => {
    g.fillStyle = shade(hex, 1); g.fillRect(0, 0, s, s);
    for (let i = 0; i < 7; i++) { // широкие тёплые и тёмные полосы
      const x = rnd() * s, w = s * (0.08 + rnd() * 0.16), l = g.createLinearGradient(x, 0, x + w, 0), c = rnd() > 0.5 ? "255,214,160" : "30,14,4";
      l.addColorStop(0, `rgba(${c},0)`); l.addColorStop(0.5, `rgba(${c},${0.13 * soft})`); l.addColorStop(1, `rgba(${c},0)`);
      g.fillStyle = l; g.fillRect(x, 0, w, s); g.fillRect(x - s, 0, w, s);
    }
    const wave = (x, y) => Math.sin(y / s * 6.283 + x / s * 6.283) * s * 0.018 + Math.sin(y / s * 12.566 + x / s * 12.566 + 1) * s * 0.007;
    for (let i = 0; i < 190; i++) {
      const x = rnd() * s;
      g.globalAlpha = (0.08 + rnd() * 0.24) * soft; g.lineWidth = 0.6 + rnd() * 2.2; g.strokeStyle = shade(hex, rnd() > 0.35 ? 0.45 + rnd() * 0.35 : 1.25);
      for (const o of [-s, 0, s]) { g.beginPath(); for (let y = 0; y <= s; y += s / 32) g.lineTo(x + o + wave(x, y), y); g.stroke(); }
    }
    g.fillStyle = shade(hex, 0.4);
    for (let i = 0; i < 420; i++) { g.globalAlpha = 0.25 * soft; g.fillRect(rnd() * s, rnd() * s, 1, 3 + rnd() * 10); }
    g.globalAlpha = 1;
  };
  // ёлочка: клетка 2n x 2n повторяется без швов
  const herringbone = (hex, n = 6) => (g, s) => {
    const N = 2 * n, q = s / N;
    const plank = (x, y, w, h, along) => {
      const k = 0.84 + rnd() * 0.3, lines = [...Array(9)].map(() => [rnd(), 0.05 + rnd() * 0.2, rnd() > 0.4 ? 0.6 : 1.3]);
      for (const ox of [0, -s, s]) for (const oy of [0, -s, s]) {
        const X = x + ox, Y = y + oy;
        if (X > s || Y > s || X + w < 0 || Y + h < 0) continue;
        g.fillStyle = shade(hex, k); g.fillRect(X, Y, w, h);
        lines.forEach(([at, a, d]) => { g.globalAlpha = a; g.fillStyle = shade(hex, d * k); along ? g.fillRect(X, Y + at * h, w, 1.6) : g.fillRect(X + at * w, Y, 1.6, h); });
        g.globalAlpha = 0.7; g.strokeStyle = shade(hex, 0.42); g.lineWidth = 2; g.strokeRect(X, Y, w, h); g.globalAlpha = 1;
      }
    };
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const k = ((i - j) % N + N) % N;
      if (k === 0) plank(i * q, j * q, n * q, q, true);
      if (k === N - 1) plank(i * q, j * q, q, n * q, false);
    }
  };
  // плиты из камня: разный тон, прожилки, тонкий шов
  const slabs = (hex, n = 2, veins = 7) => (g, s) => {
    const q = s / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      g.save(); g.beginPath(); g.rect(i * q, j * q, q, q); g.clip();
      g.fillStyle = shade(hex, 0.95 + rnd() * 0.1); g.fillRect(i * q, j * q, q, q);
      for (let k = 0; k < 14; k++) { // мягкие облака
        const x = (i + rnd()) * q, y = (j + rnd()) * q, r = q * (0.15 + rnd() * 0.3), l = g.createRadialGradient(x, y, 0, x, y, r);
        l.addColorStop(0, rnd() > 0.5 ? "rgba(255,250,240,.07)" : "rgba(80,66,50,.02)"); l.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = l; g.fillRect(i * q, j * q, q, q);
      }
      for (let k = 0; k < veins; k++) {
        let x = (i + rnd()) * q, y = j * q; g.beginPath(); g.moveTo(x, y);
        while (y < (j + 1) * q) { x += (rnd() - 0.42) * q * 0.16; y += q * 0.09; g.lineTo(x, y); }
        g.globalAlpha = 0.1 + rnd() * 0.18; g.lineWidth = 0.8 + rnd() * 1.6; g.strokeStyle = shade(hex, rnd() > 0.5 ? 0.6 : 1.2); g.stroke(); g.globalAlpha = 1;
      }
      g.restore();
    }
    g.fillStyle = shade(hex, 0.6);
    for (let i = 0; i < n; i++) { g.fillRect(i * q - 1.5, 0, 3, s); g.fillRect(0, i * q - 1.5, s, 3); }
    g.fillRect(s - 1.5, 0, 1.5, s); g.fillRect(0, s - 1.5, s, 1.5);
  };
  const terrazzo = (hex, chips, n = 2) => (g, s) => {
    g.fillStyle = shade(hex, 1); g.fillRect(0, 0, s, s);
    for (let i = 0; i < 620; i++) {
      const x = rnd() * s, y = rnd() * s, r = 2 + rnd() * rnd() * 13, m = 4 + Math.floor(rnd() * 3), a = rnd() * 6;
      g.fillStyle = shade(chips[i % chips.length], 0.85 + rnd() * 0.3);
      for (const ox of [0, -s, s]) for (const oy of [0, -s, s]) {
        g.beginPath();
        for (let k = 0; k < m; k++) g.lineTo(x + ox + Math.cos(a + k / m * 6.283) * r * (0.7 + (k % 2) * 0.4), y + oy + Math.sin(a + k / m * 6.283) * r);
        g.fill();
      }
    }
    g.fillStyle = shade(hex, 0.7);
    for (let i = 0; i < n; i++) { g.fillRect(i * s / n, 0, 2, s); g.fillRect(0, i * s / n, s, 2); }
  };
  // штукатурка и бетон: едва заметные пятна
  const plaster = (hex, k = 1) => (g, s) => {
    g.fillStyle = shade(hex, 1); g.fillRect(0, 0, s, s);
    for (let i = 0; i < 90; i++) {
      const x = rnd() * s, y = rnd() * s, r = s * (0.05 + rnd() * 0.16), c = rnd() > 0.5 ? "255,250,240" : "70,56,40";
      for (const ox of [0, -s, s]) for (const oy of [0, -s, s]) {
        const l = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        l.addColorStop(0, `rgba(${c},${0.018 * k})`); l.addColorStop(1, `rgba(${c},0)`); g.fillStyle = l; g.fillRect(x + ox - r, y + oy - r, 2 * r, 2 * r);
      }
    }
    for (let i = 0; i < 5000; i++) { g.fillStyle = rnd() > 0.5 ? `rgba(255,255,255,${0.03 * k})` : `rgba(40,30,20,${0.022 * k})`; g.fillRect(rnd() * s, rnd() * s, 1, 1); }
  };
  // узкая вертикальная плитка
  const kitkat = (hex) => (g, s) => {
    const w = s / 16, h = s / 4;
    for (let i = 0; i < 16; i++) for (let j = 0; j < 4; j++) {
      const l = g.createLinearGradient(i * w, 0, (i + 1) * w, 0), k = 0.82 + rnd() * 0.34;
      l.addColorStop(0, shade(hex, k * 0.8)); l.addColorStop(0.35, shade(hex, k * 1.2)); l.addColorStop(1, shade(hex, k * 0.85));
      g.fillStyle = l; g.fillRect(i * w, j * h, w, h);
    }
    g.fillStyle = shade(hex, 0.55); for (let i = 0; i < 16; i++) g.fillRect(i * w, 0, 1.5, s); for (let j = 0; j < 4; j++) g.fillRect(0, j * h, s, 2);
  };

  // ---------- материалы ----------
  // tile - сколько метров занимает один повтор рисунка, grain - волокна идут вдоль детали
  const surface = (paint, { size = 512, tile = 1, grain = false, turn = 0, rough = 0.7, env = 0.25, ...more } = {}) => {
    const map = canvas(size, paint); map.rotation = turn;
    const m = new THREE.MeshStandardMaterial({ map, roughness: rough, envMapIntensity: env, ...more });
    m.userData.tile = tile; m.userData.grain = grain; return m;
  };
  const plain = (color, rough, metal, env, more) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, envMapIntensity: env, ...more });
  const C = PALETTE;
  const M = {
    plaster: surface(plaster(C.plaster), { tile: 2.6, rough: 0.95, env: 0.2 }),
    concrete: surface(plaster(C.concrete, 2.4), { tile: 2.2, rough: 0.85 }),
    plinth: surface(slabs(C.plinth, 3, 4), { tile: 1.5, rough: 0.9 }),
    walnut: surface(veneer(C.walnut), { tile: 0.9, grain: true, rough: 0.48, env: 0.35 }),
    walnutDark: surface(veneer(C.walnutDark), { tile: 0.9, grain: true, rough: 0.5, env: 0.3 }),
    oak: surface(veneer(C.oak, 0.7), { tile: 0.9, grain: true, rough: 0.55, env: 0.3 }),
    parquet: surface(herringbone(0xa67a50), { size: 1024, tile: 1.5, turn: Math.PI / 4, rough: 0.5, env: 0.3 }),
    stone: surface(slabs(C.stone, 2), { size: 1024, tile: 2, rough: 0.42, env: 0.35 }),
    terrazzo: surface(terrazzo(0xd8d2c6, [0x8a8076, 0xb9955e, 0x4d4f52, 0xf4efe6, 0xa77d63]), { size: 1024, tile: 1.6, rough: 0.38, env: 0.4 }),
    paving: surface(slabs(0x98948c, 1, 6), { tile: 1.1, rough: 0.9 }),
    kitkat: surface(kitkat(0x55706a), { tile: 0.8, rough: 0.25, env: 0.6 }),
    graphite: plain(C.graphite, 0.45, 0.45, 0.5),
    graphiteMatte: plain(0x24272c, 0.8, 0.1, 0.3),
    brass: plain(C.brass, 0.3, 0.85, 0.95),
    white: plain(C.white, 0.35, 0, 0.5),
    linen: plain(C.linen, 0.95, 0, 0.15),
    pane: plain(0xb9dcd8, 0.04, 0.1, 1.6, { transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthWrite: false }), rim: plain(0xd3efe9, 0.15, 0, 0.9),
    glass: plain(0xbfd6da, 0.05, 0.1, 1.3, { transparent: true, opacity: 0.17, side: THREE.DoubleSide, depthWrite: false }),
    pane: plain(0x8fc3ea, 0.04, 0.2, 1.2, { transparent: true, opacity: 0.36, emissive: 0x1d3a66, emissiveIntensity: 0.3 }),
  };

  // доски рядами со сдвигом
  const planks = (hex, n = 6) => (g, s) => {
    const q = s / n; for (let i = 0; i < n; i++) { let x = -rnd() * s * 0.5; const start = x; while (x < start + s) { const w = Math.min(s * (0.4 + rnd() * 0.25), start + s - x), k = 0.86 + rnd() * 0.26; for (const o of [0, s]) { g.fillStyle = shade(hex, k); g.fillRect(x + o, i * q, w, q); for (let j = 0; j < 8; j++) { g.globalAlpha = 0.05 + rnd() * 0.14; g.fillStyle = shade(hex, rnd() > 0.4 ? 0.6 : 1.25); g.fillRect(x + o, (i + rnd()) * q, w, 1.5); } g.globalAlpha = 0.6; g.fillStyle = shade(hex, 0.45); g.fillRect(x + o, i * q, 2, q); g.globalAlpha = 1; } x += w; } g.globalAlpha = 0.6; g.fillStyle = shade(hex, 0.45); g.fillRect(0, i * q, s, 2); g.globalAlpha = 1; }
  };
  const bricks = (hex) => (g, s) => { g.fillStyle = shade(hex, 1.3); g.fillRect(0, 0, s, s); for (let j = 0; j < 12; j++) for (let i = -1; i < 4; i++) { const k = 0.8 + ((i + 4) % 4 * 7 + j * 5) % 11 / 28; g.fillStyle = shade(hex, k); g.fillRect((i + (j % 2) / 2) * s / 4 + 2, j * s / 12 + 2, s / 4 - 4, s / 12 - 4); } };
  const weave = (hex, k = 1) => (g, s) => { for (let y = 0; y < s; y += 3) for (let x = 0; x < s; x += 3) { g.fillStyle = shade(hex, 1 - 0.09 * k + rnd() * 0.18 * k); g.fillRect(x, y, 3, 3); } };
  const lines = (hex) => (g, s) => { g.fillStyle = shade(hex, 0.4); g.fillRect(0, 0, s, s); for (let i = 0; i < 16; i++) { const l = g.createLinearGradient(i * s / 16, 0, (i + 0.7) * s / 16, 0); l.addColorStop(0, shade(hex, 0.8)); l.addColorStop(0.5, shade(hex, 1.15)); l.addColorStop(1, shade(hex, 0.75)); g.fillStyle = l; g.fillRect(i * s / 16, 0, s / 16 * 0.7, s); } };
  const FINISH = {
    floor: { parquet: [0xa67a50, (c) => surface(herringbone(c), { size: 1024, tile: 1.5, turn: Math.PI / 4, rough: 0.5, env: 0.3 })], plank: [0xb08a62, (c) => surface(planks(c), { size: 1024, tile: 1.5, rough: 0.5, env: 0.3 })], tile: [C.stone, (c) => surface(slabs(c, 3, 2), { size: 1024, tile: 1.8, rough: 0.35, env: 0.4 })], stone: [C.stone, (c) => surface(slabs(c, 2), { size: 1024, tile: 2, rough: 0.42, env: 0.35 })], terrazzo: [0xd8d2c6, (c) => surface(terrazzo(c, [0x8a8076, 0xb9955e, 0x4d4f52, 0xf4efe6, 0xa77d63]), { size: 1024, tile: 1.6, rough: 0.38, env: 0.4 })], carpet: [0xa39a8c, (c) => surface(weave(c), { size: 256, tile: 0.5, rough: 1, env: 0.05 })], concrete: [C.concrete, (c) => surface(plaster(c, 2.4), { tile: 2.2, rough: 0.85 })] },
    walls: { paint: [C.plaster, (c) => surface(plaster(c, 0.7), { tile: 2.6, rough: 0.95, env: 0.2 })], wallpaper: [C.plaster, (c) => surface(weave(c, 0.45), { size: 256, tile: 0.4, rough: 0.95, env: 0.12 })], wood: [C.walnut, (c) => surface(veneer(c), { tile: 0.9, rough: 0.5, env: 0.32 })], slat: [C.walnut, (c) => surface(lines(c), { size: 512, tile: 0.64, rough: 0.55, env: 0.3 })], tile: [0xcfc8bb, (c) => surface(slabs(c, 2, 2), { size: 512, tile: 1.2, rough: 0.28, env: 0.5 })], stone: [C.stone, (c) => surface(slabs(c, 1, 9), { size: 1024, tile: 1.4, rough: 0.35, env: 0.4 })], brick: [0x9a5b43, (c) => surface(bricks(c), { tile: 1, rough: 0.9 })], concrete: [C.concrete, (c) => surface(plaster(c, 2.4), { tile: 2.2, rough: 0.85 })] },
  };
  const laid = new Map();
  /** Отделка по виду и цвету: {m, c}. Близкие цвета сводятся вместе, чтобы не плодить картинки. */
  function finish(where, { m, c }, usual) {
    const kind = FINISH[where][m] ? m : FINISH[where][usual] ? usual : Object.keys(FINISH[where])[0], [own, make] = FINISH[where][kind], hex = c ? [1, 3, 5].reduce((v, i) => v * 256 + Math.min(255, Math.round(parseInt(c.slice(i, i + 2), 16) / 6) * 6), 0) : own, key = `${where}/${kind}/${hex}`;
    if (!laid.has(key)) laid.set(key, make(hex)); return laid.get(key);
  }

  // рисунок ложится по размеру детали, а не растягивается; at - место в доме, чтобы соседние куски сходились
  function fit(geo, m, at) {
    const { tile, grain } = m.userData; if (!tile) return geo;
    const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
    geo.computeBoundingBox(); const b = geo.boundingBox, len = [b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z];
    const long = grain ? len.indexOf(Math.max(...len)) : -1, [ox, oy, oz] = at || [rnd() * 9, rnd() * 9, rnd() * 9], shift = [ox, oy, oz];
    for (let i = 0; i < p.count; i++) {
      const a = [Math.abs(n.getX(i)), Math.abs(n.getY(i)), Math.abs(n.getZ(i))], face = a.indexOf(Math.max(...a)), c = [p.getX(i), p.getY(i), p.getZ(i)];
      let [u, v] = [[2, 1], [0, 2], [0, 1]][face];
      if (u === long) [u, v] = [v, u];
      uv.setXY(i, (c[u] + shift[u]) / tile, (c[v] + shift[v]) / tile);
    }
    return geo;
  }
  function put(g, geo, m, x, y, z) {
    const o = new THREE.Mesh(fit(geo, m), m); o.position.set(x, y, z); o.castShadow = !m.transparent; o.receiveShadow = !m.transparent; g.add(o); return o;
  }
  /** Брусок: низ на высоте y, r - скругление. */
  const bar = (g, w, h, d, m, x, y, z, r = 0) => put(g, r ? new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.01, h / 2.01, d / 2.01)) : new THREE.BoxGeometry(w, h, d), m, x, y + h / 2, z);
  const rod = (g, r, h, m, x, y, z) => put(g, new THREE.CylinderGeometry(r, r, h, 16), m, x, y + h / 2, z);
  const disc = (g, r, h, m, x, y, z) => { const o = put(g, new THREE.CylinderGeometry(r, r, h, 24), m, x, y, z); o.rotation.x = Math.PI / 2; return o; };

  // ---------- двери ----------
  /**
   * Полотно двери: петля в x = 0, полотно идёт в +x.
   * kind: "room" - орех с филёнкой, "front" - входная, "tech" - техническая.
   * Группа "hardware" - ручка и замок: если стены растянуты по высоте, её надо сжать обратно.
   */
  function doorLeaf(w, h, { kind = "room", handleAt = 0.68 } = {}) {
    const g = new THREE.Group(), leaf = w - 0.05, skin = { room: M.walnut, front: M.graphiteMatte, tech: M.graphite }[kind];
    bar(g, leaf, h - 0.015, 0.05, skin, w / 2, 0.01, 0, 0.006);
    for (const face of [-1, 1]) {
      const at = (d) => face * (0.025 + d);
      if (kind === "room") { // обвязка, утопленная филёнка с латунной нитью
        const s = 0.095, x1 = w / 2 - leaf / 2, x2 = w / 2 + leaf / 2;
        [[x1 + s / 2], [x2 - s / 2]].forEach(([x]) => bar(g, s, h - 0.02, 0.012, M.walnut, x, 0.012, at(0.006)));
        [[0.012, 0.13], [h * 0.46, 0.085], [h - 0.118, 0.11]].forEach(([y, t]) => bar(g, leaf - 2 * s, t, 0.012, M.walnut, w / 2, y, at(0.006)));
        [[0.142, h * 0.46], [h * 0.46 + 0.085, h - 0.118]].forEach(([y1, y2]) => {
          const iw = leaf - 2 * s - 0.05, ih = y2 - y1 - 0.05, y = y1 + 0.025;
          [y, y + ih - 0.009].forEach((v) => bar(g, iw, 0.009, 0.006, M.brass, w / 2, v, at(0.003)));
          [-1, 1].forEach((k) => bar(g, 0.007, ih, 0.006, M.brass, w / 2 + k * (iw / 2 - 0.0035), y, at(0.003)));
        });
      } else if (kind === "front") { // вертикальные рейки ореха и две латунные линии
        const n = 9, from = 0.1, wide = leaf * 0.56, step = wide / n;
        for (let i = 0; i < n; i++) bar(g, step * 0.7, h - 0.14, 0.02, M.walnut, from + step * (i + 0.5), 0.06, at(0.01), 0.004);
        [from - 0.014, from + wide + 0.014].forEach((x) => bar(g, 0.01, h - 0.14, 0.012, M.brass, x, 0.06, at(0.006)));
      } else { // решётка и усиление
        bar(g, leaf * 0.7, h * 0.2, 0.008, M.graphiteMatte, w / 2, 0.09, at(0.004));
        for (let i = 0; i < 6; i++) { const o = bar(g, leaf * 0.64, 0.012, 0.018, M.graphite, w / 2, 0.1 + i * h * 0.031, at(0.01)); o.rotation.x = face * 0.6; }
        bar(g, leaf * 0.7, h * 0.44, 0.008, M.graphiteMatte, w / 2, h * 0.42, at(0.004));
      }
    }
    // фурнитура отдельной группой: её высота не растягивается вместе со стенами
    const set = new THREE.Group(); set.position.set(leaf - 0.025, handleAt, 0); g.add(set);
    for (const face of [-1, 1]) {
      const z = (d) => face * (0.037 + d);
      if (kind === "front") {
        bar(set, 0.024, 0.56, 0.024, M.brass, -0.02, -0.28, z(0.05), 0.008);
        [-0.22, 0.22].forEach((y) => disc(set, 0.009, 0.05, M.brass, -0.02, y, z(0.025)));
        if (face > 0) { // цифровой замок
          bar(set, 0.05, 0.13, 0.014, M.graphiteMatte, -0.09, 0.05, z(0.005), 0.006);
          bar(set, 0.03, 0.008, 0.004, plain(0x123, 0.7, 0, 0.2, { emissive: 0xffc77a, emissiveIntensity: 1.8 }), -0.09, 0.15, z(0.013));
        }
      } else {
        bar(set, 0.046, 0.15, 0.008, M.graphiteMatte, 0, -0.095, z(0.002), 0.003);
        disc(set, 0.012, 0.045, M.brass, 0, 0, z(0.026));
        bar(set, 0.125, 0.018, 0.016, M.brass, -0.052, -0.009, z(0.048), 0.006);
        disc(set, 0.009, 0.006, M.brass, 0, -0.065, z(0.008));
      }
    }
    set.name = "hardware";
    [0.12, 0.5, 0.86].forEach((k) => rod(g, 0.011, 0.085, M.brass, 0.012, h * k, 0.032));
    return g;
  }
  /** Коробка двери: x - вдоль стены, середина проёма в нуле. thick - толщина стены. */
  function doorCasing(w, h, { thick = 0.12, head = true, front = false } = {}) {
    const g = new THREE.Group(), m = M.graphite, jamb = 0.05, trim = 0.075;
    if (head !== "only") [-1, 1].forEach((k) => {
      bar(g, jamb, h + 0.02, thick + 0.02, m, k * (w / 2 + jamb / 2 - 0.02), 0, 0);
      [-1, 1].forEach((f) => { bar(g, trim, h + 0.05, 0.016, m, k * (w / 2 + trim / 2 - 0.02), 0, f * (thick / 2 + 0.008), 0.004); bar(g, 0.007, h + 0.05, 0.004, M.brass, k * (w / 2 + trim - 0.03), 0, f * (thick / 2 + 0.017)); });
    });
    if (head) { bar(g, w + 0.06, 0.03, thick + 0.02, m, 0, h, 0); [-1, 1].forEach((f) => bar(g, w + 0.11, 0.06, 0.016, m, 0, h - 0.005, f * (thick / 2 + 0.008), 0.004)); }
    if (head !== "only") bar(g, w, front ? 0.02 : 0.009, thick + (front ? 0.06 : 0), front ? M.graphite : M.brass, 0, 0, 0); // порог
    return g;
  }

  // ---------- окна ----------
  /** Створка: рама с латунной ручкой не входит в стекло. Низ на y. */
  function sash(w, h, { handle = 0, clear = false } = {}) { // clear - перегородка внутри дома, без тонировки
    const g = new THREE.Group(), t = 0.042;
    [0, h - t].forEach((y) => bar(g, w, t, 0.06, M.graphite, 0, y, 0, 0.006));
    [-1, 1].forEach((k) => bar(g, t, h, 0.06, M.graphite, k * (w - t) / 2, 0, 0, 0.006));
    [-1, 1].forEach((k) => bar(g, 0.006, h - 2 * t, 0.066, M.brass, k * (w / 2 - t), t, 0)); // тонкий штапик
    const p = bar(g, w - 2 * t, h - 2 * t, 0.012, clear ? M.glass : M.pane, 0, t, 0); p.castShadow = false;
    if (handle) { bar(g, 0.022, 0.05, 0.012, M.graphiteMatte, handle * (w - t) / 2, h * 0.4, -0.036); bar(g, 0.014, 0.12, 0.014, M.brass, handle * (w - t) / 2, h * 0.4 - 0.05, -0.048, 0.005); }
    return g;
  }
  /** Коробка окна с откосами, ореховым подоконником внутри (−z) и отливом снаружи (+z). */
  function windowFrame(w, h, { y = 0.48, thick = 0.12 } = {}) {
    const g = new THREE.Group(), t = 0.035, d = thick + 0.03;
    [y - 0.005, y + h - t + 0.005].forEach((v) => bar(g, w, t, d, M.graphite, 0, v, 0));
    [-1, 1].forEach((k) => bar(g, t, h, d, M.graphite, k * (w - t) / 2, y, 0));
    [[w + 0.1, 0.05, y - 0.045], [w + 0.1, 0.05, y + h - 0.005]].forEach(([l, a, v]) => bar(g, l, a, 0.016, M.graphite, 0, v, thick / 2 + 0.012, 0.004));
    [-1, 1].forEach((k) => bar(g, 0.05, h + 0.04, 0.016, M.graphite, k * (w / 2 + 0.025), y - 0.02, thick / 2 + 0.012, 0.004));
    bar(g, w + 0.14, 0.032, 0.21, M.walnut, 0, y - 0.03, -0.12, 0.01);
    bar(g, w + 0.1, 0.014, 0.1, M.graphite, 0, y - 0.02, thick / 2 + 0.05, 0.004);
    return g;
  }

  /** Коробка остекления в пол: без подоконника, с низким порогом. h - верх проёма. */
  function glazingFrame(w, h, { thick = 0.12 } = {}) {
    const g = new THREE.Group(), t = 0.035, d = thick + 0.03;
    bar(g, w, t, d, M.graphite, 0, h - t + 0.005, 0); bar(g, w, 0.02, d, M.graphite, 0, 0, 0); bar(g, w, 0.006, 0.02, M.brass, 0, 0.019, 0);
    [-1, 1].forEach((k) => bar(g, t, h, d, M.graphite, k * (w - t) / 2, 0, 0));
    for (const f of [-1, 1]) { bar(g, w + 0.1, 0.05, 0.016, M.graphite, 0, h - 0.005, f * (thick / 2 + 0.012), 0.004); [-1, 1].forEach((k) => bar(g, 0.05, h + 0.04, 0.016, M.graphite, k * (w / 2 + 0.025), 0, f * (thick / 2 + 0.012), 0.004)); }
    return g;
  }

  // ---------- лестница ----------
  /** Ступень: ореховая проступь с латунной кромкой. Верх на y, кромка смотрит в сторону nose (+1 или −1 по z). */
  function tread(g, w, run, x, y, z, nose = 1) {
    bar(g, w, 0.04, run + 0.03, M.walnut, x, y - 0.04, z + nose * 0.015, 0.008);
    bar(g, w - 0.02, 0.01, 0.014, M.brass, x, y - 0.008, z + nose * (run / 2 + 0.017));
  }
  /**
   * Перила по точкам пола: графитовые стойки, стекло между ними, ореховый поручень.
   * pts - [[x,y,z],...], каждая точка - стойка.
   */
  function railing(pts, { h = 0.7, glass = true } = {}) {
    const g = new THREE.Group();
    pts.forEach(([x, y, z]) => {
      bar(g, 0.034, h, 0.034, M.graphite, x, y, z, 0.004);
      bar(g, 0.075, 0.012, 0.075, M.graphite, x, y, z, 0.003);
      bar(g, 0.04, 0.014, 0.04, M.brass, x, y + h - 0.035, z);
    });
    for (let i = 1; i < pts.length; i++) {
      const a = new THREE.Vector3(...pts[i - 1]), b = new THREE.Vector3(...pts[i]), dir = b.clone().sub(a), len = dir.length();
      const top = put(g, new RoundedBoxGeometry(0.062, 0.036, len + 0.05, 2, 0.012), M.walnut, (a.x + b.x) / 2, (a.y + b.y) / 2 + h + 0.012, (a.z + b.z) / 2);
      top.lookAt(top.position.clone().add(dir));
      if (!glass) continue;
      const flat = dir.clone().setY(0), cut = 0.045 / Math.max(flat.length(), 0.01), at = (k, y) => a.clone().addScaledVector(dir, k).add(new THREE.Vector3(0, y, 0));
      const q = [at(cut, 0.07), at(1 - cut, 0.07), at(1 - cut, h - 0.06), at(cut, h - 0.06)], geo = new THREE.BufferGeometry().setFromPoints([q[0], q[1], q[2], q[0], q[2], q[3]]);
      geo.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(12), 2)); geo.computeVertexNormals();
      const sheet = new THREE.Mesh(geo, M.pane); g.add(sheet);
      [[0, 1], [3, 2]].forEach(([p, n]) => { const o = put(g, new THREE.BoxGeometry(0.009, 0.009, q[p].distanceTo(q[n])), M.rim, (q[p].x + q[n].x) / 2, (q[p].y + q[n].y) / 2, (q[p].z + q[n].z) / 2); o.lookAt(o.position.clone().add(dir)); }); // светлая кромка: по ней стекло и видно
      [[0.2], [0.8]].forEach(([k]) => [cut, 1 - cut].forEach((c) => { const p = at(c, h * k); bar(g, 0.03, 0.035, 0.03, M.brass, p.x, p.y, p.z, 0.004); })); // держатели стекла
    }
    return g;
  }

  // ---------- стены ----------
  /** Рейки ореха: стоят у стены, лицом в +z, глубина 14 мм, чтобы не закрыть светильники и розетки. */
  function slatPanel(w, h, { m = M.walnut, step = 0.052 } = {}) {
    const g = new THREE.Group(), n = Math.round(w / step), s = w / n;
    bar(g, w, h, 0.004, M.graphiteMatte, 0, 0, 0.002);
    for (let i = 0; i < n; i++) bar(g, s * 0.62, h, 0.01, m, -w / 2 + s * (i + 0.5), 0, 0.009);
    [-1, 1].forEach((k) => bar(g, 0.01, h, 0.016, M.brass, k * (w / 2 + 0.005), 0, 0.008));
    return g;
  }
  /** Картина в тонкой раме, лицом в +z. */
  function art(w, h, kind = 0) {
    const g = new THREE.Group(), tones = [[0xe9dfcc, 0xb8794a, 0x2f3f45, 0xcba468], [0xe4dccb, 0x55706a, 0xc98f5b, 0x2a2d32], [0xefe7d8, 0x7a4b3a, 0xcba468, 0x47555c]][kind % 3];
    const map = canvas(256, (c, s) => {
      c.fillStyle = shade(tones[0], 1); c.fillRect(0, 0, s, s);
      c.fillStyle = shade(tones[1], 1); c.beginPath(); c.arc(s * 0.62, s * 0.36, s * 0.2, 0, 7); c.fill();
      c.fillStyle = shade(tones[2], 1); c.beginPath(); c.moveTo(0, s); c.lineTo(0, s * 0.66); c.bezierCurveTo(s * 0.3, s * 0.45, s * 0.5, s * 0.85, s, s * 0.58); c.lineTo(s, s); c.fill();
      c.strokeStyle = shade(tones[3], 1); c.lineWidth = 4; for (let i = 0; i < 3; i++) { c.beginPath(); c.moveTo(0, s * (0.74 + i * 0.07)); c.bezierCurveTo(s * 0.3, s * (0.55 + i * 0.07), s * 0.5, s * (0.93 + i * 0.05), s, s * (0.68 + i * 0.08)); c.stroke(); }
    });
    bar(g, w, h, 0.018, M.graphiteMatte, 0, 0, 0.009);
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.03, h - 0.03), new THREE.MeshStandardMaterial({ map, roughness: 0.9, envMapIntensity: 0.15 }));
    p.position.set(0, h / 2, 0.0195); p.receiveShadow = true; g.add(p); return g;
  }

  // ---------- склейка ----------
  /**
   * Склеивает неподвижные соседние детали с одним материалом: видеокарте на порядок меньше работы.
   * Не трогает прозрачное, светящееся, с пометками (userData), с детьми и то, что перечислено в keep.
   */
  function bake(group, keep = new Set()) {
    [...group.children].forEach((o) => { if (!o.isMesh) bake(o, keep); });
    const sets = new Map();
    group.children.forEach((o) => {
      const m = o.material;
      if (!o.isMesh || !m.isMeshStandardMaterial || m.transparent || m.side !== THREE.FrontSide || keep.has(o) || keep.has(m) || !o.visible || o.children.length || Object.keys(o.userData).length) return;
      const key = m.uuid + o.castShadow + o.receiveShadow; if (!sets.has(key)) sets.set(key, []); sets.get(key).push(o);
    });
    sets.forEach((list) => {
      if (list.length < 2) return;
      const geos = list.map((o) => { o.updateMatrix(); return (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrix); });
      const total = geos.reduce((n, g) => n + g.attributes.position.count, 0), out = new THREE.BufferGeometry();
      for (const [name, size] of [["position", 3], ["normal", 3], ["uv", 2]]) {
        const all = new Float32Array(total * size); let at = 0;
        geos.forEach((g) => { all.set(g.attributes[name].array, at); at += g.attributes[name].array.length; });
        out.setAttribute(name, new THREE.BufferAttribute(all, size));
      }
      const one = new THREE.Mesh(out, list[0].material); one.castShadow = list[0].castShadow; one.receiveShadow = list[0].receiveShadow;
      one.userData.parts = geos.map((g) => { g.computeBoundingBox(); const b = g.boundingBox.clone(); g.dispose(); return b; }); // габариты кусков: по ним обходят мебель на прогулке
      list.forEach((o) => { group.remove(o); o.geometry.dispose(); }); group.add(one);
    });
  }

  return { M, PALETTE, fit, bar, rod, disc, doorLeaf, doorCasing, sash, windowFrame, glazingFrame, tread, railing, slatPanel, art, bake, surface, veneer, floorFor, finish };
}
