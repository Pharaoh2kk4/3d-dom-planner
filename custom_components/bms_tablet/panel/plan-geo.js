/**
 * Геометрия плана без графики: углы комнат, общие стены, проёмы, ближайшая стена.
 * Координаты плана в метрах, y вниз. Комната - многоугольник: у прямоугольной хватает
 * x, y, w, h, у остальных есть points, а x, y, w, h - их габарит.
 */
/** Датчик открытия относится к ближайшему проёму, если до его края меньше этого. */
export const SENSE = 0.8;
/** Номер проёма для датчика p или -1. list: [{x, y, w}], занятые проёмы и проёмы с мотором - null. */
export function openingFor(list, p) {
  let best = -1, min = SENSE;
  list.forEach((o, i) => { const far = o ? Math.hypot(o.x - p.x, o.y - p.y) - o.w / 2 : 9; if (far < min) { min = far; best = i; } });
  return best;
}

export const OPENING = { door: 0.9, window: 1.2 };
export const WALL = 0.12; // толщина стены
/**
 * Виды проёмов, кроме обычных (kind у двери или окна): [название, ширина по умолчанию].
 * open - проход без двери, slide - раздвижная перегородка, balcony - остекление от пола с балконной дверью.
 */
export const KINDS = { door: { open: ["Проход без двери", 1.2], slide: ["Раздвижная", 1.8] }, window: { balcony: ["Остекление в пол с балконной дверью", 1.8] } };
/** Раздвижная шире этого - стеклянные панели в раме, уже - одно глухое полотно вдоль стены. */
export const GLASS = 1.25;
/** Балкон, лоджия без остекления, терраса: пол есть, а вместо наружных стен перила. */
export const isBalcony = (r) => r?.kind === "balcony";

/** Углы комнаты по часовой стрелке (y вниз). */
export const corners = (r) => r.points || [{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y }, { x: r.x + r.w, y: r.y + r.h }, { x: r.x, y: r.y + r.h }];

export function inside(pts, x, y) {
  let hit = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}

/** Номер комнаты под точкой или -1. */
export const roomAt = (rooms, x, y) => rooms.findIndex((r) => inside(corners(r), x, y));

export function area(r) {
  const p = corners(r);
  return Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a.x * b.y - b.x * a.y; }, 0)) / 2;
}

/** Стены комнаты: концы, длина, направление вдоль (u) и внутрь (n). */
export function edges(r) {
  const p = corners(r);
  return p.map((a, i) => {
    const b = p[(i + 1) % p.length], len = Math.hypot(b.x - a.x, b.y - a.y) || 1e-6, u = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
    let n = { x: -u.y, y: u.x };
    if (!inside(p, (a.x + b.x) / 2 + n.x * 0.02, (a.y + b.y) / 2 + n.y * 0.02)) n = { x: -n.x, y: -n.y };
    return { a, b, len, u, n };
  });
}

/** Ближайшая стена комнаты: точка на её оси, расстояние, направление внутрь. facing - нужна стена за спиной предмета. */
export function nearWall(r, p, facing = null) {
  let best = null;
  for (const e of r.hard || edges(r)) { // hard - только настоящие стены балкона, без перил
    if (facing && e.n.x * facing.x + e.n.y * facing.y < 0.95) continue;
    const t = Math.max(0, Math.min(e.len, (p.x - e.a.x) * e.u.x + (p.y - e.a.y) * e.u.y));
    const x = e.a.x + e.u.x * t, y = e.a.y + e.u.y * t, dist = Math.hypot(p.x - x, p.y - y);
    if (!best || dist < best.dist) best = { ...e, t, x, y, dist };
  }
  return best;
}

/** Сколько свободной стены в каждую сторону от точки: до угла, двери или окна. */
export function freeSpan(items, wall, x, y) {
  let half = Math.min(wall.t, wall.len - wall.t) - 0.09;
  for (const it of items) {
    if (!OPENING[it.type]) continue;
    const dx = it.x - x, dy = it.y - y;
    if (Math.abs(dx * wall.n.x + dy * wall.n.y) > 0.2) continue;
    half = Math.min(half, Math.abs(dx * wall.u.x + dy * wall.u.y) - (it.w || OPENING[it.type]) / 2 - 0.1);
  }
  return half;
}

/**
 * Стены этажа. Общая стена двух комнат получается одна, а не две.
 * run: u - направление, off - сдвиг от начала координат, from/to - участок вдоль u,
 * cuts - места, где к стене подходят другие, holes - двери и окна {it, t, w}.
 * rail - это край балкона: стены нет, стоят перила, дверям и окнам тут не место.
 */
export function wallRuns(rooms, items) {
  const lines = [];
  for (const r of rooms) {
    for (const { a, b, len } of edges(r)) {
      if (len < 0.05) continue;
      const [p, q] = b.x < a.x - 1e-6 || (Math.abs(b.x - a.x) < 1e-6 && b.y < a.y) ? [b, a] : [a, b];
      let line = lines.find((l) => [p, q].every((c) => Math.abs(c.x * l.u.y - c.y * l.u.x - l.off) < 0.06));
      if (!line) { const u = { x: (q.x - p.x) / len, y: (q.y - p.y) / len }; lines.push((line = { u, off: p.x * u.y - p.y * u.x, spans: [] })); }
      const t = [p, q].map((c) => c.x * line.u.x + c.y * line.u.y).sort((m, n) => m - n); line.spans.push(t);
    }
  }
  let runs = [];
  for (const { u, off, spans } of lines) {
    spans.sort((a, b) => a[0] - b[0]);
    let run = null;
    for (const [from, to] of spans) {
      if (run && from <= run.to + 0.02) run.to = Math.max(run.to, to);
      else runs.push((run = { u, off, from, to, cuts: [], holes: [] }));
      run.cuts.push(from, to);
    }
  }
  if (rooms.some(isBalcony)) runs = runs.flatMap((run) => railed(rooms, run));
  for (const it of items) {
    if (!OPENING[it.type]) continue;
    let best = null;
    for (const run of runs) {
      if (run.rail) continue;
      const angle = Math.atan2(run.u.y, run.u.x) * 180 / Math.PI, turn = Math.abs((((it.rot || 0) - angle) % 180 + 270) % 180 - 90);
      const t = it.x * run.u.x + it.y * run.u.y, d = Math.abs(it.x * run.u.y - it.y * run.u.x - run.off);
      if (turn > 12 || d > 0.2 || t < run.from || t > run.to) continue;
      if (!best || d < best.d) best = { run, t, d };
    }
    if (best) best.run.holes.push({ it, t: best.t, w: Math.min(it.w || OPENING[it.type], best.run.to - best.run.from - 0.2) });
  }
  for (const run of runs) {
    run.holes.sort((a, b) => a.t - b.t);
    // проём не вылезает за стену и не накрывает соседний
    let edge = run.from + 0.1;
    run.holes = run.holes.filter((h) => {
      h.t = Math.max(edge + h.w / 2, Math.min(run.to - 0.1 - h.w / 2, h.t));
      if (h.t - h.w / 2 < edge - 1e-6) return false;
      edge = h.t + h.w / 2 + 0.04; return true;
    });
    run.cuts = [...new Set(run.cuts.map((c) => +c.toFixed(3)))].sort((a, b) => a - b);
  }
  return runs;
}

/** По обе стороны только улица или балкон. */
const airy = (rooms, sides) => sides.every((p) => { const i = roomAt(rooms, p.x, p.y); return i < 0 || isBalcony(rooms[i]); });
/** Делит стену там, где дом кончается и начинается край балкона. */
function railed(rooms, run) {
  const cuts = [...new Set(run.cuts.map((c) => +c.toFixed(3)))].sort((a, b) => a - b), out = [];
  for (let i = 1; i < cuts.length; i++) {
    const [a, b] = [cuts[i - 1], cuts[i]], last = out.at(-1); if (b - a < 0.02) { if (last) { last.to = b; last.cuts.push(b); } continue; }
    const rail = airy(rooms, [0.12, -0.12].map((s) => onRun(run, (a + b) / 2, s)));
    if (last && last.rail === rail) { last.to = b; last.cuts.push(b); } else out.push({ ...run, from: a, to: b, cuts: [a, b], holes: [], rail });
  }
  return out;
}
/** Балконная дверь в остеклении: какая створка открывается, {x, y, w, rot}. flip переносит её на другой край. */
export function balconyDoor(rooms, it) {
  const a = (it.rot || 0) * Math.PI / 180, u = { x: Math.cos(a), y: Math.sin(a) }, at = (s) => ({ x: it.x - u.y * 0.12 * s, y: it.y + u.x * 0.12 * s });
  const out = airy(rooms, [at(1)]) || !airy(rooms, [at(-1)]) ? 1 : -1, w = it.w || OPENING.window, leaf = w / panesOf(w), t = out * ((it.flip || 0) & 1 ? -1 : 1) * (w - leaf) / 2;
  return { x: it.x + u.x * t, y: it.y + u.y * t, w: leaf, rot: it.rot || 0 };
}
/**
 * Как устроена стеклянная перегородка: from, to - где откроется проход, от середины проёма; panels - [{x, by}], by - куда едет панель, 0 - стоит.
 * Широкая (4 панели) расходится от середины, а с flip собирается к одному краю: 1 - проход справа, 2 - слева. У узкой (2 панели) flip 1 - слева.
 */
export function slidePanels(w, flip = 0) {
  const n = w > 2.4 ? 4 : 2, step = w / n, at = (i) => -w / 2 + step * (i + 0.5), side = n === 4 ? [0, 1, -1][flip % 3] : flip & 1 ? -1 : 1;
  const panels = Array.from({ length: n }, (_, i) => { const x = at(i); return { x, by: !side ? (i === 1 ? -step : i === 2 ? step : 0) : x * side > 0 ? -side * w / 2 : 0 }; });
  return { step, panels, from: side > 0 ? 0 : side < 0 ? -w / 2 : -w / 4, to: side > 0 ? w / 2 : side < 0 ? 0 : w / 4 };
}

/** Сколько стёкол в остеклении в пол. */
export const panesOf = (w) => Math.max(1, Math.round((w - 0.1) / 0.88));

/** Стены балкона, на которые можно что-то повесить: там, где за ними дом. */
export function hardWalls(rooms, i) {
  return edges(rooms[i]).flatMap((e) => {
    const at = [0, e.len]; rooms.forEach((r, j) => { if (j !== i) for (const p of corners(r)) { const d = { x: p.x - e.a.x, y: p.y - e.a.y }, t = d.x * e.u.x + d.y * e.u.y; if (Math.abs(d.x * e.n.x + d.y * e.n.y) < 0.06 && t > 0.02 && t < e.len - 0.02) at.push(t); } });
    at.sort((a, b) => a - b); const P = (t) => ({ x: e.a.x + e.u.x * t, y: e.a.y + e.u.y * t });
    return at.slice(1).flatMap((t, n) => { const m = P((at[n] + t) / 2); return t - at[n] < 0.1 || airy(rooms, [{ x: m.x - e.n.x * 0.12, y: m.y - e.n.y * 0.12 }]) ? [] : [{ ...e, a: P(at[n]), b: P(t), len: t - at[n] }]; });
  });
}

/** Точка на стене: t вдоль, side - на сколько отступить вбок (в сторону +z стены). */
export const onRun = ({ u, off }, t, side = 0) => ({ x: u.x * t + u.y * off - u.y * side, y: u.y * t - u.x * off + u.x * side });

// ---------- правка комнат ----------
const cm = (v) => Math.round(v * 100) / 100;
const dot = (a, b) => a.x * b.x + a.y * b.y, cross = (a, b) => a.x * b.y - a.y * b.x;

/** Убирает лишние углы: слипшиеся и лежащие посреди прямой стены. */
export function cleaned(pts) {
  let out = pts.map((p) => ({ x: cm(p.x), y: cm(p.y) }));
  for (let again = true; again && out.length > 3;) {
    again = false;
    for (let i = 0; i < out.length; i++) {
      const a = out[(i + out.length - 1) % out.length], p = out[i], b = out[(i + 1) % out.length], len = Math.hypot(b.x - a.x, b.y - a.y);
      if (Math.hypot(p.x - a.x, p.y - a.y) < 0.05 || len < 0.01 || Math.abs((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / len < 0.012) { out.splice(i, 1); again = true; break; }
    }
  }
  return out;
}

/** Углы по часовой стрелке: тогда номера стен идут в одну сторону у всех комнат. */
export const clockwise = (pts) => (pts.reduce((s, a, i) => s + cross(a, pts[(i + 1) % pts.length]), 0) < 0 ? [...pts].reverse() : pts);

/** Комната пригодна: стены не пересекаются, площадь не нулевая, координаты в пределах листа. */
export function valid(pts) {
  if (pts.length < 3 || pts.some((p) => !(p.x >= 0 && p.y >= 0 && p.x <= 200 && p.y <= 200)) || area({ points: pts }) < 0.3) return false;
  const n = pts.length, turn = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    const a = pts[i], b = pts[(i + 1) % n], c = pts[j], d = pts[(j + 1) % n];
    if (turn(a, b, c) * turn(a, b, d) <= 0 && turn(c, d, a) * turn(c, d, b) <= 0
      && Math.max(a.x, b.x) >= Math.min(c.x, d.x) && Math.max(c.x, d.x) >= Math.min(a.x, b.x) && Math.max(a.y, b.y) >= Math.min(c.y, d.y) && Math.max(c.y, d.y) >= Math.min(a.y, b.y)) return false;
  }
  return true;
}

/** Записывает углы в комнату; прямоугольник хранится коротко, без points. */
export function setPoints(room, pts) {
  const p = pts.map((c) => ({ x: cm(c.x), y: cm(c.y) })), xs = p.map((c) => c.x), ys = p.map((c) => c.y);
  room.x = Math.min(...xs); room.y = Math.min(...ys); room.w = cm(Math.max(...xs) - room.x); room.h = cm(Math.max(...ys) - room.y);
  delete room.points;
  const box = corners(room), same = p.length === 4 && box.every((c) => p.some((q) => Math.hypot(q.x - c.x, q.y - c.y) < 0.011));
  if (!same) room.points = p;
  return room;
}

/**
 * Комната по обмеру с фото: стены едут на новые места вместе с соседями, дверями и окнами.
 * Возвращает "same" - сдвигать нечего, "moved" или "refused": обмер слишком далёк от чертежа или задел бы соседей.
 */
export function reshape(floor, ri, points) {
  const room = floor.rooms[ri], old = corners(room), pts = cleaned(clockwise(points)); if (!valid(pts) || Math.abs(area({ points: pts }) / area(room) - 1) > 0.25) return "refused";
  const keep = structuredClone({ rooms: floor.rooms, items: floor.items }), back = () => { floor.rooms = keep.rooms; floor.items = keep.items; return "refused"; };
  if (pts.length === old.length) {
    const far = (k) => old.reduce((s, p, i) => s + Math.hypot(p.x - pts[(i + k) % pts.length].x, p.y - pts[(i + k) % pts.length].y), 0), k = pts.map((_, i) => i).sort((a, b) => far(a) - far(b))[0]; let moved = false;
    for (let i = 0; i < old.length; i++) {
      const e = edges(floor.rooms[ri])[i], a = pts[(i + k) % pts.length], b = pts[(i + k + 1) % pts.length], d = dot({ x: (a.x + b.x) / 2 - e.a.x, y: (a.y + b.y) / 2 - e.a.y }, e.n);
      if (Math.abs(d) < 0.04) continue; if (Math.abs(d) > 1.5 || !moveWall(floor, ri, i, cm(d)) || corners(floor.rooms[ri]).length !== old.length) return back(); moved = true;
    }
    if (floor.rooms.some((a, i) => floor.rooms.some((b, j) => j > i && overlap(a, b) && !overlap(keep.rooms[i], keep.rooms[j])))) return back();
    return moved ? "moved" : "same";
  }
  if (floor.rooms.some((r, i) => i !== ri && overlap(r, { points: pts }))) return "refused"; // новый угол или ниша: соседей не трогаем
  setPoints(room, pts); return "moved";
}

/** Все стены, лежащие на одной линии с данной и касающиеся её по длине: общая стена двигается целиком. */
export function wallGroup(rooms, ri, ei) {
  const all = rooms.map(edges), first = all[ri][ei], n = all[ri].length;
  const along = (e) => [dot(e.a, first.u), dot(e.b, first.u)].sort((a, b) => a - b), near = (p) => Math.abs(cross(first.u, { x: p.x - first.a.x, y: p.y - first.a.y })) < 0.03;
  const group = [{ r: ri, e: ei }];
  // стену только что разделили углом: двигается одна её часть, получается уступ
  if ([ei + 1, ei + n - 1].some((j) => Math.abs(cross(all[ri][j % n].u, first.u)) < 0.02)) return group;
  for (let k = 0; k < group.length; k++) {
    const [from, to] = along(all[group[k].r][group[k].e]);
    all.forEach((list, r) => list.forEach((e, i) => {
      if (!near(e.a) || !near(e.b) || group.some((g) => g.r === r && g.e === i)) return;
      const [a, b] = along(e); if (Math.min(b, to) - Math.max(a, from) > 0.05) group.push({ r, e: i });
    }));
  }
  return group;
}

/** Сдвигает стены комнаты на вектор v (поперёк них). Соседние стены удлиняются или появляется уступ. */
export function shiftEdges(pts, moved, v) {
  const n = pts.length, out = [], u = pts.map((p, i) => { const q = pts[(i + 1) % n], l = Math.hypot(q.x - p.x, q.y - p.y) || 1; return { x: (q.x - p.x) / l, y: (q.y - p.y) / l }; });
  pts.forEach((p, i) => {
    const j = (i + n - 1) % n, prev = moved.has(j), cur = moved.has(i), s = { x: p.x + v.x, y: p.y + v.y };
    if (!prev && !cur) return out.push({ ...p });
    const c = cross(u[j], u[i]);
    if (Math.abs(c) < 0.05) return prev && cur ? out.push(s) : prev ? out.push(s, { ...p }) : out.push({ ...p }, s);
    const a = prev ? s : p, b = cur ? s : p, t = cross({ x: b.x - a.x, y: b.y - a.y }, u[i]) / c;
    out.push({ x: a.x + u[j].x * t, y: a.y + u[j].y * t });
  });
  return out;
}

const onEdge = (e, p, gap = 0.2) => { const d = { x: p.x - e.a.x, y: p.y - e.a.y }, t = dot(d, e.u); return Math.abs(cross(e.u, d)) < gap && t > -0.05 && t < e.len + 0.05; };

/** Двигает стену этажа вместе с дверями и окнами. false - так нельзя, этаж не тронут. */
export function moveWall(floor, ri, ei, d) {
  const all = floor.rooms.map(edges), wall = all[ri][ei], v = { x: wall.n.x * d, y: wall.n.y * d }, group = wallGroup(floor.rooms, ri, ei), next = new Map();
  for (const { r } of group) if (!next.has(r)) {
    const pts = shiftEdges(corners(floor.rooms[r]), new Set(group.filter((g) => g.r === r).map((g) => g.e)), v).filter((p, i, all) => { const q = all[(i + 1) % all.length]; return Math.hypot(p.x - q.x, p.y - q.y) > 0.005; });
    if (!valid(pts)) return false;
    // стена не проскочила сквозь противоположную
    if (Math.sign(turnOf(pts)) !== Math.sign(turnOf(corners(floor.rooms[r])))) return false;
    next.set(r, pts);
  }
  for (const it of floor.items) if (OPENING[it.type]) {
    const mine = group.some((g) => onEdge(all[g.r][g.e], it)), other = all.some((list, r) => list.some((e, i) => !group.some((g) => g.r === r && g.e === i) && Math.abs(cross(e.u, wall.u)) < 0.05 && onEdge(e, it, 0.05)));
    if (mine && !other) { it.x = cm(it.x + v.x); it.y = cm(it.y + v.y); }
  }
  next.forEach((pts, r) => setPoints(floor.rooms[r], pts));
  rehang(floor, all.flat());
  return true;
}
const turnOf = (p) => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a.x * b.y - b.x * a.y; }, 0);

/** Двигает угол комнаты. ortho - соседние прямые стены остаются прямыми. Двери этой комнаты едут со стеной. */
export function moveCorner(floor, ri, ci, to, ortho) {
  const room = floor.rooms[ri], old = corners(room), n = old.length, pts = old.map((p) => ({ ...p })), before = edges(room);
  const others = floor.rooms.filter((_, i) => i !== ri).flatMap(edges);
  if (ortho) for (const j of [(ci + 1) % n, (ci + n - 1) % n]) {
    if (Math.abs(old[j].y - old[ci].y) < 0.011) pts[j].y = to.y; else if (Math.abs(old[j].x - old[ci].x) < 0.011) pts[j].x = to.x;
  }
  pts[ci] = { x: to.x, y: to.y };
  if (!valid(pts) || Math.sign(turnOf(pts)) !== Math.sign(turnOf(old))) return false;
  for (const it of floor.items) {
    if (!OPENING[it.type]) continue;
    const i = before.findIndex((e) => onEdge(e, it, 0.05)); if (i < 0 || others.some((e) => onEdge(e, it, 0.05))) continue;
    const a = pts[i], b = pts[(i + 1) % n], len = Math.hypot(b.x - a.x, b.y - a.y), u = { x: (b.x - a.x) / len, y: (b.y - a.y) / len }, half = (it.w || OPENING[it.type]) / 2 + 0.1;
    const t0 = dot({ x: it.x - before[i].a.x, y: it.y - before[i].a.y }, before[i].u), fromEnd = Math.hypot(a.x - old[i].x, a.y - old[i].y) > 0.001 && i !== ci;
    const t = Math.min(Math.max(half, len - half), Math.max(Math.min(half, len / 2), fromEnd || i === ci ? len - (before[i].len - t0) : t0));
    it.x = cm(a.x + u.x * t); it.y = cm(a.y + u.y * t); it.rot = turnDeg(u);
  }
  setPoints(room, pts);
  rehang(floor, [...before, ...others]);
  return true;
}

/** Стена стала короче или ушла: её двери и окна переезжают на ближайшую параллельную. before - стены до правки. */
function rehang(floor, before) {
  const now = floor.rooms.flatMap(edges);
  for (const it of floor.items) {
    if (!OPENING[it.type] || now.some((e) => onEdge(e, it, 0.06))) continue;
    const old = before.find((e) => onEdge(e, it, 0.25)), half = (it.w || OPENING[it.type]) / 2 + 0.1; if (!old) continue;
    let best = null;
    for (const e of now) {
      if (Math.abs(cross(e.u, old.u)) > 0.05 || e.len < half * 2) continue;
      const t = Math.min(e.len - half, Math.max(half, dot({ x: it.x - e.a.x, y: it.y - e.a.y }, e.u))), x = e.a.x + e.u.x * t, y = e.a.y + e.u.y * t, miss = Math.hypot(x - it.x, y - it.y);
      if (miss < 2 && (!best || miss < best.miss)) best = { x, y, miss, rot: turnDeg(e.u) };
    }
    if (best) { it.x = cm(best.x); it.y = cm(best.y); it.rot = best.rot; }
  }
}

/** Углы предмета w на d с поворотом rot. */
export function footprint(it, w, d) {
  const a = (it.rot || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  return [[-w, -d], [w, -d], [w, d], [-w, d]].map(([x, z]) => ({ x: it.x + (x * c - z * s) / 2, y: it.y + (x * s + z * c) / 2 }));
}

/** Куда сдвинуть предмет, чтобы он не торчал из стен комнаты. null - не помещается. */
export function pushInside(rooms, it, w, d, gap = WALL / 2) {
  const i = roomAt(rooms, it.x, it.y); if (i < 0) return null;
  const at = { ...it }, list = edges(rooms[i]);
  for (let step = 0; step < 12; step++) {
    let worst = null;
    for (const p of footprint(at, w, d)) {
      // угол предмета возвращается через ту стену, за которую зашёл меньше всего
      const within = inside(corners(rooms[i]), p.x, p.y), slack = within ? 0.01 : Math.max(w, d); let least = null;
      for (const e of list) {
        const v = { x: p.x - e.a.x, y: p.y - e.a.y }, deep = dot(v, e.n), t = dot(v, e.u);
        if (deep > gap - 1e-4 || (within ? deep < 0 : deep > 0) || t < -slack || t > e.len + slack) continue;
        if (!least || deep > least.deep) least = { deep, n: e.n };
      }
      if (least && (!worst || least.deep < worst.deep)) worst = least;
    }
    if (!worst) return footprint(at, w, d).every((p) => inside(corners(rooms[i]), p.x, p.y)) ? { x: at.x, y: at.y } : null;
    at.x += worst.n.x * (gap - worst.deep); at.y += worst.n.y * (gap - worst.deep);
  }
  return null;
}
/** Угол стены в градусах от 0 до 180: так повёрнуты двери и окна на ней. */
export const turnDeg = (u) => { const a = Math.round((Math.atan2(u.y, u.x) * 180 / Math.PI + 360) % 180 * 10) / 10; return a >= 180 ? 0 : a; };

/** Комнаты заметно накладываются друг на друга. */
export function overlap(a, b) {
  const x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y), x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h);
  if (x2 - x1 < 0.12 || y2 - y1 < 0.12) return false;
  const p = corners(a), q = corners(b), nx = Math.min(40, Math.ceil((x2 - x1) / 0.12)), ny = Math.min(40, Math.ceil((y2 - y1) / 0.12)); let hits = 0;
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const x = x1 + (x2 - x1) * (i + 0.5) / nx, y = y1 + (y2 - y1) * (j + 0.5) / ny; if (inside(p, x, y) && inside(q, x, y)) hits++; }
  return hits / (nx * ny) * (x2 - x1) * (y2 - y1) > 0.06;
}

// ---------- двери ----------
export const WET = /сануз|ванн|туалет|душ|bath|toilet/i, HALL = /прихож|холл|корид|тамбур|hall/i, TECH = /котельн|гараж|техн|склад|boiler|garage/i;

/**
 * Куда открывается дверь: входная внутрь, остальные в комнату, а не в коридор, петля ближе к углу комнаты.
 * it.flip меняет это вручную: 1 - петли с другой стороны, 2 - в другую сторону, 3 - и то и другое.
 * sign - сторона стены (как side в onRun), start - петля у начала стены, leaves - одна створка или две.
 */
export function doorSwing(rooms, names, run, h) {
  const sides = [1, -1].map((s) => { const p = onRun(run, h.t, s * 0.3); return roomAt(rooms, p.x, p.y); }), front = sides.includes(-1) && !h.it.kind, flip = h.it.flip || 0;
  let into = 0;
  if (front) into = sides[0] === -1 ? 1 : 0;
  else { const rank = (i) => i < 0 ? -1e6 : (HALL.test(names[i]) ? 0 : 1000) + area(rooms[i]) * (HALL.test(names[i]) ? 1 : -1); into = rank(sides[0]) >= rank(sides[1]) ? 0 : 1; }
  const wall = sides[into] >= 0 && nearWall(rooms[sides[into]], onRun(run, h.t));
  let start = front ? into === 1 : !wall || (wall.t < wall.len / 2) === (dot(wall.u, run.u) > 0);
  if (flip & 1) start = !start;
  if (flip & 2) into = 1 - into;
  return { sides, front, into, sign: into === 0 ? 1 : -1, start, leaves: h.w > 1.25 ? 2 : 1 };
}

// ---------- подписи ----------
/**
 * Раскладывает подписи без наложений. label: {w, h, at: [[x, y]...] - центры по убыванию желания, must, own};
 * taken: {x, y, w, h, hard, id} - что уже занято. Возвращает место каждой подписи или null: лучше промолчать, чем написать поверх.
 */
export function placeLabels(labels, taken) {
  const busy = [...taken];
  return labels.map((l) => {
    let best = null;
    for (const [x, y] of l.at) {
      let cost = 0, hard = false;
      for (const b of busy) {
        if (b.id !== undefined && b.id === l.own) continue;
        const ox = (l.w + b.w) / 2 - Math.abs(x - b.x), oy = (l.h + b.h) / 2 - Math.abs(y - b.y);
        if (ox > 0 && oy > 0) { cost += ox * oy * (b.hard ? 20 : 1); hard ||= !!b.hard; }
      }
      if (hard && !l.must) continue;
      if (!best || cost < best.cost - 1) best = { x, y, cost };
      if (cost === 0) break;
    }
    if (best) busy.push({ x: best.x, y: best.y, w: l.w, h: l.h, hard: true });
    return best && { x: best.x, y: best.y };
  });
}
