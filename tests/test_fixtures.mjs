/** Запуск: node tests/test_fixtures.mjs */
import assert from "node:assert/strict";
import * as F from "../custom_components/bms_tablet/panel/fixtures.js";
import * as G from "../custom_components/bms_tablet/panel/plan-geo.js";
import { compare, linesOf, pairs, report } from "../custom_components/bms_tablet/panel/plan-check.js";

// две комнаты рядом, дверь между ними, окно сверху
const flat = () => ({ rooms: [{ area_id: "a", name: "Спальня", x: 1, y: 1, w: 4, h: 4 }, { area_id: "b", name: "Кухня", x: 5, y: 1, w: 3, h: 4 }], items: [{ type: "door", x: 5, y: 3, rot: 90 }, { type: "window", x: 3, y: 1, rot: 0 }], devices: {}, fixtures: [] });
let f = flat();

// розетка прилипает к своей стене, не попадает в дверной проём, штора ищет окно
let at = F.spotFor(f, "socket", { x: 1.4, y: 3 }); assert.ok(at.x > 1 && at.x < 1.2 && at.y === 3 && at.rot === 270);
at = F.spotFor(f, "switch", { x: 4.9, y: 3 }); assert.ok(Math.abs(at.y - 3) > 0.45, "выключатель не в проёме");
at = F.spotFor(f, "curtain", { x: 2, y: 2 }); assert.deepEqual([at.x, at.rot], [3, 0]); assert.equal(F.spotFor(f, "curtain", { x: 7, y: 3 }), null, "на кухне окна нет");

// группа спотов, лента из трёх отрезков, выключатель с группами в соседней комнате
let read = F.readFixtures([{ type: "spots", points: [[2, 2], [4, 2], ["2,0", 4]], group: 4 }, { type: "strip", lines: [[2, 2, 4, 2], [4, 2, 4, 4]], height: 2.6 }, { type: "switch", x: 1, y: 2, keys: [["4"], [5, "6"]], kind: "pass" }, { type: "socket" }]);
assert.equal(read.length, 3); let got = F.equip(f, 0, read); assert.deepEqual([got.count, f.fixtures.length], [3, 3]);
assert.equal(f.fixtures[0].more.length, 2); assert.equal(f.fixtures[0].group, "4"); assert.deepEqual(f.fixtures[1].more[0].rot, 90); assert.deepEqual(f.fixtures[2].keys, [["4"], ["5", "6"]]);
assert.match(F.describeFix(f.fixtures[2]), /2 клавиши, проходной, группы 4, 5, 6/);

// правка по номеру: связь остаётся, та же вещь не двоится, лишнее убирается только в своей комнате
f.fixtures[0].entity = "light.a"; F.equip(f, 1, F.readFixtures([{ type: "socket", x: 7, y: 1, wall: 1 }]));
got = F.equip(f, 0, F.readFixtures([{ type: "spots", fixture: 1, points: [[2, 2], [4, 4]] }, { type: "switch", x: 1, y: 2.1 }]), [2, 4]);
assert.equal(f.fixtures.length, 3); assert.equal(got.gone, 1); assert.deepEqual([f.fixtures[0].entity, f.fixtures[0].more.length], ["light.a", 1]); assert.ok(f.fixtures.some((x) => x.type === "socket"), "чужую розетку не тронули");
// прибор не того вида не привязывается
got = F.equip(f, 0, F.readFixtures([{ type: "spots", fixture: 1, device: 1 }]), [], () => ({ id: "cover.a", role: "cover" })); assert.deepEqual([got.linked, got.wrong, f.fixtures[0].entity], [0, 1, "light.a"]);

// обмер по фото: общая стена едет вместе с соседом и дверью, далёкий от чертежа не принимается
f = flat(); assert.equal(G.reshape(f, 0, [{ x: 1, y: 1 }, { x: 5.3, y: 1 }, { x: 5.3, y: 5 }, { x: 1, y: 5 }]), "moved");
assert.deepEqual([f.rooms[0].w, f.rooms[1].x, f.rooms[1].w, f.items[0].x], [4.3, 5.3, 2.7, 5.3]);
assert.equal(G.reshape(f, 0, G.corners(f.rooms[0]).map((p) => ({ ...p }))), "same"); const was = JSON.stringify(f);
assert.equal(G.reshape(f, 0, [{ x: 1, y: 1 }, { x: 9, y: 1 }, { x: 9, y: 5 }, { x: 1, y: 5 }]), "refused"); assert.equal(JSON.stringify(f), was, "после отказа ничего не изменилось");

// сверка: имя находит пару, чужая роль не подходит, список строк для монтажника и ИИ
f = flat(); f.fixtures = [{ type: "spots", x: 3, y: 3, name: "Споты", group: "1" }, { type: "strip", x: 2, y: 2, w: 1, name: "Подсветка ниши", group: "2" }, { type: "curtain", x: 3, y: 1.1 }, { type: "socket", x: 1.1, y: 2 }];
const area = { area_id: "a", name: "Спальня" }, e = (id, name, role) => ({ id, name, role, area }), free = [e("light.1", "Споты спальни", "light"), e("light.2", "Подсветка", "light"), e("binary_sensor.1", "Датчик движения", "sensor")];
const res = compare({ floors: [f] }, { linked: [], free }, (_, i) => f.rooms[i].name), r = res.rooms[0];
assert.equal(r.plan.length, 3, "простую розетку в HA не ждут"); assert.equal(res.total.ha, 3); assert.deepEqual(r.pairs.map((p) => [p.thing.it.name, p.e.id]).sort(), [["Подсветка ниши", "light.2"], ["Споты", "light.1"]]);
assert.match(linesOf(r).join("\n"), /нет в Home Assistant: .*Шторы[\s\S]*нет на чертеже: .*Датчик движения/); assert.match(report(res), /Только на чертеже: 3/); assert.deepEqual(linesOf(res.rooms[1]), []);
assert.deepEqual(pairs([], free), []);
{ const strip = (name) => ({ kind: "fix", it: { type: "strip", name }, title: name }), one = (name) => pairs([strip("Подсветка шкафа")], [e("light.5", name, "light")])[0].sure; assert.equal(one("Подсветка лестницы"), false, "другой вид света сам не свяжется"); assert.equal(one("Подсветка"), true); }
// прибор удалили из Home Assistant: вещь снова ждёт пару, одиночный значок виден как удалённый; двор сверяется отдельной строкой
f = flat(); f.fixtures = [{ type: "spots", x: 3, y: 3, name: "Споты", entity: "light.old" }, { type: "sconce", x: -4, y: 2, name: "Фонарь" }]; f.devices = { "sensor.old": { x: 2, y: 2 } };
const lost = [{ id: "light.old", kind: "fix", key: 0, floor: 0, at: f.fixtures[0], name: "light.old" }, { id: "sensor.old", kind: "device", key: "sensor.old", floor: 0, at: { x: 2, y: 2 }, name: "Датчик" }], yard = { area_id: "y", name: "Двор" };
const more = compare({ floors: [f] }, { linked: [], lost, free: [{ id: "light.9", name: "Фонарь у ворот", role: "light", area: yard }, { id: "light.8", name: "Гараж", role: "light", area: { area_id: "g", name: "Гараж" } }] }, (_, i) => f.rooms[i].name, (o) => o.area === yard), out = more.rooms.at(-1);
assert.deepEqual([more.rooms[0].plan[0].lost, more.rooms[0].gone.map((l) => l.id), more.total.plan], ["light.old", ["sensor.old"], 3]);
assert.deepEqual([out.ri, out.plan.length, out.ha.map((o) => o.id), out.pairs[0].e.id, more.homeless.map((o) => o.id)], [-1, 1, ["light.9"], "light.9", ["light.8"]]);
assert.match(report(more), /Споты \(прибор удалили\)[\s\S]*остались: Датчик[\s\S]*Двор и вне комнат/);
// связанное из списка не пропадает; снятое держится, пока его помнит keep; занятый прибор виден
{
  const { keyOf, fits } = await import("../custom_components/bms_tablet/panel/plan-check.js");
  const f = flat(); f.fixtures = [{ type: "spots", x: 3, y: 3, name: "Споты", entity: "light.1" }, { type: "cassette", x: 2, y: 2, name: "Кондиционер" }, { type: "socket", x: 1.1, y: 2 }]; f.items[0].motor = "cover.1"; f.items.push({ type: "fridge", x: 6, y: 2, entity: "switch.1" });
  const row = (id, kind, key, at, role) => ({ id, kind, key, floor: 0, at, name: id, role, area }), linked = [row("light.1", "fix", 0, f.fixtures[0], "light"), row("cover.1", "item", 0, f.items[0], "cover"), row("switch.1", "item", 2, f.items[2], "other")];
  const run = (keep) => compare({ floors: [f] }, { linked, free: [e("climate.1", "Кондиционер", "ac")] }, (_, i) => f.rooms[i].name, undefined, keep), all = (r) => r.rooms.flatMap((x) => x.things), one = run();
  assert.deepEqual(all(one).map((t) => [t.title, t.id]).sort(), [["Дверь: мотор", "cover.1"], ["Кондиционер", null], ["Споты", "light.1"], ["Холодильник", "switch.1"]]);
  assert.equal(one.total.plan, 1); assert.equal(one.busy.get("light.1").title, "Споты"); assert.equal(one.all.length, 4);
  const fridge = all(one).find((t) => t.it.type === "fridge"); assert.ok(fits(fridge, { id: "switch.9", role: "other" })); assert.ok(!fits(fridge, { id: "light.9", role: "light" })); assert.ok(!fits(all(one).find((t) => t.title === "Споты"), { id: "switch.9", role: "other" }));
  delete f.items[2].entity; assert.equal(all(run()).length, 3); assert.equal(all(run(new Set([keyOf(fridge)]))).length, 4, "связь сняли, а строка осталась");
}
console.log("ok fixtures");
