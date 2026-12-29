// Фон вокруг дома: список у клиента совпадает с модулем, сцены собираются без ошибок и не залезают на участок.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const root = "../custom_components/bms_tablet/", panel = root + "panel/";
// холст без браузера: рисунок не нужен, нужны только размеры
const pixels = (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
globalThis.document = { createElement: () => { const c = { width: 1, height: 1 }; const ctx = new Proxy({}, { get: (_, key) => (key === "createImageData" ? pixels : key === "getImageData" ? (x, y, w, h) => pixels(w, h) : /Gradient$/.test(String(key)) ? () => ({ addColorStop() {} }) : key === "measureText" ? () => ({ width: 1 }) : () => {}), set: () => true }); c.getContext = () => ctx; return c; } };
const THREE = await import(panel + "vendor/three.module.min.js");
const { townKit } = await import(panel + "town-kit.js"), { KINDS, surround } = await import(panel + "around.js");

const home3d = readFileSync(new URL(root + "web/js/ui/home3d.js", import.meta.url), "utf8"), list = [...home3d.match(/const PLACES = (\[.*?\]\]);/s)[1].matchAll(/\['(\w+)', '([^']+)'\]/g)];
assert.deepEqual(list.map((m) => m[1]).sort(), [...KINDS].sort(), "у каждого фона есть кнопка"); assert.equal(list[0][1], "forest", "первый и по умолчанию - лес");

const wood = new THREE.MeshStandardMaterial(); wood.userData.tile = 1;
const S = { M: new Proxy({ oak: wood }, { get: (t, k) => t[k] || wood }) }, K = townKit({ THREE, S, lampShader() {} });
const heavy = {};
for (const turn of [0, Math.PI / 2, 2.1]) for (const kind of turn ? ["village"] : [...KINDS, "нет такого"]) {
  const lot = { a1: -9, a2: 8, depth: 14 }, at = { x: 3, y: 12 }, lawn = new THREE.PlaneGeometry(17, 14).rotateX(-Math.PI / 2), trees = [{ x: at.x, y: at.y, s: 0.7, pine: true }], house = { x1: -6, x2: 4, z1: -11, z2: -3 }, own = kind === "city" ? { x1: house.x1, x2: house.x2, z1: house.z1, z2: house.z2 } : { x1: lot.a1 + 0.9, x2: lot.a2 - 0.9, z1: 0.9 - lot.depth, z2: -0.9 }; // в городе вокруг дома холл с цветами, чужого не должно быть только в самой квартире
  const town = surround(K, { kind, at, turn, ...lot, mid: { x: 3, y: 5 }, gaps: [[-0.8, 0.8], [5, 7.6]], lawn, trees, house }), back = new THREE.Matrix4().makeRotationY(turn).setPosition(at.x, 0, at.y).invert(), v = new THREE.Vector3(); let triangles = 0, inside = 0;
  town.root.traverse((o) => {
    if (!o.isMesh || o.material.isShaderMaterial) return; const p = o.geometry.attributes.position, piv = o.geometry.attributes.pivot; triangles += o.geometry.index.count / 3; assert.ok(piv && o.geometry.attributes.color, "есть цвет и опора для каждой вершины");
    for (let i = 0; i < p.count; i++) { v.set(p.getX(i), p.getY(i), p.getZ(i)); assert.ok(Number.isFinite(v.x + v.y + v.z), `${kind}: координаты посчитаны`); const y = v.y; v.applyMatrix4(back); if (y > 0.05 && (kind === "city" || piv.getW(i) > -9) && v.x > own.x1 && v.x < own.x2 && v.z < own.z2 && v.z > own.z1 && Math.hypot(piv.getX(i) - at.x, piv.getZ ? piv.getY(i) - at.y : 0) > 0.6) inside++; }
  });
  assert.equal(inside, 0, `${kind}: на участке ничего чужого`); assert.ok(triangles < 520000, `${kind}: ${triangles} треугольников, планшету тяжело`); if (!turn) heavy[kind] = Math.round(triangles / 1000);
  assert.equal(town.flat, kind === "city", "этаж вместо двора только в городе"); if (town.flat) { const e = town.walls.flatMap((w) => [w.a, w.b]); assert.ok(town.walls.length >= 8 && town.solids.length > 5 && e.every((p) => Number.isFinite(p.x + p.y)), "с этажа не выйти в воздух"); assert.ok(town.solids.every((q) => { const x = (q.x1 + q.x2) / 2 - at.x, z = (q.y1 + q.y2) / 2 - at.y; return x < house.x1 || x > house.x2 || z < house.z1 || z > house.z2; }), "вещи холла не стоят в квартире"); }
  const camera = { position: new THREE.Vector3(3, 20, 30) }, target = new THREE.Vector3(3, 0, 5); assert.equal(town.aim(camera, target, 6, 0), true, "первый кадр обновляет тени"); assert.equal(town.aim(camera, target, 6, 0), false, "камера стоит - тени не трогаем");
  for (const part of ["dawn", "day", "dusk", "night"]) town.paint(part, { cloudy: 0.5, falls: "snow", sun: new THREE.Vector3(1, 1, 1), low: new THREE.Color(0x9cc4ea) });
  assert.equal(K.U.uSnow.value, kind === "studio" ? 0 : 1, "снег ложится везде, кроме студии"); town.dispose();
}
{ // деревья стоят там же, когда к фону вернулись: первый показ не отличается от следующих
  const fresh = townKit({ THREE, S, lampShader() {} }), print = (kind) => { const town = surround(fresh, { kind, at: { x: 0, y: 0 }, turn: 0, a1: -9, a2: 8, depth: 14, mid: { x: 0, y: -7 }, lawn: new THREE.PlaneGeometry(17, 14).rotateX(-Math.PI / 2) }); let n = 0; town.root.traverse((o) => { if (o.isMesh && !o.material.isShaderMaterial) for (const v of o.geometry.attributes.pivot.array) n = (n * 31 + Math.round(v * 1000)) % 1000003; }); return n; };
  for (const kind of KINDS) { const first = print(kind); print("city"); assert.equal(print(kind), first, `${kind}: при возврате тот же`); }
}
console.log("around ok, тыс. треугольников:", JSON.stringify(heavy));
