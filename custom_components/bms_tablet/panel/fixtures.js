/**
 * Инженерия дома: розетки, выключатели, свет, шторы, климат, датчики. Только данные и расчёты.
 * Это то, что заложено в проекте. Вещь видна в 3D сразу, а управлять ею можно, когда за ней стоит прибор Home Assistant.
 *
 * Запись на этаже (floor.fixtures): {type, x, y, rot?, w?, d?, h?, name?, entity?, group?, smart?, more?, ports?, keys?, kind?, ip?}
 *   h     - высота над полом в метрах; чего нет, то обычное для вида.
 *   more  - остальные части той же группы: споты одной линии, вторая ниша. [{x, y, rot?, w?}]
 *   group - связь: у ламп номер группы света, у кассеты и её пульта или у конвектора и его термостата общее имя.
 *   keys  - клавиши выключателя: какие группы включает каждая. [["4"], ["5", "6"]]
 *   ports - посты розетки по порядку: p - 220 В, u - 220 В с USB, l - интернет, t - антенна.
 *   smart - должна ли вещь быть в Home Assistant, если это не так, как обычно для её вида.
 */
const VERSION = new URL(import.meta.url).search;
const G = await import(`./plan-geo.js${VERSION}`);

const cm = (v) => Math.round(v * 100) / 100, clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/**
 * at: wall - на стене, ceiling - на потолке, floor - на полу, window - у окна, opening - у двери или окна.
 * w: [обычная ширина, от, до], d: глубина. line - вещь это отрезок. roles - чем она бывает в Home Assistant.
 * model - на что похожа среди приборов, см. furniture.js. smart - в проекте умного дома её ждут в Home Assistant.
 */
export const FIXTURES = {
  spots: { title: "Споты", at: "ceiling", h: 3, roles: ["light"], model: "spots", smart: true, many: true },
  track: { title: "Трек", at: "ceiling", h: 3, w: [2, 0.4, 20], line: true, roles: ["light"], model: "track", smart: true, many: true },
  strip: { title: "Подсветка, лента", at: "any", h: 2.9, w: [2, 0.2, 20], line: true, roles: ["light"], model: "strip", smart: true, many: true },
  lamp: { title: "Люстра, подвес", at: "ceiling", h: 3, roles: ["light"], model: "lamp", smart: true, many: true },
  linear: { title: "Линейный подвес", at: "ceiling", h: 1.6, w: [1.5, 0.4, 5], line: true, roles: ["light"], model: "lamp", smart: true, many: true },
  lightbox: { title: "Световая панель", at: "ceiling", h: 3, w: [1, 0.3, 6], d: [1, 0.3, 6], roles: ["light"], model: "lamp", smart: true },
  sconce: { title: "Бра", at: "wall", h: 1.5, roles: ["light"], model: "sconce", smart: true, many: true },
  floorlamp: { title: "Торшер, ночник", at: "floor", h: 0, roles: ["light"], model: "floorlamp", smart: true },
  curtain: { title: "Шторы", at: "window", h: 3, w: [2, 0.4, 12], roles: ["cover"], model: "curtain", smart: true },
  tulle: { title: "Тюль", at: "window", h: 3, w: [2, 0.4, 12], roles: ["cover"], model: "curtain", smart: true },
  roller: { title: "Рулонная штора", at: "window", h: 3, w: [1.2, 0.3, 6], roles: ["cover"], model: "roller", smart: true },
  cassette: { title: "Потолочный кондиционер", at: "ceiling", h: 3, w: [1.2, 0.5, 1.8], d: [0.46, 0.3, 1], roles: ["ac"], model: "ac", smart: true },
  trench: { title: "Конвектор в полу", at: "floor", h: 0, w: [1.6, 0.4, 6], d: [0.2, 0.12, 0.5], line: true, roles: ["convector", "radiator", "floor"], model: "convector", smart: true, many: true },
  thermostat: { title: "Термостат", at: "wall", h: 1.35, roles: ["floor", "convector", "radiator", "ac"], model: "thermostat", smart: true },
  fan: { title: "Вытяжной вентилятор", at: "ceiling", h: 3, roles: ["fan", "other"], model: "box", smart: true },
  towelrail: { title: "Полотенцесушитель", at: "wall", h: 0.7, w: [0.5, 0.3, 1.2], roles: ["other", "radiator", "fan"], model: "box", smart: false },
  hood: { title: "Кухонная вытяжка", at: "wall", h: 1.6, w: [0.6, 0.4, 1.2], d: [0.4, 0.2, 0.7], roles: ["fan", "other"], model: "box", smart: false },
  socket: { title: "Розетка", at: "wall", h: 0.3, roles: ["other"], model: "box", smart: false },
  switch: { title: "Выключатель", at: "wall", h: 1, roles: [], model: "box", smart: false },
  intercom: { title: "Экран домофона", at: "wall", h: 1.5, roles: ["camera"], model: "doorbell", smart: false },
  router: { title: "Роутер", at: "wall", h: 2.2, roles: [], model: "box", smart: false },
  valve: { title: "Кран защиты от протечек", at: "wall", h: 0.3, roles: ["other"], model: "box", smart: true },
  leak: { title: "Датчик протечки", at: "floor", h: 0, roles: ["sensor_leak"], model: "leak", smart: true },
  smoke: { title: "Датчик дыма", at: "ceiling", h: 3, roles: ["sensor_smoke"], model: "smoke", smart: true },
  motion: { title: "Датчик движения", at: "wall", h: 2.2, roles: ["sensor_motion"], model: "sensor", smart: true },
  contact: { title: "Датчик открытия", at: "opening", h: 2, roles: ["sensor_contact"], model: "sensor", smart: true },
  climate: { title: "Датчик температуры и влажности", at: "wall", h: 1.4, roles: ["sensor_air_temp", "sensor_humidity"], model: "sensor", smart: true },
};
export const LIGHTS = Object.keys(FIXTURES).filter((t) => FIXTURES[t].roles[0] === "light");
export const PORTS = { p: "220 В", u: "220 В и USB", l: "интернет", t: "антенна" };
export const SWITCHES = { pass: "Проходной", dimmer: "Диммер", master: "Мастер-выключатель", touch: "Сенсорный" };
/** По разделам: так их выбирают в редакторе. */
export const SHELVES = { "Свет": LIGHTS, "Шторы": ["curtain", "tulle", "roller"], "Климат": ["cassette", "trench", "thermostat", "fan", "towelrail", "hood"], "Розетки и выключатели": ["socket", "switch", "router", "intercom"], "Датчики и защита": ["leak", "valve", "smoke", "motion", "contact", "climate"] };

export const heightOf = (f) => f.h ?? FIXTURES[f.type].h;
/** Все части вещи: сама и остальные из группы. */
export const bodies = (f) => [f, ...(f.more || [])].map((b) => ({ x: b.x, y: b.y, rot: b.rot || 0, w: b.w || FIXTURES[f.type].w?.[0] || 0, d: f.d || FIXTURES[f.type].d?.[0] || 0 }));
/** Концы отрезка: лента, трек, конвектор. */
export const endsOf = (b) => { const a = (b.rot || 0) * Math.PI / 180, x = Math.cos(a) * b.w / 2, y = Math.sin(a) * b.w / 2; return [{ x: b.x - x, y: b.y - y }, { x: b.x + x, y: b.y + y }]; };
export const fixName = (f) => f.name || FIXTURES[f.type].title;
/** Одной строкой: «Розетка 2 x 220 В, интернет, 0,3 м от пола». */
export function describeFix(f) {
  const F = FIXTURES[f.type], out = [], n = 1 + (f.more?.length || 0), num = (v) => String(cm(v)).replace(".", ",");
  if (f.type === "socket") { const count = new Map(); for (const p of f.ports || "p") count.set(p, (count.get(p) || 0) + 1); out.push([...count].map(([p, c]) => `${c > 1 ? `${c} × ` : ""}${PORTS[p]}`).join(", ")); if (f.ip) out.push("влагозащита"); }
  if (f.type === "switch") { const k = f.keys?.length || 1; out.push(`${k} ${k === 1 ? "клавиша" : k < 5 ? "клавиши" : "клавиш"}`); if (f.kind) out.push(SWITCHES[f.kind].toLowerCase()); const on = (f.keys || []).flat(); if (on.length) out.push(`группы ${on.join(", ")}`); }
  if (F.many && n > 1) out.push(F.line ? `участков ${n}` : `точек ${n}`);
  if (F.line || F.w) { const w = bodies(f).reduce((s, b) => s + b.w, 0); if (w) out.push(`${num(w)} м`); }
  if (f.group && f.type !== "switch") out.push(`группа ${f.group}`);
  if (["wall", "any"].includes(F.at)) out.push(`${num(heightOf(f))} м от пола`);
  return out.join(", ");
}

/** Ждут ли вещь в Home Assistant. Пульт кондиционера и термостат конвектора - часть самого прибора, их отдельно не ждут. */
export function expected(f, all = []) {
  if (f.smart != null) return f.smart;
  if (f.type === "thermostat" && f.group && all.some((o) => o !== f && o.group === f.group && ["cassette", "trench"].includes(o.type))) return false;
  return FIXTURES[f.type].smart;
}

// ---------- место ----------
const turnOf = (n) => (Math.round(Math.atan2(-n.x, n.y) * 180 / Math.PI) + 360) % 360;
export const lookOf = (rot) => { const a = (rot || 0) * Math.PI / 180; return { x: -Math.sin(a), y: Math.cos(a) }; };
/** Точка на стене комнаты: чуть внутрь неё, лицом в комнату. Дверной проём обходит. edge - стена, если она известна. */
export function onWall(floor, ri, p, edge = null) {
  const room = floor.rooms[ri], e = edge || G.nearWall(room, p); let t = (p.x - e.a.x) * e.u.x + (p.y - e.a.y) * e.u.y;
  const doors = floor.items.filter((it) => it.type === "door" && Math.abs((it.x - e.a.x) * e.n.x + (it.y - e.a.y) * e.n.y) < 0.1).map((it) => ({ t: (it.x - e.a.x) * e.u.x + (it.y - e.a.y) * e.u.y, half: (it.w || G.OPENING.door) / 2 + 0.06 }));
  t = clamp(t, 0.1, Math.max(0.1, e.len - 0.1));
  for (const d of doors) if (Math.abs(t - d.t) < d.half) { const to = t < d.t ? d.t - d.half : d.t + d.half; t = to > 0.08 && to < e.len - 0.08 ? to : 2 * d.t - to; }
  return { x: cm(e.a.x + e.u.x * t + e.n.x * 0.1), y: cm(e.a.y + e.u.y * t + e.n.y * 0.1), rot: turnOf(e.n) };
}
/** Ближайшее окно комнаты и место у него изнутри. */
export function atWindow(floor, ri, p, reach = 3) {
  const room = floor.rooms[ri], list = floor.items.filter((it) => it.type === "window" && G.nearWall(room, it).dist < 0.25).map((it) => ({ it, far: Math.hypot(it.x - p.x, it.y - p.y) - (it.w || G.OPENING.window) / 2 })).filter((o) => o.far < reach).sort((a, b) => a.far - b.far);
  if (!list.length) return null; const { it } = list[0], e = G.nearWall(room, it); return { x: cm(it.x + e.n.x * 0.1), y: cm(it.y + e.n.y * 0.1), rot: turnOf(e.n), w: it.w || G.OPENING.window };
}

/** Ставит вещь на место по её виду. p: {x, y, rot?, w?}. Возвращает {x, y, rot, w?} или null - ставить некуда. */
export function spotFor(floor, type, p, edge = null) {
  const F = FIXTURES[type]; let ri = G.roomAt(floor.rooms, p.x, p.y);
  if (ri < 0) ri = floor.rooms.map((r, i) => [G.nearWall(r, p).dist, i]).sort((a, b) => a[0] - b[0]).filter(([d]) => d < 0.6)[0]?.[1] ?? -1;
  if (ri < 0) return null;
  if (F.at === "wall") return onWall(floor, ri, p, edge);
  if (F.at === "window") { const at = atWindow(floor, ri, p); return at ? { x: at.x, y: at.y, rot: at.rot } : null; }
  if (F.at === "opening") { const it = floor.items.filter((o) => G.OPENING[o.type] && o.kind !== "open" && G.nearWall(floor.rooms[ri], o).dist < 0.25).sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0]; if (!it) return onWall(floor, ri, p); const e = G.nearWall(floor.rooms[ri], it), a = (it.rot || 0) * Math.PI / 180, half = Math.max(0, (it.w || G.OPENING[it.type]) / 2 - 0.1); return { x: cm(it.x + Math.cos(a) * half + e.n.x * 0.12), y: cm(it.y + Math.sin(a) * half + e.n.y * 0.12), rot: turnOf(e.n) }; }
  const in1 = G.inside(G.corners(floor.rooms[ri]), p.x, p.y) ? p : G.pushInside(floor.rooms, { x: p.x, y: p.y, rot: 0 }, 0.1, 0.1) || p;
  return { x: cm(in1.x), y: cm(in1.y), rot: p.rot || 0 };
}

// ---------- ответ ИИ ----------
const num = (v) => (typeof v === "string" && v.trim() ? Number(v.replace(",", ".")) : typeof v === "number" ? v : NaN), ok = (v) => Number.isFinite(v) && Math.abs(v) <= 500;
const id = (v) => (typeof v === "number" || typeof v === "string" ? String(v).trim().slice(0, 12) : "");
const PORT = { "220": "p", power: "p", usb: "u", "220+usb": "u", lan: "l", internet: "l", tv: "t" };
/** Инженерия из ответа ИИ, ещё в его координатах. Непонятное выбрасывается. */
export function readFixtures(list) {
  return (Array.isArray(list) ? list : []).slice(0, 300).flatMap((o) => {
    if (!o || typeof o !== "object" || !Object.hasOwn(FIXTURES, o.type)) return [];
    const F = FIXTURES[o.type], out = { type: o.type, sure: o.sure !== false }, parts = [];
    if (F.line) for (const l of Array.isArray(o.lines) ? o.lines.slice(0, 40) : []) {
      const v = (Array.isArray(l) ? l : []).slice(0, 4).map(num); if (v.length !== 4 || !v.every(ok)) continue;
      const w = Math.hypot(v[2] - v[0], v[3] - v[1]); if (w > 0.1) parts.push({ x: (v[0] + v[2]) / 2, y: (v[1] + v[3]) / 2, w, rot: (Math.round(Math.atan2(v[3] - v[1], v[2] - v[0]) * 180 / Math.PI) + 180) % 180 });
    }
    if (F.many && !F.line) for (const p of Array.isArray(o.points) ? o.points.slice(0, 60) : []) { const x = num(p?.[0] ?? p?.x), y = num(p?.[1] ?? p?.y); if (ok(x) && ok(y)) parts.push({ x, y }); }
    const was = num(o.fixture); if (was > 0) out.was = Math.round(was);
    if (!parts.length) { const x = num(o.x), y = num(o.y), w = num(o.width); if (!ok(x) || !ok(y)) { if (!out.was) return []; } else parts.push({ x, y, ...(F.w && w > 0 ? { w } : {}), ...(F.line && num(o.turn) > 0 ? { rot: num(o.turn) % 180 } : {}) }); }
    out.parts = parts;
    const h = num(o.height), d = num(o.depth), wall = num(o.wall), dev = num(o.device);
    if (h >= 0 && h <= 6) out.h = cm(h); if (F.d && d > 0) out.d = cm(clamp(d, F.d[1], F.d[2])); if (wall > 0) out.wall = wall; if (dev > 0) out.device = dev;
    if (typeof o.name === "string" && o.name.trim()) out.name = o.name.trim().slice(0, 60);
    if (id(o.group)) out.group = id(o.group); if (typeof o.smart === "boolean") out.smart = o.smart;
    if (o.type === "socket") { const p = (Array.isArray(o.ports) ? o.ports : []).slice(0, 10).map((v) => PORT[String(v).trim().toLowerCase()] || "").join(""); if (p) out.ports = p; if (o.ip44 === true) out.ip = true; }
    if (o.type === "switch") { const k = (Array.isArray(o.keys) ? o.keys : []).slice(0, 6).map((v) => (Array.isArray(v) ? v : [v]).map(id).filter(Boolean).slice(0, 20)); if (k.length) out.keys = k; if (Object.hasOwn(SWITCHES, o.kind)) out.kind = o.kind; }
    return [out];
  });
}

/** Готовая запись плана из прочитанной: части на своих местах. Возвращает {fix, moved} или null. */
export function placeFixture(floor, ri, o) {
  const F = FIXTURES[o.type], edge = G.edges(floor.rooms[ri])[Math.round(o.wall || 0) - 1] || null, done = [];
  for (const p of o.parts) {
    let at = spotFor(floor, o.type, p, F.at === "wall" ? edge : null); if (!at) continue;
    // стена названа, а точка от неё далеко: ИИ сам себе противоречит, верим точке
    if (edge && F.at === "wall" && Math.hypot(at.x - p.x, at.y - p.y) > 1) at = spotFor(floor, o.type, p) || at;
    done.push({ ...at, ...(F.line ? { rot: p.rot || 0 } : {}), ...(F.w && p.w ? { w: cm(clamp(p.w, F.w[1], F.w[2])) } : {}), far: Math.hypot(at.x - p.x, at.y - p.y) });
  }
  if (!done.length) return null;
  const clean = ({ far, rot, ...b }) => ({ ...b, ...(rot ? { rot } : {}) }), [first, ...rest] = done, fix = { type: o.type, ...clean(first) };
  for (const k of ["d", "h", "name", "group", "smart", "ports", "keys", "kind", "ip"]) if (o[k] != null && !(k === "h" && Math.abs(o[k] - F.h) < 0.01)) fix[k] = o[k];
  if (fix.ports === "p") delete fix.ports; if (rest.length) fix.more = rest.map(clean);
  return { fix, moved: Math.max(...done.map((b) => b.far)) > 0.8 };
}

/**
 * Инженерия комнаты из ответа ИИ. list - из readFixtures, gone - номера вещей, которых на самом деле нет.
 * Что ИИ не упомянул, остаётся: в проекте оно заложено, а на фото его может быть не видно.
 * find(номер) - прибор Home Assistant {id, role}, lift(id) - снять его с прежнего места.
 */
export function equip(floor, ri, list, gone = [], find = () => null, lift = () => {}) {
  const all = (floor.fixtures ||= []), before = [...all], out = { count: 0, linked: 0, wrong: 0, unsure: [], skipped: [] };
  for (const o of list) {
    let old = o.was ? before[o.was - 1] : null; if (old?.type !== o.type) old = null;
    old ||= o.parts.length ? before.find((f) => f.type === o.type && G.roomAt(floor.rooms, f.x, f.y) === ri && Math.abs(heightOf(f) - (o.h ?? FIXTURES[o.type].h)) < 0.2 && bodies(f).some((b) => Math.hypot(b.x - o.parts[0].x, b.y - o.parts[0].y) < 0.25)) : null;
    const made = o.parts.length ? placeFixture(floor, ri, o) : null, dev = o.device ? find(o.device) : null;
    if (!made && !old) { out.skipped.push(FIXTURES[o.type].title); continue; }
    if (made && (made.moved || !o.sure)) out.unsure.push(o.name || FIXTURES[o.type].title);
    let fix = old;
    if (old && made) { for (const k of ["x", "y", "rot", "w", "more"]) delete old[k]; Object.assign(old, made.fix); } else if (!old) { fix = made.fix; all.push(fix); }
    out.count++;
    if (dev && FIXTURES[o.type].roles.includes(dev.role)) { lift(dev.id); fix.entity = dev.id; out.linked++; } else if (o.device) out.wrong++;
  }
  const drop = new Set(gone.map((n) => before[n - 1]).filter((f) => f && G.roomAt(floor.rooms, f.x, f.y) === ri));
  floor.fixtures = all.filter((f) => !drop.has(f)); out.gone = drop.size; return out;
}

/** Стена сдвинулась: то, что на ней висит, едет за ней. */
export function holdWalls(floor) {
  for (const f of floor.fixtures || []) if (FIXTURES[f.type].at === "wall") for (const b of [f, ...(f.more || [])]) {
    const at = spotFor(floor, f.type, b); if (!at || Math.hypot(at.x - b.x, at.y - b.y) < 0.03) continue; b.x = at.x; b.y = at.y; if (at.rot) b.rot = at.rot; else delete b.rot;
  }
}

/** Сдвигает вещь целиком. */
export const shiftFix = (f, dx, dy) => { for (const b of [f, ...(f.more || [])]) { b.x = Math.max(0, cm(b.x + dx)); b.y = Math.max(0, cm(b.y + dy)); } };
