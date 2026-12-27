/**
 * Мебель и техника для плана: размеры для чертежа и модели для 3D.
 * Лицевая сторона смотрит в +z (на чертеже — вниз) при повороте 0.
 */
export const FURNITURE = {
  bed: ["Кровать", 1.7, 2.1], sofa: ["Диван", 2.2, 0.95], armchair: ["Кресло", 0.9, 0.9],
  coffee: ["Журнальный стол", 1.1, 0.6], dining: ["Обеденный стол", 1.5, 1.5], wardrobe: ["Шкаф", 1.6, 0.6],
  tvstand: ["Тумба под ТВ", 1.6, 0.42], kitchen: ["Кухонный гарнитур", 2.4, 0.65], bath: ["Ванна", 1.7, 0.75],
  toilet: ["Унитаз", 0.45, 0.66], sink: ["Раковина", 0.8, 0.48], rug: ["Ковёр", 2.2, 1.5], plant: ["Растение", 0.45, 0.45],
};

/** Какую модель рисовать для устройства, по его названию и роли. */
export function modelFor(name, role) {
  const n = String(name || "").toLowerCase();
  if (/посудомо|dishwash/.test(n)) return "dishwasher";
  if (/стирал|washer|washing/.test(n)) return "washer";
  if (/сушил|dryer/.test(n) && !/полотенц/.test(n)) return "dryer";
  if (/холодильн|fridge|refrigerat/.test(n)) return "fridge";
  if (/плита|духов|stove|oven/.test(n)) return "stove";
  if (/бойлер|водонагрев|boiler/.test(n)) return "boiler";
  if (/пылесос|vacuum/.test(n)) return "robot";
  return { tv: "tv", ac: "ac", cover: "curtain", media: "speaker", light: "lamp" }[role] || "box";
}

/** Набор кистей поверх THREE: коробки и цилиндры стоят низом на высоте y. */
export function kit(THREE) {
  const cache = new Map();
  const mat = (color, roughness = 0.75, metalness = 0) => {
    const key = `${color}/${roughness}/${metalness}`;
    if (!cache.has(key)) cache.set(key, new THREE.MeshStandardMaterial({ color, roughness, metalness }));
    return cache.get(key);
  };
  const add = (g, geometry, material, x, y, z) => {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; g.add(m);
    return m;
  };
  /** Коробка со скруглёнными в плане углами. */
  const box = (g, w, h, d, material, x = 0, y = 0, z = 0, r = 0.015) => {
    const k = Math.min(r, w / 2 - 0.001, d / 2 - 0.001, h / 2 - 0.001);
    if (k <= 0.002) return add(g, new THREE.BoxGeometry(w, h, d), material, x, y + h / 2, z);
    const s = new THREE.Shape(), a = w / 2 - k, b = d / 2 - k;
    s.absarc(a, b, k, 0, Math.PI / 2); s.absarc(-a, b, k, Math.PI / 2, Math.PI);
    s.absarc(-a, -b, k, Math.PI, Math.PI * 1.5); s.absarc(a, -b, k, Math.PI * 1.5, Math.PI * 2);
    const geo = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 4 });
    geo.rotateX(-Math.PI / 2);
    return add(g, geo, material, x, y, z);
  };
  const cyl = (g, rt, rb, h, material, x = 0, y = 0, z = 0) => add(g, new THREE.CylinderGeometry(rt, rb, h, 24), material, x, y + h / 2, z);
  const ball = (g, r, material, x, y, z) => add(g, new THREE.SphereGeometry(r, 20, 14), material, x, y, z);
  const ring = (g, r, t, material, x, y, z) => add(g, new THREE.TorusGeometry(r, t, 10, 36), material, x, y, z);
  return { mat, box, cyl, ball, ring };
}

/** Модель мебели или техники. glow — материалы, которые зажигаются, когда прибор работает. */
export function build(THREE, tools, type) {
  const { mat, box, cyl, ball, ring } = tools;
  const g = new THREE.Group();
  const glow = [];
  const white = mat(0xf1f0ec, 0.45), wood = mat(0x7a5236, 0.6), dark = mat(0x2a2d33, 0.5),
    steel = mat(0xb9bec6, 0.3, 0.8), cloth = mat(0x3f5573, 0.95), soft = mat(0xe9e4da, 0.95), glass = mat(0x1d2733, 0.1, 0.4);
  const led = (w, h, x, y, z, color = 0x35c98a) => {
    const m = new THREE.MeshStandardMaterial({ color: 0x10151c, emissive: color, emissiveIntensity: 0 });
    box(g, w, h, 0.012, m, x, y, z, 0);
    glow.push(m);
  };
  const legs = (w, d, h, material) => [-1, 1].forEach((i) => [-1, 1].forEach((j) => cyl(g, 0.025, 0.02, h, material, i * (w / 2 - 0.06), 0, j * (d / 2 - 0.06))));

  if (type === "bed") {
    box(g, 1.7, 0.22, 2.1, wood, 0, 0.08, 0, 0.04); legs(1.7, 2.1, 0.08, dark);
    box(g, 1.62, 0.2, 2.0, white, 0, 0.3, 0.02, 0.1);
    box(g, 1.66, 0.09, 1.35, cloth, 0, 0.45, 0.34, 0.09);
    box(g, 1.66, 0.11, 0.25, soft, 0, 0.46, -0.44, 0.06);
    [-0.4, 0.4].forEach((x) => box(g, 0.68, 0.13, 0.4, white, x, 0.5, -0.76, 0.14));
    box(g, 1.76, 0.95, 0.09, mat(0x5a4a3c, 0.95), 0, 0.08, -1.04, 0.03);
    [-0.58, -0.2, 0.2, 0.58].forEach((x) => box(g, 0.015, 0.78, 0.01, dark, x, 0.18, -0.99, 0));
  } else if (type === "sofa" || type === "armchair") {
    const w = type === "sofa" ? 2.2 : 0.9, seats = type === "sofa" ? 3 : 1, inner = w - 0.36;
    box(g, w, 0.26, 0.95, cloth, 0, 0.1, 0, 0.08); legs(w, 0.95, 0.1, wood);
    box(g, w, 0.5, 0.22, cloth, 0, 0.36, -0.36, 0.08);
    [-1, 1].forEach((i) => box(g, 0.18, 0.28, 0.95, cloth, i * (w / 2 - 0.09), 0.36, 0, 0.08));
    for (let i = 0; i < seats; i++) {
      const x = -inner / 2 + inner / seats * (i + 0.5);
      box(g, inner / seats - 0.03, 0.14, 0.66, mat(0x4a6285, 0.95), x, 0.36, 0.12, 0.06);
      box(g, inner / seats - 0.08, 0.34, 0.14, mat(0x4a6285, 0.95), x, 0.5, -0.2, 0.07);
    }
    if (type === "sofa") box(g, 0.34, 0.3, 0.1, mat(0xd8a35a, 0.95), -inner / 2 + 0.2, 0.52, -0.08, 0.05);
  } else if (type === "coffee") {
    box(g, 1.1, 0.05, 0.6, wood, 0, 0.36, 0, 0.12); legs(1.1, 0.6, 0.36, dark);
    cyl(g, 0.07, 0.05, 0.09, white, 0.25, 0.41, 0.05); box(g, 0.26, 0.03, 0.2, mat(0xa8473f, 0.8), -0.22, 0.41, -0.03);
  } else if (type === "dining") {
    cyl(g, 0.55, 0.55, 0.05, wood, 0, 0.72, 0); cyl(g, 0.05, 0.05, 0.72, steel); cyl(g, 0.3, 0.32, 0.03, steel);
    for (let i = 0; i < 4; i++) {
      const c = new THREE.Group(); c.rotation.y = i * Math.PI / 2; g.add(c);
      box(c, 0.4, 0.05, 0.4, soft, 0, 0.45, 0.56, 0.08); box(c, 0.4, 0.42, 0.04, soft, 0, 0.5, 0.75, 0.015);
      [-0.16, 0.16].forEach((x) => [0.4, 0.72].forEach((z) => cyl(c, 0.018, 0.015, 0.45, dark, x, 0, z)));
    }
  } else if (type === "wardrobe") {
    box(g, 1.6, 1.55, 0.6, white, 0, 0, 0, 0.02);
    [-0.4, 0, 0.4].forEach((x) => box(g, 0.01, 1.48, 0.01, dark, x, 0.03, 0.305, 0));
    [-0.46, -0.34, 0.34, 0.46].forEach((x) => box(g, 0.02, 0.28, 0.03, steel, x, 0.7, 0.32, 0.008));
  } else if (type === "tvstand") {
    box(g, 1.6, 0.34, 0.42, wood, 0, 0.08, 0, 0.02); legs(1.6, 0.42, 0.08, dark);
    [-0.53, 0, 0.53].forEach((x) => { box(g, 0.49, 0.26, 0.012, mat(0x8a6244, 0.6), x, 0.12, 0.215, 0); box(g, 0.12, 0.015, 0.02, steel, x, 0.27, 0.226, 0); });
  } else if (type === "kitchen") {
    box(g, 2.4, 0.82, 0.6, mat(0x33586a, 0.55), 0, 0.04, -0.02); box(g, 2.4, 0.04, 0.55, dark, 0, 0, -0.05, 0);
    box(g, 2.44, 0.05, 0.66, mat(0xd9cfc0, 0.3), 0, 0.86, 0, 0.01);
    [-0.9, -0.3, 0.3, 0.9].forEach((x) => { box(g, 0.56, 0.7, 0.012, mat(0x3d697e, 0.55), x, 0.1, 0.286, 0); box(g, 0.18, 0.018, 0.025, steel, x, 0.72, 0.3, 0); });
    box(g, 0.5, 0.012, 0.4, steel, -0.6, 0.91, 0, 0.05); cyl(g, 0.018, 0.018, 0.25, steel, -0.6, 0.91, -0.22); box(g, 0.03, 0.025, 0.18, steel, -0.6, 1.15, -0.14);
    box(g, 2.44, 0.5, 0.025, mat(0xcfd6d8, 0.25), 0, 0.91, -0.32, 0);
  } else if (type === "bath") {
    box(g, 1.7, 0.52, 0.75, white, 0, 0, 0, 0.2); box(g, 1.5, 0.012, 0.56, mat(0x9fd3ea, 0.1, 0.2), 0, 0.515, 0, 0.18);
    cyl(g, 0.02, 0.02, 0.22, steel, -0.76, 0.52, 0); box(g, 0.14, 0.025, 0.03, steel, -0.7, 0.72, 0);
  } else if (type === "toilet") {
    cyl(g, 0.19, 0.14, 0.38, white, 0, 0, 0.06); cyl(g, 0.21, 0.21, 0.035, white, 0, 0.38, 0.07);
    box(g, 0.42, 0.42, 0.18, white, 0, 0.36, -0.23, 0.05); cyl(g, 0.03, 0.03, 0.015, steel, 0, 0.78, -0.23);
  } else if (type === "sink") {
    box(g, 0.8, 0.45, 0.45, wood, 0, 0.32, 0); box(g, 0.01, 0.38, 0.012, dark, 0, 0.36, 0.23, 0);
    box(g, 0.56, 0.12, 0.38, white, 0, 0.77, 0.01, 0.14); box(g, 0.42, 0.012, 0.26, mat(0xbfd8e6, 0.15), 0, 0.885, 0.02, 0.1);
    cyl(g, 0.018, 0.018, 0.16, steel, 0, 0.89, -0.16); box(g, 0.025, 0.02, 0.13, steel, 0, 1.04, -0.11);
    box(g, 0.6, 0.55, 0.025, mat(0xaecbe0, 0.05, 0.7), 0, 1.08, -0.23, 0.01);
  } else if (type === "rug") {
    box(g, 2.2, 0.012, 1.5, mat(0x8a7f9a, 1), 0, 0, 0, 0.06); box(g, 1.9, 0.004, 1.2, mat(0xa79cb4, 1), 0, 0.012, 0, 0.04);
  } else if (type === "plant") {
    cyl(g, 0.16, 0.12, 0.3, mat(0xc9b8a0, 0.8)); const leaf = mat(0x3f7d4e, 0.9);
    [[0, 0.55, 0, 0.19], [-0.1, 0.46, 0.06, 0.13], [0.11, 0.48, -0.05, 0.13], [0.03, 0.72, 0.02, 0.12]].forEach(([x, y, z, r]) => ball(g, r, leaf, x, y, z));
  } else if (type === "washer" || type === "dryer") {
    box(g, 0.6, 0.84, 0.58, white, 0, 0.02, 0, 0.04); legs(0.6, 0.58, 0.02, dark);
    ring(g, 0.19, 0.028, steel, 0, 0.4, 0.3); cyl(g, 0.165, 0.165, 0.012, glass, 0, 0.394, 0.29).rotation.x = Math.PI / 2;
    box(g, 0.19, 0.08, 0.012, mat(0xdcdbd6, 0.4), -0.18, 0.72, 0.292, 0);
    cyl(g, 0.035, 0.035, 0.03, steel, 0.02, 0.73, 0.295).rotation.x = Math.PI / 2;
    led(0.14, 0.06, 0.18, 0.73, 0.292, type === "washer" ? 0x4a9cff : 0xffa040);
    if (type === "dryer") [0, 1, 2, 3].forEach((i) => box(g, 0.34, 0.012, 0.012, dark, 0, 0.07 + i * 0.03, 0.292, 0));
  } else if (type === "dishwasher") {
    box(g, 0.6, 0.84, 0.58, white, 0, 0.02, 0, 0.02); box(g, 0.56, 0.62, 0.014, steel, 0, 0.08, 0.295, 0);
    box(g, 0.4, 0.025, 0.035, dark, 0, 0.66, 0.31); box(g, 0.56, 0.11, 0.012, dark, 0, 0.73, 0.295, 0); led(0.1, 0.035, 0.15, 0.77, 0.303);
  } else if (type === "fridge") {
    box(g, 0.64, 1.55, 0.62, steel, 0, 0, 0, 0.04); box(g, 0.64, 0.012, 0.012, dark, 0, 0.56, 0.312, 0);
    [0.25, 0.85].forEach((y) => box(g, 0.025, 0.28, 0.035, dark, -0.24, y, 0.325)); led(0.12, 0.05, 0.08, 1.25, 0.315, 0x4a9cff);
  } else if (type === "stove") {
    box(g, 0.6, 0.86, 0.6, white, 0, 0, 0, 0.02); box(g, 0.6, 0.02, 0.6, dark, 0, 0.86, 0, 0.01);
    [-0.14, 0.14].forEach((x) => [-0.14, 0.14].forEach((z) => ring(g, 0.085, 0.01, steel, x, 0.885, z).rotation.x = Math.PI / 2));
    box(g, 0.46, 0.36, 0.014, glass, 0, 0.2, 0.3, 0); box(g, 0.44, 0.025, 0.035, steel, 0, 0.62, 0.32); led(0.14, 0.045, 0, 0.74, 0.305, 0xff7040);
    [-0.2, 0.2].forEach((x) => cyl(g, 0.028, 0.028, 0.025, steel, x, 0.748, 0.31).rotation.x = Math.PI / 2);
  } else if (type === "boiler") {
    cyl(g, 0.3, 0.3, 1.1, white, 0, 0.18, 0); ball(g, 0.3, white, 0, 1.28, 0).scale.y = 0.4; legs(0.5, 0.5, 0.2, dark);
    ring(g, 0.07, 0.01, steel, 0, 0.82, 0.305); led(0.14, 0.07, 0, 1.0, 0.3, 0xff7040);
    [[-0.12, 0xd05a4a], [0.12, 0x4a86d0]].forEach(([x, c]) => cyl(g, 0.025, 0.025, 0.22, mat(c, 0.3, 0.6), x, 1.38, 0));
  } else if (type === "tv") {
    box(g, 1.25, 0.72, 0.045, dark, 0, 0.62, 0, 0.012); led(1.18, 0.65, 0, 0.655, 0.022, 0x3a78d0);
    box(g, 0.28, 0.02, 0.18, dark, 0, 0.42, 0); box(g, 0.05, 0.2, 0.03, dark, 0, 0.43, 0);
  } else if (type === "ac") {
    box(g, 0.85, 0.26, 0.2, white, 0, 1.25, 0, 0.06); box(g, 0.72, 0.022, 0.012, dark, 0, 1.28, 0.1, 0); led(0.07, 0.022, 0.28, 1.43, 0.1);
  } else if (type === "curtain") {
    box(g, 1.4, 0.03, 0.04, steel, 0, 1.52, 0);
    for (let i = 0; i < 12; i++) { const side = i < 6 ? -1 : 1; cyl(g, 0.045, 0.055, 1.45, mat(0xc9a98a, 1), side * (0.66 - (i % 6) * 0.055), 0.07, 0); }
  } else if (type === "speaker") {
    cyl(g, 0.11, 0.12, 0.26, dark, 0, 0.55, 0); cyl(g, 0.13, 0.13, 0.55, wood); led(0.07, 0.015, 0, 0.73, 0.116, 0x4a9cff);
  } else if (type === "robot") {
    cyl(g, 0.18, 0.18, 0.08, dark, 0, 0.01, 0); cyl(g, 0.06, 0.06, 0.03, steel, 0, 0.09, -0.03); led(0.05, 0.015, 0, 0.06, 0.181);
  } else if (type === "lamp") {
    cyl(g, 0.13, 0.13, 0.03, steel, 0, 1.72, 0);
    const m = new THREE.MeshStandardMaterial({ color: 0xdad6cc, emissive: 0xffc25c, emissiveIntensity: 0 });
    cyl(g, 0.1, 0.1, 0.02, m, 0, 1.7, 0); glow.push(m);
  } else {
    box(g, 0.28, 0.28, 0.18, white, 0, 0.3, 0, 0.04); led(0.05, 0.05, 0, 0.45, 0.092);
  }
  return { group: g, glow };
}
