/**
 * Мебель и техника: размеры для чертежа и модели для 3D в общем стиле дома.
 * Лицевая сторона смотрит в +z (на чертеже вниз) при повороте 0. Размеры в метрах.
 */
const VERSION = new URL(import.meta.url).search;
export const { FURNITURE, FREE, HUNG, sizeLimits, topAt } = await import(`./catalog.js${VERSION}`);
const { PIECES, custom } = await import(`./pieces.js${VERSION}`);

/** Какую модель рисовать для устройства: по названию, а если оно ничего не говорит, по роли. */
export function modelFor(name, role) {
  const n = String(name || "").toLowerCase();
  if (role === "light") {
    if (/прожектор|фонар|двор|улиц|улич|фасад|сад|террас|крыльц|flood|yard|outdoor/.test(n)) return "flood";
    if (/лестн|stair/.test(n)) return "stairlight";
    if (/трек|track/.test(n)) return "track";
    if (/подсвет|лент|зеркал|рабоч|led|strip/.test(n)) return "strip";
    if (/(^|[^а-яё])бра([^а-яё]|$)|настен|sconce/.test(n)) return "sconce";
    if (/торшер|ночник|настольн|floor lamp/.test(n)) return "floorlamp";
    if (/спот|точечн|spot|downlight/.test(n)) return "spots";
    return "lamp";
  }
  if (role === "remote") return "box";
  if (role === "sensor_leak") return "leak";
  if (role === "sensor_smoke") return "smoke";
  if (role.startsWith("sensor_")) return "sensor";
  if (/звонок|домофон|вызывн|doorbell/.test(n)) return "doorbell";
  if (role === "camera") return "camera";
  if (/микроволн|свч|microwave/.test(n)) return "microwave";
  if (/посудомо|dishwash/.test(n)) return "dishwasher";
  if (/стирал|washer|washing/.test(n)) return "washer";
  if (/сушил|dryer/.test(n) && !/полотенц/.test(n)) return "dryer";
  if (/холодильн|fridge|refrigerat/.test(n)) return "fridge";
  if (/плита|духов|stove|oven/.test(n)) return "stove";
  if (/кот[её]л|furnace/.test(n)) return "furnace";
  if (/бойлер|водонагрев|boiler/.test(n)) return "boiler";
  if (/пылесос|vacuum/.test(n)) return "robot";
  if (role === "cover") return /ворот|калитк|gate|garage/.test(n) ? "gate" : "curtain";
  return { tv: "tv", ac: "ac", media: "speaker", radiator: "radiator", convector: "convector", floor: "thermostat" }[role] || "box";
}

/** Как прибор может выглядеть в 3D: выбирает монтажник, если название ничего не говорит («Розетка 3»). */
export const MODELS = {
  lamp: "Люстра, лампа", spots: "Споты", track: "Трек", strip: "Лента, подсветка", sconce: "Бра", floorlamp: "Торшер, ночник", stairlight: "Подсветка лестницы", flood: "Фонарь во дворе",
  curtain: "Шторы", roller: "Рулонная штора", gate: "Ворота", camera: "Камера", doorbell: "Домофон", tv: "Телевизор", speaker: "Колонка",
  radiator: "Радиатор", convector: "Конвектор", thermostat: "Термостат тёплого пола", fridge: "Холодильник", stove: "Плита", washer: "Стиральная машина", dryer: "Сушильная машина",
  dishwasher: "Посудомойка", microwave: "Микроволновка", boiler: "Бойлер", furnace: "Котёл", robot: "Робот-пылесос", box: "Блок реле на стене",
};
const HEATERS = ["radiator", "convector", "thermostat"], GEAR = ["box", "fridge", "stove", "washer", "dryer", "dishwasher", "microwave", "boiler", "furnace", "robot", "tv", "speaker"];
const CHOICE = { light: ["lamp", "spots", "track", "strip", "sconce", "floorlamp", "stairlight", "flood"], cover: ["curtain", "roller", "gate"], camera: ["camera", "doorbell"], media: ["speaker", "tv"],
  radiator: HEATERS, convector: HEATERS, floor: HEATERS, other: GEAR, fan: GEAR };
/** Из чего выбирать при такой роли. Пусто - выбирать не из чего: датчик выглядит датчиком. */
export const modelsFor = (role) => CHOICE[role] || [];
/** Модель прибора: выбранная вручную, а без неё по названию. place - запись прибора на плане. */
export const modelOf = (place, name, role) => (place?.model && modelsFor(role).includes(place.model) ? place.model : modelFor(name, role));

/** Кисти поверх общего стиля. Всё, кроме создаваемого led(), общее и живёт между показами. */
export function kit(THREE, S) {
  const M = S.M, cache = new Map();
  const once = (key, make) => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); };
  const mat = (color, roughness = 0.75, metalness = 0, env = 0.22) =>
    once(`${color}/${roughness}/${metalness}/${env}`, () => new THREE.MeshStandardMaterial({ color, roughness, metalness, envMapIntensity: env }));
  const gloss = (c) => mat(c, 0.22, 0, 0.7), metal = (c) => mat(c, 0.32, 0.85, 0.8);
  const tone = new THREE.Color();
  /** Ткань: мелкая рябь нитей. */
  const cloth = (hex) => once("cloth" + hex, () => S.surface((g, s) => {
    for (let y = 0; y < s; y += 2) for (let x = 0; x < s; x += 2) {
      g.fillStyle = "#" + tone.set(hex).multiplyScalar(0.8 + Math.random() * 0.4).getHexString(); g.fillRect(x, y, 2, 2);
    }
  }, { size: 256, tile: 0.55, rough: 0.96, env: 0.12 }));
  const grass = (hex) => once("grass" + hex, () => S.surface((g, s) => {
    g.fillStyle = "#" + tone.set(hex).getHexString(); g.fillRect(0, 0, s, s);
    for (let i = 0; i < 22000; i++) { g.fillStyle = "#" + tone.set(hex).multiplyScalar(0.65 + Math.random() * 0.7).getHexString(); g.fillRect(Math.random() * s, Math.random() * s, 3, 3); }
  }, { tile: 3.4, rough: 1, env: 0.05 }));
  const screen = () => once("screen", () => {
    const c = document.createElement("canvas"); c.width = c.height = 256;
    const g = c.getContext("2d"), l = g.createLinearGradient(0, 0, 256, 256);
    l.addColorStop(0, "#1b3a8a"); l.addColorStop(0.55, "#4aa3df"); l.addColorStop(1, "#f2a65a");
    g.fillStyle = l; g.fillRect(0, 0, 256, 256); g.fillStyle = "#12243f"; g.beginPath();
    [[0, 256], [90, 120], [150, 190], [200, 140], [256, 210], [256, 256]].forEach((p) => g.lineTo(...p)); g.fill();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshBasicMaterial({ map: t });
  });
  const add = (g, geo, m, x, y, z) => {
    const o = new THREE.Mesh(S.fit(geo, m), m); o.position.set(x, y, z);
    o.castShadow = o.receiveShadow = !m.transparent && m.isMeshStandardMaterial; g.add(o); return o;
  };
  const bar = (g, w, h, d, m, x = 0, y = 0, z = 0, r = 0) => S.bar(g, w, h, d, m, x, y, z, r);
  const cyl = (g, r1, r2, h, m, x = 0, y = 0, z = 0) => add(g, new THREE.CylinderGeometry(r1, r2, h, 28), m, x, y + h / 2, z);
  const ball = (g, r, m, x, y, z) => add(g, new THREE.IcosahedronGeometry(r, 3), m, x, y, z);
  const ring = (g, r, t, m, x, y, z, flat = false) => { const o = add(g, new THREE.TorusGeometry(r, t, 10, 36), m, x, y, z); if (flat) o.rotation.x = Math.PI / 2; return o; };
  /** Диск лицом вперёд: ручки, стёкла, кнопки. */
  const puck = (g, r, h, m, x, y, z) => S.disc(g, r, h, m, x, y, z);
  const legs = (g, w, d, h, m = M.graphite, y = 0) => [-1, 1].forEach((i) => [-1, 1].forEach((j) => cyl(g, 0.026, 0.018, h, m, i * (w / 2 - 0.07), y, j * (d / 2 - 0.07))));
  const wood = (hex) => once("wood" + hex, () => S.surface(S.veneer(hex), { tile: 0.9, grain: true, rough: 0.5, env: 0.32 }));
  const glass = (hex) => once("glass" + hex, () => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.05, metalness: 0.1, envMapIntensity: 1.2, transparent: true, opacity: 0.38 }));
  /** Материал по названию и цвету. Близкие цвета сводятся вместе, чтобы не плодить текстуры. */
  const paint = (kind, hex) => {
    const c = "#" + [1, 3, 5].map((i) => Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) / 6) * 6).toString(16).padStart(2, "0")).join("");
    return { gloss, wood, cloth, metal, glass, leather: () => mat(c, 0.42, 0, 0.4) }[kind]?.(c) || mat(c, 0.8);
  };
  const base = new Set(Object.values(M)), shared = (m) => base.has(m) || [...cache.values()].includes(m);
  return { shared, paint, THREE, S, M, mat, gloss, metal, cloth, grass, screen, add, bar, cyl, ball, ring, puck, legs };
}

/**
 * Модель мебели или прибора.
 * live    - функции (включён) => показать состояние;
 * flaps   - то, что открывают руками: дверцы, ящики, стулья;
 * wall    - детали, которые висят на стене за предметом (высота растёт вместе со стенами);
 * accent  - отделка стены за предметом: ["slat"|"tile", ширина];
 * width   - ширина, на которую модель собрана: кухня растёт секциями, остальное растягивают снаружи;
 * exact   - модель собрана точно под размер, растягивать её не надо: ножки и подлокотники не плывут.
 */
export function build(k, type, it = {}) {
  const base = sizeLimits(type), own = it.look || {}, size = { w: it.w || base.w0, d: it.d || base.d0, h: own.h || base.h0 }, wish = it.w;
  const { THREE, S, M, mat, gloss, metal, cloth, screen, add, bar, cyl, ball, ring, puck, legs } = k;
  const g = new THREE.Group(), live = [], flaps = [];
  const out = { group: g, live, flaps, wall: null, accent: null };
  const shine = metal(0xdfe4ea), steel = metal(0xc4cad3), body = metal(0xaab1bc), black = gloss(0x1a1e26), dark = gloss(0x14181f),
    white = gloss(0xf6f8fa), seam = mat(0x6c737f), linen = mat(0xf3efe8, 0.9);
  /** Огонёк или экранчик, который горит, пока прибор работает. */
  const led = (parent, w, h, x, y, z, color = 0x5ad0ff, power = 1.8) => {
    const m = new THREE.MeshStandardMaterial({ color: 0x11151b, emissive: color, emissiveIntensity: 0 });
    bar(parent, w, h, 0.005, m, x, y, z).castShadow = false;
    live.push((on) => { m.emissiveIntensity = on ? power : 0; });
  };
  /** Подвижная часть: петля в (x,y,z), внутри свои координаты. zone - где её нажимают. */
  const flap = (x, y, z, prop, axis, to, [w, h, d], [cx, cy, cz], paint, parent = g) => {
    const p = new THREE.Group(); p.position.set(x, y, z); paint(p); parent.add(p);
    flaps.push({ group: p, prop, axis, from: p[prop][axis], to, zone: [w, h, d, cx, cy, cz] }); Object.defineProperty(p.userData, "flap", { value: flaps.at(-1) }); // скрытое поле: userData при копировании пишется в JSON
  };
  /** Полки за дверцей. */
  const shelves = (x, y, z, w, h, n, back = 0xe9eef2) => {
    bar(g, w, h, 0.004, mat(back, 0.6), x, y, z);
    for (let i = 1; i <= n; i++) {
      const at = y + h * i / (n + 1); bar(g, w - 0.02, 0.012, 0.01, mat(0x9aa4af), x, at, z + 0.005);
      [-0.3, 0.05, 0.3].forEach((o, j) => bar(g, w * 0.13, Math.min(0.11, h / (n + 1) * 0.6), 0.006, mat([0xd9a441, 0x4f8f62, 0xb8434a, 0x5b7fb5][(i + j) % 4]), x + o * w * 0.8, at + 0.012, z + 0.006));
    }
  };

  const tools = { ...k, out, live, flap, shelves, led, shine, steel, white };
  if (own.parts || type === "custom") {
    custom(tools, size, own); out.exact = true;
  } else if (PIECES[type]) {
    PIECES[type](tools, size, own); out.exact = true;
  } else if (type === "kitchen") {
    const cab = own.color || own.material ? k.paint(own.material || "gloss", own.color || "#3a4a4c") : gloss(0x3a4a4c), inset = own.color || own.material ? cab : gloss(0x445557), stone = own.color2 ? k.paint("gloss", own.color2) : M.stone, front = 0.3, w = (out.width = wish || 2.4), n = Math.max(1, Math.round(w / 0.6)), each = (w - 0.04) / n, basin = -w / 4;
    bar(g, w, 0.78, 0.6, cab, 0, 0, -0.02, 0.02); bar(g, w - 0.06, 0.07, 0.02, dark, 0, 0.005, front - 0.02); bar(g, w + 0.04, 0.07, 0.66, stone, 0, 0.78, 0, 0.02);
    for (let i = 0; i < n; i++) {
      const x = 0.02 - w / 2 + each * (i + 0.5), s = i < n / 2 ? 1 : -1;
      shelves(x, 0.105, front - 0.017, each - 0.04, 0.47, 1, 0xd7c6a5);
      flap(x - s * (each / 2 - 0.007), 0, front, "rotation", "y", -s * 1.5, [each - 0.02, 0.49, 0.5], [s * (each / 2 - 0.007), 0.34, -0.2], (p) => {
        const c = s * (each / 2 - 0.007);
        bar(p, each - 0.014, 0.49, 0.022, cab, c, 0.095, 0, 0.006); bar(p, each - 0.09, 0.37, 0.008, inset, c, 0.155, 0.012, 0.004);
        bar(p, 0.014, 0.14, 0.02, M.brass, s * (each - 0.06), 0.4, 0.026);
      });
      flap(x, 0, front, "position", "z", front + 0.3, [each - 0.02, 0.2, 0.5], [0, 0.68, -0.2], (p) => {
        bar(p, each - 0.014, 0.16, 0.022, cab, 0, 0.6, 0, 0.006); bar(p, 0.13, 0.014, 0.02, M.brass, 0, 0.672, 0.026);
        bar(p, each - 0.08, 0.012, 0.3, mat(0xb4845a), 0, 0.615, -0.17); [-1, 1].forEach((o) => bar(p, 0.014, 0.09, 0.3, mat(0xb4845a), o * (each / 2 - 0.045), 0.62, -0.17));
      });
    }
    if (own.shape !== "plain") {
      bar(g, 0.55, 0.02, 0.4, metal(0x8d949e), basin, 0.85, 0.02, 0.01); cyl(g, 0.025, 0.025, 0.28, steel, basin, 0.85, -0.22); bar(g, 0.05, 0.04, 0.2, steel, basin, 1.1, -0.13);
      bar(g, 0.3, 0.02, 0.22, M.oak, w * 0.21, 0.85, 0.05, 0.008);
    }
    cyl(g, 0.05, 0.05, 0.16, gloss(0xe8e2d6), w / 2 - 0.25, 0.85, -0.12);
    out.accent = ["splash", w];
  } else if (type === "bath") {
    bar(g, 1.7, 0.12, 0.75, white, 0, 0, 0, 0.05);
    [-1, 1].forEach((o) => { bar(g, 1.7, 0.46, 0.12, white, 0, 0.08, o * 0.315, 0.055); bar(g, 0.13, 0.46, 0.75, white, o * 0.785, 0.08, 0, 0.055); });
    const water = new THREE.MeshStandardMaterial({ color: 0x66b7d9, transparent: true, opacity: 0.6, roughness: 0.05, envMapIntensity: 1 });
    bar(g, 1.46, 0.02, 0.52, water, 0, 0.36, 0);
    cyl(g, 0.026, 0.026, 0.2, shine, -0.8, 0.52, 0); bar(g, 0.2, 0.04, 0.05, shine, -0.72, 0.68, 0, 0.015); [-0.1, 0.1].forEach((z) => cyl(g, 0.026, 0.03, 0.06, shine, -0.79, 0.54, z));
    cyl(g, 0.014, 0.014, 0.88, shine, -0.72, 0.54, -0.33); bar(g, 0.02, 0.02, 0.16, shine, -0.72, 1.4, -0.26); cyl(g, 0.07, 0.05, 0.03, shine, -0.72, 1.37, -0.18);
    out.accent = ["tile", 1.9];
  } else if (type === "toilet") {
    bar(g, 0.42, 0.5, 0.16, white, 0, 0.22, -0.24, 0.05); cyl(g, 0.2, 0.13, 0.34, white, 0, 0, 0.09); cyl(g, 0.21, 0.21, 0.05, white, 0, 0.34, 0.09);
    ring(g, 0.165, 0.032, gloss(0xffffff), 0, 0.405, 0.09, true); cyl(g, 0.13, 0.13, 0.008, mat(0x8fc4da, 0.1), 0, 0.39, 0.09);
    bar(g, 0.38, 0.34, 0.035, white, 0, 0.41, -0.11, 0.015); bar(g, 0.44, 0.04, 0.18, white, 0, 0.71, -0.24, 0.015); cyl(g, 0.032, 0.032, 0.014, shine, 0, 0.75, -0.24);
  } else if (type === "sink") {
    bar(g, 0.8, 0.52, 0.44, M.walnut, 0, 0.12, 0, 0.03); [0.2, 0.42].forEach((y) => { bar(g, 0.74, 0.19, 0.012, M.walnut, 0, y - 0.04, 0.222); bar(g, 0.22, 0.014, 0.02, M.brass, 0, y + 0.09, 0.234); });
    bar(g, 0.56, 0.13, 0.36, white, 0, 0.64, 0, 0.06); ring(g, 0.13, 0.022, gloss(0xffffff), 0, 0.77, 0.02, true); cyl(g, 0.12, 0.12, 0.006, mat(0x9fb6c4, 0.2), 0, 0.765, 0.02);
    cyl(g, 0.022, 0.025, 0.2, shine, 0, 0.76, -0.16); bar(g, 0.035, 0.03, 0.13, shine, 0, 0.94, -0.11);
    const w = (out.wall = new THREE.Group());
    bar(w, 0.6, 0.4, 0.02, M.graphite, 0, 0.9, 0.012, 0.006); bar(w, 0.57, 0.37, 0.006, mat(0xbfd4e4, 0.05, 1, 1.2), 0, 0.915, 0.024).userData.mirror = 1;
    bar(w, 0.26, 0.02, 0.02, M.brass, 0.62, 0.9, 0.05); bar(w, 0.22, 0.34, 0.035, cloth(0xc98f4e), 0.62, 0.57, 0.05, 0.012);
  } else if (type === "hanger") {
    const w = (out.wall = new THREE.Group());
    bar(w, 0.9, 0.1, 0.05, M.walnut, 0, 1.02, 0.025); [-0.3, 0, 0.3].forEach((x) => bar(w, 0.016, 0.03, 0.06, M.brass, x, 1.04, 0.07));
    [[-0.3, 0x3a4148], [0, 0xb08a5c], [0.3, 0x8c5340]].forEach(([x, c]) => bar(w, 0.22, 0.52, 0.1, cloth(c), x, 0.5, 0.08, 0.045));
  } else if (type === "washer" || type === "dryer") {
    const dryer = type === "dryer", f = 0.29, skin = gloss(dryer ? 0xe6eaf0 : 0xf4f6f9);
    bar(g, 0.62, 0.86, 0.58, skin, 0, 0, 0, 0.04); bar(g, 0.59, 0.006, 0.006, seam, 0, 0.7, f - 0.002);
    bar(g, 0.18, 0.09, 0.012, skin, -0.19, 0.735, f, 0.006); bar(g, 0.08, 0.012, 0.008, seam, -0.19, 0.745, f + 0.007);
    puck(g, 0.044, 0.035, shine, 0, 0.78, f + 0.01); bar(g, 0.008, 0.028, 0.006, black, 0, 0.787, f + 0.028);
    bar(g, 0.17, 0.075, 0.01, black, 0.175, 0.742, f, 0.005); led(g, 0.1, 0.035, 0.175, 0.762, f + 0.006, dryer ? 0xffb45a : 0x5ad0ff, 1.6);
    puck(g, 0.225, 0.016, seam, 0, 0.39, f); ring(g, 0.195, 0.03, shine, 0, 0.39, f + 0.014); ring(g, 0.148, 0.015, dark, 0, 0.39, f + 0.024);
    const glass = ball(g, 0.145, mat(dryer ? 0x2a303a : 0x16324f, 0.05, 0.5, 1.3), 0, 0.39, f); glass.scale.z = 0.3; bar(g, 0.03, 0.1, 0.02, shine, 0.2, 0.34, f + 0.034, 0.008);
    if (dryer) for (let i = 0; i < 7; i++) bar(g, 0.03, 0.04, 0.005, seam, -0.15 + i * 0.05, 0.035, f); else bar(g, 0.12, 0.06, 0.006, seam, 0.2, 0.02, f - 0.002, 0.003);
  } else if (type === "dishwasher") {
    // рядом с кухней (shape "built") она встроена: фасад и столешница те же, что у шкафов. Отдельная - стальная с крышкой
    const f = 0.29, built = own.shape === "built", front = !built ? steel : own.color || own.material ? k.paint(own.material || "gloss", own.color || "#3a4a4c") : gloss(0x3a4a4c), slab = !built ? steel : own.color2 ? k.paint("gloss", own.color2) : M.stone;
    bar(g, 0.6, 0.78, 0.56, built ? front : body, 0, 0, 0, 0.012); bar(g, 0.56, 0.06, 0.02, black, 0, 0.01, f - 0.012); shelves(0, 0.1, f - 0.008, 0.54, 0.56, 2, 0x9aa4af);
    bar(g, built ? 0.7 : 0.61, built ? 0.07 : 0.05, built ? 0.66 : 0.59, slab, built ? 0.03 : 0, 0.78, 0, 0.015);
    bar(g, 0.59, 0.075, 0.028, black, 0, 0.7, f, 0.006); bar(g, 0.05, 0.008, 0.004, shine, -0.2, 0.734, f + 0.015);
    led(g, 0.1, 0.03, 0.17, 0.722, f + 0.016, 0x8fe3ff, 1.4);
    flap(0, 0.08, f, "rotation", "x", 1.45, [0.59, 0.7, 0.5], [0, 0.34, -0.22], (p) => { bar(p, 0.59, 0.61, 0.03, front, 0, 0, 0, 0.01); const grip = built ? M.brass : shine; bar(p, 0.4, 0.014, 0.018, grip, 0, 0.55, 0.045); [-0.18, 0.18].forEach((x) => bar(p, 0.014, 0.014, 0.035, grip, x, 0.55, 0.028)); });
  } else if (type === "fridge") {
    const f = 0.3, side = own.hinge === "left" ? -1 : 1;
    bar(g, 0.7, 1.6, 0.58, body, 0, 0, 0, 0.04); shelves(0, 0.08, f - 0.008, 0.62, 0.47, 1); shelves(0, 0.61, f - 0.008, 0.62, 0.95, 3); bar(g, 0.66, 0.05, 0.02, dark, 0, 0.01, f - 0.01);
    [[0.07, 0.5, 0.29, 0.25], [0.59, 0.99, 0.74, 0.55]].forEach(([low, tall, y, h], n) => flap(0.335 * side, 0, f + 0.01, "rotation", "y", (own.swing || 1.7) * side, [0.7, tall, 0.5], [-0.335 * side, low + tall / 2, -0.22], (p) => {
      bar(p, 0.69, tall, 0.05, steel, -0.335 * side, low, 0, 0.016); bar(p, 0.026, h, 0.026, shine, -0.61 * side, y, 0.072, 0.01); [0.02, h - 0.05].forEach((o) => bar(p, 0.02, 0.022, 0.05, shine, -0.61 * side, y + o, 0.048));
      if (n) { bar(p, 0.15, 0.09, 0.008, black, -0.22 * side, 1.36, 0.028, 0.004); led(p, 0.08, 0.022, -0.22 * side, 1.39, 0.034); }
    }));
  } else if (type === "stove") {
    const f = 0.3;
    bar(g, 0.62, 0.83, 0.58, steel, 0, 0, 0, 0.03); bar(g, 0.62, 0.04, 0.6, dark, 0, 0.83, 0, 0.012);
    [[-0.15, -0.14], [0.15, -0.14], [-0.15, 0.14], [0.15, 0.14]].forEach(([x, z]) => { ring(g, 0.095, 0.01, metal(0x777f8a), x, 0.875, z, true); bar(g, 0.2, 0.012, 0.016, black, x, 0.875, z); bar(g, 0.016, 0.012, 0.2, black, x, 0.875, z); });
    shelves(0, 0.15, f - 0.008, 0.48, 0.38, 2, 0x23262c); bar(g, 0.54, 0.09, 0.014, black, 0, 0.62, f); led(g, 0.09, 0.035, 0.19, 0.648, f + 0.008, 0x6dff9a, 1.2);
    [-0.21, -0.12, -0.03, 0.06].forEach((x) => puck(g, 0.026, 0.03, shine, x, 0.665, f + 0.02));
    flap(0, 0.13, f, "rotation", "x", 1.45, [0.56, 0.6, 0.5], [0, 0.28, -0.22], (p) => { bar(p, 0.54, 0.42, 0.025, steel, 0, 0, 0, 0.01); bar(p, 0.4, 0.25, 0.012, black, 0, 0.07, 0.016, 0.005); bar(p, 0.44, 0.025, 0.025, shine, 0, 0.375, 0.05); });
  } else if (type === "boiler") {
    const tank = gloss(0xeef1f5);
    cyl(g, 0.32, 0.32, 1.02, tank, 0, 0.16); const top = ball(g, 0.32, tank, 0, 1.18, 0); top.scale.y = 0.55; legs(g, 0.6, 0.6, 0.18, dark);
    [0.28, 1.08].forEach((y) => ring(g, 0.323, 0.009, shine, 0, y, 0, true));
    [[-0.13, 0xd05a4a], [0.13, 0x4a86d0]].forEach(([x, c]) => { cyl(g, 0.028, 0.028, 0.3, metal(c), x, 1.3); ring(g, 0.055, 0.01, mat(c), x, 1.52, 0, true); });
    puck(g, 0.07, 0.04, mat(0xffffff, 0.5), 0, 0.82, 0.32); ring(g, 0.075, 0.01, shine, 0, 0.82, 0.342); bar(g, 0.01, 0.05, 0.004, mat(0xc0392b), 0, 0.82, 0.345);
    led(g, 0.14, 0.05, 0, 0.98, 0.32, 0xff7a40, 1.8);
  } else if (type === "tv") { // висит на стене, начало координат внизу экрана
    bar(g, 1.25, 0.73, 0.06, dark, 0, 0, 0.05, 0.02); bar(g, 1.25, 0.02, 0.014, shine, 0, 0.006, 0.08, 0.004); bar(g, 0.5, 0.34, 0.03, dark, 0, 0.2, 0.012);
    const m = screen(), o = add(g, new THREE.PlaneGeometry(1.17, 0.65), m, 0, 0.37, 0.0815); live.push((on) => { o.visible = on; });
    out.accent = ["slat", 1.7];
  } else if (type === "ac") {
    bar(g, 1, 0.3, 0.22, gloss(0xf6f8fb), 0, 0, 0.115, 0.08); bar(g, 0.86, 0.07, 0.012, black, 0, 0.03, 0.222); [0, 1, 2].forEach((i) => bar(g, 0.82, 0.007, 0.01, seam, 0, 0.045 + i * 0.02, 0.229));
    bar(g, 0.84, 0.012, 0.08, gloss(0xf6f8fb), 0, 0.012, 0.24).rotation.x = 0.45; bar(g, 0.96, 0.006, 0.006, seam, 0, 0.19, 0.225); led(g, 0.045, 0.03, 0.4, 0.21, 0.227, 0x5ab4ff, 2);
  } else if (type === "radiator") {
    for (let i = 0; i < 9; i++) bar(g, 0.075, 0.5, 0.07, white, -0.36 + i * 0.09, 0.12, 0.07, 0.02);
    [0.16, 0.54].forEach((y) => bar(g, 0.82, 0.04, 0.03, white, 0, y, 0.07)); cyl(g, 0.02, 0.02, 0.09, M.brass, 0.42, 0.1, 0.07);
    led(g, 0.03, 0.012, 0.42, 0.24, 0.095, 0xff7a40, 2); cyl(g, 0.026, 0.026, 0.05, white, 0.42, 0.19, 0.07);
  } else if (type === "convector") { // низкий, вдоль стены, с решёткой сверху
    bar(g, 1.1, 0.24, 0.13, white, 0, 0.06, 0.08, 0.02); for (let i = 0; i < 12; i++) bar(g, 0.06, 0.006, 0.09, seam, -0.495 + i * 0.09, 0.298, 0.08); [-0.4, 0.4].forEach((x) => bar(g, 0.05, 0.06, 0.09, M.graphite, x, 0, 0.08)); led(g, 0.05, 0.012, 0.48, 0.12, 0.147, 0xff7a40, 2);
  } else if (type === "speaker") {
    bar(g, 0.3, 0.5, 0.28, M.walnut, 0, 0, 0, 0.02); cyl(g, 0.1, 0.11, 0.24, cloth(0x33373d), 0, 0.5); ring(g, 0.1, 0.005, M.brass, 0, 0.735, 0, true); led(g, 0.05, 0.01, 0, 0.7, 0.108);
  } else if (type === "robot") {
    bar(g, 0.3, 0.14, 0.1, dark, 0, 0, -0.17, 0.03); cyl(g, 0.17, 0.18, 0.085, gloss(0x2b313c), 0, 0.015, 0.05); cyl(g, 0.06, 0.06, 0.03, gloss(0xdfe5ee), 0, 0.1, 0.05); led(g, 0.06, 0.01, 0, 0.1, 0.16);
  } else if (type === "gate") {
    bar(g, 0.24, 0.6, 0.2, M.graphite, 0, 0, 0, 0.03); bar(g, 0.18, 0.01, 0.205, M.brass, 0, 0.44, 0); led(g, 0.08, 0.02, 0, 0.5, 0.103, 0xffb45a);
  } else if (type === "doorbell") { // вызывная панель домофона: козырёк, глазок, решётка динамика, кнопка с подсветкой
    bar(g, 0.18, 0.37, 0.012, M.brass, 0, -0.005, 0.006, 0.02); bar(g, 0.17, 0.36, 0.034, M.graphite, 0, 0, 0.017, 0.018); bar(g, 0.19, 0.014, 0.07, M.graphite, 0, 0.36, 0.035, 0.005);
    puck(g, 0.036, 0.01, black, 0, 0.29, 0.036); puck(g, 0.017, 0.014, gloss(0x31405c), 0, 0.29, 0.038); [0, 1, 2, 3].forEach((i) => bar(g, 0.08, 0.006, 0.004, black, 0, 0.17 + i * 0.016, 0.035));
    puck(g, 0.036, 0.012, M.brass, 0, 0.085, 0.036); led(g, 0.036, 0.036, 0, 0.067, 0.044, 0x5ad0ff, 2);
  } else if (type === "camera") { // видеокамера на стене
    puck(g, 0.055, 0.03, white, 0, 0, 0.015); bar(g, 0.025, 0.025, 0.08, white, 0, -0.012, 0.06); bar(g, 0.09, 0.08, 0.17, white, 0, -0.075, 0.14, 0.03); puck(g, 0.03, 0.012, black, 0, -0.035, 0.228); led(g, 0.01, 0.01, 0.028, -0.065, 0.228, 0xff4d3d, 2);
  } else if (type === "leak") { // шайба на полу
    cyl(g, 0.075, 0.09, 0.028, white); ring(g, 0.05, 0.004, M.brass, 0, 0.029, 0, true); led(g, 0.03, 0.03, 0, 0.034, 0, 0xff4d3d, 3);
  } else if (type === "sensor") { // на стене
    bar(g, 0.09, 0.09, 0.022, white, 0, -0.045, 0.011, 0.01); bar(g, 0.05, 0.004, 0.003, M.brass, 0, -0.025, 0.023);
  } else if (type === "sconce") {
    const m = new THREE.MeshStandardMaterial({ color: 0xf0e6d2, emissive: 0xffc27a, emissiveIntensity: 0, roughness: 0.8 });
    bar(g, 0.06, 0.2, 0.02, M.brass, 0, -0.1, 0.01, 0.006); cyl(g, 0.075, 0.095, 0.17, m, 0, -0.08, 0.1); live.push((on, k) => { m.emissiveIntensity = on ? 0.9 * k : 0; });
  } else if (type === "floorlamp") {
    const m = new THREE.MeshStandardMaterial({ color: 0xf0e6d2, emissive: 0xffc27a, emissiveIntensity: 0, roughness: 0.8 });
    cyl(g, 0.15, 0.16, 0.02, M.graphite); cyl(g, 0.012, 0.012, 1.1, M.brass, 0, 0.02); cyl(g, 0.15, 0.2, 0.24, m, 0, 1.08); live.push((on, k) => { m.emissiveIntensity = on ? 0.9 * k : 0; });
  } else { // розетка с нагрузкой: щиток на стене
    bar(g, 0.17, 0.17, 0.03, M.graphite, 0, -0.085, 0.015, 0.012); ring(g, 0.05, 0.004, M.brass, 0, 0, 0.031); [-0.028, 0.028].forEach((x) => puck(g, 0.012, 0.008, mat(0x0d0f12), x, 0, 0.031));
    led(g, 0.03, 0.01, 0, -0.07, 0.031, 0x4ade80);
  }
  return out;
}

/** Что висит на стене, на какой высоте низ прибора и поднимается ли он вместе с потолком. */
export const MOUNTED = { tv: 0.55, ac: 1.1, radiator: 0, convector: 0, sensor: 0.86, sconce: 0.95, box: 0.3, doorbell: 0.6, camera: 1.25 };
/** Эти модели 3D только показывает: отключать холодильник или плиту случайным нажатием нельзя. */
export const WATCH_ONLY = ["fridge", "stove", "microwave", "doorbell", "camera"];
