/**
 * Мебель, которая собирается под свой размер: шире становится стол, а не его ножки, у длинного
 * дивана больше подушек, у высокого шкафа больше полок. Лицо смотрит в +z, размеры в метрах.
 * look - цвет, материал, форма и детали с фото, см. catalog.js.
 */
const VERSION = new URL(import.meta.url).search;
const { LOOKS, cornerOf } = await import(`./catalog.js${VERSION}`);

const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), times = (n, f) => Array.from({ length: n }, (_, i) => f(i));

/** Основной и второй тон предмета: с фото или обычные из общего стиля дома. */
function tones(k, type, look, usual, usual2) {
  const { main, extra } = LOOKS[type], kind = look.material || main[1];
  const one = look.color || look.material ? k.paint(kind, look.color || main[2]) : usual || k.paint(kind, main[2]);
  // второй тон обычно из того же материала, а у металла, стекла и глянца спокойный матовый
  const two = extra && (look.color2 ? k.paint(kind === "wood" ? "wood" : kind === "cloth" || kind === "leather" ? "cloth" : "matte", look.color2) : usual2 || k.paint(kind === "wood" ? "wood" : "cloth", extra[1]));
  return [one, two];
}
const feet = (t, w, d, h, m, inset = 0.06) => [-1, 1].forEach((i) => [-1, 1].forEach((j) => t.cyl(t.out.group, 0.024, 0.017, h, m, i * (w / 2 - inset), 0, j * (d / 2 - inset))));

/** Корпус с рядами ящиков: комод и тумбы. */
function drawers(t, { w, d, h }, one, two, foot, rows, cols) {
  const { bar, M, flap, out } = t, g = out.group, body = h - foot, cw = (w - 0.04) / cols, rh = (body - 0.04) / rows, f = d / 2 - 0.018;
  bar(g, w, body, d - 0.03, two, 0, foot, -0.015, 0.012); if (foot > 0.03) feet(t, w, d, foot, M.graphite);
  times(cols, (c) => times(rows, (r) => flap(-w / 2 + 0.02 + cw * (c + 0.5), foot + 0.02 + rh * r, f, "position", "z", f + d * 0.55, [cw - 0.02, rh, d * 0.8], [0, rh / 2, -d * 0.35], (p) => {
    bar(p, cw - 0.012, rh - 0.012, 0.018, one, 0, 0.006, 0, 0.004); bar(p, Math.min(0.18, cw * 0.4), 0.012, 0.02, M.brass, 0, rh * 0.62, 0.016);
    bar(p, cw - 0.05, 0.012, d * 0.7, t.mat(0xb4845a), 0, 0.012, -d * 0.36); [-1, 1].forEach((s) => bar(p, 0.012, rh * 0.5, d * 0.7, t.mat(0xb4845a), s * (cw / 2 - 0.03), 0.015, -d * 0.36));
  })));
}
/** Книги и вазы на полке: порядок случайный на вид, но всегда одинаковый. */
function books(t, x, y, z, w, h, seed) {
  if (h < 0.14) return; const colors = [0x8a2f3b, 0x3a5a6e, 0xc9b189, 0x4f8f62, 0x2f3640, 0xd9a441]; let at = x - w / 2 + 0.03, i = seed;
  const end = x - w / 2 + w * (0.35 + (seed * 7 % 5) * 0.11);
  while (at < end) { const b = 0.022 + (i * 5 % 4) * 0.007; t.bar(t.out.group, b, Math.min(h - 0.05, 0.17 + (i * 3 % 4) * 0.02), 0.13, t.mat(colors[i % 6]), at + b / 2, y, z); at += b + 0.002; i++; }
  if (seed % 3 === 1 && w > 0.5) t.cyl(t.out.group, 0.045, 0.03, Math.min(0.16, h - 0.06), t.gloss(0xe8e2d6), x + w * 0.28, y, z);
}
const chairAt = (t, p, one, legsOf, w = 0.42, d = 0.43, h = 0.9) => {
  const seat = Math.min(0.46, h * 0.52); t.bar(p, w, 0.055, d, one, 0, seat - 0.055, 0, 0.025); t.legs(p, w + 0.04, d + 0.04, seat - 0.05, legsOf);
  t.bar(p, w, h - seat - 0.04, 0.045, one, 0, seat + 0.02, -d / 2 + 0.025, 0.02);
};

/** Плед: перекинут через спинку, лежит на сиденье и свисает спереди. Складки растут к свободному краю. */
function throwOver(t, g, x, back, seat, high) {
  const { THREE, add, cloth } = t, wide = 0.52, front = back + seat, wool = cloth(0xd8cfc0), dark = cloth(0xa98d6b); wool.side = dark.side = THREE.DoubleSide;
  const path = new THREE.CatmullRomCurve3([[back + 0.03, high + 0.004], [back + 0.17, high + 0.02], [back + 0.35, high - 0.03], [back + 0.385, high - 0.16], [back + 0.4, 0.62], [back + 0.45, 0.545], [back + 0.62, 0.53], [front - 0.1, 0.532], [front - 0.01, 0.515], [front + 0.03, 0.43], [front + 0.035, 0.2]].map(([z, y]) => new THREE.Vector3(0, y, z)), false, "centripetal");
  const fold = (u, v) => { const loose = 0.6 + 0.7 * Math.max(0, (v - 0.72) / 0.28); return (Math.sin(u * 19 + v * 3) * 0.016 + Math.sin(u * 37 - v * 6) * 0.007) * loose; };
  const strip = (from, to, m, out) => {
    const geo = new THREE.PlaneGeometry(1, 1, 36, Math.max(2, Math.round((to - from) * 70))), p = geo.attributes.position, uv = geo.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i), v = from + (0.5 - p.getY(i)) * (to - from), c = path.getPointAt(v), d = path.getTangentAt(v), off = 0.024 + fold(u, v) + out; // нормаль к ткани смотрит наружу
      p.setXYZ(i, u * wide * (1 - 0.05 * Math.sin(v * 9)) + Math.sin(v * 5) * 0.015, c.y + d.z * off, c.z - d.y * off); uv.setXY(i, u * wide, v * path.getLength());
    }
    geo.computeVertexNormals(); const o = add(g, geo, m, x, 0, 0); o.castShadow = o.receiveShadow = true;
  };
  strip(0, 1, wool, 0); [[0.86, 0.885], [0.905, 0.915], [0.935, 0.96]].forEach(([a, b]) => strip(a, b, dark, 0.002));
  for (let i = 0; i < 27; i++) { const u = i / 26 - 0.5; t.bar(g, 0.005, 0.045, 0.005, wool, x + u * wide * 0.97 - 0.014, 0.158, front + 0.047 + fold(u, 1)); } // бахрома
}

export const PIECES = {
  // ---------- на стене: спинка на z = 0 ----------
  picture(t, { w, h }) { // рисунок зависит от размера: рядом висящие картины разные
    const n = Math.round(w * 100 + h * 37) % 3, key = `${n}/${w}/${h}`; t.out.group.add((((t.S.pictures ||= new Map()).get(key)) || t.S.pictures.set(key, t.S.art(w, h, n)).get(key)).clone());
  },
  mirror(t, { w, h }) {
    const g = t.out.group; t.bar(g, w, h, 0.02, t.M.graphite, 0, 0, 0.012, 0.006); t.bar(g, w - 0.03, h - 0.03, 0.006, t.mat(0xbfd4e4, 0.05, 1, 1.2), 0, 0.015, 0.024).userData.mirror = 1;
  },
  towel(t, { w, h }, look) {
    const g = t.out.group, [one] = tones(t, "towel", look); t.bar(g, w + 0.06, 0.018, 0.018, t.M.brass, 0, h - 0.02, 0.06); [-1, 1].forEach((s) => t.bar(g, 0.018, 0.018, 0.06, t.M.brass, s * (w / 2 + 0.02), h - 0.02, 0.03));
    t.bar(g, w, h - 0.02, 0.035, one, 0, 0, 0.06, 0.012); t.bar(g, w + 0.002, 0.03, 0.037, t.mat(0xf3efe8, 0.9), 0, 0.05, 0.06, 0.01);
  },
  panel(t, { w, d, h }) {
    const g = t.out.group; t.bar(g, w, h, d, t.M.graphite, 0, 0, d / 2, 0.015); t.bar(g, w - 0.06, 0.006, 0.006, t.M.brass, 0, h - 0.12, d + 0.001); t.bar(g, 0.02, 0.12, 0.02, t.M.brass, w / 2 - 0.06, h * 0.42, d + 0.006);
    t.bar(g, 0.07, 0.06, 0.003, t.mat(0xd9b23a), -w / 2 + 0.09, h - 0.24, d + 0.001);
  },
  // ---------- техника и мелочи ----------
  basket(t, { w, d, h }, look) {
    const g = t.out.group, [one, two] = tones(t, "basket", look), r = Math.min(w, d) / 2; t.cyl(g, r, r * 0.84, h * 0.78, one); t.ring(g, r - 0.01, 0.014, t.M.walnut, 0, h * 0.78, 0, true);
    [[0, 0.62, 0, two], [r * 0.42, 0.5, r * 0.2, t.cloth(0xb8556a)], [-r * 0.4, 0.5, -r * 0.18, t.cloth(0x5b7fa0)]].forEach(([x, s, z, m]) => { const o = t.ball(g, r * s, m, x, h * 0.76, z); o.scale.y = 0.6; });
  },
  furnace(t, { w, d, h }) { // газовый котёл: корпус на стене, трубы вниз, дымоход вверх
    const g = t.out.group, low = 0.45, body = Math.min(0.78, h - low - 0.12), f = d / 2; t.bar(g, w, body, d - 0.02, t.gloss(0xdfe3ea), 0, low, 0, 0.04);
    t.bar(g, 0.24, 0.11, 0.008, t.gloss(0x1a1e26), 0, low + body - 0.28, f - 0.008); t.bar(g, 0.28, 0.1, 0.008, t.gloss(0x1a1e26), 0, low + 0.1, f - 0.008);
    const flame = new t.THREE.MeshBasicMaterial({ color: 0x4a9cff }), screen = new t.THREE.MeshBasicMaterial({ color: 0x4ade80 });
    times(5, (i) => t.add(g, new t.THREE.BoxGeometry(0.02, 0.045, 0.004), flame, -0.08 + i * 0.04, low + 0.145, f)); t.add(g, new t.THREE.BoxGeometry(0.1, 0.035, 0.004), screen, 0, low + body - 0.225, f);
    [-1, 1].forEach((s) => t.puck(g, 0.032, 0.03, t.shine, s * 0.19, low + body - 0.225, f + 0.004));
    [t.shine, t.metal(0xd05a4a), t.metal(0x4a86d0), t.metal(0xd8b25a)].forEach((m, i) => t.cyl(g, 0.02, 0.02, low, m, (i - 1.5) * w * 0.24, 0, 0)); t.cyl(g, 0.07, 0.07, h - low - body, t.metal(0x9aa1ab), 0, low + body, 0);
  },
  microwave(t, { w, d, h }) {
    const { bar, mat, steel, shine, flap, out } = t, g = out.group, f = d / 2 - 0.012, black = t.gloss(0x1a1e26), door = w * 0.72;
    const D = d - 0.03, inW = door - 0.02, cx = -w / 2 + 0.02 + inW / 2, lining = mat(0x3a3f47, 0.6), side = w - inW - 0.02; // камера настоящая, тарелка стоит внутри
    bar(g, w, 0.025, D, steel, 0, 0.015, -0.015, 0.008); bar(g, w, 0.025, D, steel, 0, h - 0.025, -0.015, 0.008); bar(g, w, h - 0.03, 0.02, steel, 0, 0.02, -0.015 - D / 2 + 0.01); bar(g, 0.02, h - 0.03, D, steel, -w / 2 + 0.01, 0.02, -0.015); bar(g, side, h - 0.03, D, steel, w / 2 - side / 2, 0.02, -0.015);
    bar(g, inW, h - 0.05, 0.004, lining, cx, 0.03, -0.015 - D / 2 + 0.024); bar(g, inW, 0.004, D - 0.03, lining, cx, 0.04, -0.01); t.cyl(g, 0.02, 0.02, 0.012, shine, cx, 0.044, -0.015); { const r = Math.min(inW, D - 0.05) / 2 - 0.02; t.cyl(g, r, r, 0.007, t.gloss(0xdfe5ee), cx, 0.056, -0.015); }
    bar(g, w - door - 0.02, h - 0.04, 0.012, black, w / 2 - (w - door) / 2, 0.028, f, 0.004); t.led(g, 0.08, 0.025, w / 2 - (w - door) / 2, h - 0.075, f + 0.008, 0x5ad0ff, 1.6);
    [0, 1].forEach((i) => t.puck(g, 0.017, 0.014, shine, w / 2 - (w - door) / 2, h * 0.52 - i * 0.07, f + 0.01));
    flap(-w / 2 + 0.01, 0, f, "rotation", "y", -1.5, [door, h, d * 0.8], [door / 2, h / 2, -d * 0.35], (p) => { bar(p, door - 0.012, h - 0.04, 0.02, steel, door / 2, 0.028, 0.004, 0.006); bar(p, door - 0.1, h - 0.11, 0.006, black, door / 2 - 0.01, 0.063, 0.015, 0.004); bar(p, 0.014, h - 0.09, 0.02, shine, door - 0.03, 0.053, 0.03); });
  },
  bed(t, { w, d, h }, look) {
    const { bar, ball, M, legs, mat, out } = t, g = out.group, [one, two] = tones(t, "bed", look), linen = mat(0xf3efe8, 0.9), low = d / 2 - 0.06, len = d - 0.1;
    bar(g, w, 0.24, len, look.color && look.material === "wood" ? one : M.walnutDark, 0, 0.08, 0.04, 0.04); legs(g, w, len, 0.1); bar(g, w - 0.07, 0.22, len - 0.06, linen, 0, 0.3, 0.04, 0.08);
    const cover = len * 0.64; bar(g, w - 0.02, 0.14, cover, two, 0, 0.46, low - cover / 2 + 0.06, 0.06); bar(g, w - 0.02, 0.06, 0.24, linen, 0, 0.555, low - cover + 0.02, 0.03);
    const n = w < 1.25 ? 1 : 2, pw = Math.min(0.7, (w - 0.16) / n); times(n, (i) => bar(g, pw, 0.16, 0.4, mat(0xfdfbf7, 0.9), (i - (n - 1) / 2) * (pw + 0.06), 0.5, -d / 2 + 0.36, 0.075));
    bar(g, w + 0.02, h - 0.05, 0.1, one, 0, 0.05, -d / 2 + 0.055, 0.035);
    if (!look.material || ["cloth", "leather"].includes(look.material)) { const m = Math.max(2, Math.round(w / 0.42)); times(m, (i) => [0.3, 0.12].forEach((y) => h > 0.75 && ball(g, 0.016, M.brass, (i - (m - 1) / 2) * (w / m), h - y, -d / 2 + 0.108))); }
    out.accent = ["slat", w + 0.3];
  },
  sofa(t, size, look) {
    const { bar, legs, mat, cloth, M, out } = t, g = out.group, { w, d, h } = size, [one, two] = tones(t, "sofa", look), bent = ["left", "right"].includes(look.shape) ? (look.shape === "left" ? -1 : 1) : 0;
    const { seat, long } = bent ? cornerOf(w, d) : { seat: d, long: 0 }, back = -d / 2, arm = Math.min(0.2, w * 0.12), z = back + seat / 2, top = 0.43;
    bar(g, w, 0.26, seat, one, 0, 0.1, z, 0.06); bar(g, w, h - 0.12, 0.2, one, 0, 0.12, back + 0.1, 0.08);
    const sides = bent ? [-bent] : [-1, 1]; sides.forEach((s) => bar(g, arm, 0.52, seat - 0.02, one, s * (w / 2 - arm / 2), 0.12, z, 0.07));
    if (bent) { // длинная часть вдоль боковой стены, спинка заворачивает за угол
      const x = bent * (w - long) / 2; bar(g, long, 0.26, d - 0.02, one, x, 0.1, 0.01, 0.06); bar(g, 0.2, h - 0.12, d * 0.72, one, bent * (w / 2 - 0.1), 0.12, back + d * 0.36, 0.08);
      bar(g, long - 0.24, 0.16, d - 0.28, one, x - bent * 0.1, 0.35, 0.12, 0.055); [[-w / 2 + 0.08, back + 0.08], [w / 2 - 0.08, back + 0.08], [-bent * (w / 2 - 0.08), back + seat - 0.08], [bent * (w / 2 - 0.08), d / 2 - 0.08], [bent * (w / 2 - long + 0.08), d / 2 - 0.08]].forEach(([x, y]) => t.cyl(g, 0.024, 0.017, 0.12, M.graphite, x, 0, y));
    } else legs(g, w, d, 0.12);
    const from = -w / 2 + (bent === -1 ? long - 0.04 : arm), to = w / 2 - (bent === 1 ? long - 0.04 : arm), n = Math.max(1, Math.round((to - from) / 0.68)), s = (to - from) / n;
    times(n, (i) => { const x = from + s * (i + 0.5); bar(g, s - 0.012, 0.16, seat - 0.24, one, x, 0.35, z + 0.1, 0.055); bar(g, s - 0.03, Math.min(0.42, h - 0.44), 0.16, one, x, top + 0.05, back + 0.26, 0.065); });
    if (bent) bar(g, long - 0.3, Math.min(0.42, h - 0.44), 0.16, one, bent * (w - long) / 2 - bent * 0.08, top + 0.05, back + 0.26, 0.065);
    const pillow = (x, tilt, m) => { bar(g, 0.36, 0.32, 0.12, m, x, 0.52, back + 0.42, 0.055).rotation.z = tilt; };
    if (w > 1.3) { pillow(-w / 2 + (bent === -1 ? 0.45 : arm + 0.24), 0.2, two); pillow(w / 2 - (bent === 1 ? 0.45 : arm + 0.24), -0.2, look.color2 ? two : mat(0xa65f45, 0.95)); }
    if (!look.color && w > 1.9 && !bent) throwOver(t, g, w / 2 - 1.02, back, seat, Math.max(h, top + 0.05 + Math.min(0.42, h - 0.44)));
  },
  armchair(t, { w, d, h }, look) {
    const { bar, legs, out } = t, g = out.group, [one] = tones(t, "armchair", look), arm = Math.min(0.18, w * 0.21), back = -d / 2;
    bar(g, w, 0.24, d, one, 0, 0.12, 0, 0.07); legs(g, w, d, 0.13); bar(g, w, h - 0.14, 0.2, one, 0, 0.14, back + 0.1, 0.09); [-1, 1].forEach((s) => bar(g, arm, 0.48, d, one, s * (w / 2 - arm / 2), 0.14, 0, 0.08));
    bar(g, w - 2 * arm - 0.01, 0.16, d - 0.24, one, 0, 0.34, 0.1, 0.06); bar(g, w - 2 * arm - 0.03, Math.min(0.4, h - 0.44), 0.15, one, 0, 0.48, back + 0.25, 0.065);
  },
  chair(t, { w, d, h }, look) { const [one, two] = tones(t, "chair", look, null, look.color2 ? null : t.M.graphite); chairAt(t, t.out.group, one, two, w - 0.02, d - 0.02, h); },
  coffee(t, { w, d, h }, look) {
    const { bar, cyl, mat, gloss, M, out, add, THREE } = t, g = out.group, [one, two] = tones(t, "coffee", look, M.walnut, look.color2 ? null : M.graphite);
    if (look.shape === "round") { const top = add(g, new THREE.CylinderGeometry(0.5, 0.5, 0.045, 40).scale(w, 1, d), one, 0, h - 0.0225, 0); top.castShadow = true; cyl(g, 0.035, 0.035, h - 0.05, two); add(g, new THREE.CylinderGeometry(0.28, 0.3, 0.02, 32).scale(w, 1, d), two, 0, 0.01, 0); }
    else { bar(g, w, 0.05, d, one, 0, h - 0.05, 0, 0.02); feet(t, w, d, h - 0.05, two); }
    cyl(g, 0.06, 0.045, 0.12, gloss(0xe8e2d6), w * 0.22, h, 0.02); bar(g, Math.min(0.28, w * 0.3), 0.035, Math.min(0.2, d * 0.4), mat(0x8a2f3b), -w * 0.18, h, -d * 0.04, 0.01);
  },
  dining(t, { w, d, h }, look) {
    const { bar, cyl, ball, mat, gloss, M, flap, out, add, THREE } = t, g = out.group, round = look.shape === "round", [one, two] = tones(t, "dining", look, M.oak, look.color2 ? null : look.color ? null : M.oak);
    const seats = Math.min(w, d) >= 1.05, chair = (parent, x, z, dir) => flap(x, 0, z, "position", "z", z + dir * 0.36, [0.46, 0.92, 0.46], [0, 0.46, 0], (p) => { const c = new THREE.Group(); c.rotation.y = dir > 0 ? Math.PI : 0; p.add(c); chairAt(t, c, two, look.color2 ? M.graphite : two); p.userData.seat = true; }, parent);
    if (round) {
      const tw = seats ? w - 0.62 : w, td = seats ? d - 0.62 : d; add(g, new THREE.CylinderGeometry(0.5, 0.5, 0.05, 48).scale(tw, 1, td), one, 0, h - 0.025, 0); cyl(g, 0.055, 0.075, h - 0.05, one); cyl(g, Math.min(tw, td) * 0.26, Math.min(tw, td) * 0.3, 0.035, one);
      const n = seats ? clamp(Math.round(Math.PI * (tw + td) / 2 / 0.72), 3, 10) : 0;
      times(n, (i) => { const a = i / n * Math.PI * 2, r = new THREE.Group(), x = Math.sin(a) * (tw / 2 + 0.06), z = Math.cos(a) * (td / 2 + 0.06); r.position.set(x, 0, z); r.rotation.y = a; g.add(r); chair(r, 0, 0, 1); });
    } else {
      const td = seats ? d - 0.68 : d; bar(g, w, 0.06, td, one, 0, h - 0.06, 0, 0.025); feet(t, w, td, h - 0.06, one, 0.08);
      const n = seats ? clamp(Math.floor((w - 0.1) / 0.62), 1, 8) : 0; times(n, (i) => [-1, 1].forEach((s) => chair(g, (i - (n - 1) / 2) * ((w - 0.1) / n), s * (td / 2 + 0.08), s)));
    }
    cyl(g, 0.17, 0.1, 0.08, gloss(0xf2efe9), 0, h); [[-0.05, 0, 0xe06a2c], [0.06, 0.035, 0xc9353a], [0, -0.06, 0xd9b23a]].forEach(([x, z, c]) => ball(g, 0.062, mat(c, 0.5), x, h + 0.1, z));
  },
  desk(t, { w, d, h }, look) {
    const { bar, M, mat, out } = t, g = out.group, [one, two] = tones(t, "desk", look, M.oak, look.color2 ? null : M.graphite), box = w > 1 ? Math.min(0.45, w * 0.32) : 0, back = -d / 2;
    bar(g, w, 0.035, d, one, 0, h - 0.035, 0, 0.008); bar(g, w - 0.1, 0.22, 0.018, two, 0, h - 0.3, back + 0.05);
    if (box) { bar(g, box, h - 0.06, d - 0.08, two, w / 2 - box / 2 - 0.02, 0.02, 0, 0.01); const rh = (h - 0.1) / 3; times(3, (i) => { bar(g, box - 0.02, rh - 0.012, 0.014, one, w / 2 - box / 2 - 0.02, 0.035 + rh * i, d / 2 - 0.036, 0.004); bar(g, 0.12, 0.012, 0.016, M.brass, w / 2 - box / 2 - 0.02, 0.035 + rh * (i + 0.65), d / 2 - 0.024); }); }
    (box ? [-1] : [-1, 1]).forEach((s) => bar(g, 0.035, h - 0.035, d - 0.06, two, s * (w / 2 - 0.04), 0, 0, 0.006));
    const x = box ? -box / 2 : 0; bar(g, 0.03, 0.14, 0.03, M.graphite, x, h, back + 0.16); bar(g, 0.2, 0.012, 0.14, M.graphite, x, h, back + 0.16, 0.004); bar(g, Math.min(0.6, w * 0.5), 0.33, 0.025, mat(0x14181f, 0.2, 0, 0.7), x, h + 0.12, back + 0.18, 0.008); bar(g, 0.4, 0.018, 0.13, mat(0x2b2f36), x, h, 0.06, 0.006);
  },
  wardrobe(t, { w, d, h }, look) {
    const { bar, M, flap, shelves, mat, out } = t, g = out.group, sliding = look.shape === "sliding" || look.shape === "mirror", mirror = look.shape === "mirror" ? mat(0xbfd4e4, 0.04, 1, 1.2) : null, [one, two] = tones(t, "wardrobe", look, M.walnut, look.color2 ? null : look.color ? one2(t, look) : M.walnutDark);
    const n = Math.max(sliding ? 2 : 1, Math.round(w / (sliding ? 0.85 : 0.52))), cw = (w - 0.03) / n, f = d / 2 - 0.02;
    bar(g, w, h, d - 0.04, two, 0, 0, -0.02, 0.012); bar(g, w - 0.06, 0.05, 0.02, M.graphite, 0, 0.005, f - 0.005);
    times(n, (i) => {
      const x = -w / 2 + 0.015 + cw * (i + 0.5); shelves(x, 0.08, f - 0.016, cw - 0.04, h - 0.13, i % 2 ? Math.max(1, Math.round(h / 0.9)) : Math.max(2, Math.round(h / 0.4)), 0xd7c6a5);
      if (sliding) {
        const z = f + (i % 2 ? 0.026 : 0.008), way = i < n - 1 ? 1 : -1;
        flap(x, 0, z, "position", "x", x + way * (cw - 0.06), [cw, h - 0.1, 0.1], [0, h / 2, 0], (p) => { bar(p, cw + 0.01, h - 0.08, 0.016, mirror && i % 2 === 0 ? mirror : one, 0, 0.055, 0, 0.003); [-1, 1].forEach((s) => bar(p, 0.02, h - 0.08, 0.022, M.brass, s * (cw / 2 - 0.005), 0.055, 0.001)); });
      } else {
        const s = n === 1 || i % 2 === 0 ? -1 : 1; // петли по краям пары
        flap(x + s * (cw / 2 - 0.003), 0, f + 0.012, "rotation", "y", s * 1.7, [cw - 0.01, h - 0.08, 0.5], [-s * cw / 2, h / 2, -0.2], (p) => {
          bar(p, cw - 0.008, h - 0.07, 0.022, one, -s * cw / 2, 0.055, 0, 0.004); bar(p, 0.016, Math.min(0.4, h * 0.22), 0.028, M.brass, -s * (cw - 0.06), h * 0.42, 0.024, 0.006);
        });
      }
    });
  },
  shelf(t, { w, d, h }, look) {
    const { bar, M, out } = t, g = out.group, [one, two] = tones(t, "shelf", look, M.walnut, look.color2 ? null : look.color ? one2(t, look) : M.walnutDark), cols = Math.max(1, Math.round(w / 0.75)), rows = Math.max(1, Math.round(h / 0.36)), cw = (w - 0.025) / cols, rh = (h - 0.03) / rows;
    bar(g, w - 0.02, h - 0.02, 0.012, two, 0, 0.01, -d / 2 + 0.008); times(cols + 1, (i) => bar(g, 0.025, h, d, one, -w / 2 + 0.0125 + cw * i, 0, 0)); times(rows + 1, (i) => bar(g, w - 0.03, 0.024, d - 0.01, one, 0, rh * i + (i ? 0 : 0.004), 0));
    times(rows, (r) => times(cols, (c) => books(t, -w / 2 + 0.0125 + cw * (c + 0.5), rh * r + 0.028, 0, cw - 0.04, rh - 0.03, r * 5 + c * 3 + 1)));
  },
  dresser(t, size, look) { const [one, two] = tones(t, "dresser", look, t.M.walnut, look.color2 ? null : look.color ? one2(t, look) : t.M.walnutDark); drawers(t, size, one, two, size.h > 0.6 ? 0.1 : 0.05, Math.max(1, Math.round((size.h - 0.1) / 0.23)), Math.max(1, Math.round(size.w / 0.7))); },
  nightstand(t, size, look) {
    const [one, two] = tones(t, "nightstand", look, t.M.walnutDark, look.color2 ? null : look.color ? one2(t, look) : t.M.walnut); drawers(t, size, two, one, 0.03, Math.max(1, Math.round(size.h / 0.21)), 1);
    const g = t.out.group; t.cyl(g, 0.028, 0.045, 0.19, t.M.brass, 0, size.h); t.cyl(g, 0.095, 0.13, 0.16, t.mat(0xffe9c4, 0.8), 0, size.h + 0.17);
  },
  tvstand(t, size, look) {
    const [one, two] = tones(t, "tvstand", look, t.M.walnut, look.color2 ? null : look.color ? one2(t, look) : t.M.walnutDark); drawers(t, size, one, two, 0.1, size.h > 0.65 ? 2 : 1, Math.max(1, Math.round(size.w / 0.55)));
    t.bar(t.out.group, Math.min(0.8, size.w * 0.6), 0.065, 0.085, t.gloss(0x1a1e26), 0, size.h, 0.05, 0.026);
  },
  shower(t, { w, d, h }, look) {
    const { bar, cyl, puck, gloss, paint, shine, out } = t, g = out.group, [one] = tones(t, "shower", look), rim = look.color2 ? paint("metal", look.color2) : shine, glass = paint("glass", "#bfd6da"), side = (len, x, z, turn) => { const a = bar(g, turn ? 0.012 : len, h - 0.08, turn ? len : 0.012, glass, x, 0.08, z); a.castShadow = false; };
    bar(g, w, 0.08, d, one, 0, 0, 0, 0.02); cyl(g, 0.04, 0.04, 0.004, rim, 0, 0.081, 0);
    side(w * 0.5, -w / 4, d / 2 - 0.02, false); side(d - 0.04, -w / 2 + 0.02, 0, true); side(d - 0.04, w / 2 - 0.02, 0, true); // проход справа открыт
    [[-w / 2 + 0.02, d / 2 - 0.02], [w / 2 - 0.02, d / 2 - 0.02], [0, d / 2 - 0.02]].forEach(([x, z]) => cyl(g, 0.012, 0.012, h - 0.08, rim, x, 0.08, z)); bar(g, w - 0.03, 0.02, 0.02, rim, 0, h - 0.02, d / 2 - 0.02);
    cyl(g, 0.011, 0.011, h - 0.95, rim, 0, 0.9, -d / 2 + 0.05); bar(g, 0.02, 0.02, 0.26, rim, 0, h - 0.08, -d / 2 + 0.17); cyl(g, 0.11, 0.11, 0.015, rim, 0, h - 0.11, -d / 2 + 0.3); bar(g, 0.2, 0.05, 0.05, rim, 0, 0.98, -d / 2 + 0.05, 0.02); puck(g, 0.03, 0.03, gloss(0xffffff), 0, 1.005, -d / 2 + 0.085);
  },
  rug(t, { w, d, h }, look) {
    const { bar, add, out, THREE } = t, g = out.group, [one, two] = tones(t, "rug", look), y = Math.max(0.006, h), still = (o) => { o.castShadow = false; };
    if (look.shape === "round") { const disc = (k, top, m) => still(add(g, new THREE.CylinderGeometry(0.5, 0.5, top, 56).scale(w * k, 1, d * k), m, 0, 0.002 + top / 2, 0)); disc(1, y, two); disc(0.9, y + 0.003, one); return; }
    still(bar(g, w, y, d, one, 0, 0.002, 0)); const e = Math.min(0.09, Math.min(w, d) * 0.08);
    [-1, 1].forEach((s) => { still(bar(g, w - 2 * e, 0.003, 0.028, two, 0, y + 0.001, s * (d / 2 - e))); still(bar(g, 0.028, 0.003, d - 2 * e, two, s * (w / 2 - e), y + 0.001, 0)); });
  },
  plant(t, { w, d, h }, look) {
    const { cyl, ring, ball, mat, M, THREE, out } = t, r = Math.min(w, d) / 2, g = out.group, pot = Math.min(0.36, h * 0.36), [one] = tones(t, "plant", look, M.graphiteMatte), leaf = new THREE.Color(look.color2 || LOOKS.plant.extra[1]), n = Math.round(clamp(9 + (h - 0.9) * 8, 6, 22)), s = Math.min(r * 0.52, h * 0.16);
    cyl(g, r * 0.78, r * 0.58, pot, one); cyl(g, r * 0.72, r * 0.72, 0.01, mat(0x3a2b20), 0, pot - 0.006); ring(g, r * 0.77, 0.006, M.brass, 0, pot - 0.02, 0, true); if (h > 1.1) cyl(g, 0.02, 0.028, h - pot - s, M.walnutDark, 0, pot);
    const from = h > 1.1 ? Math.max(pot + s * 0.8, h * 0.5) : pot + s * 0.7;
    times(n, (i) => { const a = i * 2.4, out2 = r * (0.18 + (i % 3) * 0.2), c = "#" + leaf.clone().multiplyScalar([1, 1.28, 0.78][i % 3]).getHexString(); ball(g, s * (0.8 + (i % 4) * 0.12), mat(c, 0.9), Math.cos(a) * out2, from + (h - s - from) * i / Math.max(1, n - 1), Math.sin(a) * out2); });
  },

  /** Купе в духе Toyota Supra A80, перёд смотрит на +z. Кузов - одна гладкая поверхность: u идёт по контуру от носа к корме, v снизу вверх, после 1 - по крышке к оси машины. */
  car(t, { w, d, h }, look) {
    const { bar, add, mat, gloss, metal, M, THREE, out } = t, g = out.group, [paint, rim] = tones(t, "car", look, null, metal(0xb4b9bf));
    const X = w / 1.81, Y = h / 1.27, Z = d / 4.51, V = (x, y, z) => new THREE.Vector3(x, y, z), mix = (a, b, k) => a + (b - a) * k;
    const glass = gloss(0x0d1216), rubber = mat(0x141517, 0.92), trim = mat(0x17191c, 0.75), axles = [1.29, -1.26], R = 0.325, arch = 0.372, axleY = R / Y;
    const curve = (list) => new THREE.CatmullRomCurve3(list.map(([x, z]) => V(x, 0, z)), false, "centripetal");
    /** Плавная линия по опорным точкам [z, высота], z убывает. */
    const line = (keys) => (z) => {
      let i = 0; while (i < keys.length - 2 && z < keys[i + 1][0]) i++;
      const slope = (j) => { const a = keys[Math.max(0, j - 1)], b = keys[Math.min(keys.length - 1, j + 1)]; return (b[1] - a[1]) / (b[0] - a[0]); };
      const [z0, y0] = keys[i], [z1, y1] = keys[i + 1], l = z1 - z0, k = clamp((z - z0) / l, 0, 1), k2 = k * k, k3 = k2 * k;
      return (2 * k3 - 3 * k2 + 1) * y0 + (k3 - 2 * k2 + k) * l * slope(i) + (3 * k2 - 2 * k3) * y1 + (k3 - k2) * l * slope(i + 1);
    };
    const plan = curve([[0, 2.255], [0.36, 2.225], [0.63, 2.1], [0.8, 1.83], [0.872, 1.5], [0.886, 1.25], [0.868, 0.75], [0.858, 0.1], [0.878, -0.65], [0.905, -1.2], [0.893, -1.65], [0.835, -1.98], [0.68, -2.17], [0.36, -2.24], [0, -2.255]]);
    const belt = line([[2.255, 0.6], [2.05, 0.665], [1.7, 0.735], [1.25, 0.785], [0.7, 0.825], [0, 0.845], [-0.7, 0.875], [-1.25, 0.915], [-1.8, 0.92], [-2.255, 0.885]]);
    const crown = line([[2.255, 0.012], [1.8, 0.045], [1.0, 0.075], [0, 0.06], [-1.2, 0.05], [-2.255, 0.02]]);
    const mirror = (fn) => (u, v) => { const q = Math.abs(u), p = fn(q > 1 ? 2 - q : q, v); if (u < 0 !== q > 1) p.x *= -1; return p; }; // за осью машины начинается вторая половина
    const body = mirror((u, v) => {
      const e = plan.getPointAt(u), n = plan.getTangentAt(u), nx = -n.z, nz = n.x, top = belt(e.z), r = e.z > 1.7 ? mix(0.065, 0.13, clamp((e.z - 1.7) / 0.5, 0, 1)) : 0.065;
      const wheel = axles.map((z) => arch * arch - (e.z - z) ** 2).find((q) => q > 0), low = e.x > 0.7 && wheel ? axleY + Math.sqrt(wheel) : e.z > 1.8 ? 0.15 : 0.19;
      const tuck = (y) => (y < 0.5 ? 0.055 * ((0.5 - y) / 0.32) ** 2 : 0.045 * ((y - 0.5) / 0.4) ** 2) + (e.z > 1.9 && y > 0.42 ? 0.05 * ((y - 0.42) / 0.15) ** 2 * clamp((e.z - 1.9) / 0.25, 0, 1) : 0);
      const at = (y, off) => V(e.x - nx * off, y, e.z - nz * off); if (u === 0 || u === 1) e.x = 0;
      if (v <= 0.8) { const y = mix(low, top - r, v / 0.8); return at(y, tuck(y)); }
      const a = Math.min(1, (v - 0.8) / 0.2) * Math.PI / 2, s = at(top - r + r * Math.sin(a), tuck(top - r) + r * (1 - Math.cos(a))); if (v <= 1) return s;
      const k = v - 1; return V(s.x * (1 - k), top + crown(e.z) * (1 - (1 - k) ** 2), mix(s.z, s.z * 0.975, k));
    });
    const foot = curve([[0, 0.93], [0.38, 0.86], [0.65, 0.62], [0.74, 0.28], [0.762, -0.35], [0.755, -0.95], [0.67, -1.5], [0.38, -1.86], [0, -1.93]]);
    const roof = curve([[0, 0.05], [0.3, 0.025], [0.475, -0.06], [0.535, -0.22], [0.555, -0.5], [0.54, -0.78], [0.465, -0.98], [0.25, -1.09], [0, -1.12]]);
    const dome = (x, z) => 1.27 - 0.045 * (x / 0.55) ** 2 - 0.07 * ((z + 0.5) / 0.6) ** 2;
    const cabin = mirror((u, v) => { // «пузырь» с крышей
      const a = foot.getPoint(u), b = roof.getPoint(u), n = foot.getTangent(u), k = Math.min(1, v), low = belt(a.z) - 0.03, bulge = 0.035 * Math.sin(Math.PI * k); if (u === 0 || u === 1) a.x = b.x = 0;
      const high = dome(b.x, b.z), x = mix(a.x, b.x, k) - n.z * bulge, z = mix(a.z, b.z, k) + n.x * bulge, y = mix(low, high, k); if (v <= 1) return V(x, y, z);
      const q = v - 1, zz = mix(z, -0.5 + (z + 0.5) * 0.92, q); return V(x * (1 - q), dome(x * (1 - q), zz), zz);
    });
    /** Сетка по точкам поверхности. */
    const mesh = (fn, us, vs, m, soft = false) => {
      const pos = [], idx = [], row = vs.length; us.forEach((u) => vs.forEach((v) => { const p = fn(u, v); pos.push(p.x * X, p.y * Y, p.z * Z); }));
      for (let i = 0; i < us.length - 1; i++) for (let j = 0; j < row - 1; j++) { const a = i * row + j, b = a + row; idx.push(a, b, b + 1, a, b + 1, a + 1); }
      const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2)); geo.setIndex(idx); geo.computeVertexNormals();
      if (soft) { const n = geo.attributes.normal; for (let i = 0; i < n.count; i++) if (Math.abs(pos[i * 3]) < 1e-4) { const y = n.getY(i), z = n.getZ(i), l = Math.hypot(y, z) || 1; n.setXYZ(i, 0, y / l, z / l); } }
      return add(g, geo, m, 0, 0, 0);
    };
    const span = (a, b, n) => times(n + 1, (i) => a + (b - a) * i / n);
    /** Накладка на поверхности: фара, стекло, щель. Углы [u, v] снизу спереди, снизу сзади, сверху сзади, сверху спереди. */
    const normal = (fn, u, v) => { const e = 0.004, q = clamp(v, e, 2 - e); return fn(u + e, q).sub(fn(u - e, q)).cross(fn(u, q + e).sub(fn(u, q - e))).normalize(); };
    const patch = (fn, [a, b, c, f], m, off = 0.005, n = 12, k2 = 5) => mesh((s, r) => { const u = mix(mix(a[0], b[0], s), mix(f[0], c[0], s), r), v = mix(mix(a[1], b[1], s), mix(f[1], c[1], s), r); return fn(u, v).addScaledVector(normal(fn, u, v), off); }, span(0, 1, n), span(0, 1, k2), m);
    const both = (fn, q, m, off, n, k2) => { patch(fn, q, m, off, n, k2); patch(fn, [q[1], q[0], q[3], q[2]].map(([u, v]) => [-u, v]), m, off, n, k2); };
    const seek = (ok) => { let a = 0, b = 1; times(26, () => { const c = (a + b) / 2; if (ok(plan.getPointAt(c))) a = c; else b = c; }); return (a + b) / 2; };
    const uz = (z) => seek((p) => p.z > z), nose = (x) => seek((p) => p.z > 1.6 && p.x < x), tail = (x) => seek((p) => p.z > -1.7 || p.x > x);
    /** Круглая линза, вжатая в кузов. */
    const lens = (u, v, r, m, off = 0.004) => [u, -u].forEach((q) => { const p = body(q, v), n = normal(body, q, v), geo = new THREE.SphereGeometry(r, 18, 10); geo.scale(1, 1, 0.35); const o = add(g, geo, m, 0, 0, 0); p.addScaledVector(n, off); o.position.set(p.x * X, p.y * Y, p.z * Z); o.quaternion.setFromUnitVectors(V(0, 0, 1), n); });

    const edges = axles.flatMap((z) => times(19, (i) => uz(z + arch * Math.cos(Math.PI * i / 18) * 0.99999))).concat(axles.flatMap((z) => [uz(z + arch + 0.0004), uz(z - arch - 0.0004)]));
    const us = [...span(0, 1, 110), ...edges].sort((a, b) => a - b).filter((u, i, all) => !i || u - all[i - 1] > 1e-5), vs = [0, 0.08, 0.2, 0.34, 0.48, 0.6, 0.7, 0.8, 0.85, 0.9, 0.95, 1, 1.08, 1.2, 1.4, 1.6, 1.8, 2];
    const back = (list) => list.map((u) => -u).reverse();
    mesh(body, us, vs, paint, true); mesh(body, back(us), vs, paint, true);
    const cu = span(0, 1, 56), cv = [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.88, 1, 1.06, 1.15, 1.3, 1.55, 1.8, 2]; mesh(cabin, cu, cv, paint, true); mesh(cabin, back(cu), cv, paint, true);
    bar(g, 1.26 * X, 0.42 * Y, 4.0 * Z, trim, 0, 0.17 * Y, 0); // днище
    axles.forEach((z) => bar(g, 1.5 * X, 0.3 * Y, 0.82 * Z, trim, 0, 0.4 * Y, z * Z)); // тень в арках

    // стёкла: лобовое, боковые со стойкой, заднее
    patch(cabin, [[-0.222, 0.1], [0.222, 0.1], [0.205, 0.97], [-0.205, 0.97]], glass, 0.004, 30, 8);
    both(cabin, [[0.3, 0.16], [0.735, 0.2], [0.665, 0.93], [0.325, 0.93]], trim, 0.004, 24, 6);
    both(cabin, [[0.312, 0.2], [0.548, 0.2], [0.538, 0.89], [0.334, 0.89]], glass, 0.008, 14, 6); both(cabin, [[0.56, 0.2], [0.715, 0.24], [0.655, 0.88], [0.55, 0.89]], glass, 0.008, 12, 6);
    patch(cabin, [[0.815, 0.12], [1.185, 0.12], [1.17, 0.95], [0.83, 0.95]], glass, 0.004, 30, 8);

    // перёд: воздухозаборник, каналы по краям, фары из круглых линз под одним стеклом
    const white = (t.lampFront ||= new THREE.MeshStandardMaterial({ color: 0xf4f6f8, emissive: 0xfff1d6, emissiveIntensity: 0.5, roughness: 0.2 })), red = (t.lampBack ||= new THREE.MeshStandardMaterial({ color: 0x8f1d1a, emissive: 0xff3022, emissiveIntensity: 0.35, roughness: 0.25 })), amber = gloss(0xc9741c);
    const n1 = nose(0.4), n2 = nose(0.34); patch(body, [[-n2, 0.08], [n2, 0.08], [n1, 0.44], [-n1, 0.44]], trim, 0.004, 20, 5);
    both(body, [[nose(0.5), 0.12], [nose(0.7), 0.14], [nose(0.7), 0.4], [nose(0.48), 0.42]], trim, 0.004, 8, 4); lens(nose(0.6), 0.28, 0.045, white);
    both(body, [[nose(0.4), 0.72], [uz(1.72), 0.86], [uz(1.66), 1.06], [nose(0.42), 1.02]], gloss(0x2b3136), 0.004, 16, 6);
    lens(nose(0.5), 0.88, 0.062, white); lens(nose(0.655), 0.92, 0.058, white); lens(uz(1.84), 0.94, 0.036, amber);
    bar(g, 0.42 * X, 0.1 * Y, 0.012, M.white, 0, 0.33 * Y, 2.262 * Z, 0.004); lens(0, 0.93, 0.03, M.brass);
    both(body, [[0, 0], [uz(1.72), 0], [uz(1.72), 0.05], [0, 0.05]], trim, 0.012, 20, 2); // губа

    // бок: пороги, щели двери, ручка, зеркало
    both(body, [[uz(0.88), 0], [uz(-0.85), 0], [uz(-0.85), 0.1], [uz(0.88), 0.1]], trim, 0.006, 20, 2);
    for (const [z, z2] of [[0.7, 0.62], [-0.62, -0.72]]) both(body, [[uz(z), 0.1], [uz(z - 0.011), 0.1], [uz(z2 - 0.011), 0.98], [uz(z2), 0.98]], trim, 0.002, 1, 12);
    both(body, [[uz(-0.4), 0.7], [uz(-0.55), 0.7], [uz(-0.55), 0.76], [uz(-0.4), 0.76]], trim, 0.004, 4, 2);
    for (const s of [-1, 1]) { const geo = new THREE.SphereGeometry(1, 18, 12); geo.scale(0.1 * X, 0.062 * Y, 0.075 * Z); add(g, geo, paint, s * 0.86 * X, 0.935 * Y, 0.47 * Z); bar(g, 0.14 * X, 0.03, 0.05, trim, s * 0.76 * X, 0.865 * Y, 0.46 * Z, 0.01); bar(g, 0.14 * X, 0.075 * Y, 0.006, glass, s * 0.86 * X, 0.9 * Y, 0.402 * Z, 0.002); }

    // корма: по четыре круглых фонаря, номер, труба
    both(body, [[uz(-2.03), 0.52], [tail(0.3), 0.54], [tail(0.3), 0.8], [uz(-2.0), 0.8]], gloss(0x1b0b0c), 0.004, 14, 5);
    lens(tail(0.72), 0.665, 0.062, red); lens(tail(0.575), 0.67, 0.062, red); lens(tail(0.455), 0.67, 0.042, amber); lens(tail(0.365), 0.67, 0.036, white);
    bar(g, 0.44 * X, 0.1 * Y, 0.012, M.white, 0, 0.44 * Y, -2.258 * Z, 0.004); patch(body, [[tail(0.62), 0], [2 - tail(0.62), 0], [2 - tail(0.62), 0.16], [tail(0.62), 0.16]], trim, 0.004, 20, 2);
    { const geo = new THREE.CylinderGeometry(0.058, 0.058, 0.2, 20); geo.rotateX(Math.PI / 2); add(g, geo, metal(0xb9bec4), -0.52 * X, 0.23 * Y, -2.17 * Z); const hole = new THREE.CylinderGeometry(0.046, 0.046, 0.204, 20); hole.rotateX(Math.PI / 2); add(g, hole, trim, -0.52 * X, 0.23 * Y, -2.17 * Z); }

    // антикрыло дугой
    const arc = new THREE.CatmullRomCurve3([V(-0.77, 0.84, -1.93), V(-0.765, 1.0, -1.98), V(-0.7, 1.125, -2.03), V(-0.52, 1.17, -2.06), V(0, 1.185, -2.075), V(0.52, 1.17, -2.06), V(0.7, 1.125, -2.03), V(0.765, 1.0, -1.98), V(0.77, 0.84, -1.93)]);
    const wing = (u, a) => { const p = arc.getPoint(u), q = arc.getTangent(u), l = Math.hypot(q.x, q.y), s = Math.sin(a) * 0.02, c = Math.cos(a); return V(p.x - q.y / l * s, p.y + q.x / l * s + c * -0.012, p.z + c * 0.125); };
    mesh(wing, span(0, 1, 44), span(0, Math.PI * 2, 14), paint);

    // колёса: пять спиц
    for (const s of [-1, 1]) for (const z of axles) {
      const x = s * (z > 0 ? 0.876 : 0.892) * X, wheel = (r, wide, m, at) => { const geo = new THREE.CylinderGeometry(r, r, wide, 32); geo.rotateZ(Math.PI / 2); add(g, geo, m, at, R, z * Z); };
      wheel(R, 0.23, rubber, x - s * 0.115); wheel(0.238, 0.006, trim, x - s * 0.001); const ring = new THREE.TorusGeometry(0.238, 0.012, 8, 40); ring.rotateY(Math.PI / 2); add(g, ring, rim, x, R, z * Z); wheel(0.052, 0.022, rim, x + s * 0.004);
      times(5, (i) => { const a = i * 1.2566, o = bar(g, 0.016, 0.235, 0.05, rim, 0, 0, 0, 0.006); o.position.set(x + s * 0.004, R + Math.cos(a) * 0.12, z * Z + Math.sin(a) * 0.12); o.rotation.x = a; });
    }
  },
};
/** Второй тон чуть темнее основного, если с фото взят только один цвет. */
function one2(t, look) { return t.paint(look.material || "wood", "#" + new t.THREE.Color(look.color).multiplyScalar(0.62).getHexString()); }

/** Предмет из деталей с фото. Пока деталей нет, стоит простой брусок своего размера и цвета. */
export function custom(t, { w, d, h }, look) {
  const { bar, add, paint, THREE, out } = t, g = out.group;
  if (!look.parts?.length) { bar(g, w, h, d, paint(look.material || LOOKS.custom.main[1], look.color || LOOKS.custom.main[2]), 0, 0, 0, Math.min(0.03, w / 6, h / 6, d / 6)); return; }
  for (const p of look.parts) {
    const m = paint(p.m, p.c), W = p.w * w, Y = p.h * h, D = p.d * d, x = p.x * w, z = p.z * d, y = p.y * h;
    if (p.s === "box") { bar(g, W, Y, D, m, x, y, z, Math.min(W, Y, D) > 0.03 ? Math.min(0.015, Math.min(W, Y, D) / 4) : 0); continue; }
    const geo = p.s === "ball" ? new THREE.IcosahedronGeometry(0.5, 3) : new THREE.CylinderGeometry(0.5, 0.5, 1, 28);
    if (p.a === "x") geo.rotateZ(Math.PI / 2); if (p.a === "z") geo.rotateX(Math.PI / 2);
    add(g, geo.scale(W, Y, D), m, x, y + Y / 2, z);
  }
}
