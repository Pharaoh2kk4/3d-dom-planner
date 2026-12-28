/** Запуск: node tests/test_plan_photo.mjs */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GEAR, ORDER, arrange, clearExits, gearTask, placeGear, buildRooms, blocking, describe, checkAnswer, detailTask, looksTask, matchArea, matchRoom, planTask, readAnswer, readLooks, usual } from "../custom_components/bms_tablet/panel/plan-photo.js";
import * as G from "../custom_components/bms_tablet/panel/plan-geo.js";
import { sizeLimits } from "../custom_components/bms_tablet/panel/furniture.js";

const box = (it, cut = 0.03) => { const s = sizeLimits(it.type); return { points: G.footprint(it, (it.w || s.w0) - cut, (it.d || s.d0) - cut) }; };
const legal = (floor, ri, items) => {
  for (const it of items) for (const p of box(it).points) assert.ok(G.inside(G.corners(floor.rooms[ri]), p.x, p.y), `${it.type} торчит из комнаты`);
  const hard = items.filter((it) => it.type !== "rug");
  hard.forEach((a, i) => hard.slice(i + 1).forEach((b) => assert.ok(!G.overlap(box(a), box(b)), `${a.type} и ${b.type} друг на друге`)));
};

// спальня 4x4 со сдвигом от начала листа: дверь снизу, окно сверху
const bedroom = { rooms: [{ x: 1, y: 1, w: 4, h: 4 }], items: [{ type: "door", x: 4.4, y: 5, rot: 0 }, { type: "window", x: 3, y: 1, rot: 0 }], devices: {} };
const text = describe(bedroom.rooms[0], bedroom.items, "Спальня", 1);
assert.match(text, /стена 1: .*окно 1\.2 м, центр \(3\.0, 1\.0\)/); assert.match(text, /стена 3: .*дверь 0\.9 м, центр \(4\.4, 5\.0\)/);
assert.ok(detailTask(bedroom, [{ room: bedroom.rooms[0], ri: 0, name: 'Спальня "А"', number: 1 }]).includes(text.split("\n")[1]));

let r = arrange(bedroom, 0, [
  { type: "rug", x: 3, y: 3, wall: 0, sure: true }, { type: "bed", x: 2.2, y: 3, wall: 4, width: 1.65, depth: 2, sure: true },
  { type: "nightstand", x: 1.4, y: 3.2, wall: 4 }, { type: "wardrobe", x: 4.2, y: 4.8, wall: 3, width: 1.8 }, { type: "tv", x: 4.9, y: 3, wall: 2 }, { type: "fridge", x: 1, y: 1, wall: 1 }, { type: "ufo", x: 1, y: 1 },
], [{ id: "media.tv", name: "ТВ спальни", role: "tv" }]);
legal(bedroom, 0, r.items);
const get = (t) => r.items.find((i) => i.type === t);
assert.equal(r.items[0].type, "rug"); assert.deepEqual([get("bed").rot, get("bed").w], [270, undefined]);
assert.ok(get("bed").x - 2.1 / 2 < 1.1, "кровать спинкой к стене 4"); assert.ok(get("wardrobe").x + 0.9 < 4.4 - 0.4, "шкаф не закрывает дверь");
assert.equal(r.places["media.tv"].rot, 90); assert.equal(r.items.length, 5, "холодильник не из HA стоит просто как мебель"); { const plain = arrange(bedroom, 0, [{ type: "ac", x: 2, y: 1, wall: 1 }, { type: "tv", x: 4.9, y: 3, wall: 2 }, { type: "tvstand", x: 4.7, y: 3, wall: 2 }, { type: "boiler", x: 1.3, y: 4.6, wall: 3 }]); assert.deepEqual([plain.absent, plain.skipped], [[], []], "обычная техника ставится и без Home Assistant"); assert.deepEqual(plain.items.map((i) => i.type).sort(), ["ac", "boiler", "tv", "tvstand"]); const tv = plain.items.find((i) => i.type === "tv"); assert.equal(tv.rot, 90); }

// шкаф не встаёт на окно, лишнее не всовывается силой
r = arrange(bedroom, 0, [{ type: "wardrobe", x: 3, y: 1.3, wall: 1 }]); legal(bedroom, 0, r.items); assert.ok(Math.abs(r.items[0].x - 3) >= 0.6 + (r.items[0].w || 1.6) / 2 - 0.03 || r.items[0].rot !== 0);
let closet = { rooms: [{ x: 0, y: 0, w: 1, h: 1 }], items: [], devices: {} };
assert.deepEqual(arrange(closet, 0, [{ type: "bed", x: 0.5, y: 0.5, wall: 1 }]).skipped, ["bed"]);

// угловая комната: всё внутри, диван посреди комнаты смотрит на стену 1
const L = { rooms: [{ x: 0, y: 0, w: 6, h: 6, points: [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 3 }, { x: 3, y: 3 }, { x: 3, y: 6 }, { x: 0, y: 6 }] }], items: [], devices: {} };
r = arrange(L, 0, [{ type: "sofa", x: 3, y: 1.8, wall: 0, faces: 1 }, { type: "dining", x: 5, y: 5, wall: 0 }, { type: "tvstand", x: 3, y: 0.2, wall: 1 }]); legal(L, 0, r.items);
assert.equal(get("sofa").rot, 180); assert.equal(get("tvstand").rot, 0);

// ответ ИИ: слова вокруг, лишняя запятая, чужой предмет, числа строкой
let a = readAnswer('Вот план:\n```json\n{"rooms":[{"room":1,"name":"Спальня","objects":[{"type":"bed","x":"2,2","y":3,"wall":4},{"type":"ufo","x":1,"y":1},{"type":"sofa","y":1},]}]}\n```\nГотово');
assert.deepEqual(a.rooms[0].objects, [{ type: "bed", sure: true, x: 2.2, y: 3, wall: 4 }]);
for (const bad of ["", "привет", "{}", '{"rooms":5}', "{ rooms"]) assert.throws(() => readAnswer(bad), /не похоже/);
assert.equal(matchRoom(["Спальня", "Кухня"], { name: "кухня", number: 1 }), 1); assert.equal(matchRoom(["Без зоны", "Без зоны"], { name: "Без зоны", number: 2 }), 1); assert.equal(matchRoom(["Кухня"], { name: "Баня", number: 9 }), -1);
assert.equal(matchArea([{ area_id: "a", name: "Кухня" }, { area_id: "b", name: "Гостиная" }], "Кухня-гостиная", new Set(["a"])).area_id, "b"); assert.equal(matchArea([{ area_id: "a", name: "Кухня" }], "Кухня", new Set(["a"])), null);

// этаж с нуля: углы соседей разошлись на 5 см, вторая комната дана против часовой стрелки, начало не в нуле
a = readAnswer(JSON.stringify({ rooms: [{ name: "Спальня", points: [[-2, 0], [2, 0], [2, 4], [-2, 4]], objects: [] },
  { name: "Кухня", points: [[2.05, 0.02], [2.05, 4], [6, 4], [6, 0]], objects: [{ type: "kitchen", x: 5.6, y: 2, wall: 3 }] }, { name: "Крест", points: [[0, 5], [3, 8], [3, 5], [0, 8]] }], doors: [{ x: 2, y: 3, width: 0.8 }] }));
const b = buildRooms(a); assert.deepEqual(b.bad, ["Крест"]); assert.equal(b.rooms.length, 2);
assert.equal(b.rooms[0].room.x, 1); assert.equal(b.rooms[0].room.x + b.rooms[0].room.w, b.rooms[1].room.x, "общая стена сошлась"); assert.equal(b.rooms[1].room.y, 1);
const e = G.edges(b.rooms[1].room)[b.rooms[1].objects[0].wall - 1]; assert.ok(e.a.x > 8.5 && e.b.x > 8.5, "стена 3 осталась правой"); assert.equal(b.doors[0].x, 5);
assert.throws(() => buildRooms(readAnswer('{"rooms":[{"name":"x"}]}')), /углов/); assert.ok(planTask(["Кухня"]).includes("Кухня"));
// колонна: сушилка на стиральной, а не рядом
r = arrange(closet = { rooms: [{ x: 0, y: 0, w: 2, h: 2 }], items: [], devices: {} }, 0, [{ type: "dryer", x: 0.5, y: 0.4, wall: 1 }, { type: "washer", x: 0.5, y: 0.4, wall: 1 }], [{ id: "w", name: "Стиралка", role: "other" }, { id: "d", name: "Сушилка", role: "other" }]);
assert.deepEqual(r.places.w, r.places.d);

// техника, о которой ИИ не сказал, встаёт у стены и не на гарнитур
{ const k = { rooms: [{ x: 0, y: 0, w: 3.8, h: 3 }], items: [{ type: "kitchen", x: 1.8, y: 0.4, rot: 0 }], devices: {} };
  const at = arrange(k, 0, [{ type: "dishwasher", x: 1.9, y: 1.5 }], [{ id: "p", name: "Посудомойка", role: "other" }], [{ type: "fridge", x: 3.4, y: 0.45, rot: 0 }]).places.p;
  assert.ok(at); assert.ok(!G.overlap({ points: G.footprint(at, 0.58, 0.68) }, box(k.items[0]))); assert.ok(!G.overlap({ points: G.footprint(at, 0.58, 0.68) }, { points: G.footprint({ x: 3.4, y: 0.45 }, 0.6, 0.7) })); }

// руководство для ИИ не расходится с тем, что умеет редактор
const panel = new URL("../custom_components/bms_tablet/panel/", import.meta.url), md = readFileSync(new URL("ai-guide.md", panel), "utf8"), schema = JSON.parse(readFileSync(new URL("ai-answer.schema.json", panel), "utf8"));
const table = [...md.matchAll(/^\| `(\w+)` \|.*\| ([\d.]+) x ([\d.]+) \|$/gm)].map((m) => [m[1], +m[2], +m[3]]);
assert.deepEqual(table.map((t) => t[0]).sort(), [...ORDER].sort()); assert.deepEqual(schema.properties.rooms.items.properties.objects.items.properties.type.enum, [...new Set([...table.map((t) => t[0]), ...Object.keys(GEAR)])]);
for (const k of Object.keys(GEAR)) assert.ok(md.includes("`" + k + "`"), `в руководстве нет ${k}`);
for (const [k, w, d] of table) { const u = usual(k); assert.deepEqual([w, d], [u.w0, u.d0], k); }
for (const [i, m] of [...md.matchAll(/```json\n([\s\S]*?)```/g)].entries()) { // примеры из руководства читаются и расставляются без замечаний
  if (m[1].startsWith('{"items"')) {
    const list = [{ it: { type: "sofa", x: 2, y: 2, rot: 0, w: 2.6, d: 1.7 }, number: 1 }, { it: { type: "custom", name: "Пианино", x: 5, y: 1, rot: 0, w: 1.5, d: 0.6 }, number: 2 }], got = readLooks(m[1], list);
    assert.deepEqual(got.looks[0].look, { h: 0.85, shape: "right", color: "#5f6f7a", color2: "#c9a15a" }); assert.equal(got.looks[1].look.parts.length, 4); assert.ok(got.notes);
    const task = looksTask(bedroom, list.map((l) => ({ ...l, room: "Зал" })), []); assert.match(task, /Предмет 2\. Пианино, type custom, ширина 1\.5 м, глубина 0\.6 м/); assert.match(task, /shape: straight/); continue;
  }
  const got = readAnswer(m[1]); if (i === 1) { assert.equal(got.rooms[0].missing.length, 2); continue; } assert.ok(got.notes && got.rooms[0].objects.length);
  if (!got.rooms[0].points) { assert.ok(i < 3); if (i) assert.deepEqual(got.rooms[0].objects.map((o) => [o.type, o.device]), [["spots", 7], ["curtain", 8], ["box", 9], ["sensor", 10], ["sensor", 11]]); continue; }
  const made = buildRooms(got), floor = { rooms: made.rooms.map((x) => x.room), items: [], devices: {} };
  made.rooms.forEach((x, n) => { const res = arrange(floor, n, x.objects); assert.equal(res.items.length, x.objects.length); assert.deepEqual([res.skipped, res.unsure], [[], []]); legal(floor, n, res.items); });
  assert.equal(made.rooms[0].room.x + made.rooms[0].room.w, made.rooms[1].room.x);
}
// вид приходит и вместе с расстановкой: угловой диван занимает угол, а внутри него помещается столик
{ const room = { rooms: [{ x: 0, y: 0, w: 5, h: 4 }], items: [], devices: {} };
  const got = readAnswer('{"rooms":[{"room":1,"objects":[{"type":"sofa","x":3.6,"y":0.9,"wall":1,"width":2.6,"depth":1.7,"shape":"right","color":"#334455"},{"type":"coffee","x":2.9,"y":1.5,"width":0.7,"depth":0.5},{"type":"custom","name":"Пианино","x":0.4,"y":2,"wall":4,"width":1.5,"depth":0.6,"color":"red"}]}]}').rooms[0].objects;
  assert.deepEqual(got[0].look, { shape: "right", color: "#334455" }); assert.equal(got[2].look, undefined);
  const res = arrange(room, 0, got); assert.deepEqual(res.skipped, []); assert.deepEqual(res.items.find((i) => i.type === "sofa").look, got[0].look);
  const table = res.items.find((i) => i.type === "coffee"); assert.ok(Math.hypot(table.x - 2.9, table.y - 1.5) < 0.4, "столик остался внутри угла"); assert.equal(res.items.find((i) => i.type === "custom").name, "Пианино"); }
// что загородило дверь: и мебель, и прибор из HA, но не ковёр и не то, что рядом с дверью
{ const door = { type: "door", x: 3.5, y: 1.6, rot: 90 }, entity = () => ({ name: "Стиралка", role: "other" });
  const at = (y) => blocking({ items: [door, { type: "rug", x: 3.5, y: 1.6, rot: 0 }], devices: { w: { x: 3.92, y, rot: 270 } } }, entity);
  assert.deepEqual(at(1.5), ["Стиралка"]); assert.deepEqual(at(3.5), []);
  assert.deepEqual(blocking({ items: [door, { type: "sofa", x: 3, y: 1.6, rot: 0 }], devices: {} }, entity), ["Диван"]); }
// приборы по номерам: свой номер, своё место, без номера лампу не ставим
{ const got = readAnswer('{"rooms":[{"room":1,"objects":[{"type":"lamp","x":1,"y":1},{"type":"lamp","device":"3","x":2,"y":2},{"type":"rocket","device":4,"x":1,"y":1}]}]}').rooms[0].objects; assert.deepEqual(got, [{ type: "lamp", device: 3, sure: true, x: 2, y: 2 }]);
  const task = gearTask({ ...bedroom, items: [...bedroom.items, { type: "bed", x: 2.1, y: 3, rot: 270 }] }, [{ room: bedroom.rooms[0], name: "Спальня", number: 1, gear: [{ number: 5, name: "Розетка 3", role: "other", id: "switch.secret", at: { x: 2, y: 1 } }] }]);
  assert.match(task, /прибор 5: «Розетка 3», розетка или реле, сейчас стоит в \(2\.0, 1\.0\)/); assert.match(task, /мебель: Кровать bed \(2\.1, 3\.0\), спиной к стене 4/); assert.ok(!task.includes("switch.secret"));
  const put = (o, role, name = "Прибор") => placeGear(bedroom, 0, o, { id: "x", name, role });
  assert.deepEqual(put({ type: "curtain", x: 3.2, y: 1 }, "cover"), { place: { x: 3, y: 1.1 }, odd: false }); assert.deepEqual(put({ type: "motor", x: 4.3, y: 5 }, "cover"), { motor: 0 }); assert.equal(put({ type: "motor", x: 1, y: 3 }, "cover"), null);
  const contact = put({ type: "sensor", x: 4.4, y: 5 }, "sensor_contact").place; assert.ok(Math.hypot(contact.x - 4.4, contact.y - 5) < 0.6 && contact.y < 5); assert.deepEqual(put({ type: "sensor", x: 4, y: 2, wall: 2 }, "sensor_humidity").place, { x: 4.9, y: 2 });
  assert.deepEqual(put({ type: "sconce", x: 1, y: 3, wall: 4 }, "light"), { place: { x: 1.1, y: 3, model: "sconce" }, odd: false }); assert.equal(put({ type: "fridge", x: 3, y: 3 }, "light").odd, true, "лампа холодильником не станет");
  // «Розетка 3» оказалась холодильником: прибор берёт это место, а такая же вещь без номера остаётся мебелью
  const res = arrange(bedroom, 0, [{ type: "fridge", x: 1.4, y: 1.5, wall: 4 }, { type: "fridge", device: "s", x: 1.4, y: 4, wall: 4 }], [{ id: "s", name: "Розетка 3", role: "other", model: "fridge" }]);
  assert.equal(res.places.s.model, "fridge"); assert.ok(res.places.s.y > 3); assert.equal(res.items.length, 1); }
// виды проёмов, балкон и отличия от проекта из ответа
{ const got = readAnswer(JSON.stringify({ rooms: [{ name: "Зал", points: [[0, 0], [5, 0], [5, 4], [0, 4]], objects: [] }, { name: "Балкон", points: [[-1.5, 0], [0, 0], [0, 4], [-1.5, 4]], objects: [] }, { name: "Терраса", kind: "room", points: [[5, 0], [7, 0], [7, 4], [5, 4]], objects: [] }],
    doors: [{ x: 2, y: 4, width: 3, kind: "SLIDE" }, { x: 5, y: 2, kind: "swing" }, { x: 1, y: 4, kind: "constructor" }], windows: [{ x: 0, y: 2, width: 2.4, kind: "balcony" }, { x: 2, y: 0, kind: null }], differs: [" Потолочный кондиционер показан на стене ", 5, "", "я".repeat(500)] }));
  assert.deepEqual(got.doors.map((d) => d.kind), ["slide", undefined, undefined]); assert.deepEqual(got.windows.map((d) => d.kind), ["balcony", undefined]); assert.deepEqual(got.rooms.map((r) => r.kind), [undefined, "balcony", undefined]);
  assert.equal(got.differs.length, 2); assert.equal(got.differs[0], "Потолочный кондиционер показан на стене"); assert.equal(got.differs[1].length, 200); assert.deepEqual(readAnswer('{"rooms":[]}').differs, []);
  const made = buildRooms(got); assert.equal(made.rooms[1].room.kind, "balcony"); assert.equal(made.windows[0].kind, "balcony"); assert.ok(!("kind" in made.rooms[0].room)); }
for (const k of ["open", "slide"]) assert.ok(md.includes(`\`"${k}"\``) && schema.properties.doors.items.properties.kind.enum.includes(k)); assert.ok(schema.properties.windows.items.properties.kind.enum.includes("balcony") && schema.required.includes("differs"));
assert.match(planTask([]), /проход без двери, раздвижная перегородка/);
{ // выход на балкон и перегородка открываются там, где нет мебели; у перегородки стул в стороне не мешает
  const room = { x: 1, y: 1, w: 5, h: 4 }, glass = { type: "window", kind: "balcony", x: 1, y: 3, rot: 90, w: 2.4 }, wall = { type: "door", kind: "slide", x: 3.5, y: 5, rot: 0, w: 3.4 }, none = () => ({});
  const at = G.balconyDoor([room], glass), f = { rooms: [room], items: [glass, { type: "sofa", x: 1.6, y: at.y, rot: 270 }], devices: {} }; assert.deepEqual(blocking(f, none), ["Диван"]); clearExits(f); assert.equal(glass.flip, 1); assert.deepEqual(blocking(f, none), []);
  const g = { rooms: [room], items: [wall, { type: "chair", x: 3.5, y: 4.6, rot: 0 }, { type: "chair", x: 2.8, y: 4.6, rot: 0 }, { type: "chair", x: 4.1, y: 4.6, rot: 0 }, { type: "chair", x: 2.1, y: 4.6, rot: 0 }], devices: {} }; assert.equal(blocking(g, none).length, 1); clearExits(g); assert.equal(wall.flip, 1); assert.deepEqual(blocking(g, none), []);
  assert.match(describe(room, [wall, glass], "Зал", 1), /раздвижная дверь 3\.4 м[\s\S]*остекление в пол с балконной дверью 2\.4 м/); }
// инженерия, отделка и «чего не видно» в ответе; проверка на странице для ИИ
{ const o = readAnswer(JSON.stringify({ rooms: [{ name: "Спальня", objects: [], gone: [2, "x"], missing: ["Потолок", "", 5], finish: { floor: { material: "parquet", color: "#B99A72" }, walls: { material: "лава" }, accents: [{ wall: 2, material: "slat" }] },
    fixtures: [{ type: "socket", x: 1, y: 2, wall: 4, ports: ["220", "lan"] }, { type: "ufo", x: 1, y: 1 }, { type: "spots", fixture: 3, device: 7 }] }] })).rooms[0];
  assert.deepEqual(o.gone, [2]); assert.equal(o.missing[0], "Потолок"); assert.equal(o.fixtures.length, 2); assert.equal(o.fixtures[0].ports, "pl"); assert.deepEqual([o.fixtures[1].was, o.fixtures[1].device], [3, 7]);
  assert.deepEqual(o.finish.floor, { m: "parquet", c: "#b99a72" }); assert.equal(o.finish.walls, undefined); assert.equal(o.finish.accents[2].m, "slat");
  assert.deepEqual(checkAnswer('{"rooms":[{"name":"Кухня","objects":[],"fixtures":[{"type":"socket","x":1,"y":1}]}]}', "photos"), []);
  assert.match(checkAnswer('{"rooms":[{"name":"Кухня","objects":[{"type":"ufo","x":1,"y":1}]}]}', "photos").join(), /ufo/); assert.match(checkAnswer('{"rooms":[{"name":"Кухня"}]}', "plan").join(), /points/); assert.match(checkAnswer("привет", "plan").join(), /JSON/); }
// все примеры из руководства сами проходят проверку, а типы и отделка совпадают со схемой
{ const { FIXTURES } = await import("../custom_components/bms_tablet/panel/fixtures.js"), { FLOORS, WALLS } = await import("../custom_components/bms_tablet/panel/catalog.js"), room = schema.properties.rooms.items.properties;
  for (const [, code] of md.matchAll(/```json\n([\s\S]*?)```/g)) { const d = JSON.parse(code); if (d.rooms) assert.deepEqual(checkAnswer(code, d.rooms[0].points ? "plan" : "photos"), []); }
  assert.deepEqual([...room.fixtures.items.properties.type.enum].sort(), Object.keys(FIXTURES).sort());
  const part = md.slice(md.indexOf("## 10. "), md.indexOf("## 11. ")); for (const k of Object.keys(FIXTURES)) assert.ok(part.includes("`" + k + "`"), `в разделе 10 нет ${k}`);
  assert.deepEqual(room.finish.anyOf[0].properties.floor.anyOf[0].properties.material.enum.filter(Boolean).sort(), Object.keys(FLOORS).sort()); assert.deepEqual(room.finish.anyOf[0].properties.walls.anyOf[0].properties.material.enum.filter(Boolean).sort(), Object.keys(WALLS).sort());
  for (const m of [...Object.keys(FLOORS), ...Object.keys(WALLS)]) assert.ok(md.includes("`" + m + "`"), m); }
console.log("ok plan-photo");
