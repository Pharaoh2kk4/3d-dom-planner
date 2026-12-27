// Тестовая подмена Home Assistant. Дом и план берутся из редактора плана (plan-editor).
export function createConnection() {
  const home = JSON.parse(localStorage.getItem("fake-home") || "{}");
  const names = JSON.parse(localStorage.getItem("fake-areas") || "[]");
  const states = new Map(), listeners = [];
  const put = (entity_id, state, attributes = {}) => states.set(entity_id, { entity_id, state, attributes });
  for (const area of names) for (const e of area.entities) put(e.entity_id, e.state, e.domain === "sensor" ? { unit_of_measurement: "°C", device_class: "temperature" } : { friendly_name: e.name });
  put("sensor.bms_tablet_home", "1", { tablet_id: "home", name: "Тест дом", rooms: names.map((a) => ({ area_id: a.area_id, name: a.name, floor_name: a.floor_name, entities: a.entities.map((e) => ({ entity_id: e.entity_id, name: e.name, role: e.role })) })) });
  let status = () => {};
  window.calls = [];
  return {
    onStatus: (f) => { status = f; },
    connect: async () => { status("connected"); },
    getStates: async () => [...states.values()],
    subscribeEvents: async (f) => { listeners.push(f); },
    subscribeCommand: async (m, f) => { if (m.type === "bms_tablet/intercom/subscribe") setTimeout(() => f({ type: "peers", peers: [{ device_id: "test-kitchen", name: "Планшет на кухне", online: true, can_call: true }] }), 200); return () => {}; },
    sendMessage: async (m) => {
      if (m.type === "bms_tablet/plan") return { plan: home.plan || null };
      if (m.type === "call_service") {
        window.calls.push([m.domain, m.service, m.target]);
        const s = states.get(m.target?.entity_id);
        if (s) { s.state = s.state === "off" ? "on" : "off"; listeners.forEach((f) => f({ data: { entity_id: s.entity_id, new_state: s } })); }
        return {};
      }
      return [];
    },
  };
}
