/** Запуск: node tests/test_ties.mjs. Планшет: прибор за ИК-пультом и датчик, который включает свет. */
import assert from "node:assert/strict";
import { buildRoomsFromConfig, findTabletConfig, relevantEntityIds } from "../custom_components/bms_tablet/web/js/model/house.js";

const build = (ir) => {
  const states = new Map(Object.entries({ "media_player.tv": { state: "on", attributes: {} }, "light.a": { state: "on", attributes: {} }, "binary_sensor.m": { state: "off", attributes: {} }, ...(ir ? { "infrared.x": { state: ir, attributes: {} } } : {}),
    "sensor.bms_tablet_home": { state: "1", attributes: { tablet_id: "home", rooms: [{ area_id: "hall", name: "Зал", entities: [{ entity_id: "media_player.tv", name: "Зал Телевизор", role: "tv", via: "infrared.x" }, { entity_id: "light.a", name: "Зал Споты", role: "light" }, { entity_id: "binary_sensor.m", name: "Движение", role: "sensor_motion", lights: ["light.a", "light.none"] }] }] } } }));
  assert.ok(relevantEntityIds(states).has("infrared.x"), "планшет должен слышать пульт"); return buildRoomsFromConfig(findTabletConfig(states, ""), states)[0];
};
assert.equal(build("unknown").toggles[0].available, true); assert.equal(build("2026-12-27T00:00:00").toggles[0].available, true); assert.equal(build(null).toggles[0].available, true);
assert.equal(build("unavailable").toggles[0].available, false); assert.equal(build("unavailable").lights[0].available, true);
assert.equal(build("unknown").guards[0].lights, "включает: Споты");
console.log("ok ties");
