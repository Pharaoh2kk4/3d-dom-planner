/**
 * План и мебель по фото. Само фото разбирает любой ИИ со стороны (Claude, ChatGPT и другие):
 * редактор даёт ему текст задания, а ответ возвращается сюда текстом в JSON. ИИ называет предметы
 * и примерные места, точно расставляет arrange(): спиной к стене, без наложений и не поперёк дверей.
 */
const VERSION = new URL(import.meta.url).search;
const { modelFor, modelOf, modelsFor } = await import(`./furniture.js${VERSION}`);
const { besideOpening } = await import(`./plan-link.js${VERSION}`);
const { FLOORS, FURNITURE, LOOKS, WALLS, callOf, isCorner, readLook, sizeLimits, solids } = await import(`./catalog.js${VERSION}`);
const G = await import(`./plan-geo.js${VERSION}`);
const { FIXTURES, bodies, describeFix, endsOf, fixName, readFixtures } = await import(`./fixtures.js${VERSION}`);

const cm = (v) => Math.round(v * 100) / 100, clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const m1 = (v) => (Math.round(v * 10) / 10).toFixed(1);

/** Приборы из HA, которые узнаются на фото: [название, ширина, глубина, мешает ли мебели]. */
const DEVICES = {
  tv: ["телевизор", 1.2, 0.5, false], ac: ["кондиционер", 0.9, 0.3, false], radiator: ["радиатор", 0.9, 0.25, false],
  fridge: ["холодильник", 0.65, 0.75, true], stove: ["плита", 0.6, 0.7, true], washer: ["стиральная машина", 0.62, 0.7, true],
  dryer: ["сушильная машина", 0.62, 0.7, true], dishwasher: ["посудомойка", 0.6, 0.7, true], boiler: ["бойлер", 0.6, 0.6, true],
};
export const nameOf = (type) => DEVICES[type]?.[0] || (FURNITURE[type]?.[0] || type).toLowerCase();
// сначала то, что занимает больше места и привязано к стене
export const ORDER = ["kitchen", "bath", "shower", "wardrobe", "bed", "sofa", "fridge", "stove", "washer", "dryer", "dishwasher", "boiler", "tvstand", "desk", "dresser", "shelf", "toilet", "sink", "nightstand", "hanger", "dining", "custom", "coffee", "armchair", "chair", "plant", "rug", "tv", "ac", "radiator", "furnace", "basket", "microwave", "panel", "mirror", "picture", "towel"];
export const usual = (type) => (DEVICES[type] ? { w0: DEVICES[type][1], d0: DEVICES[type][2] } : sizeLimits(type));
const LOOSE = new Set(["coffee", "dining", "plant", "rug", "armchair", "chair", "custom"]); // сами к стене не тянутся
const HANGS = new Set(["microwave", "panel", "mirror", "picture", "towel"]); // висит или стоит на другом: места на полу не занимает
const TALL = new Set(["wardrobe", "shelf", "fridge", "boiler"]);

/** Приборы, которые ИИ ставит только по номеру из задания: [что это, где место]. Остальные есть в DEVICES. */
export const GEAR = {
  lamp: ["люстра, лампа на потолке", "room"], spots: ["споты, один прибор на всю группу", "room"], track: ["трек", "wall"], strip: ["светодиодная лента, подсветка", "wall"], sconce: ["бра", "wall"], floorlamp: ["торшер, ночник", "room"], stairlight: ["подсветка лестницы", "room"],
  curtain: ["шторы", "window"], roller: ["рулонная штора, жалюзи", "window"], motor: ["привод самой двери или окна", "opening"], camera: ["камера", "wall"], doorbell: ["домофон", "wall"], speaker: ["колонка", "room"],
  convector: ["конвектор", "wall"], thermostat: ["термостат тёплого пола", "wall"], microwave: ["микроволновка", "room"], furnace: ["котёл", "wall"], robot: ["робот-пылесос на базе", "wall"], box: ["розетка или реле, про которые ничего не известно", "wall"], sensor: ["любой датчик", "sensor"],
};
const ROLES = { light: "лампа", cover: "привод: штора, дверь или окно", tv: "телевизор", media: "колонка или плеер", ac: "кондиционер", radiator: "радиатор", convector: "конвектор", floor: "тёплый пол", fan: "вентилятор или вытяжка", camera: "камера", irrigation: "полив", other: "розетка или реле",
  sensor_air_temp: "датчик температуры", sensor_floor_temp: "датчик температуры пола", sensor_humidity: "датчик влажности", sensor_leak: "датчик протечки", sensor_smoke: "датчик дыма", sensor_motion: "датчик движения", sensor_contact: "датчик открытия" };
const SPOT = { sensor_leak: "room", sensor_smoke: "room", sensor_contact: "opening" };

/** Двери и окна этой комнаты: на какой стене и где. */
function openings(room, items) {
  const list = G.edges(room);
  return items.filter((it) => G.OPENING[it.type]).flatMap((it) => {
    for (const [i, e] of list.entries()) {
      const dx = it.x - e.a.x, dy = it.y - e.a.y, t = dx * e.u.x + dy * e.u.y;
      if (Math.abs(dx * e.n.x + dy * e.n.y) < 0.06 && t > 0 && t < e.len) return [{ type: it.type, kind: it.kind, wall: i, t, w: it.w || G.OPENING[it.type], e }];
    }
    return [];
  });
}

// ---------- задание ----------
const HOLES = { open: "проход без двери", slide: "раздвижная дверь", balcony: "остекление в пол с балконной дверью" };
/** Комната словами: по стенам, дверям и окнам ИИ понимает, что на каком снимке. */
export function describe(room, items, name, number) {
  const at = (p) => `(${m1(p.x)}, ${m1(p.y)})`, holes = openings(room, items);
  return [`${G.isBalcony(room) ? "Балкон, комната" : "Комната"} ${number}. ${String(name).slice(0, 80)}`,
    ...G.edges(room).map((e, i) => {
      const here = holes.filter((h) => h.wall === i).map((h) => `${HOLES[h.kind] || (h.type === "door" ? "дверь" : "окно")} ${m1(h.w)} м, центр ${at({ x: e.a.x + e.u.x * h.t, y: e.a.y + e.u.y * h.t })}`);
      return `  стена ${i + 1}: от ${at(e.a)} до ${at(e.b)}, длина ${m1(e.len)} м${here.length ? "; " + here.join("; ") : ""}`;
    })].join("\n");
}

/** Приборы комнаты для задания: только номер, имя и вид, без адресов Home Assistant. list: [{number, name, role, at?}]. */
const gearText = (list) => (list?.length ? `\n  приборы Home Assistant:\n${list.map((d) => `    прибор ${d.number}: «${String(d.name).slice(0, 80)}», ${ROLES[d.role] || ROLES.other}${d.at ? `, сейчас стоит в (${m1(d.at.x)}, ${m1(d.at.y)})` : ""}`).join("\n")}` : "");

/** Общие правила для ИИ. Файл один: его же дают ИИ, который работает через API. */
export async function guide() {
  const got = await fetch(new URL(`./ai-guide.md${VERSION}`, import.meta.url));
  if (!got.ok) throw new Error("Не загрузилось руководство для ИИ. Обновите страницу");
  return got.text();
}

/** Что уже заложено в комнате: инженерия с номерами по этажу. Номер ИИ возвращает в поле fixture. */
const fixText = (floor, ri, name) => {
  const list = (floor.fixtures || []).map((f, i) => [f, i + 1]).filter(([f]) => G.roomAt(floor.rooms, f.x, f.y) === ri), at = (p) => `(${m1(p.x)}, ${m1(p.y)})`;
  return list.length ? `\n  инженерия из проекта:\n${list.map(([f, n]) => `    инженерия ${n}: ${f.type}, ${fixName(f)}, ${FIXTURES[f.type].line ? bodies(f).map((b) => endsOf(b).map(at).join("-")).join(", ") : bodies(f).map(at).join(", ")}${((d) => (d ? `; ${d}` : ""))(describeFix(f))}${f.entity ? `; уже связана с прибором «${name(f.entity)}»` : ""}`).join("\n")}` : "";
};
const FACES = { ceiling: "потолок", floor: "пол", detail: "деталь" };
/** Сторона комнаты на снимке словами. */
export const sideName = (side) => (!side ? "сторона не указана" : FACES[side] || `стена ${side.slice(4)}`);

export const shotText = (shots) => (shots.length ? `
Фото по порядку:
${shots.map((s) => `  фото ${s.number}: ${s.room}, ${sideName(s.side)}`).join("\n")}
` : "");

/**
 * Задание «комнаты по фото»: подробная сборка. list: [{room, ri, name, number, gear?}], shots: [{number, room, side}],
 * report - сверка чертежа с Home Assistant.
 */
export const detailTask = (floor, list, { shots = [], report = "", nameOf: called = (id) => id, check = false } = {}) => (check ? `# ЗАДАНИЕ: ХВАТАЕТ ЛИ ФОТО

К заданию приложены фото ${list.length > 1 ? "комнат" : "комнаты"}. Собирать пока ничего не нужно. Проверь, хватит ли их, чтобы собрать точную 3D модель: каждая стена целиком, потолок со светом, пол с конвекторами и низом стен, все розетки и выключатели из проекта, вся мебель. В \`missing\` каждой комнаты напиши, что доснять и откуда. Если хватает всего, верни пустой список. Другие поля не нужны. Правила в разделе 9.
${shotText(shots)}
${list.map((l) => describe(l.room, floor.items, l.name, l.number) + fixText(floor, l.ri, called)).join("\n")}` : `# ЗАДАНИЕ: КОМНАТЫ ПО ФОТО

К заданию приложены фото ${list.length > 1 ? "комнат" : "комнаты"}, где всё уже построено и расставлено. Собери ${list.length > 1 ? "эти комнаты" : "эту комнату"} заново так, как на фото: стены и проёмы, отделку, всю мебель, технику, свет и инженерию. Чертёж ниже собран по проекту, на объекте многое могло поменяться. Верь фото.

Работай по одной комнате: сначала рассмотри все её фото, пойми, где какая стена, и только потом пиши. Прежняя мебель комнаты заменится твоей, поэтому назови всю. Инженерия из проекта останется, меняй только то, что на фото иначе.

Чего ты не увидел ни на одном фото, перечисли в \`missing\` этой комнаты: монтажник вернётся и снимет. Правила в разделе 9.
${shotText(shots)}
${list.map((l) => {
  const things = floor.items.filter((it) => FURNITURE[it.type] && G.roomAt(floor.rooms, it.x, it.y) === l.ri).map((it) => `${callOf(it)} ${it.type} (${m1(it.x)}, ${m1(it.y)})`);
  return describe(l.room, floor.items, l.name, l.number) + (things.length ? `\n  мебель сейчас: ${things.join("; ")}` : "") + fixText(floor, l.ri, called) + gearText(l.gear);
}).join("\n")}${report ? `

Сверка чертежа с Home Assistant, её сделала программа:
${report}` : ""}`);

/** За чьей стеной спинка предмета: «, спиной к стене 2». */
const backed = (room, it) => {
  const a = (it.rot || 0) * Math.PI / 180, x = -Math.sin(a), y = Math.cos(a), d = it.d || usual(it.type).d0, n = G.edges(room).findIndex((e) => e.n.x * x + e.n.y * y > 0.9 && (it.x - e.a.x) * e.n.x + (it.y - e.a.y) * e.n.y < d / 2 + 0.3);
  return n < 0 ? "" : `, спиной к стене ${n + 1}`;
};

/** Задание «расставить приборы»: мебель уже стоит и не меняется. */
export const gearTask = (floor, list, called = (id) => id) => `# ЗАДАНИЕ: ПРИБОРЫ

Мебель уже стоит, её не меняй. Поставь приборы Home Assistant из списка. Если прибор это и есть вещь из строк «инженерия», верни её в \`fixtures\` с полями \`type\`, \`fixture\` и \`device\`, без координат. Остальные приборы верни в \`objects\`. Если к сообщению приложены фото, смотри по ним, если нет, решай по названию прибора и мебели вокруг.

${list.map((l) => {
  const things = floor.items.filter((it) => (FURNITURE[it.type] || it.type === "stairs") && G.roomAt(floor.rooms, it.x, it.y) === floor.rooms.indexOf(l.room)).map((it) => `${it.type === "stairs" ? "Лестница" : callOf(it)}${FURNITURE[it.type] ? ` ${it.type}` : ""} (${m1(it.x)}, ${m1(it.y)})${FURNITURE[it.type] && it.type !== "rug" ? backed(l.room, it) : ""}${it.entity ? ", прибор уже есть" : ""}`);
  return describe(l.room, floor.items, l.name, l.number) + (things.length ? `\n  мебель: ${things.join("; ")}` : "") + fixText(floor, floor.rooms.indexOf(l.room), called) + gearText(l.gear);
}).join("\n")}`;

/** Задание «собрать этаж с нуля»: по плану или скану и, если есть, по фото комнат. zones: [{name, gear}]. */
export const planTask = (names, zones = []) => `# ЗАДАНИЕ: ЭТАЖ С НУЛЯ

К сообщению приложен план этажа, альбом чертежей проекта или рисунок и, может быть, фото комнат. Собери этаж целиком: комнаты, балкон, двери, проходы, окна, мебель и инженерию. Просмотри весь альбом: свет, розетки, выключатели, шторы, кондиционеры, отопление и датчики обычно на отдельных листах. Всё, что там отмечено, верни в \`fixtures\` своей комнаты.

Пойми, как в этой квартире живут, а не только обведи линии. Прежде чем писать проём, реши, что это на самом деле: распашная дверь, проход без двери, раздвижная перегородка, обычное окно или стекло в пол с выходом на балкон. Правила в разделе 5. Всё, что в проекте не так, как ты смог передать, перечисли в \`differs\`.${names.length ? `
Зоны дома: ${names.map((n) => String(n).slice(0, 60)).join(", ")}.` : ""}${zones.some((z) => z.gear.length) ? `

Приборы по зонам. Ставь прибор только в комнату его зоны:
${zones.filter((z) => z.gear.length).map((z) => `Зона «${String(z.name).slice(0, 60)}»${gearText(z.gear)}`).join("\n")}` : ""}`;

/** Задание «вид предметов»: места уже обведены, с фото нужны форма, цвет, высота. list: [{it, number, room}], rooms как в detailTask. */
export const looksTask = (floor, list, rooms) => `# ЗАДАНИЕ: ВИД ПРЕДМЕТОВ

К сообщению приложены фото. Предметы уже стоят на плане. Для каждого опиши вид по фото, места и размеры на плане не меняй.

${list.map(({ it, number, room }) => {
  const s = sizeLimits(it.type), spec = LOOKS[it.type] || {}, can = [spec.main && `color: ${spec.main[0].toLowerCase()}`, spec.extra && `color2: ${spec.extra[0].toLowerCase()}`, spec.shapes && `shape: ${Object.entries(spec.shapes).map(([id, t]) => `${id} (${t.toLowerCase()})`).join(", ")}`].filter(Boolean);
  return `Предмет ${number}. ${String(callOf(it)).slice(0, 60)}, type ${it.type}, ширина ${it.w || s.w0} м, глубина ${it.d || s.d0} м, центр (${m1(it.x)}, ${m1(it.y)})${room ? `, комната «${String(room).slice(0, 80)}»` : ""}${can.length ? "\n  " + can.join("; ") : ""}`;
}).join("\n")}${rooms.length ? "\n\nГде это в доме:\n" + rooms.map((l) => describe(l.room, floor.items, l.name, l.number)).join("\n") : ""}`;

// ---------- ответ ----------
const num = (v) => (typeof v === "string" && v.trim() ? Number(v.replace(",", ".")) : typeof v === "number" ? v : NaN), ok = (v) => Number.isFinite(v) && Math.abs(v) <= 500;
const key = (v) => String(v ?? "").trim().toLowerCase().replace(/ё/g, "е");

/** Достаёт JSON из ответа, даже если вокруг него слова. */
function jsonOf(text) {
  const raw = /```(?:json)?\s*([\s\S]*?)```/.exec(text)?.[1] || String(text), from = raw.indexOf("{"), to = raw.lastIndexOf("}"); let data = null;
  if (from >= 0 && to > from) for (const t of [raw.slice(from, to + 1), raw.slice(from, to + 1).replace(/,\s*([}\]])/g, "$1")]) { try { data = JSON.parse(t); break; } catch { /* пробуем без лишних запятых */ } }
  return data;
}
/** Отделка из ответа: {floor, walls, ceiling, accents}. Незнакомый материал отбрасываем, цвет оставляем. */
function readFinish(v) {
  if (!v || typeof v !== "object") return null;
  const skin = (o, kinds) => { const m = String(o?.material ?? "").trim().toLowerCase(), c = String(o?.color ?? "").trim().toLowerCase(), out = { ...(kinds && Object.hasOwn(kinds, m) ? { m } : {}), ...(/^#[0-9a-f]{6}$/.test(c) ? { c } : {}) }; return Object.keys(out).length ? out : null; };
  const out = {}, floor = skin(v.floor, FLOORS), walls = skin(v.walls, WALLS), ceiling = skin(v.ceiling, null), accents = {};
  for (const a of Array.isArray(v.accents) ? v.accents.slice(0, 20) : []) { const n = Math.round(num(a?.wall)), s = skin(a, WALLS); if (n > 0 && n < 61 && s) accents[n] = s; }
  if (floor) out.floor = floor; if (walls) out.walls = walls; if (ceiling) out.ceiling = ceiling; if (Object.keys(accents).length) out.accents = accents;
  return Object.keys(out).length ? out : null;
}
/** Чего ИИ не увидел на фото: строки для монтажника. */
const missingOf = (r) => (Array.isArray(r.missing) ? r.missing : []).filter((t) => typeof t === "string" && t.trim()).slice(0, 30).map((t) => t.trim().slice(0, 200));

/** Чем план отличается от проекта: короткие строки для монтажника. */
const differsOf = (data) => (Array.isArray(data.differs) ? data.differs : []).filter((t) => typeof t === "string" && t.trim()).slice(0, 15).map((t) => t.trim().slice(0, 200));
/** Вид проёма из ответа; чужие слова и обычные «swing», «window» значат обычную дверь или окно. */
const holeKind = (type, o) => { const k = String(o?.kind ?? "").trim().toLowerCase(); return Object.hasOwn(G.KINDS[type], k) ? { kind: k } : {}; };
/** Балкон ИИ помечает сам; если забыл, узнаём по названию. Застеклённая лоджия - обычная комната с окнами. */
const roomKind = (r) => { const k = key(r.kind); return k === "balcony" || (!k && /^(балкон|терраса)/.test(key(r.name))) ? { kind: "balcony" } : {}; };
const noteOf = (data) => (typeof data.notes === "string" ? data.notes.trim().slice(0, 300) : "");

/** Ответ на задание «вид предметов»: [{number, look}]. list тот же, что ушёл в задание. */
export function readLooks(text, list) {
  const data = jsonOf(text), items = Array.isArray(data?.items) ? data.items : null;
  if (!items) throw new Error("Это не похоже на ответ ИИ: нужен текст с { \"items\": … }. Скопируйте ответ целиком");
  const looks = items.slice(0, 200).flatMap((o) => {
    // если предмет один, номер не важен
    const hit = list.find((l) => l.number === num(o?.item)) || (list.length === 1 && items.length === 1 ? list[0] : null); if (!hit) return [];
    const s = sizeLimits(hit.it.type), look = readLook(hit.it.type, o, { w: hit.it.w || s.w0, d: hit.it.d || s.d0 }); return look ? [{ number: hit.number, look }] : [];
  });
  return { looks, notes: noteOf(data) };
}

/** Комнаты и предметы из ответа; всё непонятное выбрасывается. */
export function readAnswer(text) {
  const data = jsonOf(text);
  if (!Array.isArray(data?.rooms)) throw new Error("Это не похоже на ответ ИИ: нужен текст с { \"rooms\": … }. Скопируйте ответ целиком");
  const spots = (list, type) => (Array.isArray(list) ? list : []).slice(0, 200).map((o) => ({ x: num(o?.x), y: num(o?.y), width: num(o?.width), ...holeKind(type, o) })).filter((o) => ok(o.x) && ok(o.y));
  return {
    notes: noteOf(data), differs: differsOf(data),
    doors: spots(data.doors, "door"), windows: spots(data.windows, "window"),
    rooms: data.rooms.filter((r) => r && typeof r === "object").slice(0, 60).map((r) => {
      const points = (Array.isArray(r.points) ? r.points : []).slice(0, 60).map((p) => ({ x: num(p?.[0] ?? p?.x), y: num(p?.[1] ?? p?.y) }));
      const objects = (Array.isArray(r.objects) ? r.objects : []).slice(0, 120).filter((o) => o && (ORDER.includes(o.type) || (num(o.device) > 0 && Object.hasOwn(GEAR, o.type)))).map((o) => ({ type: o.type, ...(num(o.device) > 0 ? { device: num(o.device) } : {}), sure: o.sure !== false, ...Object.fromEntries(["x", "y", "wall", "faces", "width", "depth"].map((k) => [k, num(o[k])]).filter(([, v]) => ok(v))), raw: o })).filter((o) => "x" in o && "y" in o).map(({ raw, ...o }) => {
        if (!FURNITURE[o.type]) return o;
        const s = sizeLimits(o.type), look = readLook(o.type, raw, { w: o.width || s.w0, d: o.depth || s.d0 }), name = typeof raw.name === "string" ? raw.name.trim().slice(0, 60) : "";
        return { ...o, ...(name ? { name } : {}), ...(look ? { look } : {}) };
      });
      return { name: typeof r.name === "string" ? r.name.trim().slice(0, 100) : "", number: num(r.room), ...roomKind(r), fixtures: readFixtures(r.fixtures), gone: (Array.isArray(r.gone) ? r.gone : []).map(num).filter((n) => n > 0), finish: readFinish(r.finish), missing: missingOf(r), points: points.length > 2 && points.every((p) => ok(p.x) && ok(p.y)) ? points : null, objects };
    }),
  };
}

/** Проверка ответа на странице для ИИ: список ошибок словами, пустой - всё хорошо. */
export function checkAnswer(text, kind) {
  const data = jsonOf(text); if (!data) return ["это не JSON: нужен один объект, без пояснений вокруг"];
  if (!Array.isArray(data.rooms)) return kind === "photos" && Array.isArray(data.items) ? [] : ["нет поля rooms со списком комнат"];
  const out = [], got = readAnswer(text);
  if (!got.rooms.length) out.push("список rooms пустой");
  if (kind === "plan") for (const r of got.rooms) if (!r.points) out.push(`у комнаты «${r.name || "без названия"}» нет углов points`); else if (!G.valid(G.cleaned(G.clockwise(shifted(r.points))))) out.push(`у комнаты «${r.name}» стены пересекаются сами с собой`);
  data.rooms.forEach((r, i) => {
    const name = r?.name || `комната ${i + 1}`, count = (list) => (Array.isArray(list) ? list.length : 0), bad = (list, known) => [...new Set((Array.isArray(list) ? list : []).map((o) => o?.type).filter((t) => !known(t)))];
    const odd = [...bad(r?.objects, (t) => ORDER.includes(t) || Object.hasOwn(GEAR, t)), ...bad(r?.fixtures, (t) => Object.hasOwn(FIXTURES, t))]; if (odd.length) out.push(`${name}: незнакомый type: ${odd.join(", ")}`);
    const lost = count(r?.fixtures) - got.rooms[i]?.fixtures.length; if (lost > 0 && !odd.length) out.push(`${name}: у ${lost} записей в fixtures нет координат`);
  });
  return out.slice(0, 20);
}
const shifted = (pts) => { const x = Math.min(...pts.map((p) => p.x)), y = Math.min(...pts.map((p) => p.y)); return pts.map((p) => ({ x: p.x - x, y: p.y - y })); };

/** Какой комнате этажа принадлежит ответ: по имени, а если оно не одно такое, по номеру из задания. */
export function matchRoom(names, r) {
  const same = names.flatMap((n, i) => (r.name && key(n) === key(r.name) ? [i] : []));
  if (same.length === 1) return same[0];
  const i = r.number - 1; return Number.isInteger(i) && i >= 0 && i < names.length && (!r.name || !same.length || same.includes(i)) ? i : -1;
}

/** Зона HA с таким же или похожим именем, ещё никем не занятая. */
export function matchArea(areas, name, used) {
  const free = areas.filter((a) => !used.has(a.area_id)), n = key(name); if (!n) return null;
  return free.find((a) => key(a.name) === n) || free.find((a) => key(a.name).length > 3 && n.length > 3 && (key(a.name).includes(n) || n.includes(key(a.name)))) || null;
}

/**
 * Комнаты нового этажа. Почти совпавшие углы соседей сводятся вместе, весь план встаёт в метре от края листа.
 * Возвращает {rooms: [{room, name, objects}], doors, windows, bad: [имена комнат, которые не сошлись]}.
 */
export function buildRooms(answer) {
  const src = answer.rooms.filter((r) => r.points), all = src.flatMap((r) => r.points), out = { rooms: [], doors: [], windows: [], bad: [] };
  if (!src.length) throw new Error("В ответе нет углов комнат. Попросите ИИ заполнить points");
  const line = (k) => { // близкие значения - это одна и та же стена
    const groups = []; for (const v of all.map((p) => p[k]).sort((a, b) => a - b)) { const g = groups.at(-1); if (g && v - g[0] < 0.13) g.push(v); else groups.push([v]); }
    const min = groups[0][0], round = groups.map((g) => [g[0], g.at(-1), Math.round((g.reduce((s, v) => s + v, 0) / g.length - min) * 20) / 20 + 1]);
    return { min, at: (v) => round.find(([a, b]) => v >= a && v <= b)[2] };
  };
  const X = line("x"), Y = line("y"), move = (o) => ({ ...o, x: o.x - X.min + 1, y: o.y - Y.min + 1 });
  for (const r of src) {
    let pts = r.points.map((p) => ({ x: X.at(p.x), y: Y.at(p.y) })); const mid = pts.map((p, i) => { const q = pts[(i + 1) % pts.length]; return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }; });
    pts = G.cleaned(G.clockwise(pts)); if (!G.valid(pts)) { out.bad.push(r.name || "без названия"); continue; }
    const room = G.setPoints({ area_id: null, name: r.name, ...(r.kind ? { kind: r.kind } : {}) }, pts), list = G.edges(room);
    // номера стен были по углам из ответа, а порядок углов мог измениться
    const wall = (n) => { const c = mid[Math.round(n) - 1]; if (!c) return 0; const e = G.nearWall(room, c); return list.findIndex((o) => o.a.x === e.a.x && o.a.y === e.a.y) + 1; };
    if (r.finish) { const { accents, ...rest } = r.finish, moved = Object.fromEntries(Object.entries(accents || {}).map(([n, v]) => [wall(+n), v]).filter(([n]) => n > 0)); room.finish = { ...rest, ...(Object.keys(moved).length ? { accents: moved } : {}) }; if (!Object.keys(room.finish).length) delete room.finish; }
    out.rooms.push({ room, name: r.name, missing: r.missing || [], fixtures: (r.fixtures || []).map((o) => ({ ...o, was: undefined, wall: wall(o.wall || 0), parts: o.parts.map(move) })), objects: r.objects.map((o) => ({ ...move(o), wall: wall(o.wall || 0), faces: wall(o.faces || 0) })) });
  }
  out.doors = answer.doors.map(move); out.windows = answer.windows.map(move);
  return out;
}

// ---------- расстановка ----------
/** Крупная техника из HA, про которую ИИ ничего не сказал: ей нужно место у стены, а не посреди комнаты. */
export const kindOf = (name, role, place = null) => { const k = modelOf(place, name, role); return DEVICES[k] ? k : null; };

/** Прямоугольники не пересекаются, если между ними проходит прямая вдоль стороны одного из них. */
function hits(a, b) {
  for (const p of [a, b]) for (let i = 0; i < 2; i++) {
    const x = p[i + 1].x - p[i].x, y = p[i + 1].y - p[i].y, len = Math.hypot(x, y) || 1, span = (q) => { const v = q.map((c) => (c.x * x + c.y * y) / len); return [Math.min(...v), Math.max(...v)]; };
    const [a1, a2] = span(a), [b1, b2] = span(b);
    if (a2 <= b1 + 0.02 || b2 <= a1 + 0.02) return false;
  }
  return true;
}

/** Сколько места перед проёмом не занимать: створки тут нет, нужен только проход. */
const KEEP = { open: 0.5, slide: 0.35 };

/** Место напольного прибора на плане: {w, d} или null, если он висит на стене или потолке. */
export const standing = (name, role, place = null) => { const t = DEVICES[kindOf(name, role, place)]; return t?.[3] ? { w: t[1], d: t[2] } : null; };

/** Что мешает пройти в дверь: названия предметов и приборов. entity(id) -> {name, role}. */
export function blocking(floor, entity) {
  const list = floor.items.filter((it) => FURNITURE[it.type] && it.type !== "rug").flatMap((it) => { const l = sizeLimits(it.type); return solids(it, it.w || l.w0, it.d || l.d0).map((box) => [callOf(it), box]); });
  for (const [id, p] of Object.entries(floor.devices)) { const e = entity(id), s = standing(e.name, e.role, p); if (s) list.push([e.name, G.footprint(p, s.w, s.d)]); }
  const ways = floor.items.filter((it) => it.type === "door" && !glassy(it)).map((it) => G.footprint(it, Math.min(0.6, it.w || G.OPENING.door), it.kind === "slide" ? 0.5 : 0.9));
  for (const it of floor.items) {
    if (it.kind === "balcony") ways.push(exitOf(floor.rooms, it));
    if (glassy(it)) { const gaps = gapsOf(it); if (!gaps.some((way) => !list.some(([, box]) => hits(way, box)))) ways.push(gaps[gaps.length >> 1]); }
  }
  return [...new Set(list.filter(([, box]) => ways.some((way) => hits(way, box))).map(([name]) => name))];
}
const glassy = (it) => it.kind === "slide" && it.w > G.GLASS;
/** Все места, где можно пройти в открытую перегородку. */
const gapsOf = (it) => {
  const { from, to } = G.slidePanels(it.w, it.flip), a = (it.rot || 0) * Math.PI / 180, out = [];
  for (let t = from + 0.35; t <= to - 0.35 + 1e-6; t += 0.05) out.push(G.footprint({ x: it.x + Math.cos(a) * t, y: it.y + Math.sin(a) * t, rot: it.rot }, 0.6, 1.1));
  return out.length ? out : [G.footprint(it, 0.5, 1.1)];
};
const exitOf = (rooms, it) => { const d = G.balconyDoor(rooms, it); return G.footprint(d, Math.min(0.6, d.w), 0.7); };

/** Балконная дверь и перегородка открываются там, где свободно: если эту сторону загородила мебель, а другую нет, переносим створку. */
export function clearExits(floor) {
  const solid = floor.items.filter((it) => FURNITURE[it.type] && it.type !== "rug").flatMap((it) => { const l = sizeLimits(it.type); return solids(it, it.w || l.w0, it.d || l.d0); });
  for (const it of floor.items) if (glassy(it)) {
    const clear = (flip) => gapsOf({ ...it, flip }).some((way) => !solid.some((box) => hits(way, box))), best = [it.flip || 0, 0, 1, ...(it.w > 2.4 ? [2] : [])].find(clear);
    if (best) it.flip = best; else if (best === 0) delete it.flip;
  } else if (it.kind === "balcony") {
    const busy = (flip) => solid.some((box) => hits(exitOf(floor.rooms, { ...it, flip }), box));
    if (busy(it.flip) && !busy(it.flip ? 0 : 1)) { if (it.flip) delete it.flip; else it.flip = 1; }
  }
}

/**
 * found: [{type, x, y, wall, faces, width, depth, sure}], места в метрах листа.
 * device у предмета - id прибора, который ИИ назвал сам. Без него берётся первый подходящий по виду.
 * devices: [{id, name, role, model?}] - приборы этой комнаты в HA. gear: [{type, x, y, rot}] - уже стоящая техника.
 * Возвращает {items, places: {id: {x, y, rot}}, unsure: [типы], absent: [типы, которых нет в HA], skipped: [типы]}.
 */
export function arrange(floor, ri, found, devices = [], gear = []) {
  const room = floor.rooms[ri], list = G.edges(room), holes = openings(room, floor.items), pts = G.corners(room);
  const rect = (e, t, w, from, to) => [[t - w / 2, from], [t + w / 2, from], [t + w / 2, to], [t - w / 2, to]].map(([a, b]) => ({ x: e.a.x + e.u.x * a + e.n.x * b, y: e.a.y + e.u.y * a + e.n.y * b }));
  const doors = holes.filter((h) => h.type === "door").map((h) => rect(h.e, h.t, h.w, 0, KEEP[h.kind] || Math.min(0.9, h.w)));
  const windows = holes.filter((h) => h.type === "window").map((h) => rect(h.e, h.t, h.w, 0, 0.3));
  // лестница и её вход тоже должны остаться свободными
  const solid = floor.items.filter((it) => it.type === "stairs").map((it) => G.footprint(it, it.w || 1, (it.d || 2.4) + 0.6));
  for (const it of floor.items) if (FURNITURE[it.type] && it.type !== "rug") { const l = sizeLimits(it.type); solid.push(...solids(it, it.w || l.w0, it.d || l.d0)); }
  for (const o of gear) if (DEVICES[o.type]?.[3]) solid.push(G.footprint(o, DEVICES[o.type][1], DEVICES[o.type][2]));
  const out = { items: [], places: {}, unsure: [], absent: [], skipped: [] }, pool = new Map(), claimed = new Set(found.map((o) => o.device).filter(Boolean));
  for (const d of devices) { const k = modelOf(d, d.name, d.role); if (DEVICES[k]) pool.set(k, [...(pool.get(k) || []), d]); }
  const note = (key, type) => { if (!out[key].includes(type)) out[key].push(type); };
  const turn = (n) => (Math.round(Math.atan2(-n.x, n.y) * 180 / Math.PI) + 360) % 360;
  const flat = (type) => type === "rug" || HANGS.has(type) || (DEVICES[type] && !DEVICES[type][3]); // ковёр и то, что висит на стене, никому не мешает
  const free = (type, box) => (flat(type) ? type === "rug" || !doors.some((b) => hits(b, box)) : ![...doors, ...solid].some((b) => hits(b, box)) && !(TALL.has(type) && windows.some((b) => hits(b, box))));
  const within = (at, w, d) => G.footprint(at, w - 0.02, d - 0.02).every((p) => G.inside(pts, p.x, p.y));

  let washer = null;
  const sorted = found.filter((o) => ORDER.includes(o.type)).sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type));
  for (const o of sorted) {
    const { type } = o, own = (pool.get(type) || []).find((d) => (o.device ? d.id === o.device : !claimed.has(d.id))), tool = own ? DEVICES[type] : null; // умной техники в зоне нет - ставим её просто как мебель
    if (!tool && !FURNITURE[type]) { note("absent", type); continue; }
    const lim = tool ? null : sizeLimits(type), size = (v, usual, min, max) => (v > 0 ? cm(clamp(v, min, max)) : usual);
    let w = tool ? tool[1] : size(o.width, isCorner(o) ? 2.6 : lim.w0, lim.minW, lim.maxW), d = tool ? tool[2] : size(o.depth, isCorner(o) ? 1.7 : lim.d0, lim.minD, lim.maxD);
    // мелкое расхождение - это погрешность глаза, а не другой размер
    if (lim && type !== "custom" && Math.abs(w - lim.w0) < 0.12) w = lim.w0;
    if (lim && type !== "custom" && Math.abs(d - lim.d0) < 0.12) d = lim.d0;
    const wish = { x: clamp(o.x, room.x, room.x + room.w), y: clamp(o.y, room.y, room.y + room.h) }, near = G.nearWall(room, wish);
    let wall = type === "rug" ? null : list[Math.round(o.wall || 0) - 1] || null;
    if (!wall && (tool || (!LOOSE.has(type) && near.dist < d / 2 + 0.5))) wall = list.find((e) => Math.hypot(e.a.x - near.a.x, e.a.y - near.a.y) + Math.hypot(e.b.x - near.b.x, e.b.y - near.b.y) < 0.001);
    let best = null;
    const under = type === "dryer" && washer && Math.hypot(washer.x - wish.x, washer.y - wish.y) < 0.45; // сушилка на стиральной
    if (under) best = { ...washer, cost: 0 };
    const attempt = (at, cost) => { if (!(best && cost >= best.cost) && within(at, w, d) && free(type, G.footprint(at, w, d))) best = { ...at, cost }; };
    const along = (e, extra) => {
      const back = d / 2 + G.WALL / 2 + 0.01, t0 = (wish.x - e.a.x) * e.u.x + (wish.y - e.a.y) * e.u.y, lo = w / 2 + G.WALL / 2, hi = e.len - lo;
      if (hi < lo) return;
      const at = (t) => ({ x: cm(e.a.x + e.u.x * t + e.n.x * back), y: cm(e.a.y + e.u.y * t + e.n.y * back), rot: turn(e.n) }), start = clamp(t0, lo, hi);
      attempt(at(start), extra); attempt(at(lo), extra + Math.abs(lo - start)); attempt(at(hi), extra + Math.abs(hi - start));
      for (let k = 0.05; k < e.len; k += 0.05) for (const t of [start - k, start + k]) if (t >= lo && t <= hi) attempt(at(t), extra + k);
    };
    if (under) { /* место уже известно */ } else if (wall) {
      along(wall, 0);
      // не влезло по ширине: чуть уже, но не меньше допустимого
      const full = w;
      for (const k of [0.85, 0.7]) if (!best && lim) { w = Math.max(lim.minW, cm(full * k)); along(wall, 0); }
      if (!best) w = full;
      if (!best) for (const e of list) if (e !== wall) along(e, 1 + Math.hypot(wish.x - (e.a.x + e.b.x) / 2, wish.y - (e.a.y + e.b.y) / 2));
    } else {
      const look = list[Math.round(o.faces || 0) - 1], rot = look ? turn({ x: -look.n.x, y: -look.n.y }) : type === "rug" && room.h > room.w && w > d ? 90 : 0;
      const push = (x, y) => { const to = G.pushInside(floor.rooms, { x, y, rot }, w, d); if (to) attempt({ x: cm(to.x), y: cm(to.y), rot }, Math.hypot(to.x - wish.x, to.y - wish.y)); };
      push(wish.x, wish.y);
      for (let r = 0.15; r < 2.5 && !(best && best.cost < r); r += 0.15) for (let a = 0; a < 12; a++) push(wish.x + Math.cos(a * Math.PI / 6) * r, wish.y + Math.sin(a * Math.PI / 6) * r);
    }
    if (!best) { note("skipped", type); continue; }
    const at = { x: best.x, y: best.y, rot: best.rot };
    if (type === "washer") washer = at;
    if (!flat(type) && !under) solid.push(...solids({ ...o, ...at }, w, d));
    if (o.sure === false || best.cost > 0.8) note("unsure", type);
    if (!tool) { out.items.push({ type, ...at, ...(o.name ? { name: o.name } : {}), ...(o.entity ? { entity: o.entity } : {}), ...(o.look ? { look: o.look } : {}), ...(Math.abs(w - lim.w0) > 0.005 ? { w } : {}), ...(Math.abs(d - lim.d0) > 0.005 ? { d } : {}) }); continue; }
    if (type === "tv") { // экран по центру своей тумбы
      const stand = out.items.find((it) => it.type === "tvstand" && it.rot === at.rot && Math.hypot(it.x - at.x, it.y - at.y) < 1);
      if (stand) { at.x = stand.x; at.y = stand.y; }
    }
    out.places[own.id] = { ...at, ...(own.model && own.model !== modelFor(own.name, own.role) ? { model: own.model } : {}) }; pool.set(type, pool.get(type).filter((d) => d !== own));
  }
  // ковры ложатся первыми, чтобы на чертеже не закрывать остальное
  out.items.sort((a, b) => (b.type === "rug") - (a.type === "rug"));
  return out;
}

/**
 * Место прибора, которого нет среди крупной техники: лампы, шторы, приводы, датчики, розетки. o - ответ ИИ, dev: {id, name, role}.
 * Возвращает {place, odd} или {motor: номер двери или окна}, null - привод некуда поставить. odd - вид не подходит прибору, взят обычный.
 */
export function placeGear(floor, ri, o, dev) {
  const room = floor.rooms[ri], sensor = dev.role.startsWith("sensor_"), fits = modelsFor(dev.role), auto = modelFor(dev.name, dev.role);
  const kind = sensor ? "sensor" : dev.role === "cover" && o.type === "motor" ? "motor" : fits.includes(o.type) ? o.type : auto, odd = kind !== o.type;
  const wish = { x: clamp(o.x, room.x, room.x + room.w), y: clamp(o.y, room.y, room.y + room.h) }, edge = G.edges(room)[Math.round(o.wall || 0) - 1];
  const hole = (types, reach, free) => floor.items.map((it, i) => ({ it, i, far: Math.hypot(it.x - o.x, it.y - o.y) - (it.w || G.OPENING[it.type] || 0) / 2 })).filter(({ it, far }) => types.includes(it.type) && it.kind !== "open" && far < reach && G.nearWall(room, it).dist < 0.25 && (!free || !it.motor)).sort((a, b) => a.far - b.far)[0];
  const add = fits.includes(kind) && kind !== auto ? { model: kind } : {}, done = (p) => ({ place: { x: cm(p.x), y: cm(p.y), ...add }, odd });
  const onWall = () => { const near = G.nearWall(room, wish), e = edge || near, t = clamp((wish.x - e.a.x) * e.u.x + (wish.y - e.a.y) * e.u.y, 0.15, e.len - 0.15); return done({ x: e.a.x + e.u.x * t + e.n.x * 0.1, y: e.a.y + e.u.y * t + e.n.y * 0.1 }); };
  if (kind === "motor") { const at = hole(["door", "window"], 0.8, true); return at ? { motor: at.i } : null; }
  const where = sensor ? SPOT[dev.role] || "wall" : GEAR[kind]?.[1] || "wall";
  if (where === "opening") { const at = hole(["door", "window"], 1.2, true); return at ? done(besideOpening(floor.rooms, at.it, room.area_id)) : { ...onWall(), odd: true }; }
  if (where === "window") { const at = hole(["window"], 1.5, false); if (!at) return { ...onWall(), odd: true }; const e = G.nearWall(room, at.it); return done({ x: at.it.x + e.n.x * 0.1, y: at.it.y + e.n.y * 0.1 }); }
  if (where === "wall") return onWall();
  return done(G.pushInside(floor.rooms, wish, 0.3, 0.3) || { x: room.x + room.w / 2, y: room.y + room.h / 2 });
}
