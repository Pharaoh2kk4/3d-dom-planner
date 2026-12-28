/**
 * Связь плана с Home Assistant: какая вещь на чертеже за какое устройство отвечает, что с ним сейчас,
 * чем его проверить и чего не хватает. Только расчёты, без рисования.
 */
const VERSION = new URL(import.meta.url).search;
const { LINKED } = await import(`./catalog.js${VERSION}`);
const G = await import(`./plan-geo.js${VERSION}`);

/** Всё, что на плане связано с Home Assistant: [{id, kind, key, floor, at}]. kind: device, item или fix - инженерия. key - номер предмета или само устройство. */
export function links(plan) {
  return plan.floors.flatMap((f, floor) => [
    ...Object.entries(f.devices).map(([id, at]) => ({ id, kind: "device", key: id, floor, at })),
    ...(f.fixtures || []).flatMap((it, i) => (it.entity ? [{ id: it.entity, kind: "fix", key: i, floor, at: it }] : [])),
    ...f.items.flatMap((it, i) => [it.motor, it.entity].filter(Boolean).map((id) => ({ id, kind: "item", key: i, floor, at: it }))),
  ]);
}

/**
 * Сводка по дому. home: {areas, entitiesOf(area), roleOf(area, e), off(area, e), states}.
 * linked - связано, lost - на плане есть, а в Home Assistant уже нет, silent - есть, но не отвечает,
 * off - снято с планшета в «Комнатах и устройствах», free - ещё не на плане.
 * remotes - ИК-пульты: служебные, на планшет не уходят, ставить их на план не обязательно.
 */
export function survey(plan, home) {
  const out = { linked: [], lost: [], silent: [], off: [], free: [], remotes: [] }, known = new Map(), placed = new Set();
  for (const area of home.areas) for (const e of home.entitiesOf(area)) if (!known.has(e.entity_id)) known.set(e.entity_id, { id: e.entity_id, name: e.name, role: home.roleOf(area, e), area, off: home.off(area, e) });
  for (const l of links(plan)) {
    placed.add(l.id); const e = known.get(l.id), row = { ...l, ...e, name: e?.name || plan.names?.[l.id] || l.id }; if (e?.role === "remote") { e.spot = l; continue; }
    if (!e) out.lost.push(row); else if (e.off || e.role === "hidden") out.off.push(row); else { out.linked.push(row); if (home.states[l.id]?.state === "unavailable") out.silent.push(row); }
  }
  for (const e of known.values()) if (e.role === "remote") {
    const row = { ...e.spot, ...e, placed: !!e.spot }; out.remotes.push(row); if (home.states[e.id]?.state === "unavailable") out.silent.push(row);
  } else if (!placed.has(e.id) && !e.off && e.role !== "hidden") out.free.push(e);
  return out;
}

const plain = (v) => String(v || "").trim().toLowerCase().replace(/ё/g, "е");
/** Кем стало пропавшее устройство: то же имя среди нерасставленных. Замена должна уметь то же самое. */
export const twin = (row, free) => free.find((e) => plain(e.name) === plain(row.name) && e.id.split(".")[0] === row.id.split(".")[0]) || null;

/** Чем может быть нарисованная техника: реле, розетка, телевизор, климат. Лампы, шторы и датчики стоят на плане сами. */
export const canBe = (e) => ["switch", "valve", "fan", "media_player", "climate"].includes(e.id.split(".")[0]) && e.role !== "light";
export const linkable = (it) => LINKED.includes(it.type);

/** Чем обычно управляют через ИК-пульт и какие датчики включают свет. */
export const IR_ROLES = ["tv", "ac", "media", "fan", "other"], SWITCHING = ["sensor_motion", "sensor_contact"];

/** Датчики открытия этажа: Map(датчик -> номер двери или окна). Так же их раздаёт 3D. */
export function contacts(floor, roleOf) {
  const out = new Map(), order = ["door", "window"].flatMap((type) => floor.items.map((it, i) => ({ it, i })).filter(({ it }) => it.type === type));
  const list = order.map(({ it }) => (it.motor || it.kind === "open" ? null : { x: it.x, y: it.y, w: it.w || G.OPENING[it.type] }));
  const fixed = (floor.fixtures || []).filter((f) => f.entity).map((f) => [f.entity, f]);
  for (const [id, p] of [...Object.entries(floor.devices), ...fixed]) {
    if (roleOf(id) !== "sensor_contact") continue;
    const n = openingFor(list, p); if (n >= 0) { out.set(id, order[n].i); list[n] = null; }
  }
  return out;
}
const { openingFor } = G;
/** Место датчика у проёма: у края и со стороны комнаты, лучше своей (area). */
export function besideOpening(rooms, it, area = null) {
  const a = (it.rot || 0) * Math.PI / 180, u = { x: Math.cos(a), y: Math.sin(a) }, half = Math.max(0, (it.w || G.OPENING[it.type]) / 2 - 0.1);
  const spots = [1, -1].map((s) => ({ x: it.x + u.x * half - u.y * 0.12 * s, y: it.y + u.y * half + u.x * 0.12 * s })), p = spots.find((q) => area && rooms[G.roomAt(rooms, q.x, q.y)]?.area_id === area) || spots.find((q) => G.roomAt(rooms, q.x, q.y) >= 0) || spots[0];
  return { x: Math.max(0, Math.round(p.x * 100) / 100), y: Math.max(0, Math.round(p.y * 100) / 100) };
}

const ACTIVE = ["on", "open", "opening", "heat", "cool", "heat_cool", "auto", "dry", "fan_only", "playing", "paused", "idle", "active"];
const GUARD = { sensor_leak: ["Протечка!", "Сухо"], sensor_smoke: ["Дым или газ!", "Чисто"], sensor_motion: ["Есть движение", "Движения нет"], sensor_contact: ["Открыто", "Закрыто"] };
const CLIMATE = { off: "Выключен", heat: "Греет", cool: "Охлаждает", dry: "Сушит", fan_only: "Обдув", auto: "Авто", heat_cool: "Авто" };
const num = (v) => String(Math.round(v * 10) / 10).replace(".", ",");
/** Состояние словами: {text, tone}. tone: on, off, lost - нет связи, none - устройства нет. */
export function stateOf(s, role) {
  if (!s) return { text: "Нет данных", tone: "lost" };
  const v = s.state, a = s.attributes || {}, on = ACTIVE.includes(v);
  if (v === "unavailable") return { text: "Не на связи", tone: "lost" };
  if (role === "remote") return { text: "На связи", tone: "on" }; // своего состояния у передатчика нет
  if (v === "unknown" && role !== "camera") return { text: "Состояние неизвестно", tone: "lost" };
  const say = (text) => ({ text, tone: on ? "on" : "off" });
  if (GUARD[role]) return say(GUARD[role][on ? 0 : 1]);
  if (role.startsWith("sensor_")) return { text: `${Number.isFinite(+v) ? num(+v) : v} ${a.unit_of_measurement || ""}`.trim(), tone: "on" };
  if (role === "camera") return { text: "На связи", tone: "on" };
  if (role === "cover" || s.entity_id?.startsWith("cover.")) { const at = a.current_position; return say({ opening: "Открывается", closing: "Закрывается", closed: "Закрыто" }[v] || (at > 0 && at < 100 ? `Открыто на ${at}%` : "Открыто")); }
  if (a.hvac_modes || CLIMATE[v] && v !== "off") return say((a.hvac_action === "idle" && v === "heat" ? "Тепло набрано" : CLIMATE[v] || v) + (a.current_temperature != null ? `, сейчас ${num(a.current_temperature)}°` : "") + (on && a.temperature != null ? `, задано ${num(a.temperature)}°` : ""));
  if (role === "light") return say(on ? `Включено${a.brightness ? `, ${Math.round(a.brightness / 2.55)}%` : ""}` : "Выключено");
  return say(on ? "Работает" : v === "off" || v === "closed" || v === "standby" ? "Выключено" : v);
}

const TURN = { light: 1, switch: 1, fan: 1, media_player: 1, input_boolean: 1 };
/**
 * Чем проверить связь: {title, domain, service, data, ask}. null - датчики и камеры только показывают.
 * ask - вопрос перед командой: прибор настоящий, и холодильник или дверь случайно трогать нельзя.
 */
export function probe(id, role, s, name, risky = false) {
  if (role === "remote") return null; const domain = id.split(".")[0], a = s?.attributes || {}, on = !!s && ACTIVE.includes(s.state); if (!s || s.state === "unavailable") return null;
  const make = (title, service, data, ask) => ({ title, domain, service, data: { entity_id: id, ...data }, ask: ask || null });
  if (domain === "cover") {
    if (["opening", "closing"].includes(s.state)) return make("Остановить", "stop_cover");
    const shut = on && a.current_position !== 0;
    return make(shut ? "Закрыть" : "Открыть", shut ? "close_cover" : "open_cover", {}, risky ? `${shut ? "Закрыть" : "Открыть"} «${name}»? Привод поедет по-настоящему.` : null);
  }
  if (domain === "valve") return make(on ? "Закрыть" : "Открыть", on ? "close_valve" : "open_valve", {}, `${on ? "Закрыть" : "Открыть"} «${name}»? Кран сработает по-настоящему.`);
  if (domain === "climate") {
    const mode = on ? "off" : [role === "ac" ? "cool" : "heat", ...(a.hvac_modes || []).filter((m) => m !== "off")].find((m) => !a.hvac_modes?.length || a.hvac_modes.includes(m));
    return mode ? make(on ? "Выключить" : "Включить", "set_hvac_mode", { hvac_mode: mode }) : null;
  }
  if (!TURN[domain]) return null;
  return make(on ? "Выключить" : "Включить", on ? "turn_off" : "turn_on", {}, risky || role === "other" ? `${on ? "Выключить" : "Включить"} «${name}»? ${on ? "Прибор отключится" : "Прибор включится"} по-настоящему.` : null);
}
