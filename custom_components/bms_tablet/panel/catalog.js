/**
 * Каталог предметов: названия, размеры, формы и отделка. Только данные и расчёты, без рисования:
 * им пользуются чертёж, 3D и задание для ИИ.
 *
 * Предмет на плане: {type, x, y, rot, w?, d?, name?, look?}
 * look: {h?, shape?, color?, color2?, material?, parts?} - вид с фото; чего нет, то обычное.
 * parts: [{s, x, y, z, w, h, d, a?, c, m}] - предмет, собранный из деталей. Всё в долях размера предмета:
 *   x, z - центр детали (0 посередине, x вправо, z к лицу), y - её низ, a - ось цилиндра.
 */
const VERSION = new URL(import.meta.url).search;
const G = await import(`./plan-geo.js${VERSION}`);

const cm = (v) => Math.round(v * 100) / 100, clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** [название, ширина, глубина, [ширина от, до, глубина от, до, высота, от, до]] */
export const FURNITURE = {
  bed: ["Кровать", 1.7, 2.1, [0.6, 2.6, 1.1, 2.6, 0.9, 0.4, 1.8]],
  nightstand: ["Прикроватная тумба", 0.45, 0.42, [0.25, 0.9, 0.2, 0.7, 0.42, 0.25, 0.9]],
  sofa: ["Диван", 2.2, 0.95, [1, 6, 0.6, 4, 0.9, 0.55, 1.4]],
  armchair: ["Кресло", 0.9, 0.9, [0.55, 1.5, 0.55, 1.5, 0.9, 0.6, 1.4]],
  chair: ["Стул", 0.45, 0.5, [0.3, 0.8, 0.3, 0.8, 0.9, 0.4, 1.4]],
  coffee: ["Журнальный стол", 1.1, 0.6, [0.3, 2.2, 0.3, 1.8, 0.4, 0.2, 0.7]],
  dining: ["Обеденный стол", 1.5, 1.5, [0.6, 6, 0.55, 4, 0.76, 0.6, 1.1]],
  desk: ["Письменный стол", 1.2, 0.6, [0.6, 4, 0.35, 1.2, 0.75, 0.6, 1.2]],
  wardrobe: ["Шкаф", 1.6, 0.6, [0.4, 7, 0.25, 1.2, 2.1, 0.8, 2.7]],
  shelf: ["Стеллаж", 0.9, 0.35, [0.25, 6, 0.15, 0.8, 1.8, 0.4, 2.7]],
  dresser: ["Комод", 1.2, 0.45, [0.3, 4, 0.25, 0.8, 0.85, 0.4, 1.6]],
  tvstand: ["Тумба под ТВ", 1.6, 0.42, [0.5, 5, 0.2, 0.8, 0.45, 0.2, 0.9]],
  kitchen: ["Кухонный гарнитур", 2.4, 0.65, [0.6, 9, 0.45, 1.2, 0.85, 0.8, 0.95]],
  bath: ["Ванна", 1.7, 0.75, [1, 2.4, 0.55, 1.8, 0.54, 0.4, 0.8]],
  shower: ["Душевая", 0.9, 0.9, [0.6, 2.4, 0.6, 1.8, 2, 1.6, 2.3]],
  toilet: ["Унитаз", 0.45, 0.66, [0.3, 0.6, 0.4, 0.85, 0.75, 0.35, 1.1]],
  sink: ["Раковина", 0.8, 0.48, [0.3, 2.4, 0.25, 0.75, 0.77, 0.7, 1]],
  hanger: ["Вешалка", 0.9, 0.25, [0.3, 3, 0.1, 0.6, 1.1, 1, 1.9]],
  rug: ["Ковёр", 2.2, 1.5, [0.4, 9, 0.4, 9, 0.01, 0.005, 0.06]],
  plant: ["Растение", 0.45, 0.45, [0.15, 1.6, 0.15, 1.6, 0.9, 0.2, 2.4]],
  fridge: ["Холодильник", 0.7, 0.65, [0.45, 1.3, 0.45, 0.95, 1.6, 0.8, 2.2]],
  stove: ["Плита", 0.6, 0.6, [0.4, 1.2, 0.45, 0.8, 0.88, 0.8, 1]],
  washer: ["Стиральная машина", 0.6, 0.6, [0.4, 0.8, 0.35, 0.8, 0.86, 0.6, 1.1]],
  dishwasher: ["Посудомойка", 0.6, 0.6, [0.4, 0.8, 0.45, 0.8, 0.83, 0.45, 1]],
  dryer: ["Сушильная машина", 0.6, 0.6, [0.4, 0.8, 0.35, 0.8, 0.86, 0.6, 1.1]],
  boiler: ["Бойлер", 0.65, 0.65, [0.3, 1, 0.3, 1, 1.6, 0.6, 2.2]],
  tv: ["Телевизор", 1.25, 0.1, [0.5, 2.4, 0.1, 0.2, 0.73, 0.3, 1.4]],
  ac: ["Кондиционер", 1, 0.25, [0.6, 1.4, 0.15, 0.4, 0.3, 0.2, 0.5]],
  radiator: ["Радиатор", 0.9, 0.15, [0.3, 2.5, 0.1, 0.3, 0.62, 0.2, 2]],
  picture: ["Картина", 0.6, 0.1, [0.15, 3, 0.1, 0.1, 0.5, 0.15, 1.2]],
  mirror: ["Зеркало", 0.6, 0.1, [0.2, 3, 0.1, 0.1, 0.8, 0.2, 1.25]],
  towel: ["Полотенце", 0.4, 0.1, [0.2, 1.2, 0.1, 0.1, 0.45, 0.2, 0.9]],
  basket: ["Корзина для белья", 0.42, 0.42, [0.25, 0.8, 0.25, 0.8, 0.5, 0.25, 0.9]],
  furnace: ["Котёл", 0.6, 0.35, [0.35, 1.2, 0.25, 0.7, 1.4, 1, 2.2]],
  microwave: ["Микроволновка", 0.5, 0.36, [0.35, 0.7, 0.25, 0.5, 0.29, 0.2, 0.45]],
  panel: ["Электрощиток", 0.5, 0.15, [0.2, 1.2, 0.1, 0.3, 0.7, 0.25, 1.2]],
  car: ["Машина", 1.81, 4.51, [1.4, 2.6, 2.6, 6.5, 1.27, 1.1, 2.4]],
  custom: ["Свой предмет", 1, 0.6, [0.1, 9, 0.1, 9, 0.8, 0.02, 2.7]],
};

/** Отделка комнаты: из чего пол и стены. Рисунки в house-style.js. */
export const FLOORS = { parquet: "Паркет ёлочкой", plank: "Доска, ламинат", tile: "Плитка", stone: "Камень, керамогранит", terrazzo: "Терраццо", carpet: "Ковролин", concrete: "Бетон, наливной" };
export const WALLS = { paint: "Краска", wallpaper: "Обои", wood: "Дерево", slat: "Рейки", tile: "Плитка", stone: "Камень", brick: "Кирпич", concrete: "Бетон" };
export const MATERIALS = { matte: "Матовый", gloss: "Глянец", wood: "Дерево", cloth: "Ткань", leather: "Кожа", metal: "Металл", glass: "Стекло" };
const ROUND = { rect: "Прямоугольный", round: "Круглый" };
/** Что меняется по фото: [название, материал, цвет] основного и второго тона, формы предмета. */
export const LOOKS = {
  bed: { main: ["Каркас", "cloth", "#8b7a66"], extra: ["Покрывало", "#5c7178"] },
  nightstand: { main: ["Корпус", "wood", "#4f3524"], extra: ["Фасад", "#7a5236"] },
  sofa: { main: ["Обивка", "cloth", "#5b6a6d"], extra: ["Подушки", "#c98f4e"], shapes: { straight: "Прямой", left: "Угол слева", right: "Угол справа" } },
  armchair: { main: ["Обивка", "cloth", "#7a4b3a"] },
  chair: { main: ["Сиденье", "cloth", "#8b7a66"], extra: ["Ножки", "#2b2e33"] },
  coffee: { main: ["Столешница", "wood", "#7a5236"], extra: ["Ножки", "#2b2e33"], shapes: ROUND },
  dining: { main: ["Столешница", "wood", "#b58a5a"], extra: ["Стулья", "#b58a5a"], shapes: ROUND },
  desk: { main: ["Столешница", "wood", "#b58a5a"], extra: ["Ножки и тумба", "#2b2e33"] },
  wardrobe: { main: ["Фасад", "wood", "#7a5236"], extra: ["Корпус", "#4f3524"], shapes: { doors: "Распашной", sliding: "Купе", mirror: "Купе с зеркалом" } },
  shelf: { main: ["Полки", "wood", "#7a5236"], extra: ["Задняя стенка", "#4f3524"] },
  dresser: { main: ["Ящики", "wood", "#7a5236"], extra: ["Корпус", "#4f3524"] },
  tvstand: { main: ["Фасад", "wood", "#7a5236"], extra: ["Корпус", "#4f3524"] },
  kitchen: { main: ["Фасад", "gloss", "#3a4a4c"], extra: ["Столешница", "#b9b4aa"], shapes: { sink: "С мойкой", plain: "Без мойки" } },
  shower: { main: ["Поддон", "gloss", "#f6f8fa"], extra: ["Профиль", "#c4cad3"] },
  rug: { main: ["Ворс", "cloth", "#b7a78d"], extra: ["Кайма", "#7a6a55"], shapes: ROUND },
  plant: { main: ["Горшок", "matte", "#24272c"], extra: ["Листва", "#2f7a45"] },
  towel: { main: ["Ткань", "cloth", "#c98f4e"] },
  basket: { main: ["Корзина", "cloth", "#caa978"], extra: ["Бельё", "#d9e2ea"] },
  car: { main: ["Кузов", "gloss", "#b44a18"], extra: ["Диски", "#b4b9bf"] },
  custom: { main: ["Цвет", "matte", "#a89d8c"] },
};

/** К стене спиной не ставят. */
export const FREE = ["stairs", "rug", "coffee", "dining", "plant", "car"];

/** Висит на стене и на полу места не занимает. */
export const HUNG = ["picture", "mirror", "towel", "panel", "tv", "ac"];
/** Мебель, которую можно связать с прибором Home Assistant: техника и то, что нарисовали сами (аквариум, камин). */
export const LINKED = ["fridge", "stove", "washer", "dishwasher", "dryer", "boiler", "tv", "ac", "radiator", "furnace", "microwave", "panel", "car", "custom"];
/** На чём стоит мелкая техника: высота верха. */
const TOPS = ["kitchen", "dresser", "desk", "tvstand", "nightstand", "dining", "coffee"];
export function topAt(items, p) {
  let top = 0;
  for (const it of items) {
    if (!TOPS.includes(it.type)) continue;
    const l = sizeLimits(it.type), a = (it.rot || 0) * Math.PI / 180, x = p.x - it.x, y = p.y - it.y;
    if (Math.abs(x * Math.cos(a) + y * Math.sin(a)) <= (it.w || l.w0) / 2 && Math.abs(-x * Math.sin(a) + y * Math.cos(a)) <= (it.d || l.d0) / 2) top = Math.max(top, it.look?.h || l.h0);
  }
  return top;
}

/** Обычный размер предмета и пределы. */
export function sizeLimits(type) {
  const [, w, d, [minW, maxW, minD, maxD, h, minH, maxH]] = FURNITURE[type] || FURNITURE.custom;
  return { w0: w, d0: d, h0: h, minW, maxW, minD, maxD, minH, maxH };
}
export const isCorner = (it) => it.type === "sofa" && ["left", "right"].includes(it.look?.shape);
/** Глубина сиденья и ширина длинной части углового дивана. */
export const cornerOf = (w, d) => ({ seat: Math.min(0.98, d * 0.62), long: Math.min(1.02, w * 0.45) });

/** Чем предмет занимает пол: угловой диван - два прямоугольника, внутри угла свободно. */
export function solids(it, w, d) {
  if (HUNG.includes(it.type) || it.type === "microwave" || it.type === "radiator") return [];
  if (!isCorner(it)) return [G.footprint(it, w, d)];
  const { seat, long } = cornerOf(w, d), side = it.look.shape === "left" ? -1 : 1, a = (it.rot || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  const part = (x, z, pw, pd) => G.footprint({ rot: it.rot, x: it.x + x * c - z * s, y: it.y + x * s + z * c }, pw, pd);
  return [part(0, (seat - d) / 2, w, seat), part(side * (w - long) / 2, 0, long, d)];
}

// ---------- название -> предмет ----------
const NAMES = [
  [/картин|постер|плакат|фотограф/, "picture"], [/микроволн|свч/, "microwave"], [/полотенце($|[^а-я])/, "towel"], [/корзин/, "basket"],
  [/кот[её]л/, "furnace"], [/щит(ок|$|[^а-я])/, "panel"], [/^[^а-я]*(большое |круглое |настенное )?зеркало/, "mirror"],
  [/бегов|велотрен|тренаж|пиани|рояль|камин|аквариум/, "custom"],
  [/углов.*(диван|соф)|(диван|соф).*углов/, "sofa", { shape: "right" }], [/диван|соф[аыу]|тахт|кушетк|оттоман/, "sofa"],
  [/(офисн|компьютерн|рабоч|игров).*(кресл|стул)|(^|[^а-я])стул|табурет/, "chair"], [/кресл|пуф/, "armchair"],
  [/журнальн|кофейн|приставн/, "coffee"], [/(письмен|рабоч|компьютер|туалетн|школьн).*стол|парт[аы]($|[^а-я])|трюмо/, "desk"],
  [/кругл.*(^|[^а-я])стол($|[^ье])|стол.*кругл/, "dining", { shape: "round" }], [/(^|[^а-я])стол(а|ик|ы|$|[^а-я])/, "dining"],
  [/прикроват|ночн.*(тумб|столик)/, "nightstand"], [/тумб.*(тв|телев|tv)|тв.?тумб|(тв|tv).?зон/, "tvstand"],
  [/купе.*зеркал|зеркал.*купе/, "wardrobe", { shape: "mirror" }], [/купе/, "wardrobe", { shape: "sliding" }],
  [/стеллаж|книжн|полк[аи]|полочк|этажерк/, "shelf"], [/комод|тумб|буфет|сервант|консол/, "dresser"], [/шкаф|гардероб|пенал/, "wardrobe"],
  [/холодильн|морозил/, "fridge"], [/посудомо/, "dishwasher"], [/стирал/, "washer"], [/сушил(?!.*полотен)|сушк/, "dryer"], [/бойлер|водонагр/, "boiler"], [/телевиз|(^|[^а-яa-z])(тв|tv)($|[^а-яa-z])/, "tv"], [/кондиц|сплит/, "ac"], [/радиатор|батаре/, "radiator"], [/(^|[^а-я])(авто($|[^а-я])|автомоб|машин[аы]($|[^а-я])|легков|внедорожник|электромобил)/, "car"], [/плита|духов|варочн/, "stove"],
  [/кухн|гарнитур|столешн|кухон/, "kitchen"], [/душ/, "shower"], [/унитаз|туалет|биде/, "toilet"], [/раковин|умывальн|мойдодыр/, "sink"], [/ванн/, "bath"],
  [/вешал|крючк/, "hanger"], [/кругл.*(ков[её]?р|палас)|ков[её]?р.*кругл/, "rug", { shape: "round" }], [/ков[её]?р|ковр|палас|циновк/, "rug"],
  [/растен|цвет(ок|ы)|пальм|фикус|монстер|кактус/, "plant"], [/кроват|матрас|матрац/, "bed"],
];
const plain = (v) => String(v ?? "").trim().toLowerCase().replace(/\s+/g, " ");

/** Что имел в виду человек: {type, look?}. Незнакомое слово - свой предмет. */
export function guess(name) {
  const n = plain(name); if (!n) return null;
  const same = Object.entries(FURNITURE).find(([, [title]]) => plain(title) === n); if (same) return { type: same[0] };
  const hit = NAMES.find(([re]) => re.test(n));
  return hit ? { type: hit[1], ...(hit[2] ? { look: { ...hit[2] } } : {}) } : { type: "custom" };
}

/** Насколько размер w x d не похож на обычный для предмета: 0 - совпал, без разницы, какой стороной. */
function strange(type, w, d) {
  const s = sizeLimits(type), over = (v, a, b) => (v < a ? a / v - 1 : v > b ? v / b - 1 : 0);
  const way = (a, b) => Math.abs(Math.log(a / s.w0)) + Math.abs(Math.log(b / s.d0)) + 4 * (over(a, s.minW, s.maxW) + over(b, s.minD, s.maxD));
  return Math.min(way(w, d), way(d, w));
}
/** Подсказки: по набранным буквам, а пока их нет, по размеру области. */
export function suggest(query, area) {
  const q = plain(query), found = q ? guess(q).type : null, all = Object.keys(FURNITURE).filter((t) => t !== "custom");
  if (!q) return area ? all.sort((a, b) => strange(a, area.w, area.h) - strange(b, area.w, area.h)).slice(0, 8) : all;
  const near = all.filter((t) => plain(FURNITURE[t][0]).split(" ").some((word) => word.startsWith(q)));
  return [...new Set([...(found && found !== "custom" ? [found] : []), ...near])];
}

// ---------- область -> место ----------
/**
 * Ставит предмет в обведённую область {x, y, w, h}: спиной к ближней стене, длинной стороной вдоль неё.
 * Возвращает {type, x, y, rot, w?, d?, look?}. usual - область только указали, размер взять обычный.
 */
export function fitTo(rooms, area, type, look = null, usual = false) {
  const s = sizeLimits(type), at = { x: area.x + area.w / 2, y: area.y + area.h / 2 }, ri = G.roomAt(rooms, at.x, at.y), walls = ri >= 0 ? G.edges(rooms[ri]) : [];
  const free = FREE.includes(type), aw = usual ? s.w0 : area.w, ah = usual ? s.d0 : area.h; let best = null;
  /** Расстояние от стороны области до стены в направлении n (от предмета к стене). */
  const gap = (n, half) => { let min = 9; for (const e of walls) { if (e.n.x * n.x + e.n.y * n.y > -0.97) continue; const v = { x: at.x - e.a.x, y: at.y - e.a.y }, t = v.x * e.u.x + v.y * e.u.y; if (t > 0 && t < e.len) min = Math.min(min, v.x * e.n.x + v.y * e.n.y - half - G.WALL / 2); } return min; };
  for (const rot of free || type === "chair" && walls.length === 0 ? [0, 90] : [0, 90, 180, 270]) {
    const side = rot % 180 !== 0, w = usual ? aw : side ? ah : aw, d = usual ? ah : side ? aw : ah, a = rot * Math.PI / 180, back = { x: Math.sin(a), y: -Math.cos(a) };
    const over = (v, lo, hi) => (v < lo ? lo - v : v > hi ? v - hi : 0), corner = type === "sofa" && w >= 1.7 && d >= 1.35;
    let cost = usual ? 0 : 3 * (over(w, s.minW, s.maxW) + over(d, s.minD, s.maxD)) + (corner ? (w < d ? 0.5 : 0.1) : 0.6 * Math.abs(Math.log(w / d / (s.w0 / s.d0))));
    if (type === "dining" && w < d) cost += 0.01; // стулья вдоль длинных сторон
    if (!free) cost += Math.min(1, Math.max(0, gap(back, d / 2))) * 1.2;
    if (!best || cost < best.cost - 1e-6) best = { cost, rot, w, d, corner: corner && !usual };
  }
  const it = { type, x: cm(at.x), y: cm(at.y), rot: best.rot }, w = cm(clamp(best.w, s.minW, s.maxW)), d = cm(clamp(best.d, s.minD, s.maxD)); let own = look ? { ...look } : null;
  if (type === "sofa" && !own?.parts) {
    // глубокая область - это угловой диван, длинная часть у стены
    const bent = ["left", "right"].includes(own?.shape);
    if (best.corner || bent) { const a = best.rot * Math.PI / 180, right = { x: Math.cos(a), y: Math.sin(a) }, r = gap(right, w / 2), l = gap({ x: -right.x, y: -right.y }, w / 2); own = { ...own, shape: Math.abs(l - r) < 0.05 ? (bent ? own.shape : "right") : l < r ? "left" : "right" }; }
  }
  if (own && isCorner({ type, look: own }) && usual) { it.w = 2.6; it.d = 1.7; } else { if (Math.abs(w - s.w0) > 0.005) it.w = w; if (Math.abs(d - s.d0) > 0.005) it.d = d; }
  if (own && Object.keys(own).length) it.look = own;
  // почти у стены - значит у стены
  if (!free && ri >= 0) { const a = best.rot * Math.PI / 180, back = { x: Math.sin(a), y: -Math.cos(a) }, g = gap(back, (it.d || s.d0) / 2); if (g > -0.6 && g < (usual ? 0.5 : 0.25)) { it.x = cm(it.x + back.x * (g - 0.01)); it.y = cm(it.y + back.y * (g - 0.01)); } }
  return it;
}

// ---------- вид с фото ----------
const num = (v) => (typeof v === "string" && v.trim() ? Number(v.replace(",", ".")) : typeof v === "number" ? v : NaN), r3 = (v) => Math.round(v * 1000) / 1000;
const hex = (v) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(v ?? "").trim()); return m ? "#" + m[1].toLowerCase() : null; };
export const MAX_PARTS = 60;

/** Вид предмета из ответа ИИ. size - размер предмета в метрах: детали приходят в метрах, хранятся в долях. */
export function readLook(type, o, size) {
  const lim = sizeLimits(type), spec = LOOKS[type] || {}, look = {}, h = num(o?.height);
  if (h > 0) look.h = cm(clamp(h, lim.minH, lim.maxH));
  if (typeof o?.shape === "string" && spec.shapes?.[o.shape] && o.shape !== Object.keys(spec.shapes)[0]) look.shape = o.shape;
  if (spec.main && hex(o?.color)) look.color = hex(o.color);
  if (spec.extra && hex(o?.color2)) look.color2 = hex(o.color2);
  if (spec.main && Object.hasOwn(MATERIALS, o?.material) && o.material !== spec.main[1]) look.material = o.material;
  const list = (Array.isArray(o?.parts) ? o.parts : []).slice(0, MAX_PARTS).map((p) => ({ s: { box: "box", cylinder: "cyl", ball: "ball" }[p?.shape], ...Object.fromEntries(["x", "y", "z", "width", "height", "depth"].map((k) => [k, num(p?.[k])])),
    a: ["x", "z"].includes(p?.axis) ? p.axis : null, c: hex(p?.color) || "#a89d8c", m: Object.hasOwn(MATERIALS, p?.material) ? p.material : "matte" }))
    .filter((p) => p.s && [p.x, p.y, p.z, p.width, p.height, p.depth].every((v) => Number.isFinite(v) && Math.abs(v) < 20) && p.width > 0 && p.height > 0 && p.depth > 0);
  if (list.length) {
    const edge = (at, len) => Math.max(...list.map((p) => Math.abs(p[at]) + p[len] / 2)) * 2, top = Math.max(...list.map((p) => p.y + p.height));
    look.h = cm(clamp(h > 0 ? Math.max(h, top) : top, lim.minH, lim.maxH));
    // детали вышли за размер предмета - ИИ ошибся масштабом, поджимаем целиком
    const W = Math.max(size.w, edge("x", "width")), D = Math.max(size.d, edge("z", "depth")), T = Math.max(look.h, top), part = (v) => Math.max(0.002, r3(v));
    look.parts = list.map((p) => ({ s: p.s, x: r3(p.x / W), y: Math.max(0, r3(p.y / T)), z: r3(p.z / D), w: part(p.width / W), h: part(p.height / T), d: part(p.depth / D), ...(p.a && p.s === "cyl" ? { a: p.a } : {}), c: p.c, m: p.m }));
  }
  return Object.keys(look).length ? look : null;
}
/** Имя, которым подписан предмет. */
export const callOf = (it) => it.name || FURNITURE[it.type]?.[0] || it.type;
