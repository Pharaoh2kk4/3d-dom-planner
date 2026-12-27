/** Запуск: node tests/test_plan_catalog.mjs */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FURNITURE, LOOKS, fitTo, guess, readLook, sizeLimits, solids, suggest } from "../custom_components/bms_tablet/panel/catalog.js";
import * as G from "../custom_components/bms_tablet/panel/plan-geo.js";

// название -> предмет
for (const [name, type, shape] of [["диван", "sofa"], ["Угловой диван", "sofa", "right"], ["стол", "dining"], ["Круглый стол", "dining", "round"], ["журнальный столик", "coffee"], ["рабочий стол", "desk"], ["стул", "chair"], ["офисное кресло", "chair"], ["Ковёр", "rug"], ["ковер", "rug"], ["шкаф-купе", "wardrobe", "sliding"], ["книжный шкаф", "shelf"], ["тумба под тв", "tvstand"], ["Прикроватная тумба", "nightstand"], ["душевая кабина", "shower"], ["столешница", "kitchen"], ["беговая дорожка", "custom"], ["пианино", "custom"], ["настольная лампа", "custom"]]) {
  const g = guess(name); assert.equal(g.type, type, name); assert.equal(g.look?.shape, shape, name);
}
assert.equal(guess("  "), null); for (const [type, [title]] of Object.entries(FURNITURE)) assert.equal(guess(title).type, type, title);
assert.ok(suggest("", { w: 2.2, h: 0.95 })[0] === "sofa"); assert.deepEqual(suggest("ди"), ["sofa"]); assert.deepEqual(suggest("самокат"), []);

// область -> место: спиной к стене, внутри комнаты, размер по области
const rooms = [{ x: 1, y: 1, w: 5, h: 4 }], size = (it) => { const s = sizeLimits(it.type); return [it.w || s.w0, it.d || s.d0]; };
for (const [area, type, rot] of [[{ x: 2, y: 1.1, w: 2.4, h: 0.9 }, "sofa", 0], [{ x: 1.1, y: 2, w: 0.9, h: 2.4 }, "sofa", 270], [{ x: 2, y: 4, w: 2.4, h: 0.9 }, "sofa", 180], [{ x: 5.4, y: 2, w: 0.5, h: 2 }, "wardrobe", 90], [{ x: 1.1, y: 2, w: 2, h: 1.6 }, "bed", 270], [{ x: 3.2, y: 3.2, w: 2.7, h: 1.7 }, "sofa", 180], [{ x: 3, y: 2, w: 1.2, h: 2.4 }, "dining", 90]]) {
  const it = fitTo(rooms, area, type), [w, d] = size(it); assert.equal(it.rot, rot, type);
  for (const p of G.footprint(it, w, d)) assert.ok(G.inside(G.corners(rooms[0]), p.x, p.y), `${type} торчит из комнаты`);
  assert.deepEqual((rot % 180 ? [d, w] : [w, d]).map((v) => v.toFixed(2)), [area.w, area.h].map((v) => v.toFixed(2)), type);
}
assert.equal(fitTo(rooms, { x: 3.2, y: 3.2, w: 2.7, h: 1.7 }, "sofa").look.shape, "left", "угол дивана в углу комнаты"); assert.equal(fitTo(rooms, { x: 1.1, y: 3.2, w: 2.7, h: 1.7 }, "sofa").look.shape, "right");
const tap = fitTo(rooms, { x: 3, y: 1.3, w: 0, h: 0 }, "dresser", null, true); assert.deepEqual([tap.rot, tap.w, tap.d], [0, undefined, undefined]); assert.ok(tap.y < 1.31);
assert.equal(size(fitTo(rooms, { x: 2, y: 2, w: 3, h: 3 }, "chair"))[0], 0.8); // стул трёх метров не бывает
{ const L = { type: "sofa", x: 0, y: 0, rot: 0, look: { shape: "left" } }, two = solids(L, 2.6, 1.7); assert.equal(two.length, 2); assert.ok(!two.some((p) => G.inside(p, 0.8, 0.6)) && two.some((p) => G.inside(p, -0.9, 0.6))); }

// вид с фото: чужое отбрасывается, детали переводятся в доли и не вылезают за предмет
assert.equal(readLook("sofa", { color: "red", shape: "round", material: "lava", height: -1 }, { w: 2, d: 1 }), null);
assert.deepEqual(readLook("sofa", { color: "AABBCC", shape: "left", material: "leather", height: 9 }, { w: 2, d: 1 }), { h: 1.4, shape: "left", color: "#aabbcc", material: "leather" });
const box = { shape: "box", x: 0, y: 0, z: 0, width: 3, height: 1, depth: 0.5, color: "#101010", material: "wood" }, made = readLook("custom", { parts: [box, { ...box, shape: "cone" }, { ...box, width: 0 }, { ...box, shape: "cylinder", axis: "x", y: "0,5", width: 0.5, height: 0.5 }] }, { w: 1.5, d: 0.6 });
assert.equal(made.parts.length, 2); assert.deepEqual([made.parts[0].w, made.parts[0].h, made.parts[1].a, made.parts[1].y, made.h], [1, 1, "x", 0.5, 1]);
assert.ok(readLook("custom", { parts: Array(200).fill(box) }, { w: 3, d: 1 }).parts.length === 60);

// сервер знает те же предметы, формы и материалы
const py = readFileSync(new URL("../custom_components/bms_tablet/validation.py", import.meta.url), "utf8"), block = (name) => [...py.split(`${name} = `)[1].split(")\n")[0].matchAll(/"(\w+)"/g)].map((m) => m[1]);
assert.deepEqual(block("PLAN_ITEMS").sort(), Object.keys(FURNITURE).sort()); assert.deepEqual([...new Set(Object.values(LOOKS).flatMap((l) => Object.keys(l.shapes || {})))].sort(), block("LOOK_SHAPES").sort());
console.log("ok plan-catalog");
