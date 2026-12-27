/** Запуск: node tests/test_plan_link.mjs */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FURNITURE, LINKED } from "../custom_components/bms_tablet/panel/catalog.js";
import { MODELS, modelFor, modelOf, modelsFor } from "../custom_components/bms_tablet/panel/furniture.js";
import * as G from "../custom_components/bms_tablet/panel/plan-geo.js";
import { besideOpening, canBe, contacts, linkable, links, probe, stateOf, survey, twin } from "../custom_components/bms_tablet/panel/plan-link.js";
import { arrange, standing } from "../custom_components/bms_tablet/panel/plan-photo.js";

// выбранный вид главнее названия, но только если такая роль его умеет
assert.equal(modelFor("Розетка 3", "other"), "box"); assert.equal(modelOf({ model: "fridge" }, "Розетка 3", "other"), "fridge"); assert.equal(modelOf({ model: "fridge" }, "Люстра", "light"), "lamp"); assert.equal(modelOf(undefined, "Стиралка", "other"), "washer");
assert.deepEqual(modelsFor("sensor_leak"), []); for (const role of ["light", "cover", "camera", "media", "radiator", "floor", "other", "fan"]) for (const m of modelsFor(role)) assert.ok(MODELS[m], m);
assert.ok(standing("Розетка 3", "other", { model: "washer" })); assert.equal(standing("Розетка 3", "other"), null);

// сводка: связано, потеряно, молчит, снято с планшета, не на плане
const e = (entity_id, name, role) => ({ entity_id, name, role }), area = { area_id: "a", name: "Кухня" };
const list = [e("light.a", "Свет", "light"), e("switch.b", "Холодильник", "other"), e("cover.c", "Дверь", "cover"), e("light.new", "Торшёр", "light"), e("switch.off", "Лишнее", "other"), e("switch.h", "Скрыто", "hidden"), e("switch.x", "Торшер", "other")];
const plan = { names: { "light.old": "Торшер" }, floors: [{ name: "1", rooms: [], items: [{ type: "door", x: 1, y: 0, motor: "cover.c" }, { type: "fridge", x: 2, y: 2, entity: "switch.b" }], devices: { "light.a": { x: 1, y: 1 }, "light.old": { x: 2, y: 1 }, "switch.off": { x: 3, y: 1 } } }] };
const s = survey(plan, { areas: [area], entitiesOf: () => list, roleOf: (_, o) => o.role, off: (_, o) => o.entity_id === "switch.off", states: { "switch.b": { state: "unavailable" } } }), ids = (l) => l.map((o) => o.id).sort();
assert.deepEqual([ids(s.linked), ids(s.lost), ids(s.silent), ids(s.off), ids(s.free)], [["cover.c", "light.a", "switch.b"], ["light.old"], ["switch.b"], ["switch.off"], ["light.new", "switch.x"]]);
assert.equal(s.lost[0].name, "Торшер"); assert.equal(twin(s.lost[0], s.free).id, "light.new"); assert.equal(links(plan).length, 5); // розетка с тем же именем лампу не заменит
assert.ok(canBe({ id: "switch.b", role: "other" }) && !canBe({ id: "light.a", role: "light" }) && !canBe({ id: "switch.l", role: "light" })); assert.ok(linkable({ type: "fridge" }) && !linkable({ type: "sofa" }));

// датчик открытия достаётся ближайшему проёму без мотора, и поставленный кнопкой попадает к своему
const rooms = [{ area_id: "a", x: 0, y: 0, w: 4, h: 4 }, { area_id: "b", x: 0, y: 4, w: 4, h: 3 }], door = { type: "door", x: 1, y: 4, rot: 0 }, win = { type: "window", x: 3, y: 0, rot: 0 };
const f = { items: [door, win], devices: { "binary_sensor.d": besideOpening(rooms, door, "b"), "binary_sensor.w": { x: 3.9, y: 0.2 }, "binary_sensor.far": { x: 2, y: 2 } } };
assert.equal(G.roomAt(rooms, f.devices["binary_sensor.d"].x, f.devices["binary_sensor.d"].y), 1); assert.deepEqual([...contacts(f, () => "sensor_contact")], [["binary_sensor.d", 0], ["binary_sensor.w", 1]]);
door.motor = "cover.c"; assert.deepEqual([...contacts(f, () => "sensor_contact")], [["binary_sensor.w", 1]]);

// состояние словами
for (const [state, role, attributes, text, tone] of [["unavailable", "light", {}, "Не на связи", "lost"], ["on", "light", { brightness: 128 }, "Включено, 50%", "on"], ["off", "other", {}, "Выключено", "off"], ["on", "sensor_leak", {}, "Протечка!", "on"], ["21.84", "sensor_air_temp", { unit_of_measurement: "°C" }, "21,8 °C", "on"], ["open", "cover", { current_position: 40 }, "Открыто на 40%", "on"], ["heat", "radiator", { hvac_modes: ["heat", "off"], hvac_action: "idle", current_temperature: 21, temperature: 22 }, "Тепло набрано, сейчас 21°, задано 22°", "on"]])
  assert.deepEqual(stateOf({ state, attributes }, role), { text, tone }, text);
assert.equal(stateOf(undefined, "light").tone, "lost");

// проверка: команда по состоянию, про дверь и розетку сначала спрашиваем, датчики не трогаем
const p = (id, role, state, attributes = {}, risky) => probe(id, role, { state, attributes }, "Имя", risky);
assert.equal(p("light.a", "light", "off").service, "turn_on"); assert.equal(p("light.a", "light", "off").ask, null); assert.ok(p("switch.b", "other", "on").ask); assert.equal(p("cover.c", "cover", "open", { current_position: 100 }).service, "close_cover");
assert.equal(p("cover.c", "cover", "opening").service, "stop_cover"); assert.ok(p("cover.c", "cover", "closed", {}, true).ask); assert.deepEqual(p("climate.r", "radiator", "off", { hvac_modes: ["off", "heat"] }).data, { entity_id: "climate.r", hvac_mode: "heat" });
assert.equal(p("binary_sensor.d", "sensor_contact", "on"), null); assert.equal(p("light.a", "light", "unavailable"), null);

// «Розетка 3» стала стиральной машиной: встаёт к стене прямоугольной комнаты
const at = arrange({ rooms, items: [], devices: {} }, 0, [{ type: "washer", x: 2, y: 1.2 }], [{ id: "switch.b", name: "Розетка 3", role: "other", model: "washer" }]).places["switch.b"]; assert.ok(at.y < 0.6 && at.rot === 0);

// сервер знает те же модели и ту же мебель
const py = readFileSync(new URL("../custom_components/bms_tablet/validation.py", import.meta.url), "utf8"), block = (name) => [...py.split(`${name} = `)[1].split(")\n")[0].matchAll(/"(\w+)"/g)].map((m) => m[1]).sort();
assert.deepEqual(block("PLAN_MODELS"), Object.keys(MODELS).sort()); assert.deepEqual(block("PLAN_LINKED"), [...LINKED].sort()); for (const t of LINKED) assert.ok(FURNITURE[t]);
// ИК-пульт: в «не на плане» не просится, а пропав из сети, попадает в проблемы
{ const all = [e("media_player.tv", "Телевизор", "tv"), e("remote.ir", "ИК-пульт", "remote")], home = (state) => ({ areas: [area], entitiesOf: () => all, roleOf: (_, o) => o.role, off: () => false, states: { "remote.ir": { state } } }), empty = { floors: [{ name: "1", rooms: [], items: [], devices: {} }] };
  let got = survey(empty, home("unknown")); assert.deepEqual([ids(got.free), ids(got.remotes), ids(got.silent), got.remotes[0].placed], [["media_player.tv"], ["remote.ir"], [], false]);
  got = survey({ floors: [{ ...empty.floors[0], devices: { "remote.ir": { x: 1, y: 1 } } }] }, home("unavailable")); assert.deepEqual([ids(got.linked), ids(got.silent), got.remotes[0].placed, got.silent[0].floor], [[], ["remote.ir"], true, 0]);
  assert.equal(p("remote.ir", "remote", "on"), null); assert.equal(stateOf({ state: "unknown", attributes: {} }, "remote").text, "На связи"); assert.equal(modelFor("ИК-пульт телевизора", "remote"), "box"); }
console.log("ok plan-link");
