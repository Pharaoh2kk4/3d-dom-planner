// Датчики в отчёте: заряд батареи, несколько датчиков в комнате, история термостата.
import assert from "node:assert/strict";
const web = "../custom_components/bms_tablet/web/js/";
const { batteryOf, buildRoomsFromConfig } = await import(web + "model/house.js");
const { daySeries } = await import(web + "house-data.js");
const S = (state, attributes = {}) => ({ state, attributes });
const states = new Map(Object.entries({
  "sensor.t": S("21.5"), "sensor.t2": S("unavailable"), "sensor.b": S("9"), "sensor.full": S("88.6"), "sensor.lost": S("unavailable"), "binary_sensor.low": S("on"), "binary_sensor.leak": S("off"),
  "climate.r": S("heat", { current_temperature: 21, temperature: 22, hvac_modes: ["off", "heat"] }), "sensor.own": S("20", { battery_level: 15 }),
}));
assert.deepEqual(batteryOf(states, "sensor.b"), { level: 9, low: true }); assert.deepEqual(batteryOf(states, "sensor.full"), { level: 89, low: false });
assert.deepEqual(batteryOf(states, "binary_sensor.low"), { level: null, low: true }); assert.equal(batteryOf(states, "sensor.lost"), null); assert.equal(batteryOf(states, null), null);
assert.deepEqual(batteryOf(states, null, states.get("sensor.own")), { level: 15, low: true });
const e = (entityId, role, battery = null) => ({ entityId, name: entityId, role, battery, icon: null, zone: null });
const [room] = buildRoomsFromConfig({ rooms: [{ areaId: "a", name: "Кухня", entities: [e("sensor.t2", "sensor_air_temp"), e("sensor.t", "sensor_air_temp", "sensor.full"), e("binary_sensor.leak", "sensor_leak", "sensor.b"), e("climate.r", "radiator", "binary_sensor.low")] }] }, states);
assert.equal(room.sensors.airTempId, "sensor.t"); assert.deepEqual(room.probes.map((p) => [p.id, p.available, p.battery?.level ?? null]), [["sensor.t2", false, null], ["sensor.t", true, 89]]);
assert.equal(room.guards[0].battery.level, 9); assert.equal(room.climates[0].battery.low, true); assert.equal(room.climates[0].available, true);
const end = 1_800_000_000_000, at = end / 1000 - 3600;
assert.equal(daySeries([{ s: "heat", a: { current_temperature: 21.3 }, lu: at }], end, "current_temperature").at(-1)[1], 21.3); assert.equal(daySeries([{ s: "19", lu: at }], end).at(-1)[1], 19);
console.log("ok sensors-report");
