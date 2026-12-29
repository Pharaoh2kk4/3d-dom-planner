// Тестовая подмена Home Assistant. Дом и план берутся из редактора плана (plan-editor).
export function createConnection() {
  const home = JSON.parse(localStorage.getItem("fake-home") || "{}");
  const names = JSON.parse(localStorage.getItem("fake-areas") || "[]");
  const states = new Map(), listeners = [];
  const put = (entity_id, state, attributes = {}) => states.set(entity_id, { entity_id, state, attributes });
  for (const area of names) for (const e of area.entities) put(e.entity_id, e.state, e.domain === "sensor" ? (e.role === "sensor_humidity" ? { unit_of_measurement: "%", device_class: "humidity" } : { unit_of_measurement: "°C", device_class: "temperature" })
    : e.role === "radiator" || e.role === "floor" ? { friendly_name: e.name, temperature: e.role === "floor" ? 26 : 22, current_temperature: (e.role === "floor" ? 25 : 21) + (e.entity_id.length * 3 + e.entity_id.charCodeAt(9)) % 9 / 10, min_temp: 5, max_temp: 35, target_temp_step: 0.5, hvac_modes: ["off", "heat"], hvac_action: e.state === "heat" ? "heating" : "off" } : e.domain === "climate" ? { friendly_name: e.name, temperature: 24, current_temperature: 26, min_temp: 16, max_temp: 30, hvac_modes: ["off", "cool", "heat"] } : e.domain === "cover" ? { friendly_name: e.name, current_position: e.state === "open" ? 100 : 0, device_class: /ворот/i.test(e.name) ? "gate" : /двер/i.test(e.name) ? "door" : /окно/i.test(e.name) ? "window" : "curtain" } : { friendly_name: e.name });
  for (const area of names) for (const e of area.entities) if (e.battery != null) put(`sensor.${e.entity_id.replace(".", "_")}_battery`, String(e.battery), { device_class: "battery", unit_of_measurement: "%" });
  // ---- лампы с яркостью и цветом: остальные только включаются и выключаются
  const LAMPS = { "Споты гостиной": { supported_color_modes: ["color_temp"], color_mode: "color_temp", color_temp_kelvin: 3000, brightness: 204, min_color_temp_kelvin: 2200, max_color_temp_kelvin: 6500 },
    "Подсветка ТВ": { supported_color_modes: ["color_temp", "hs"], color_mode: "hs", rgb_color: [160, 70, 255], brightness: 180, min_color_temp_kelvin: 2200, max_color_temp_kelvin: 6500 },
    "Трек": { supported_color_modes: ["brightness"], color_mode: "brightness", brightness: 255 }, "Свет кухни": { supported_color_modes: ["brightness"], color_mode: "brightness", brightness: 255 },
    "Подсветка": { supported_color_modes: ["hs"], color_mode: "hs", rgb_color: [255, 140, 26], brightness: 200 } };
  const SHOWN = ["color_mode", "brightness", "rgb_color", "color_temp_kelvin"], lampMemory = new Map(); // у выключенной лампы Home Assistant этих атрибутов не отдаёт
  const everything = names.flatMap((a) => a.entities), idOf = (name) => everything.find((e) => e.name === name)?.entity_id;
  const dress = (s, more = {}) => { const base = LAMPS[everything.find((e) => e.entity_id === s.entity_id)?.name]; if (!base) return; const now = { ...base, ...lampMemory.get(s.entity_id), ...more }; if (more.rgb_color) now.color_mode = "hs"; if (more.color_temp_kelvin) { now.color_mode = "color_temp"; now.rgb_color = undefined; } lampMemory.set(s.entity_id, now);
    s.attributes = { ...now }; if (s.state !== "on") for (const k of SHOWN) delete s.attributes[k]; };
  for (const e of everything) if (states.has(e.entity_id)) { if (e.domain === "light") dress(states.get(e.entity_id)); if (e.domain === "camera") states.get(e.entity_id).attributes = { friendly_name: e.name, entity_picture: `/api/camera_proxy/${e.entity_id}?token=test` }; }

  // ---- то, что в Home Assistant делает house.py: сценарии, таймер, цвет по щелчку
  const SCENES = { "scene.kino": "Кино", "scene.utro": "Доброе утро", "scene.noch": "Спокойной ночи", "script.gosti": "Встреча гостей" };
  for (const [id, name] of Object.entries(SCENES)) put(id, "unknown", { friendly_name: name });
  const tone = JSON.parse(localStorage.getItem("fake-tones") || "{}"), lastOff = {};
  const orderOf = (id) => { for (const r of Object.values(home.rooms || {})) if (r?.entity_tones?.[id]) return r.entity_tones[id]; return id === idOf("Споты спальни") ? "wnc" : null; };
  let offAt = Number(localStorage.getItem("fake-off-at")) || null, offTimer = 0;
  const DOOR = { camera: idOf("Домофон у входа"), call: "binary_sensor.domofon", answer: "button.domofon_answer", reject: "button.domofon_reject", door: "button.domofon_open", name: "Домофон" };
  put(DOOR.call, "off", { call_state: "idle" }); for (const k of ["answer", "reject", "door"]) put(DOOR[k], "unknown");
  const tell = (s) => listeners.forEach((f) => f({ data: { entity_id: s.entity_id, new_state: s } }));
  const publish = () => {
    const list = home.scenes?.list ?? Object.keys(SCENES).filter((id) => id.startsWith("scene."));
    put("sensor.bms_tablet_home", "1", { tablet_id: "home", name: "Тест дом", ambient: { mode: localStorage.getItem("fake-sleep") ? "timeout" : "never", timeout_sec: Number(localStorage.getItem("fake-sleep")) || 180 },
      scenes: list.filter((id) => SCENES[id]).map((id) => ({ entity_id: id, name: SCENES[id] })), leave: home.scenes?.leave !== false, ...(offAt ? { off_at: new Date(offAt).toISOString() } : {}), doorstation: DOOR,
      rooms: names.map((a) => ({ area_id: a.area_id, name: a.name, floor_name: a.floor_name, entities: a.entities.filter((e) => e.role !== "remote").map((e) => { const tones = e.role === "light" ? orderOf(e.entity_id) : null; const mine = home.rooms?.[a.area_id] || {}, via = mine.via?.[e.entity_id], lights = mine.drives?.[e.entity_id]; return { entity_id: e.entity_id, name: e.name, role: e.role, ...(via && states.has(via) ? { via } : {}), ...(lights ? { lights } : {}), ...(e.battery != null ? { battery: `sensor.${e.entity_id.replace(".", "_")}_battery` } : {}), ...(tones ? { tones, tone: tone[e.entity_id] ?? tones[0] } : {}) }; }) })) });
    tell(states.get("sensor.bms_tablet_home"));
  };
  const set = (id, state, more) => { const s = { ...states.get(id), state, last_changed: new Date().toISOString() }; states.set(id, s);
    const order = orderOf(id); if (order) { if (state === "off") lastOff[id] = Date.now(); else if (Date.now() - (lastOff[id] ?? 0) < 4000) { tone[id] = order[(order.indexOf(tone[id] ?? order[0]) + 1) % order.length]; localStorage.setItem("fake-tones", JSON.stringify(tone)); publish(); } }
    if (id.startsWith("light.")) dress(s, more); tell(s); };
  // привод едет несколько секунд и на ходу сообщает положение, как настоящий; повторное нажатие его останавливает
  const trips = new Map(), run = (id, service, data) => {
    const at = () => states.get(id).attributes.current_position ?? 0, put2 = (state, pos) => set(id, state, void (states.get(id).attributes = { ...states.get(id).attributes, current_position: pos }));
    const old = trips.get(id); if (old?.timer) { clearInterval(old.timer); old.timer = 0; put2(at() > 0 ? "open" : "closed", at()); if (service === "toggle" || service === "stop_cover") return; }
    if (service === "stop_cover") return;
    const goal = service === "open_cover" ? 100 : service === "close_cover" ? 0 : service === "set_cover_position" ? data.position : at() === 0 ? 100 : at() === 100 ? 0 : old?.up ? 0 : 100, up = goal > at(); if (goal === at()) return;
    const trip = { up, timer: setInterval(() => { const pos = up ? Math.min(goal, at() + 8) : Math.max(goal, at() - 8), done = pos === goal; if (done) { clearInterval(trip.timer); trip.timer = 0; } put2(done ? (pos > 0 ? "open" : "closed") : up ? "opening" : "closing", pos); }, 200) };
    trips.set(id, trip); put2(up ? "opening" : "closing", at());
  };
  window.byHand = (name, pos) => { const id = idOf(name); states.get(id).attributes = { ...states.get(id).attributes, current_position: pos }; set(id, pos > 0 ? "open" : "closed"); }; // как будто штору или дверь сдвинули рукой
  const allOff = () => { const off = everything.filter((e) => ["light", "ac", "tv", "media", "fan"].includes(e.role) && !["off", "unavailable"].includes(states.get(e.entity_id).state)).map((e) => e.entity_id); off.forEach((id) => set(id, "off")); return off; };
  const arm = () => { clearTimeout(offTimer); if (offAt) offTimer = setTimeout(() => { offAt = null; localStorage.removeItem("fake-off-at"); allOff(); publish(); }, Math.max(0, offAt - Date.now())); };
  if (offAt && offAt < Date.now()) { offAt = null; localStorage.removeItem("fake-off-at"); }
  arm(); publish();
  const RUN = { "scene.kino": () => { ["Споты гостиной", "Трек", "Свет кухни"].forEach((n) => set(idOf(n), "off")); set(idOf("Подсветка ТВ"), "on", { rgb_color: [50, 90, 255], brightness: 110 }); set(idOf("Телевизор"), "on"); },
    "scene.utro": () => { set(idOf("Споты гостиной"), "on", { color_temp_kelvin: 5000, brightness: 255 }); set(idOf("Свет кухни"), "on"); set(idOf("Споты спальни"), "on"); }, "scene.noch": () => everything.filter((e) => e.role === "light" || e.role === "tv").forEach((e) => set(e.entity_id, "off")),
    "script.gosti": () => ["Споты гостиной", "Свет кухни", "Споты", "Фонарь у входа"].forEach((n) => set(idOf(n), "on")) };
  put("weather.home", "snowy", { temperature: -2, humidity: 80 }); put("sun.sun", new Date().getHours() >= 18 || new Date().getHours() < 7 ? "below_horizon" : "above_horizon");
  const wave = (id) => { const now = Date.now() / 1000, own = states.get(id)?.attributes?.current_temperature, base = own ?? (parseFloat(states.get(id)?.state) || 20), v = (i) => Math.round((base + Math.sin(i / 7 + base) * 1.4) * 10) / 10; return Array.from({ length: 48 }, (_, i) => ({ s: own != null ? states.get(id).state : String(v(i)), ...(own != null ? { a: { current_temperature: v(i) } } : {}), lu: now - 86400 + i * 1800 })); };
  const agenda = () => JSON.parse(localStorage.getItem("fake-agenda") || "[]");
  let status = () => {};
  window.calls = [];
  // датчики «да/нет» стенда: fakeSet("binary_sensor.a7_3", "on") или адрес ?leak=1
  window.fakeSet = (id, state) => { const s = { ...states.get(id), state }; states.set(id, s); listeners.forEach((f) => f({ data: { entity_id: id, new_state: s } })); };
  // звонок в дверь: fakeRing() или адрес ?ring=1; fakeRing("idle") - перестали
  window.fakeRing = (state = "ringing") => { const s = { ...states.get(DOOR.call), state: state === "idle" ? "off" : "on", attributes: { call_state: state }, last_changed: new Date().toISOString() }; states.set(DOOR.call, s); tell(s); };
  if (new URLSearchParams(location.search).has("ring")) setTimeout(window.fakeRing, 5000);
  if (new URLSearchParams(location.search).has("leak")) setTimeout(() => window.fakeSet("binary_sensor.a7_3", "on"), 5000);
  return {
    onStatus: (f) => { status = f; window.fakeLink = f; }, // обрыв связи: fakeLink("offline"), вернуть: fakeLink("connected")
    connect: async () => { status("connected"); },
    getStates: async () => [...states.values()],
    subscribeEvents: async (f) => { listeners.push(f); },
    subscribeCommand: async (m, f) => { if (m.type === "bms_tablet/intercom/subscribe") setTimeout(() => f({ type: "peers", peers: [{ device_id: "test-kitchen", name: "Планшет на кухне", online: true, can_call: true }] }), 200); return () => {}; },
    sendMessage: async (m) => {
      if (m.type === "bms_tablet/plan") return { plan: home.plan || null };
      if (m.type === "history/history_during_period") return Object.fromEntries(m.entity_ids.map((id) => [id, wave(id)]));
      if (m.type === "energy/get_prefs") return { energy_sources: [{ type: "grid", flow_from: [{ stat_energy_from: "sensor.grid" }] }], device_consumption: [{ stat_consumption: "sensor.boiler_kwh", name: "Бойлер" }, { stat_consumption: "sensor.ac_kwh", name: "Кондиционер" }] };
      if (m.type === "recorder/statistics_during_period") return Object.fromEntries(m.statistic_ids.map((id, n) => [id, (() => { const out = [], d = new Date(m.start_time), from = Date.now() - 400 * 864e5; for (; +d <= Date.now(); d.setDate(d.getDate() + 1)) { if (+d < from) continue; const i = Math.floor((+d + 5 * 36e5) / 864e5), k = id.includes("grid") ? 0 : id.includes("boiler") ? 1 : 2, winter = Math.cos((d.getMonth() + d.getDate() / 31) / 6 * Math.PI), day = [8 + 2.5 * winter, 2.6 + 0.8 * winter, 1.4 + 1.1 * winter * winter][k] + (i * 7 % 5) * [0.5, 0.15, 0.2][k] + (d.getDay() % 6 ? 0 : [1.4, 0.3, 0.2][k]), part = d.toDateString() === new Date().toDateString() ? new Date().getHours() / 24 : 1; out.push({ start: +d, change: Math.round(day * part * 10) / 10 }); } return out; })()]));
      if (m.type === "bms_tablet/tariff") return home.tariff === "off" ? { kind: "off" } : { kind: home.tariff || "home", tiers: [[200, 650], [500, 900], [1000, 1100], [5000, 1600], [10000, 1900], [null, 2200]], updated: new Date().toISOString() };
      if (m.type === "bms_tablet/off") { if (m.now) { offAt = null; localStorage.removeItem("fake-off-at"); arm(); publish(); return { off: allOff() }; } offAt = m.minutes ? Date.now() + m.minutes * 60000 : null; if (offAt) localStorage.setItem("fake-off-at", offAt); else localStorage.removeItem("fake-off-at"); arm(); publish(); return {}; }
      if (m.type === "bms_tablet/tone") {
        const order = orderOf(m.entity_id), pause = () => new Promise((f) => setTimeout(f, 800));
        if (!m.fix) { if (states.get(m.entity_id).state !== "on") { set(m.entity_id, "on"); await pause(); } while ((tone[m.entity_id] ?? order[0]) !== m.tone) { set(m.entity_id, "off"); await pause(); set(m.entity_id, "on"); await pause(); } }
        tone[m.entity_id] = m.tone; localStorage.setItem("fake-tones", JSON.stringify(tone)); publish(); return {};
      }
      if (m.type === "bms_tablet/agenda") return { plans: agenda() };
      if (m.type === "bms_tablet/agenda/change") {
        const list = m.action === "add" ? [...agenda(), { id: String(Math.random()), day: m.day, time: m.time, text: m.text, done: false }] : m.action === "delete" ? agenda().filter((p) => p.id !== m.plan_id) : agenda().map((p) => (p.id === m.plan_id ? { ...p, done: m.done } : p));
        localStorage.setItem("fake-agenda", JSON.stringify(list)); return { plans: list };
      }
      if (m.service === "get_forecasts") return { response: { "weather.home": { forecast: Array.from({ length: 24 }, (_, i) => ({ datetime: new Date(Date.now() + i * 3600000).toISOString(), condition: ["snowy", "cloudy", "sunny"][i % 3], temperature: -2 + i / 4 })) } } };
      if (m.type === "call_service") {
        window.calls.push([m.domain, m.service, m.target, m.service_data]);
        if (RUN[m.target?.entity_id]) { RUN[m.target.entity_id](); return {}; }
        if (m.domain === "button") { if (m.target.entity_id !== DOOR.door) window.fakeRing(m.target.entity_id === DOOR.answer ? "answered" : "idle"); return {}; }
        const change = (s) => { const climate = s.entity_id.startsWith("climate.");
          if (m.service === "set_temperature") s.attributes = { ...s.attributes, temperature: m.service_data.temperature };
          else if (climate) s.state = m.service_data?.hvac_mode ?? (s.state !== "off" ? "off" : s.attributes.hvac_modes?.includes("cool") ? "cool" : "heat");
          else s.state = m.service === "turn_on" ? "on" : m.service === "turn_off" ? "off" : s.state === "off" ? "on" : "off"; };
        for (const s of [m.target?.entity_id].flat().map((id) => states.get(id)).filter(Boolean)) {
          if (s.entity_id.startsWith("light.")) { const d = m.service_data ?? {}; set(s.entity_id, m.service === "turn_on" ? "on" : m.service === "turn_off" ? "off" : s.state === "off" ? "on" : "off", { ...(d.brightness_pct ? { brightness: Math.round(d.brightness_pct * 2.55) } : {}), ...(d.color_temp_kelvin ? { color_temp_kelvin: d.color_temp_kelvin } : {}), ...(d.rgb_color ? { rgb_color: d.rgb_color } : {}) }); continue; }
          if (s.entity_id.startsWith("cover.")) { run(s.entity_id, m.service, m.service_data); continue; }
          change(s); tell(s);
        }
        return {};
      }
      return [];
    },
  };
}
