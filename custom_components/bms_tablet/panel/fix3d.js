/**
 * Инженерия из проекта в 3D: свет группами, шторы, кассеты, конвекторы в полу, розетки, выключатели, датчики.
 * Вещь стоит там, где она на чертеже. Есть прибор Home Assistant - она живая, нет - просто видна и говорит об этом.
 */
const VERSION = new URL(import.meta.url).search;
const { FIXTURES, bodies, describeFix, fixName, heightOf, lookOf } = await import(`./fixtures.js${VERSION}`);

/** Сколько источников света отдать одной группе: видеокарта считает их все сразу. */
const SOURCES = { spots: 3, track: 3, strip: 2, lamp: 2, linear: 1, sconce: 2 };
/** Точки рядом сливаются в одну: свет от этого почти не меняется. */
function gather(points, max) {
  if (points.length <= max) return points;
  const w = Math.max(...points.map((p) => p.x)) - Math.min(...points.map((p) => p.x)), h = Math.max(...points.map((p) => p.y)) - Math.min(...points.map((p) => p.y)), sorted = [...points].sort((a, b) => (w > h ? a.x - b.x : a.y - b.y));
  return Array.from({ length: max }, (_, i) => { const part = sorted.slice(Math.round(i * sorted.length / max), Math.round((i + 1) * sorted.length / max)); return { x: part.reduce((s, p) => s + p.x, 0) / part.length, y: part.reduce((s, p) => s + p.y, 0) / part.length }; });
}
/** Высота вещи на экране. Стены в доме ниже настоящих: сверху сильно, изнутри чуть-чуть. */
export const inside3 = (h, top) => (h <= 1.8 ? h : Math.min(top, 1.8 + (h - 1.8) * (top - 1.8) / 1.2)), above3 = (h) => (h <= 0.45 ? h : Math.min(1.36, 0.45 + (h - 0.45) * 0.93 / 2.55));

/** c - всё, чем пользуется этаж в plan3d.js. */
export function engineering(c) {
  const { THREE, S, M, k, furniture, floor, rooms, roomOf, nearWall, outerWall, T, top, house, marks, hangs, zone, halo, tap, own, poolTex, windows, curtainOn, tulleOn, thermostat, monitor } = c;
  const { bar, cyl, ball, puck, ring, mat, gloss, metal } = k, V3 = (x, y, z) => new THREE.Vector3(x, y, z), still = (o) => { o.castShadow = o.receiveShadow = false; return o; };
  const wallOf = (p) => { const i = roomOf(p); return i < 0 ? outerWall(p) : (p.rot != null && nearWall(rooms[i], p, lookOf(p.rot))) || nearWall(rooms[i], p); };
  /** Группа на стене на своей высоте; поднимается вместе с потолком. */
  const hang = (p, h, ahead = 0) => {
    const wall = wallOf(p), g = new THREE.Group(); if (!wall) return null;
    g.position.set(wall.x + wall.n.x * (T / 2 + ahead), above3(h), wall.y + wall.n.y * (T / 2 + ahead)); g.rotation.y = Math.atan2(wall.n.x, wall.n.y); house.add(g);
    hangs.push({ g, y: above3(h), top: inside3(h, top - 0.06), x: wall.x, y2: wall.y }); g.userData.wall3 = wall; return g;
  };
  /** Группа под потолком: видна, когда зашли внутрь. */
  const under = (p, h = 3) => { const g = new THREE.Group(); g.position.set(p.x, h >= 2.9 ? top - 0.03 : inside3(h, top - 0.03), p.y); g.rotation.y = -(p.rot || 0) * Math.PI / 180; marks.add(g); return g; };
  const say = (d, fx) => ({ d, ...(d.planned ? { say: () => `${fixName(fx)}: ${describeFix(fx)}` } : {}) });

  // ---------- свет ----------
  function light(d, fx) {
    const F = FIXTURES[fx.type], list = bodies(fx), i = roomOf(list[0]), h = heightOf(fx), kind = F.model, mid = { x: list.reduce((s, b) => s + b.x, 0) / list.length, y: list.reduce((s, b) => s + b.y, 0) / list.length };
    const lamp = { kind, room: i, x: mid.x, z: mid.y, far: kind === "strip" ? 5 : 7, pools: new THREE.Group(), src: [], halos: [], mat: own(new THREE.MeshBasicMaterial({ color: 0x55524c, toneMapped: false })), poolMat: own(new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false })) };
    d.lamp = lamp; d.at = V3(mid.x, 0.05, mid.y); d.ceiling = h > 2.2; house.add(lamp.pools); const max = SOURCES[fx.type] || 1, tip = say(d, fx);
    const pool = (p, s) => { const o = still(new THREE.Mesh(new THREE.PlaneGeometry(s, s), lamp.poolMat)); o.rotation.x = -Math.PI / 2; o.position.set(p.x, 0.03, p.y); lamp.pools.add(o); };
    const down = (p, hi, cone = true) => lamp.src.push({ x: p.x, z: p.y, lo: Math.min(1.36, above3(h)), hi, cone });
    if (fx.type === "spots") {
      const many = (geo, m, y) => { const o = still(new THREE.InstancedMesh(geo, m, list.length)), at = new THREE.Matrix4(); list.forEach((b, n) => o.setMatrixAt(n, at.makeTranslation(b.x, y, b.y))); o.computeBoundingSphere(); marks.add(o); };
      many(new THREE.CylinderGeometry(0.055, 0.055, 0.012, 20), lamp.mat, top - 0.031); many(new THREE.TorusGeometry(0.062, 0.008, 6, 24).rotateX(Math.PI / 2), M.graphite, top - 0.028);
      for (const b of list) { const g = under(b); zone(g, 0.34, 0.4, 0.34, 0, -0.12, 0, () => tap(d), { ...tip, inRoom: true }); halo(lamp, 0.34, b.x, top - 0.08, b.y); }
      for (const p of gather(list, max)) { down(p, top - 0.08); pool(p, 1.5); }
    } else if (fx.type === "track") {
      const heads = [];
      for (const b of list) {
        const g = under(b), n = Math.max(2, Math.round(b.w / 0.85)); bar(g, b.w, 0.03, 0.035, M.graphite, 0, -0.012, 0);
        for (let j = 0; j < n; j++) { const x = (j + 0.5) / n * b.w - b.w / 2, a = b.rot * Math.PI / 180, p = { x: b.x + Math.cos(a) * x, y: b.y + Math.sin(a) * x }; heads.push(p); cyl(g, 0.032, 0.032, 0.13, M.graphiteMatte, x, -0.15); still(cyl(g, 0.026, 0.026, 0.006, lamp.mat, x, -0.154)); halo(lamp, 0.26, p.x, top - 0.19, p.y); }
        zone(g, b.w, 0.3, 0.26, 0, -0.1, 0, () => tap(d), { ...tip, inRoom: true });
      }
      for (const p of gather(heads, max)) { down(p, top - 0.19); pool(p, 1.3); }
    } else if (fx.type === "strip") {
      const longest = [...list].sort((a, b) => b.w - a.w).slice(0, max);
      for (const b of list) {
        const high = h > 2.2, wall = wallOf(b), along = wall && Math.abs(Math.cos(b.rot * Math.PI / 180) * wall.u.x + Math.sin(b.rot * Math.PI / 180) * wall.u.y) > 0.9 && wall.dist < 0.35;
        let g;
        if (high) g = under(b, h); else { g = new THREE.Group(); g.position.set(b.x, above3(h), b.y); g.rotation.y = -b.rot * Math.PI / 180; if (along) { g.position.x = wall.x + wall.n.x * (T / 2 + 0.03); g.position.z = wall.y + wall.n.y * (T / 2 + 0.03); } house.add(g); hangs.push({ g, y: above3(h), top: inside3(h, top - 0.03), x: b.x, y2: b.y }); }
        still(bar(g, b.w, 0.016, 0.024, lamp.mat, 0, -0.008, 0, 0.004)); if (!high) bar(g, b.w + 0.02, 0.012, 0.034, M.graphite, 0, 0.009, 0);
        zone(g, b.w, 0.16, 0.18, 0, 0, 0, () => tap(d), { ...tip, inRoom: high });
        if (longest.includes(b)) { const y = high ? top - 0.12 : inside3(h, top) - 0.03, u = { x: Math.cos(b.rot * Math.PI / 180), y: Math.sin(b.rot * Math.PI / 180) }; lamp.src.push({ x: g.position.x + (along ? wall.n.x * 0.05 : 0), z: g.position.z + (along ? wall.n.y * 0.05 : 0), lo: Math.min(1.3, above3(h)), hi: y, h: [u.x * b.w / 2, 0, u.y * b.w / 2] }); }
      }
    } else if (fx.type === "linear" || fx.type === "lamp") {
      const y = h >= 2.9 ? (fx.type === "lamp" ? top - 0.42 : top - 0.1) : inside3(h, top - 0.1), pts = [];
      for (const b of list) {
        const g = under(b, 3), drop = top - 0.03 - y;
        if (fx.type === "linear") { [-0.4, 0.4].forEach((s) => cyl(g, 0.004, 0.004, drop, M.brass, s * b.w, -drop)); bar(g, b.w, 0.045, 0.045, M.graphite, 0, -drop - 0.02, 0, 0.008); still(bar(g, b.w - 0.02, 0.01, 0.03, lamp.mat, 0, -drop - 0.03, 0)); zone(g, b.w, 0.3, 0.3, 0, -drop, 0, () => tap(d), { ...tip, inRoom: true }); }
        else { cyl(g, 0.045, 0.045, 0.02, M.brass, 0, -0.01); cyl(g, 0.006, 0.006, drop, M.brass, 0, -drop); still(ball(g, list.length > 1 ? 0.12 : 0.15, lamp.mat, 0, -drop - 0.1, 0)); zone(g, 0.44, 0.5, 0.44, 0, -drop - 0.08, 0, () => tap(d), { ...tip, inRoom: true }); }
        halo(lamp, fx.type === "lamp" ? 0.8 : 0.5, b.x, y - 0.1, b.y); pts.push(b);
      }
      for (const p of gather(pts, max)) { lamp.src.push(fx.type === "linear" ? { x: p.x, z: p.y, lo: Math.min(1.3, above3(h)), hi: y - 0.05, h: [Math.cos((p.rot || 0) * Math.PI / 180) * (p.w || 1) / 2, 0, Math.sin((p.rot || 0) * Math.PI / 180) * (p.w || 1) / 2] } : { x: p.x, z: p.y, lo: Math.min(1.2, above3(h)), hi: y - 0.1 }); pool(p, 1.6); }
    } else if (fx.type === "lightbox") {
      const b = list[0], g = under(b); bar(g, b.w + 0.04, 0.02, b.d + 0.04, M.graphite, 0, 0, 0); still(bar(g, b.w, 0.012, b.d, lamp.mat, 0, -0.012, 0)); zone(g, b.w, 0.3, b.d, 0, -0.1, 0, () => tap(d), { ...tip, inRoom: true });
      lamp.src.push({ x: b.x, z: b.y, lo: 1.36, hi: top - 0.1 }); pool(b, Math.max(b.w, b.d) * 1.4);
    } else if (fx.type === "sconce") {
      lamp.far = 5; const pts = [];
      for (const b of list) { const g = hang(b, h); if (!g) continue; const s = furniture.build(k, "sconce"); g.add(s.group); d.live.push(...s.live); const n = g.userData.wall3.n, p = { x: g.position.x + n.x * 0.1, y: g.position.z + n.y * 0.1 }; pts.push(p); zone(g, 0.3, 0.4, 0.24, 0, 0, 0.1, () => tap(d), tip); halo(lamp, 0.6, p.x, inside3(h, top), p.y); if (b === list[0]) d.at = V3(p.x, above3(h), p.y); }
      for (const p of gather(pts, max)) lamp.src.push({ x: p.x, z: p.y, lo: above3(h), hi: inside3(h, top) }); lamp.mat = null; d.high = true; d.ceiling = false;
    } else {
      const b = list[0], g = new THREE.Group(), s = furniture.build(k, "floorlamp"), y = furniture.topAt(floor.items, b); g.position.set(b.x, y, b.y); if (y) g.scale.setScalar(0.42); g.add(s.group); house.add(g); d.live.push(...s.live); d.flaps = s.flaps; lamp.mat = null; lamp.far = 5; const hi = y ? y + 0.5 : 1.2; lamp.src.push({ x: b.x, z: b.y, lo: Math.min(hi, 1.3), hi }); halo(lamp, y ? 0.4 : 0.7, b.x, hi, b.y); zone(g, 0.4, 1.4, 0.4, 0, 0.7, 0, () => tap(d), tip); d.at = V3(b.x, Math.min(hi, 0.95), b.y); d.ceiling = false; if (!y) c.bulky.push(g);
    }
    if (i < 0) { lamp.room = -1; lamp.kind = "flood"; }
  }

  // ---------- мелочь на стене ----------
  const faces = (k.faces3 ||= new Map());
  /** Лицевая панель рисунком: одна картинка на каждый вид розетки. */
  const face = (key, w, h, paint) => {
    if (!faces.has(key)) { const x = document.createElement("canvas"); x.width = Math.round(w * 900); x.height = Math.round(h * 900); paint(x.getContext("2d"), x.width, x.height); const map = new THREE.CanvasTexture(x); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4; faces.set(key, new THREE.MeshStandardMaterial({ map, roughness: 0.5, metalness: 0.1, envMapIntensity: 0.4 })); k.keep?.(faces.get(key)); }
    return faces.get(key);
  };
  const plate = (g, w, h, key, paint) => { bar(g, w, h, 0.012, M.graphite, 0, -h / 2, 0.006); const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), face(key, w, h, paint)); o.position.z = 0.0125; o.receiveShadow = true; g.add(o); return o; };
  const STEP = 0.094;
  function socket(d, fx) {
    const g = hang(fx, heightOf(fx)); if (!g) return; const ports = fx.ports || "p", w = ports.length * STEP + 0.012, h = 0.106;
    plate(g, w, h, `s${ports}${fx.ip ? "w" : ""}`, (x, W, H) => {
      x.fillStyle = "#cba468"; x.fillRect(0, 0, W, H); x.fillStyle = "#2b2e33"; x.fillRect(3, 3, W - 6, H - 6); const q = W / ports.length;
      [...ports].forEach((p, i) => {
        const cx = q * (i + 0.5), cy = H / 2, r = H * 0.37; if (i) { x.fillStyle = "#1a1c20"; x.fillRect(q * i - 1, H * 0.08, 2, H * 0.84); }
        if (p === "p" || p === "u") {
          x.fillStyle = "#17191d"; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill(); x.strokeStyle = "#cba468"; x.lineWidth = 2; x.stroke(); x.fillStyle = "#050608"; for (const s of [-1, 1]) { x.beginPath(); x.arc(cx + s * r * 0.42, cy, r * 0.13, 0, 7); x.fill(); } x.fillStyle = "#b9bdc4"; for (const s of [-1, 1]) x.fillRect(cx - r * 0.09, cy + s * r * 0.86 - 2, r * 0.18, 4);
          if (p === "u") { x.fillStyle = "#e6e8ec"; for (const s of [-1, 1]) x.fillRect(cx + s * r * 0.42 - r * 0.2, H * 0.9, r * 0.4, H * 0.045); }
          if (fx.ip) { x.strokeStyle = "#8a909a"; x.lineWidth = 3; x.strokeRect(q * i + 5, 5, q - 10, H - 10); }
        } else if (p === "l") { x.fillStyle = "#0b0d10"; x.fillRect(cx - r * 0.42, cy - r * 0.36, r * 0.84, r * 0.66); x.fillStyle = "#cba468"; for (let n = 0; n < 6; n++) x.fillRect(cx - r * 0.3 + n * r * 0.11, cy - r * 0.32, 2, r * 0.2); x.fillStyle = "#9aa1ab"; x.font = `600 ${Math.round(H * 0.13)}px sans-serif`; x.textAlign = "center"; x.fillText("LAN", cx, H * 0.86); }
        else { x.strokeStyle = "#cba468"; x.lineWidth = 3; x.beginPath(); x.arc(cx, cy, r * 0.36, 0, 7); x.stroke(); x.fillStyle = "#050608"; x.beginPath(); x.arc(cx, cy, r * 0.12, 0, 7); x.fill(); x.fillStyle = "#9aa1ab"; x.font = `600 ${Math.round(H * 0.13)}px sans-serif`; x.textAlign = "center"; x.fillText("TV", cx, H * 0.86); }
      });
    });
    zone(g, Math.max(0.16, w), 0.18, 0.08, 0, 0, 0.03, () => tap(d), { ...say(d, fx), inRoom: true }); place(d, g);
    if (!d.planned) { const m = own(new THREE.MeshBasicMaterial({ color: 0x33363b, toneMapped: false })); still(bar(g, 0.012, 0.006, 0.004, m, w / 2 - 0.014, -0.046, 0.0135)); d.live.push((on) => m.color.set(on ? 0x4ade80 : 0x33363b)); }
  }
  const place = (d, g) => { const n = g.userData.wall3?.n || { x: 0, y: 0 }; d.at = V3(g.position.x + n.x * 0.08, g.position.y + 0.12, g.position.z + n.y * 0.08); d.high = true; };

  // ---------- климат, вода, датчики ----------
  function cassette(d, fx) {
    const b = bodies(fx)[0], g = under(b), white = gloss(0xf2f3f4), slot = gloss(0x15181d), led = own(new THREE.MeshBasicMaterial({ color: 0x3a3e45, toneMapped: false }));
    bar(g, b.w, 0.022, b.d, white, 0, -0.02, 0, 0.008); bar(g, b.w * 0.52, 0.004, b.d * 0.56, mat(0xc9ccd1, 0.6), 0, -0.022, 0); for (let n = 0; n < 5; n++) bar(g, b.w * 0.5, 0.003, 0.008, slot, 0, -0.024, (n - 2) * b.d * 0.1);
    const flaps = [[b.w * 0.86, 0.045, 0, -b.d / 2 + 0.05], [b.w * 0.86, 0.045, 0, b.d / 2 - 0.05]].map(([w, z0, x, z]) => { bar(g, w, 0.004, z0, slot, x, -0.0215, z); const f = new THREE.Group(); f.position.set(x, -0.022, z - Math.sign(z) * z0 / 2); bar(f, w - 0.02, 0.005, z0 - 0.008, white, 0, -0.004, Math.sign(z) * z0 / 2); g.add(f); return [f, Math.sign(z)]; });
    still(bar(g, 0.03, 0.004, 0.012, led, b.w / 2 - 0.08, -0.0245, 0)); let open = 0; c.animate(() => open, (v) => { open = v; flaps.forEach(([f, s]) => { f.rotation.x = s * v * 0.6; }); }, () => (d.on && !d.lost ? 1 : 0), 4);
    d.live.push((on) => led.color.set(on ? 0x5ab4ff : 0x3a3e45)); zone(g, b.w, 0.35, b.d, 0, -0.12, 0, () => tap(d), { ...say(d, fx), inRoom: true }); d.at = V3(b.x, 0.05, b.y); d.ceiling = true;
  }
  function trench(d, fx) {
    const grill = (k.grill3 ||= (() => { const m = S.surface((x, s) => { x.fillStyle = "#1b1d21"; x.fillRect(0, 0, s, s); for (let i = 0; i < 16; i++) { const l = x.createLinearGradient(i * s / 16, 0, (i + 0.62) * s / 16, 0); l.addColorStop(0, "#8b9098"); l.addColorStop(0.5, "#c3c8cf"); l.addColorStop(1, "#70757d"); x.fillStyle = l; x.fillRect(i * s / 16, 0, s / 16 * 0.62, s); } }, { size: 256, tile: 0.32, rough: 0.4, env: 0.6, metalness: 0.5 }); k.keep?.(m); return m; })()), glow = own(new THREE.MeshBasicMaterial({ color: 0xff7a30, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
    for (const b of bodies(fx)) {
      const g = new THREE.Group(); g.position.set(b.x, 0, b.y); g.rotation.y = -b.rot * Math.PI / 180; house.add(g); bar(g, b.w + 0.03, 0.006, b.d + 0.03, M.graphite, 0, 0.001, 0); bar(g, b.w, 0.004, b.d, grill, 0, 0.0055, 0);
      const o = still(new THREE.Mesh(new THREE.PlaneGeometry(b.w, b.d), glow)); o.rotation.x = -Math.PI / 2; o.position.y = 0.011; g.add(o); zone(g, b.w, 0.1, Math.max(0.3, b.d), 0, 0.03, 0, () => tap(d), say(d, fx));
    }
    d.live.push((on) => { glow.opacity = on ? 0.24 : 0; }); const b = bodies(fx)[0]; d.at = V3(b.x, 0.15, b.y);
  }
  const boxed = {
    fan(g) { bar(g, 0.24, 0.016, 0.24, gloss(0xf2f3f4), 0, -0.014, 0, 0.006); for (let n = 0; n < 5; n++) bar(g, 0.18, 0.004, 0.012, gloss(0x15181d), 0, -0.017, (n - 2) * 0.034); },
    smoke(g) { cyl(g, 0.055, 0.045, 0.034, mat(0xf2f2f0, 0.5), 0, -0.03); },
    valve(g) { cyl(g, 0.018, 0.018, 0.2, M.brass, 0, -0.1, 0.05); bar(g, 0.08, 0.07, 0.07, gloss(0x2b5fa8), 0, -0.03, 0.06, 0.008); },
    router(g) { bar(g, 0.22, 0.05, 0.14, gloss(0x1c1f24), 0, -0.02, 0.08, 0.012); [-0.08, 0, 0.08].forEach((x) => cyl(g, 0.006, 0.006, 0.15, M.graphiteMatte, x, 0.02, 0.03)); [-0.02, 0, 0.02].forEach((x) => still(bar(g, 0.006, 0.004, 0.003, own(new THREE.MeshBasicMaterial({ color: 0x4ade80, toneMapped: false })), x, 0, 0.151))); },
    towelrail(g, fx) { const w = bodies(fx)[0].w, m = metal(0xc9ced6); [-1, 1].forEach((s) => cyl(g, 0.014, 0.014, 0.62, m, s * w / 2, -0.05, 0.07)); for (let n = 0; n < 5; n++) bar(g, w, 0.016, 0.016, m, 0, n * 0.13, 0.07, 0.007); bar(g, w * 0.7, 0.3, 0.03, k.cloth(0xd8d2c6), 0, 0.12, 0.09, 0.012); },
    hood(g, fx) { const b = bodies(fx)[0]; bar(g, b.w, 0.06, b.d, metal(0x9aa1ab), 0, 0, b.d / 2, 0.008); bar(g, b.w * 0.42, 0.62, b.d * 0.6, M.graphite, 0, 0.06, b.d * 0.3, 0.006); },
    motion(g) { puck(g, 0.045, 0.02, mat(0xf2f2f0, 0.5), 0, 0, 0.01); ball(g, 0.03, gloss(0xdfe3e8), 0, 0, 0.022).scale.z = 0.7; },
    sensor(g) { bar(g, 0.07, 0.07, 0.018, mat(0xf2f2f0, 0.5), 0, -0.035, 0.009, 0.008); bar(g, 0.04, 0.003, 0.002, M.brass, 0, -0.02, 0.019); },
    leak(g) { cyl(g, 0.05, 0.06, 0.022, mat(0xf2f2f0, 0.5)); ring(g, 0.035, 0.003, M.brass, 0, 0.022, 0, true); },
  };
  function small(d, fx) {
    const F = FIXTURES[fx.type], g = F.at === "ceiling" ? under(fx) : F.at === "floor" ? new THREE.Group() : hang(fx, heightOf(fx)); if (!g) return;
    if (F.at === "floor") { g.position.set(fx.x, 0, fx.y); house.add(g); d.at = V3(fx.x, 0.15, fx.y); } else if (F.at === "ceiling") { d.at = V3(fx.x, 0.05, fx.y); d.ceiling = true; } else place(d, g);
    (boxed[fx.type] || boxed.sensor)(g, fx); const wide = F.w ? bodies(fx)[0].w : 0.24; zone(g, wide, F.h && fx.type === "towelrail" ? 0.7 : 0.24, 0.2, 0, fx.type === "towelrail" ? 0.3 : 0, 0.06, () => tap(d), { ...say(d, fx), inRoom: true });
    if (!d.planned && ["fan", "valve", "towelrail"].includes(fx.type)) { const m = own(new THREE.MeshBasicMaterial({ color: 0x3a3e45, toneMapped: false })); still(bar(g, 0.012, 0.004, 0.012, m, 0.09, fx.type === "fan" ? -0.018 : 0.04, 0.09)); d.live.push((on) => m.color.set(on ? 0x5ad0ff : 0x3a3e45)); }
  }

  const panels = []; // термостаты и пульты, которые показывают чужой прибор: ждут, пока все приборы встанут
  function curtain(d, fx) {
    const win = windows.map((w) => [Math.hypot(w.x - fx.x, w.y - fx.y) - w.w / 2, w]).filter(([far, w]) => far < 1.5 && (w.room === d.room || d.room < 0) && !(fx.type === "tulle" ? w.tulle : w.curtain)).sort((a, b) => a[0] - b[0])[0]?.[1]; if (!win) return;
    d.roller = fx.type === "roller"; d.room = win.room; if (d.planned) d.position = 100; const full = heightOf(fx) >= 2.5 && !d.roller, w = fx.w || win.w; win.group.updateWorldMatrix(true, false); const x = fx.w ? win.group.worldToLocal(V3(fx.x, 0, fx.y)).x : 0, u = V3(1, 0, 0).transformDirection(win.group.matrixWorld);
    // широкая штора закрывает и соседние окна той же стены
    const beside = windows.filter((o) => o !== win && o.room === win.room && Math.abs((o.x - win.x) * -u.z + (o.y - win.y) * u.x) < 0.2 && Math.abs((o.x - win.x) * u.x + (o.y - win.y) * u.z - x) < w / 2);
    for (const o of beside) o[fx.type === "tulle" ? "tulle" : "curtain"] ||= { open: () => d.position / 100 };
    if (fx.type === "tulle") { tulleOn(win, d, { full, w, x }); } else curtainOn(win, d, { full, w, x }); d.at = V3(win.x, fx.type === "tulle" ? 1.15 : 0.95, win.y); d.high = true;
  }
  const make = { curtain, tulle: curtain, roller: curtain, cassette, trench, socket, thermostat: (d, fx) => { if (d.planned) panels.push(fx); else { const wall = wallOf(fx); if (wall) thermostat(d, wall); } }, switch: () => {}, intercom: (d, fx) => { const wall = wallOf(fx); if (wall) monitor(wall); } };
  return {
    wallOf,
    /** true - вещь нарисована здесь; false - прибор встаёт как обычный (датчики). */
    put(d, fx) {
      if (FIXTURES[fx.type].roles[0] === "light") light(d, fx); else if (make[fx.type]) make[fx.type](d, fx);
      else if (!d.planned && ["leak", "smoke", "motion", "climate", "contact"].includes(fx.type)) return false; else small(d, fx);
      return true;
    },
    /** Пульты на стене: показывают прибор той же группы, а пока его нет в Home Assistant - прочерк. */
    finish(devices) {
      for (const fx of panels) {
        const wall = wallOf(fx); if (!wall) continue; const unit = devices.find((d) => fx.group && d.fix?.group === fx.group && ["cassette", "trench"].includes(d.fix.type) && !d.panel3);
        if (unit) { const { at, high } = unit; unit.panel3 = true; thermostat(unit, wall); unit.at = at; unit.high = high; continue; }
        const d = { planned: true, name: fixName(fx), text: "в Home Assistant ещё не подключён", on: false, live: [], fix: fx }; thermostat(d, wall); d.screen("--", "");
      }
    },
    hang, heightOf, nameOf: fixName, sayOf: (fx) => `${fixName(fx)}: ${describeFix(fx)}`,
    /** Чем вещь была бы среди приборов: от этого зависят подпись, значок и свет. */
    modelOf: (fx) => (FIXTURES[fx.type].model === "roller" ? "curtain" : FIXTURES[fx.type].model),
  };
}
