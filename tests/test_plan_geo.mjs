// Запуск: node tests/test_plan_geo.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../custom_components/bms_tablet/panel/plan-geo.js", import.meta.url), "utf8");
const G = await import("data:text/javascript;base64," + Buffer.from(src).toString("base64"));

const A = { x: 1, y: 1, w: 4, h: 4 }, B = { x: 5, y: 1, w: 3, h: 4 }, C = { x: 1, y: 5, w: 7, h: 3 };
const items = [{ type: "door", x: 5, y: 3, rot: 90 }, { type: "window", x: 3, y: 1, rot: 0 }, { type: "door", x: 3, y: 5, rot: 0 }, { type: "bed", x: 2, y: 2, rot: 0 }];
const runs = G.wallRuns([A, B, C], items);

// общая стена одна: 3 горизонтали и вертикали x=1, x=5, x=8
assert.equal(runs.length, 6);
assert.equal(runs.reduce((n, r) => n + r.holes.length, 0), 3);
for (const r of runs) for (const h of r.holes) { const p = G.onRun(r, h.t); assert.ok(Math.hypot(p.x - h.it.x, p.y - h.it.y) < 1e-6, "проём стоит там, где на чертеже"); }
// дверь у самого угла сдвигается внутрь стены
const edge = G.wallRuns([A], [{ type: "door", x: 1.1, y: 1, rot: 0 }]).flatMap((r) => r.holes);
assert.ok(edge[0].t - edge[0].w / 2 >= 1.1 - 1e-6);

assert.equal(G.roomAt([A, B, C], 6, 2), 1);
assert.equal(G.roomAt([A, B, C], 20, 2), -1);
const w = G.nearWall(A, { x: 1.4, y: 3 });
assert.deepEqual([w.x, w.y, Math.round(w.n.x), Math.round(w.n.y)], [1, 3, 1, 0]);
assert.equal(G.nearWall(A, { x: 3, y: 2 }, { x: 0, y: 1 }).y, 1, "стена за спиной предмета, смотрящего вниз");
assert.ok(G.freeSpan(items, G.nearWall(A, { x: 3, y: 1.1 }), 3, 1) < 0, "у окна свободной стены нет");

// комната уголком
const L = { points: [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 3 }, { x: 3, y: 3 }, { x: 3, y: 6 }, { x: 0, y: 6 }] };
assert.equal(G.wallRuns([L], []).length, 6); assert.equal(G.area(L), 27);
assert.equal(G.roomAt([L], 5, 5), -1); assert.equal(G.roomAt([L], 1, 5), 0);
assert.ok(G.edges(L).every((e) => G.inside(L.points, (e.a.x + e.b.x) / 2 + e.n.x * 0.1, (e.a.y + e.b.y) / 2 + e.n.y * 0.1)));

// общая стена двигается у обеих комнат, дверь едет с ней
const near = (a, b) => Math.abs(a - b) < 0.011;
const floor = () => structuredClone({ rooms: [A, B, C], items });
let f = floor();
assert.ok(G.moveWall(f, 0, 1, -0.5)); // правая стена A: внутрь отрицательный сдвиг наружу
assert.deepEqual([f.rooms[0].w, f.rooms[1].x, f.rooms[1].w], [4.5, 5.5, 2.5]);
assert.equal(f.items[0].x, 5.5); assert.equal(f.rooms[2].w, 7, "нижняя комната не тронута");
assert.equal(f.rooms[0].points, undefined, "прямоугольник хранится без points");
f = floor(); assert.ok(G.moveWall(f, 0, 2, -0.25)); // стена, общая с C и продолженная B
assert.deepEqual([f.rooms[0].h, f.rooms[1].h, f.rooms[2].y, f.rooms[2].h], [4.25, 4.25, 5.25, 2.75]);
f = floor(); assert.equal(G.moveWall(f, 0, 1, 9), false); assert.deepEqual(f, floor(), "невозможный сдвиг ничего не портит");
f = floor(); assert.equal(G.moveWall(f, 0, 1, -3.5), false, "соседа насквозь не проходим");

// уступ: стену делят углом и двигают половину
f = { rooms: [{ x: 0, y: 0, w: 6, h: 6 }], items: [{ type: "window", x: 4.5, y: 0, rot: 0 }, { type: "window", x: 1.5, y: 0, rot: 0 }] };
G.setPoints(f.rooms[0], [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 6 }, { x: 0, y: 6 }]);
assert.ok(G.moveWall(f, 0, 1, 2));
assert.equal(G.area(f.rooms[0]), 30); assert.equal(f.rooms[0].points.length, 6);
assert.deepEqual(f.items.map((i) => i.y), [2, 0], "уехало только окно на сдвинутой половине");
assert.ok(G.moveWall(f, 0, f.rooms[0].points.findIndex((p) => p.x === 3 && p.y === 2), -2));
assert.equal(G.cleaned(G.corners(f.rooms[0])).length, 4); G.setPoints(f.rooms[0], G.cleaned(G.corners(f.rooms[0]))); assert.equal(f.rooms[0].points, undefined);

// угол: прямой и косой
f = { rooms: [{ x: 1, y: 1, w: 4, h: 4 }], items: [{ type: "door", x: 5, y: 3, rot: 90 }] };
assert.ok(G.moveCorner(f, 0, 2, { x: 6, y: 6 }, true)); assert.deepEqual([f.rooms[0].w, f.rooms[0].h, f.items[0].x], [5, 5, 6]);
assert.ok(G.moveCorner(f, 0, 2, { x: 5, y: 6 }, false)); assert.equal(f.rooms[0].points.length, 4);
{ const e = G.edges(f.rooms[0])[1], w = G.nearWall(f.rooms[0], f.items[0]); assert.ok(w.dist < 0.02, "дверь осталась на косой стене"); assert.ok(near(f.items[0].rot, G.turnDeg(e.u)));
  assert.equal(G.wallRuns(f.rooms, f.items).flatMap((r) => r.holes).length, 1); }
assert.equal(G.moveCorner(f, 0, 2, { x: 0.5, y: 0.5 }, false), false);
assert.equal(G.valid([{ x: 0, y: 0 }, { x: 4, y: 4 }, { x: 4, y: 0 }, { x: 0, y: 4 }]), false, "восьмёрка не комната");

// сантиметровые размеры не раздваивают общую стену
assert.equal(G.wallRuns([{ x: 0, y: 0, w: 3.05, h: 3 }, { x: 3.05, y: 0, w: 2.15, h: 3 }], []).length, 5);
assert.equal(G.wallRuns([{ points: [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 5.03, y: 4 }, { x: 0, y: 4 }] }, { points: [{ x: 3, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 4 }, { x: 5.03, y: 4 }] }], []).length, 5, "косая стена тоже общая");
assert.ok(G.overlap(A, { x: 4, y: 4, w: 3, h: 3 })); assert.ok(!G.overlap(A, B));

// дверь: в комнату, а не в прихожую; ручная перестановка; двустворчатая
{ const rooms = [{ x: 0, y: 0, w: 4, h: 4 }, { x: 4, y: 0, w: 2, h: 4 }], swing = (it) => { const run = G.wallRuns(rooms, [it]).find((r) => r.holes.length); return G.doorSwing(rooms, ["Спальня", "Прихожая"], run, run.holes[0]); };
  const d = { type: "door", x: 4, y: 1, rot: 90 }, s = swing(d); assert.equal(s.sides[s.into], 0); assert.equal(s.front, false); assert.equal(s.leaves, 1);
  assert.equal(swing({ ...d, flip: 2 }).sides[swing({ ...d, flip: 2 }).into], 1); assert.notEqual(swing({ ...d, flip: 1 }).start, s.start);
  const f2 = swing({ type: "door", x: 6, y: 2, rot: 90, w: 1.6 }); assert.ok(f2.front); assert.equal(f2.sides[f2.into], 1); assert.equal(f2.leaves, 2); }

// окно не повисает, когда стена стала короче; мебель не торчит из стен
f = { rooms: [{ x: 0, y: 0, w: 5, h: 4 }], items: [{ type: "window", x: 4.2, y: 4, rot: 0 }] };
assert.ok(G.moveWall(f, 0, 1, 1.5)); assert.deepEqual([f.rooms[0].w, f.items[0].y], [3.5, 4]); assert.ok(near(f.items[0].x, 2.8));
{ const r = [{ x: 0, y: 0, w: 4, h: 4 }], p = G.pushInside(r, { x: 0.6, y: 3.6, rot: 180 }, 2.2, 0.6); assert.ok(near(p.x, 1.16) && near(p.y, 3.6));
  assert.equal(G.pushInside(r, { x: 2, y: 2, rot: 0 }, 5, 1), null); assert.deepEqual(G.pushInside(r, { x: 2, y: 2, rot: 45 }, 1, 1), { x: 2, y: 2 });
  assert.ok(G.pushInside([L], { x: 2.9, y: 4, rot: 0 }, 1, 1).x < 2.45, "внутренний угол тоже стена"); }

// подписи не ложатся друг на друга
{ const at = [[0, 0], [0, 20], [0, -20]], l = { w: 50, h: 12, at }, p = G.placeLabels([l, l, l, l], []);
  assert.deepEqual(p.slice(0, 3).map((q) => q.y), [0, 20, -20]); assert.equal(p[3], null); assert.ok(G.placeLabels([l, { ...l, at: [[0, 0]], must: true }], [])[1]); }
// балкон: общая с домом стена остаётся стеной, наружный край - перила, дверей на нём нет
{ const room = { x: 0, y: 0, w: 4, h: 6 }, side = { x: 4, y: 0, w: 1.5, h: 8, kind: "balcony" }, list = [room, side];
  const holes = [{ type: "window", kind: "balcony", x: 4, y: 3, rot: 90, w: 2.4 }, { type: "door", x: 5.5, y: 3, rot: 90 }], got = G.wallRuns(list, holes);
  const shared = got.filter((r) => Math.abs(r.u.y) > 0.9 && Math.abs(G.onRun(r, 1).x - 4) < 0.01);
  assert.deepEqual(shared.map((r) => [r.from, r.to, r.rail]), [[0, 6, false], [6, 8, true]]); assert.equal(shared[0].holes.length, 1);
  assert.ok(got.filter((r) => r.rail).every((r) => !r.holes.length)); assert.ok(G.wallRuns([room], []).every((r) => !r.rail));
  assert.deepEqual(G.hardWalls(list, 1).map((e) => [e.a.x, e.b.x, Math.round(e.len)]), [[4, 4, 6]]);
  assert.equal(G.nearWall({ ...side, hard: G.hardWalls(list, 1) }, { x: 5.4, y: 1 }).x, 4, "на перила ничего не вешаем");
  // створка балконной двери у края остекления, flip переносит её на другой
  const a = G.balconyDoor(list, holes[0]), b = G.balconyDoor(list, { ...holes[0], flip: 1 }); assert.equal(+a.w.toFixed(3), 0.8); assert.deepEqual([a.y, b.y].sort().map((v) => +v.toFixed(2)), [2.2, 3.8]);
  assert.equal(G.doorSwing([room], ["Зал"], G.wallRuns([room], [])[0], { it: { kind: "open" }, t: 1, w: 1 }).front, false, "проход наружу - не входная дверь"); }
// перегородка: сколько панелей едет и где проход
{ const at = (w, flip) => { const s = G.slidePanels(w, flip); return [s.panels.length, s.panels.filter((p) => p.by).length, s.from, s.to].map((v) => +v.toFixed(2)); };
  assert.deepEqual(at(3.4), [4, 2, -0.85, 0.85]); assert.deepEqual(at(3.4, 1), [4, 2, 0, 1.7]); assert.deepEqual(at(3.4, 2), [4, 2, -1.7, 0]); assert.deepEqual(at(2), [2, 1, 0, 1]); assert.deepEqual(at(2, 1), [2, 1, -1, 0]);
  for (const f of [0, 1, 2]) for (const p of G.slidePanels(3.4, f).panels) { const s = G.slidePanels(3.4, f), x = p.x + p.by; assert.ok(x <= s.from || x >= s.to, "панель уехала из прохода"); } }
console.log("ok plan-geo");
