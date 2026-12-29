// Планшет: лампы с яркостью и цветом, цена электричества, состояние дома, вызов домофона.
import assert from "node:assert/strict";
const web = "../custom_components/bms_tablet/web/js/";
const { lightTuning, kelvinAt, percentOf, nearestSwatch } = await import(web + "model/tuning.js");
const { monthCost, priceAt, withCosts, sum } = await import(web + "model/tariff.js");
const { houseHealth, healthTitle, openToStreet } = await import(web + "model/health.js");
const { buildRoomsFromConfig, parseTabletConfig } = await import(web + "model/house.js");
const { serviceCalls, applyAction } = await import(web + "model/actions.js");
const { doorCall } = await import(web + "ui/door.js");
const S = (state, attributes = {}, more = {}) => ({ state, attributes, ...more });

// ---- что умеет лампа
assert.equal(lightTuning({ supported_color_modes: ["onoff"] }), null, "только вкл/выкл: настраивать нечего"); assert.equal(lightTuning(undefined), null);
assert.deepEqual(lightTuning({ supported_color_modes: ["brightness"] }), { dim: true, white: null, color: null, tones: null });
const both = lightTuning({ supported_color_modes: ["color_temp", "hs"], color_mode: "color_temp", color_temp_kelvin: 3000, rgb_color: [255, 180, 107], min_color_temp_kelvin: 2000, max_color_temp_kelvin: 6000 });
assert.deepEqual(both.white, { min: 2000, max: 6000, now: 3000 }); assert.deepEqual(both.color, { now: null }, "белый свет - это не цвет");
assert.deepEqual(lightTuning({}, "wnc", "n"), { dim: false, white: null, color: null, tones: { order: ["w", "n", "c"], now: "n" } });
assert.equal(kelvinAt(both.white, 25), 3000); assert.equal(percentOf(both.white, 3000), 25); assert.equal(nearestSwatch([250, 62, 45]), 2); assert.equal(nearestSwatch(null), -1);

// ---- нажатия на лампу
const lamp = { id: "a", name: "A", lights: [{ id: "light.x", isOn: false, brightness: null, tune: both }], climates: [], covers: [], toggles: [], cameras: [] };
assert.deepEqual(serviceCalls({ type: "LightDim", id: "light.x", percent: 40 }, [lamp])[0], { domain: "light", service: "turn_on", service_data: { brightness_pct: 40 }, target: { entity_id: "light.x" } });
const dimmed = applyAction([lamp], { type: "LightDim", id: "light.x", percent: 40 })[0].lights[0]; assert.equal(dimmed.isOn, true); assert.equal(dimmed.brightness, 40);
const red = applyAction([lamp], { type: "LightColor", id: "light.x", rgb: [255, 0, 0] })[0].lights[0]; assert.deepEqual(red.tune.color.now, [255, 0, 0]); assert.equal(red.tune.white.now, null);

// ---- цены
const T = [[200, 650], [500, 900], [1000, 1100], [null, 1600]];
assert.equal(monthCost(T, 300), 220000); assert.equal(monthCost(T, 0), 0); assert.equal(priceAt(T, 199), 650); assert.equal(priceAt(T, 200), 900); assert.equal(priceAt(T, 5000), 1600);
const days = [new Date(2026, 10, 29), new Date(2026, 10, 30), new Date(2026, 11, 1)].map((day) => ({ day, kwh: 150 }));
assert.deepEqual(withCosts(days, T).map((d) => d.cost), [97500, 50 * 650 + 100 * 900, 97500], "с первого числа ступени начинаются заново");
assert.equal(sum(6370).replace(/\s/g, " "), "6 400 сум");

// ---- состояние дома
const e = (entityId, name, role, battery = null) => ({ entityId, name, role, battery, icon: null, zone: null, tones: null, tone: null });
const house = (states, extra = []) => buildRoomsFromConfig({ rooms: [{ areaId: "k", name: "Кухня", entities: [e("cover.d", "Дверь кухни", "cover"), e("cover.w", "Окно кухни", "cover"), e("binary_sensor.l", "Датчик воды", "sensor_leak", "sensor.b"), e("sensor.t", "Температура", "sensor_air_temp"), ...extra] },
  { areaId: "h", name: "Прихожая", entities: [e("cover.in", "Входная дверь", "cover")] }] }, new Map(Object.entries({ "cover.d": S("open", { current_position: 100 }), "cover.w": S("closed", { current_position: 0 }), "cover.in": S("closed", { current_position: 0 }), "binary_sensor.l": S("off"), "sensor.b": S("80"), "sensor.t": S("22"), ...states })));
const levels = (states, weather, extra) => { const h = houseHealth(house(states, extra), weather); return [h.level, h.items.map((i) => i.text)]; };
assert.deepEqual(levels({}, { temperature: -5 }), ["ok", []], "открытая межкомнатная дверь - это нормально");
assert.equal(healthTitle(houseHealth(house({}))), "Всё в порядке");
const windowOpen = { "cover.w": S("open", { current_position: 100 }) };
assert.equal(levels(windowOpen, { temperature: 24, condition: "sunny" })[0], "ok", "летом окно открыто нарочно"); assert.match(levels(windowOpen, { temperature: -5 })[1][0], /Окно кухни, а на улице холодно/); assert.match(levels(windowOpen, { temperature: 15, condition: "rainy" })[1][0], /осадки/);
assert.deepEqual(levels({ "cover.in": S("open", { current_position: 100 }) }), ["warn", ["Открыто: Входная дверь"]]); assert.deepEqual(openToStreet(house(windowOpen)).map((o) => o.name), ["Окно кухни"]);
assert.match(levels({ "sensor.b": S("9") })[1][0], /батарейку: Датчик воды, 9%/); assert.deepEqual(levels({ "sensor.t": S("unavailable") }), ["warn", ["Нет связи: Температура"]]); assert.match(levels({ "sensor.t": S("4") })[1][0], /Холодно: 4°/);
const wet = houseHealth(house({ "binary_sensor.l": S("on"), "sensor.b": S("9") })); assert.equal(wet.level, "alarm"); assert.equal(healthTitle(wet), "Протечка воды"); assert.ok(!wet.fine.includes("Протечек нет"));

// ---- настройки из интеграции и домофон
const empty = parseTabletConfig({ tablet_id: "home", rooms: [] }).settings; assert.deepEqual([empty.scenes, empty.leave, empty.offAt, empty.door], [[], false, null, null], "старая интеграция: разделов просто нет");
const full = parseTabletConfig({ tablet_id: "home", rooms: [], leave: true, off_at: "2026-12-26T18:00:00+00:00", scenes: [{ entity_id: "scene.a", name: "А" }, {}], doorstation: { call: "binary_sensor.c" } }).settings;
assert.deepEqual([full.scenes, full.leave, full.offAt, full.door.name, full.door.call], [[{ id: "scene.a", name: "А" }], true, Date.UTC(2026, 11, 26, 18), "Домофон", "binary_sensor.c"]);
const ring = (s) => doorCall({ call: "c" }, new Map(s ? [["c", s]] : [])).state;
assert.deepEqual([ring(S("on", { call_state: "ringing" })), ring(S("on", { call_state: "answered" })), ring(S("on")), ring(S("off")), ring(S("unavailable", { call_state: "ringing" })), ring(null), doorCall(null, new Map()).state], ["ringing", "answered", "ringing", "idle", "idle", "idle", "idle"]);
console.log("ok tablet-extras");

// температура комнаты: датчик воздуха, потом термостат радиатора, но никогда не тёплый пол
{
  const { roomAir } = await import('../custom_components/bms_tablet/web/js/model/summary.js');
  const floor = { id: 'climate.floor', kind: 'FLOOR', available: true, current: 28 }; const rad = { id: 'climate.rad', kind: 'RADIATOR', available: true, current: 21 };
  const room = (airTemp, climates) => ({ id: 'r', sensors: { airTemp, airTempId: airTemp == null ? null : 'sensor.t' }, climates });
  assert.equal(roomAir(room(22.5, [floor, rad])).value, 22.5);
  assert.equal(roomAir(room(null, [floor, rad])).value, 21);
  assert.equal(roomAir(room(null, [floor])), null);
  assert.equal(roomAir(room(null, [{ ...rad, available: false }])), null);
}

// история энергии: дни, недели с понедельника, месяцы, листание назад
{
  const { dayRows, energyWindow, perDay } = await import('../custom_components/bms_tablet/web/js/model/energy.js');
  const today = new Date(2026, 11, 26); const first = new Date(2025, 0, 1); const begin = new Date(2026, 9, 1); const stat = [];
  for (let d = new Date(begin); +d <= +today; d.setDate(d.getDate() + 1)) stat.push({ start: +d, change: 2 });
  const rows = dayRows({ grid: stat, a: stat.map((x) => ({ ...x, change: 0.5 })) }, ['grid'], ['a'], first, today);
  assert.equal(rows.length, 725); assert.equal(+rows.at(-1).day, +today); assert.equal(rows[0].known, false);
  const day = energyWindow(rows, 'day'); assert.equal(day.bars.length, 7); assert.equal(day.kwh, 14); assert.equal(day.bars.at(-1).now, true); assert.deepEqual([day.older, day.newer], [true, false]); assert.equal(day.bars[0].parts[0], 0.5);
  const week = energyWindow(rows, 'week'); assert.equal(week.bars.at(-1).from.getDay(), 1); assert.equal(week.bars.at(-1).days, 6); assert.equal(week.bars.at(-2).kwh, 14);
  const month = energyWindow(rows, 'month'); assert.equal(month.bars.at(-1).kwh, 52); assert.equal(month.bars.at(-2).kwh, 60); assert.equal(month.bars[0].known, false); assert.equal(month.older, false);
  const back = energyWindow(rows, 'day', 1); assert.equal(+back.bars.at(-1).from, +new Date(2026, 11, 19)); assert.equal(back.newer, true); assert.equal(perDay(rows, back.bars), 2); assert.equal(perDay(rows, energyWindow(rows, 'day', 60).bars), null);
}

// ---- значок лампы: вид с чертежа важнее названия, горящая лампа рисуется залитой
{
  const { lightIcon, litIcon, lampsFromPlan } = await import(web + "ui/components.js"), { ICONS } = await import(web + "ui/icons.js"), { EXTRA_ICONS } = await import(web + "ui/icons-extra.js");
  const by = { "Споты зала": "light_spot", "Трек": "light_track", "Подсветка ТВ": "light_strip", "Люстра": "light_chandelier", "Подвес над столом": "light_pendant", "Бра слева": "light_sconce", "Торшер": "light_floor", "Подсветка лестницы": "light_stairs", "Фонарь у входа": "light_flood", "Свет": "ic_light", "Лампа": "ic_light" };
  for (const [name, want] of Object.entries(by)) assert.equal(lightIcon(name, "light.x"), want, name);
  lampsFromPlan({ floors: [{ devices: { "light.b": { x: 1, y: 1, model: "sconce" } }, fixtures: [{ type: "track", entity: "light.a" }, { type: "lamp", entity: "light.c" }, { type: "lightbox", entity: "light.d" }, { type: "curtain", entity: "cover.a" }] }] });
  assert.deepEqual([lightIcon("Свет 1", "light.a"), lightIcon("Свет 2", "light.b"), lightIcon("Свет 3", "light.c"), lightIcon("Подвесы", "light.c"), lightIcon("Свет", "light.d"), lightIcon("Споты", "light.z")], ["light_track", "light_sconce", "light_chandelier", "light_pendant", "light_panel", "light_spot"]);
  const three = await import("../custom_components/bms_tablet/panel/icons3d.js"); for (const [k, v] of Object.entries(EXTRA_ICONS)) if (k.startsWith("light_")) assert.equal(three.ICONS[k], v, `в 3D и на плитке один рисунок: ${k}`);
  assert.equal(three.iconFor("spots", "light", "light.a"), EXTRA_ICONS.light_spot); assert.equal(three.iconFor("lamp", "light", "light.a", "Подвесы"), EXTRA_ICONS.light_pendant); assert.equal(three.iconFor("lamp", "light", "light.a", "Свет"), three.ICONS.light); assert.equal(three.iconFor("lamp", "", "", "", "lightbox"), EXTRA_ICONS.light_panel);
  lampsFromPlan(null); assert.equal(lightIcon("Свет 1", "light.a"), "ic_light", "плана нет - по названию");
  for (const name of new Set([...Object.values(by), "light_panel", "light_linear"])) assert.ok((ICONS[name] || EXTRA_ICONS[name]) && (ICONS[litIcon(name)] || EXTRA_ICONS[litIcon(name)]), name);
}
{ const { isCurtain } = await import("../custom_components/bms_tablet/web/js/model/navigation.js"), is = (name, deviceClass = null) => isCurtain({ id: "cover.x", name, deviceClass });
  assert.ok(is("Рулонная кухни") && is("Жалюзи") && is("Что угодно", "shade")); assert.ok(!is("Ворота") && !is("Окно кухни")); }
