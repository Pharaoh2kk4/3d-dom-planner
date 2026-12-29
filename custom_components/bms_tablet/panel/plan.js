/**
 * Вкладка «План»: монтажник рисует комнаты в метрах, привязывает их к зонам HA
 * и расставляет устройства. Из этих же данных строится 3D. Сам рисунок листа - в plan-ink.js.
 *
 * Данные: {floors:[{name, rooms:[{area_id,name,x,y,w,h,points?}],
 *                   items:[{type,x,y,rot,w?,d?,flip?,motor?,entity?,name?,look?}], devices:{entity_id:{x,y,rot?,model?}},
 *                   fixtures:[...]}], names?}
 * fixtures - инженерия из проекта: свет, розетки, шторы, конвекторы, см. fixtures.js. id комнаты постоянный: по нему хранятся её фото.
 * real - комната собрана по фото: 3D не добавляет от себя реек и картин.
 * finish - отделка комнаты: {floor: {m, c}, walls, ceiling, accents: {номер стены: {m, c}}}.
 * points - углы непрямоугольной комнаты, тогда x,y,w,h - её габарит. w,d - свой размер, flip - см. doorSwing.
 * name, look - своё название и вид мебели с фото, см. catalog.js.
 * motor - привод двери или окна (cover.*); без него проём только виден в 3D.
 * entity - прибор Home Assistant за нарисованной техникой, model - выбранный вид прибора в 3D, см. furniture.js.
 * names - имена устройств при последнем сохранении: по ним узнают пропавшее. Сама связь считается в plan-link.js.
 */
// версия из адреса этого файла: после обновления интеграции браузер не должен взять старые части из кэша
const VERSION = new URL(import.meta.url).search;
const { FLOORS, FURNITURE, LOOKS, MATERIALS, WALLS, callOf, fitTo, guess, isCorner, suggest } = await import(`./catalog.js${VERSION}`);
const G = await import(`./plan-geo.js${VERSION}`);
const { draw, esc, metres, sizeOf, titleOf } = await import(`./plan-ink.js${VERSION}`);

const PHOTO = await import(`./plan-photo.js${VERSION}`);
const LINK = await import(`./plan-link.js${VERSION}`);
const FIX = await import(`./fixtures.js${VERSION}`);
const MATCH = await import(`./plan-check.js${VERSION}`);
const { AiBox, BOX_STYLE } = await import(`./ai-box.js${VERSION}`);
const { MODELS, modelFor, modelOf, modelsFor } = await import(`./furniture.js${VERSION}`);
/** Модели, у которых есть своя картинка: лампы и шторы видно только в доме. */
const PICTURED = ["tv", "ac", "speaker", "radiator", "convector", "fridge", "stove", "washer", "dryer", "dishwasher", "microwave", "boiler", "furnace", "robot", "camera", "doorbell", "sconce", "floorlamp"];
const YARD = /двор|улиц|улич|сад($|[^а-я])|фасад|террас|крыльц|ворот|yard|garden|outdoor/i;
/** Разделы сводки: [заголовок, есть ли что чинить]. */
const PARTS = { lost: ["Потеряно", true], silent: ["Не на связи", true], free: ["Не на плане", false], remotes: ["ИК-пульты", false], off: ["Снято с планшета", false], linked: ["Связано", false] };

const ZOOM = [16, 24, 32, 40, 48, 64, 88, 120]; // пикселей в метре
const TOOLS = [["move", "Выбрать"], ["room", "Комната"], ["poly", "По углам"], ["door", "Дверь"], ["window", "Окно"], ["stairs", "Лестница"], ["furniture", "Мебель"], ["fix", "Инженерия"]];
const TOOLS3 = [["move", "Выбрать"], ["furniture", "Мебель"], ["fix", "Инженерия"]];
const HINTS3 = {
  move: "Нажмите на вещь, чтобы выбрать её, потом тяните. Размер, цвет и поворот справа. Нажатие на пол открывает комнату и её отделку. Стены и новые проёмы рисуют на чертеже.",
  furniture: "Нажмите на пол там, где должен стоять предмет, и напишите, что это.",
  fix: "Выберите справа, что ставите, и нажмите на место: на стену, у окна или на потолок. Удобнее зайти в комнату.",
};
const HINTS = {
  move: "Нажмите на предмет или комнату и тяните. У выбранной комнаты тянутся стены и углы, плюс на стене добавляет угол. Пустое место двигает лист.",
  room: "Протяните комнату по диагонали. Клетка — 1 метр.",
  poly: "Нажимайте углы комнаты по очереди. Чтобы закончить, нажмите на первый угол.",
  door: "Нажмите на стену.", window: "Нажмите на стену.",
  stairs: "Нажмите на место лестницы. Стрелка показывает, куда по ней идти. Пунктиром виден соседний этаж: поставьте лестницу там же.",
  fix: "Выберите справа, что ставите, и нажмите на место. Поставленное потом можно взять и передвинуть.",
  furniture: "Обведите место предмета и напишите, что это. Можно просто нажать на место: предмет встанет обычного размера. То, что уже стоит, можно взять и передвинуть.",
};
/** Приборы, которые человек назовёт словом: сначала ищем их среди устройств зоны. */
const GEAR = [[/телевиз|^(тв|tv)$/i, "tv"], [/кондиц|сплит/i, "ac"], [/радиатор|батаре/i, "radiator"], [/бойлер|кот[её]л|водонагр/i, "boiler"]];
const snap = (v, step = 0.1) => Math.round(Math.round(v / step) * step * 100) / 100;
const cm = (v) => Math.round(v * 100) / 100;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const emptyFloor = (name) => ({ name, rooms: [], items: [], devices: {}, fixtures: [] });

const STYLE = `
.pl{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:16px}
.bar{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px;align-items:center}
.bar button.on{background:var(--primary-color);color:var(--text-primary-color,#fff);border-color:transparent}
.bar button[disabled]{opacity:.4;pointer-events:none}
.bar .gap{flex:1}.bar .said{order:9;flex:1 0 100%;margin:0;text-align:right}.bar .said:empty{display:none}.bar .right{display:flex;flex-wrap:wrap;gap:8px;margin-left:auto}.bar.top{gap:7px}.bar.top .right{gap:7px}.bar.top button{padding-left:12px;padding-right:12px;white-space:nowrap}@media (max-width:760px){.bar .right{margin-left:0}}
.bar label.tick{display:flex;align-items:center;gap:6px;font-size:13px}
.bar label.tick input[type=checkbox]{width:auto;margin:0}
.pl .canvas{overflow:auto;border:1px solid var(--divider-color);border-radius:14px;background:var(--card-background-color);height:62vh;min-height:320px}
.pl svg.sheet{display:block;touch-action:none;user-select:none;-webkit-user-select:none;cursor:crosshair}
.pl svg.move{cursor:grab}
.pl svg.sheet text{pointer-events:none;paint-order:stroke;stroke:var(--card-background-color);stroke-width:3px;stroke-linejoin:round;fill:var(--primary-text-color);font-family:Roboto,"Segoe UI",sans-serif;font-weight:500;text-anchor:middle;dominant-baseline:central}
.pl svg.sheet .dim{fill:var(--secondary-text-color);font-weight:400}
.pl svg.sheet .size{fill:#f3a83c}
.pl svg.move [data-kind]{cursor:move}
.pl svg [data-kind=wall].h,.pl svg [data-kind=wall]:hover{stroke-opacity:.6}
.pl .side{border:1px solid var(--divider-color);border-radius:14px;padding:14px;background:var(--card-background-color);align-self:start;box-sizing:border-box}
.pl .side label{display:block;font-size:12px;opacity:.7;margin:10px 0 4px}
.pl .side select{width:100%}
.pl .side .two{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:0 10px}
.pl .side input{width:100%;box-sizing:border-box}
.pl .side .acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}
.pl .dev{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid var(--divider-color);font-size:13px}
.pl .warn{color:var(--error-color,#e06666)}
.pl .side .report{margin:0 0 14px;padding:10px 12px;border-left:3px solid #f3a83c;background:var(--secondary-background-color);font-size:13px;line-height:1.5}
.pl .side .report button{display:block;margin-top:8px}
.pl .side input[type=color]{height:38px;padding:3px;cursor:pointer}
.pl .side .picks{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0}
.pl .side .shot{display:block;width:100%;aspect-ratio:27/17;margin:10px 0 0;border-radius:10px;background:#23262c}
.pl .side canvas{display:block;width:100%;margin-top:8px;border-radius:10px;cursor:crosshair;touch-action:manipulation}
.pl .side button.on{background:var(--primary-color);color:var(--text-primary-color,#fff)}
.pl .link{margin:12px 0;padding:10px 12px;border-radius:12px;background:var(--secondary-background-color);font-size:13px}
.pl .link .hint{margin:4px 0 0;overflow-wrap:anywhere}
.pl .link .acts{margin-top:10px;align-items:center}
.pl [data-live]{display:flex;align-items:center;gap:7px;font-weight:500}
.pl [data-live]::before{content:"";flex:none;width:8px;height:8px;border-radius:50%;background:#7c8592}
.pl [data-live].on::before{background:#37c58e}.pl [data-live].lost::before{background:var(--error-color,#e06666)}
.pl .dev [data-live]{font-weight:400;opacity:.75;font-size:12px}
.pl .dev small{display:block;opacity:.65;font-size:12px}
.pl .sum{margin-bottom:16px;padding-bottom:14px;border-bottom:1px solid var(--divider-color)}
.pl .sum .picks button{padding:6px 11px;font-size:13px}
.pl .sum .list{max-height:300px;overflow:auto}
.pl .dev>span{min-width:0;overflow-wrap:anywhere}.pl .dev>button,.pl .dev>div{flex:none}
.pl .dev>div{display:grid;gap:6px;max-width:55%}
.bar button.warn{color:var(--error-color,#e06666)}
.ask{position:fixed;inset:0;z-index:9;display:grid;place-items:center;background:#000a;padding:16px;overflow:auto}
.ask>div{box-sizing:border-box;width:min(720px,100%);padding:22px;border-radius:14px;background:var(--card-background-color)}
.ask>div>b{display:block;margin:0 0 6px;font-size:18px}
.ask select,.ask textarea{box-sizing:border-box;width:100%}
.ask textarea{height:110px;resize:vertical;padding:10px;border-radius:10px;border:1px solid var(--divider-color);background:var(--primary-background-color);color:inherit;font:12px/1.45 monospace}
.ask .bar input[type=text]{flex:1;min-width:180px;box-sizing:border-box}
.copies{max-height:46vh;overflow:auto;margin:6px 0}
.copy{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;padding:10px 0;border-bottom:1px solid var(--divider-color)}
.copy>span:first-child{flex:1 1 220px;min-width:0;overflow-wrap:anywhere}.copy b{font-size:15px;font-weight:600}.copy small{display:block;margin-top:2px;opacity:.7;font-size:12px}
.copy .do{display:flex;flex-wrap:wrap;gap:6px}.copy .do button{padding:7px 12px;font-size:13px}
.copy .danger{color:var(--error-color,#e06666)}
.peekbar b{overflow-wrap:anywhere}
.ask .hint{margin:6px 0}.ask .tick{display:flex;gap:8px;align-items:center;font-size:13px}.ask .tick input{width:auto;margin:0}.ask .tick[hidden]{display:none}.ask .bar{margin:12px 0 0}
.pl.peek>div>.bar>:not([data-p=zoom]):not([data-p=fit]):not(.gap){display:none}
.in3 .shot{display:none!important}
.view3d{height:66vh;min-height:360px;border-radius:14px;overflow:hidden;background:#14171c}
@media(max-width:900px){.pl{grid-template-columns:minmax(0,1fr)}}
`;

export class PlanEditor {
  /** ctx: {areas(), entitiesOf(area), roleOf(area,entity), off(area,entity), save(plan), hass()}. off - устройство снято с планшета */
  constructor(ctx, plan) {
    this.ctx = ctx;
    this.plan = structuredClone(plan?.floors?.length ? plan : { floors: [emptyFloor("1 этаж")] });
    for (const f of this.plan.floors) for (const r of f.rooms) if (r.points) r.points = G.clockwise(r.points);
    this._stamp(); this.wires = true; this.fixType = "socket";
    this.floor = 0;
    this.tool = this.plan.floors.some((f) => f.rooms.length) ? "move" : "room";
    this.sum = null; // какой раздел сводки раскрыт
    this.check = null; // проверка прибора: {id, was, at, text}
    this.naming = null; // {area, q}: область обвели, осталось назвать предмет
    this.snap = null; // фото, с которого берут цвет; не сохраняется
    this.snapFor = "color"; this.shots = new Map();
    this.sel = null; // {kind:"room"|"item"|"device", id, corner?}
    this.drag = null;
    this.poly = null; // углы комнаты, которую сейчас рисуют
    this.ortho = true;
    this.zoom = 4;
    this.dirty = false;
    this.view = "2d";
    this.trace = null; // фото плана только на время рисования, не сохраняется
    this.traceW = 12;
    this.note = "";
    this.past = []; this.future = [];
    this.last = this.stored = JSON.stringify(this.plan);
    this.el = document.createElement("div");
    this.el.addEventListener("click", (e) => this._click(e));
    this.el.addEventListener("change", (e) => this._change(e));
    this.el.addEventListener("input", (e) => { if (e.target.dataset.p === "name") { this.naming.q = e.target.value; this.el.querySelector('[data-role="picks"]').innerHTML = this._picks(); } });
    this.el.addEventListener("keydown", (e) => { if (e.target.dataset.p !== "name") return; if (e.key === "Enter") { e.preventDefault(); this._nameIt(); } else if (e.key === "Escape") { e.preventDefault(); this._forget(); } });
    this.el.addEventListener("pointerdown", (e) => this._down(e));
    this.el.addEventListener("pointermove", (e) => this._move(e));
    this.el.addEventListener("pointerup", () => this._up());
    this.el.addEventListener("pointercancel", () => this._up());
    this.onKey = (e) => this._key(e);
    this.render();
  }

  get f() { return this.plan.floors[this.floor]; }
  /** Постоянные номера комнат и место под инженерию: в старых планах их нет. */
  _stamp() { for (const f of this.plan.floors) { f.fixtures ||= []; for (const r of f.rooms) r.id ||= `r${Array.from(crypto.getRandomValues(new Uint8Array(6)), (v) => v.toString(16).padStart(2, "0")).join("")}`; } }
  get m() { return ZOOM[this.zoom]; }
  get ghost() { return this.plan.floors[this.floor > 0 ? this.floor - 1 : 1] || null; }

  _area(id) { return this.ctx.areas().find((a) => a.area_id === id); }

  _roomName(r) { return this._area(r.area_id)?.name || r.name || "Комната без зоны"; }

  _entity(id) {
    for (const area of this.ctx.areas()) {
      const found = this.ctx.entitiesOf(area).find((e) => e.entity_id === id);
      if (found) return { ...found, role: this.ctx.roleOf(area, found) };
    }
    return { entity_id: id, name: this.plan.names?.[id] || id, role: "other", lost: true };
  }

  // ---------- связь с Home Assistant ----------
  get states() { return this.ctx.hass()?.states || {}; }
  /** Что уже стоит на плане: приборы, моторы и техника, связанная с прибором. */
  _placed() { return new Set(LINK.links(this.plan).map((l) => l.id)); }
  _survey() { return LINK.survey(this.plan, { areas: this.ctx.areas(), entitiesOf: (a) => this.ctx.entitiesOf(a), roleOf: (a, e) => this.ctx.roleOf(a, e), off: (a, e) => this.ctx.off?.(a, e) || false, states: this.states }); }
  _contacts(f = this.f) { return LINK.contacts(f, (id) => this._entity(id).role); }

  /** Зона, в которой устройство лежит в Home Assistant. */
  _zone(id) { return this.ctx.areas().find((a) => this.ctx.entitiesOf(a).some((e) => e.entity_id === id)); }

  /** Home Assistant прислал новые состояния: меняем только их, чтобы не сбить ни выбор, ни ввод. */
  hear() {
    this.heard ||= setTimeout(() => {
      this.heard = 0; if (!this.el.isConnected || this.view !== "2d") return;
      const s = this._survey(), sign = [s.lost, s.silent, s.free, s.off, s.linked].map((l) => l.length).join(), busy = this.el.querySelector(".side")?.contains(this.el.getRootNode().activeElement);
      if (sign !== this.counted && !this.drag && !this.sel && !this.naming && !busy) { this._draw(); this._markLinks(); } else this._paintLive();
    }, 200);
  }

  _paintLive() { for (const root of [this.el, this.beside]) if (root) this._paintIn(root); }
  _paintIn(root) {
    for (const o of root.querySelectorAll("[data-live]")) {
      const id = o.dataset.live, e = this._entity(id), now = e.lost ? { text: "Нет в Home Assistant", tone: "lost" } : LINK.stateOf(this.states[id], e.role);
      if (o.textContent !== now.text) o.textContent = now.text; o.className = now.tone;
    }
    const c = this.check;
    if (c && !c.done && JSON.stringify([this.states[c.id]?.state, this.states[c.id]?.attributes]) !== c.was) { c.done = true; c.text = `Ответ через ${metres(Math.round((performance.now() - c.at) / 100) / 10)} с: связь работает`; }
    for (const b of root.querySelectorAll('[data-p="probe"]')) {
      const id = b.dataset.v, does = this._probeOf(id); b.hidden = !does; if (does && b.textContent !== does.title) b.textContent = does.title;
      const said = (b.closest(".ln") || b.parentNode).querySelector('[data-role="checked"]'), text = c?.id === id ? c.text : ""; if (said.textContent !== text) said.textContent = text;
    }
  }

  _probeOf(id) {
    const e = this._entity(id), risky = LINK.links(this.plan).some((l) => l.id === id && (l.at.motor === id || modelOf(l.at, e.name, e.role) === "gate"));
    return e.lost ? null : LINK.probe(id, e.role, this.states[id], e.name, risky);
  }

  /** Настоящая команда прибору и ожидание ответа: так видно, что на плане привязано то самое устройство. */
  async _probe(id) {
    const does = this._probeOf(id); if (!does || (does.ask && !window.confirm(does.ask))) return;
    const hub = this.ctx.via?.(id), s = this.states[id], c = (this.check = { id, was: JSON.stringify([s?.state, s?.attributes]), at: performance.now(), text: hub ? "Отправляем сигнал…" : "Команда ушла, ждём ответ…", done: !!hub }); this._paintLive();
    const say = (text) => { if (this.check === c && !c.done) { c.done = true; c.text = text; this._paintLive(); } };
    setTimeout(() => say("Прибор не ответил. Проверьте питание и связь"), 10000);
    try {
      await this.ctx.hass().callService(does.domain, does.service, does.data);
      if (hub && this.check === c) { c.text = `Сигнал ушёл через «${this._entity(hub).name}». По ИК ответа не бывает: посмотрите, сработал ли прибор`; this._paintLive(); }
    } catch (err) { if (hub) c.done = false; say(`Команда не прошла: ${err?.message || err}`); }
  }

  /** Устройства для выбора, по зонам. rows: [{id, name, area}], first - зона, которая идёт первой. */
  _options(rows, chosen = null, first = null) {
    const zones = new Map(); for (const e of rows) zones.set(e.area, [...(zones.get(e.area) || []), e]);
    return [...zones].sort(([a], [b]) => (b === first) - (a === first)).map(([a, list]) => `<optgroup label="${esc(a.name)}">${list.map((e) => `<option value="${esc(e.id)}" ${e.id === chosen ? "selected" : ""}>${esc(e.name)}${e.note ? ` (${esc(e.note)})` : ""}</option>`).join("")}</optgroup>`).join("");
  }

  /** Состояние связанного прибора и кнопка проверки. */
  _liveBox(id, more = "") {
    const e = this._entity(id), area = this._zone(id), off = area && this.ctx.off?.(area, e);
    return `<div class="link"><div data-live="${esc(id)}"></div>
      <p class="hint">${area ? `${esc(area.name)} · ` : ""}${esc(id)}</p>
      ${e.lost ? `<p class="hint warn">Такого устройства в зонах дома больше нет: его удалили, переименовали или убрали из зоны. На планшете его не видно. Выберите замену, место сохранится.</p>` : off ? `<p class="hint warn">Снято с планшета в «Комнатах и устройствах», поэтому видно только здесь.</p>` : ""}
      <div class="acts"><button data-p="probe" data-v="${esc(id)}" hidden></button><span class="hint" role="status" data-role="checked" style="margin:0"></span></div>${more}</div>`;
  }

  /** Прибор на плане: что с ним сейчас, как выглядит, чем заменить. */
  _deviceBox(id, p) {
    const e = this._entity(id), all = this._survey(), area = this._zone(id), own = modelsFor(e.role), auto = modelFor(e.name, e.role), row = all.lost.find((l) => l.id === id), like = row && LINK.twin(row, all.free);
    const near = area || this._area(this.f.rooms[G.roomAt(this.f.rooms, p.x, p.y)]?.area_id), free = e.role === "remote" ? all.remotes.filter((x) => !x.placed) : all.free.filter((x) => row || x.role === e.role || modelsFor(x.role).includes(modelOf(p, e.name, e.role))), door = e.role === "sensor_contact" ? this._contacts().get(id) : null;
    return `<b>${esc(e.name)}</b>${PICTURED.includes(modelOf(p, e.name, e.role)) ? `<img class="shot" data-role="shot" alt="Как прибор выглядит в 3D">` : ""}
      ${this._liveBox(id, `${like ? `<div class="acts"><button data-p="relink" data-v="${esc(like.id)}">Заменить на «${esc(like.name)}»</button></div>` : ""}
        <label>Устройство Home Assistant</label><select data-p="swap"><option value="">${e.lost ? "Выберите замену" : esc(e.name)}</option>${this._options(free, null, near)}</select>
        ${free.length ? "" : `<p class="hint">Заменить пока не на что: все подходящие устройства уже на плане.</p>`}`)}
      ${own.length > 1 && !e.lost ? `<label>Вид в 3D</label><select data-p="device-model"><option value="">По названию: ${esc(MODELS[auto] || auto)}</option>${own.map((m) => `<option value="${m}" ${p.model === m ? "selected" : ""}>${MODELS[m]}</option>`).join("")}</select>` : ""}
      ${this._tieBox(id, e, area)}
      ${e.role === "sensor_contact" ? `<p class="hint">${door != null ? `Показывает, открыта ли ${this.f.items[door].type === "door" ? "дверь" : "створка окна"} рядом.` : G.roomAt(this.f.rooms, p.x, p.y) < 0 ? "На улице показывает ворота без привода, если стоит ближе 4 м к заезду." : "Рядом нет двери или окна без мотора. Поставьте датчик ближе 80 см к проёму или выберите его в самой двери."}</p>` : ""}
      <div class="acts"><button data-p="rotate">Повернуть</button><button data-p="delete" class="danger">Убрать с плана</button></div>`;
  }

  /** Всё, что есть в зонах дома: [{id, name, role, area}]. */
  _everything() { const seen = new Set(); return this.ctx.areas().flatMap((area) => this.ctx.entitiesOf(area).filter((e) => !seen.has(e.entity_id) && seen.add(e.entity_id)).map((e) => ({ id: e.entity_id, name: e.name, role: this.ctx.roleOf(area, e), area }))); }
  _ties(id) { const c = this.ctx; return c.via ? [c.via(id), ...c.runs(id), ...c.lamps(id), ...c.wakes(id)].filter(Boolean) : []; }

  /** Список связанных приборов с крестиками и выбор следующего. */
  _tieList(title, ids, rows, act, near) {
    return `<label>${title}</label>${ids.map((id) => `<div class="dev"><span>${esc(this._entity(id).name)}</span><button data-p="untie" data-v="${esc(id)}" aria-label="Убрать ${esc(this._entity(id).name)}">Убрать</button></div>`).join("")}
      ${rows.length ? `<select data-p="${act}"><option value="">Добавить…</option>${this._options(rows, null, near)}</select>` : ids.length ? "" : `<p class="hint">Подходящих устройств в зонах дома нет.</p>`}`;
  }

  /** Служебные связи: телевизор за ИК-пультом, свет от датчика. Клиент их не настраивает. */
  _tieBox(id, e, area) {
    const c = this.ctx; if (!c.via || e.lost) return ""; const all = this._everything(), near = area && all.find((x) => x.area.area_id === area.area_id)?.area;
    if (e.role === "remote") {
      const mine = c.runs(id), free = all.filter((x) => LINK.IR_ROLES.includes(x.role) && !x.id.startsWith("switch.") && !mine.includes(x.id)), quick = free.filter((x) => x.area === near && ["tv", "ac"].includes(x.role) && !c.via(x.id));
      return `<p class="hint">Служебный прибор: виден только здесь, на планшете и в 3D его нет. Клиент видит сам телевизор и кондиционер.</p>
        ${quick.length ? `<div class="acts"><button data-p="tie-room">Добавить: ${quick.map((x) => esc(x.name)).join(", ")}</button></div>` : ""}${this._tieList("Чем управляет", mine, free, "tie-run", near)}
        <p class="hint">Если пульт пропадёт из сети, эти приборы на планшете станут «Нет связи».</p>`;
    }
    if (LINK.SWITCHING.includes(e.role)) {
      const mine = c.lamps(id);
      return `${this._tieList("Включает свет", mine, all.filter((x) => x.role === "light" && !mine.includes(x.id)), "tie-lamp", near)}
        <div class="acts"><button data-p="tie-find">Найти в автоматизациях</button></div><p class="hint">Здесь связь только отмечается, чтобы было видно, почему свет зажёгся сам. Включает его автоматизация Home Assistant или сам датчик.</p>`;
    }
    if (e.role === "light") { const by = c.wakes(id); return by.length ? `<p class="hint">Включается по датчику: ${by.map((x) => esc(this._entity(x).name)).join(", ")}.</p>` : ""; }
    const remotes = all.filter((x) => x.role === "remote"), now = c.via(id); if (!LINK.IR_ROLES.includes(e.role) || id.startsWith("switch.") || (!remotes.length && !now)) return "";
    if (now && !remotes.some((x) => x.id === now)) remotes.push({ id: now, name: `${now} (не найден)`, area: { name: "Не найдено" } });
    return `<label>Управление</label><select data-p="tie-via"><option value="">Напрямую</option>${this._options(remotes, now, near)}</select>
      ${now ? `<p class="hint ${this.states[now]?.state === "unavailable" ? "warn" : ""}">${this.states[now]?.state === "unavailable" ? "ИК-пульт не на связи: прибор не сработает, на планшете он «Нет связи»." : "Ответа по ИК не бывает: если прибор включили родным пультом, Home Assistant об этом не узнает."}</p>` : ""}`;
  }

  /** Записать связь и показать её. Это настройка дома, а не чертежа: сохраняется сразу. */
  async _tie(job, note = "") { try { await job; this.note = note || "Связь сохранена"; } catch (err) { this.note = `Не сохранилось: ${err?.message || err}`; } if (this.view === "2d") this.render(); }

  /** Лампы, которые встречаются с датчиком в одной автоматизации Home Assistant. */
  async _findLamps(id) {
    const ask = (item_type, item_id) => this.ctx.hass().callWS({ type: "search/related", item_type, item_id }), all = this._everything();
    const autos = (await ask("entity", id)).automation || [], found = new Set(), names = [];
    for (const a of autos) for (const x of (await ask("automation", a)).entity || []) if (all.some((o) => o.id === x && o.role === "light")) { found.add(x); const n = this.states[a]?.attributes?.friendly_name || a; if (!names.includes(n)) names.push(n); }
    if (!found.size) return "В автоматизациях этого датчика ламп нет";
    await this.ctx.setLamps(id, [...new Set([...this.ctx.lamps(id), ...found])]); return `Нашлось: ${names.map((n) => `«${n}»`).join(", ")}. Проверьте список`;
  }

  /** Нарисованная техника: за ней может стоять настоящий прибор. */
  _entityOf(it) {
    const s = this._survey(), area = this._area(this.f.rooms[G.roomAt(this.f.rooms, it.x, it.y)]?.area_id), list = [...s.free, ...s.linked.filter((e) => e.kind === "device").map((e) => ({ ...e, note: "уже на плане, переедет сюда" }))].filter(LINK.canBe), e = it.entity && this._entity(it.entity);
    if (e) { const mine = s.linked.concat(s.off).find((x) => x.id === it.entity); list.unshift(mine || { id: it.entity, name: e.name, area: { name: "Не найдено" } }); }
    return `<label>Прибор в Home Assistant</label><select data-p="item-entity"><option value="">Не связан, просто мебель</option>${this._options(list, it.entity, area)}</select>
      ${it.entity ? this._liveBox(it.entity) : `<p class="hint">${list.length ? "Свяжите с прибором или умной розеткой, и предмет в 3D покажет, работает ли он." : "Подходящих устройств в зонах дома нет."}</p>`}`;
  }

  /** Дверь или окно без мотора: положение показывает датчик открытия. */
  _sensorOf(i) {
    const s = this._survey(), pairs = this._contacts(), mine = [...pairs].find(([, n]) => n === i)?.[0], it = this.f.items[i], area = this._area(this.f.rooms[G.roomAt(this.f.rooms, it.x, it.y)]?.area_id);
    const list = [...s.linked.filter((e) => e.id === mine), ...s.free, ...s.linked.filter((e) => e.kind === "device" && e.id !== mine).map((e) => ({ ...e, note: "уже на плане, переедет сюда" }))].filter((e) => e.role === "sensor_contact");
    if (!list.length) return "";
    return `<label>Датчик открытия</label><select data-p="item-sensor"><option value="">Нет</option>${this._options(list, mine, area)}</select>${mine ? this._liveBox(mine) : `<p class="hint">С датчиком створка в 3D повторяет настоящую.</p>`}`;
  }

  /** Стал холодильником или радиатором: такое не стоит посреди комнаты, сдвигаем к стене. */
  _stand(id) {
    const p = this.f.devices[id], e = this._entity(id), type = PHOTO.kindOf(e.name, e.role, p), ri = G.roomAt(this.f.rooms, p.x, p.y); if (!type || ri < 0) return;
    const gear = Object.entries(this.f.devices).filter(([k]) => k !== id).map(([k, at]) => { const o = this._entity(k); return { type: PHOTO.kindOf(o.name, o.role, at), ...at }; });
    Object.assign(p, PHOTO.arrange(this.f, ri, [{ type, x: p.x, y: p.y }], [{ id, name: e.name, role: e.role, model: p.model }], gear).places[id]);
  }

  /** Убирает устройство со всех мест плана, чтобы оно не стояло дважды. */
  _lift(id) { for (const f of this.plan.floors) { delete f.devices[id]; for (const it of [...f.items, ...(f.fixtures || [])]) { if (it.motor === id) delete it.motor; if (it.entity === id) delete it.entity; } } }

  /** На том же месте теперь отвечает другое устройство. */
  _relink(row, id) {
    const f = this.plan.floors[row.floor], e = this._entity(id);
    if (row.kind === "device") {
      this._lift(id); const at = f.devices[row.id], order = Object.entries(f.devices).map(([k, v]) => (k === row.id ? [id, at] : [k, v])); f.devices = Object.fromEntries(order);
      if (at.model && !modelsFor(e.role).includes(at.model)) delete at.model;
      if (this.sel?.kind === "device" && this.sel.id === row.id) this.sel.id = id;
    } else { const it = (row.kind === "fix" ? f.fixtures : f.items)[row.key], key = it.motor === row.id ? "motor" : "entity"; this._lift(id); it[key] = id; }
    this._changed(`Теперь здесь «${e.name}»`);
  }

  /** Ставит устройство в комнату его зоны, а уличное рядом с домом. Возвращает false, если комнаты на плане нет. */
  _placeOne(e) {
    let floor = this.plan.floors.findIndex((f) => f.rooms.some((r) => r.area_id === e.area.area_id));
    if (floor >= 0) { this.floor = floor; this._placeRest(new Set([e.id])); return !!this.f.devices[e.id]; }
    floor = this.plan.floors.findIndex((f) => f.name !== "Подвал" && f.rooms.length); if (floor < 0 || !YARD.test(`${e.area.name} ${e.name}`)) return false;
    this.floor = floor; const r = this.f.rooms, x1 = Math.min(...r.map((a) => a.x)), y = snap(Math.max(...r.map((a) => a.y + a.h)) + 1.2), taken = [...Object.values(this.f.devices), ...this.f.items];
    let x = x1 + 0.6; while (x < 195 && taken.some((o) => Math.hypot(o.x - x, o.y - y) < 1)) x += 0.6;
    this.f.devices[e.id] = { x: snap(x), y }; return true;
  }

  _placeAll() {
    const at = this.floor, free = this._survey().free, left = free.filter((e) => !this._placeOne(e)); this.floor = at;
    this._changed(left.length ? `Расставлено: ${free.length - left.length}. Не нарисованы комнаты: ${[...new Set(left.map((e) => e.area.name))].join(", ")}` : `Расставлено: ${free.length}. Проверьте места и поправьте`);
  }

  /** То же для списка из сверки. Возвращает, скольким не нашлось места. */
  put(list) { const at = this.floor, left = list.filter((e) => !this._placeOne(e)).length; this.floor = at; this._changed(); return left; }

  /** Показать на чертеже прибор, которого в Home Assistant уже нет. */
  see(id) { const row = LINK.links(this.plan).find((l) => l.id === id); if (row) this._goto(row); }

  /** Показать вещь на чертеже: этаж, выбор и лист по центру. */
  _goto(row) {
    this.floor = this.floorWas = row.floor; this.sel = { kind: row.kind, id: row.key }; this.tool = "move"; this.view = "2d"; this.render();
    const box = this.el.querySelector(".canvas"); box.scrollLeft = row.at.x * this.m - box.clientWidth / 2; box.scrollTop = row.at.y * this.m - box.clientHeight / 2;
  }

  /** Сводка по дому: сколько связано и что требует внимания. */
  _sumBox() {
    const s = this._survey(); this.counted = [s.lost, s.silent, s.free, s.off, s.linked].map((l) => l.length).join();
    const open = this.sum && s[this.sum].length ? this.sum : this.sum === "" ? "" : ["lost", "silent", "free"].find((k) => s[k].length) || "", where = (e) => `${e.area ? `${e.area.name}` : ""}${this.plan.floors.length > 1 && e.floor != null ? `${e.area ? " · " : ""}${this.plan.floors[e.floor].name}` : ""}`;
    const rows = { lost: (e) => { const like = LINK.twin(e, s.free); return `<div class="dev"><span>${esc(e.name)}<small>${esc(e.name === e.id ? where(e) : `${e.id} · ${where(e)}`)}</small></span><div>${like ? `<button data-p="fix" data-v="${esc(e.id)}" data-to="${esc(like.id)}" title="На «${esc(like.name)}», ${esc(like.id)}">Заменить</button>` : ""}<button data-p="goto" data-v="${esc(e.id)}">Показать</button></div></div>`; },
      free: (e) => { const room = this.plan.floors.some((f) => f.rooms.some((r) => r.area_id === e.area.area_id)), yard = YARD.test(`${e.area.name} ${e.name}`); return `<div class="dev"><span>${esc(e.name)}<small>${esc(e.area.name)}${room ? "" : yard ? ", рядом с домом" : ", комнаты нет на плане"}</small></span>${room || yard ? `<button data-p="put" data-v="${esc(e.id)}">Поставить</button>` : ""}</div>`; } };
    rows.remotes = (e) => { const runs = this.ctx.runs?.(e.id) || []; return `<div class="dev"><span>${esc(e.name)}<small>${esc(where(e))}</small><small>${runs.length ? `Управляет: ${runs.map((x) => esc(this._entity(x).name)).join(", ")}` : "Не отмечено, чем управляет"}</small></span><button data-p="${e.placed ? "goto" : "put"}" data-v="${esc(e.id)}">${e.placed ? "Настроить" : "Поставить"}</button></div>`; };
    const usual = (e) => `<div class="dev"><span>${esc(e.name)}<small>${esc(where(e))}</small><small data-live="${esc(e.id)}"></small>${e.role === "remote" && this.ctx.runs?.(e.id).length ? `<small>Не управляются: ${this.ctx.runs(e.id).map((x) => esc(this._entity(x).name)).join(", ")}</small>` : ""}</span><button data-p="${e.floor == null ? "put" : "goto"}" data-v="${esc(e.id)}">Показать</button></div>`;
    const says = { lost: "Устройства нет в зонах дома: его удалили, переименовали или убрали из зоны. На планшете такие вещи не видны.", silent: "Устройство есть, но Home Assistant его не слышит: нет питания или связи.", off: "Сняты с планшета в «Комнатах и устройствах».", remotes: "Служебные: клиент их не видит ни на планшете, ни в 3D. Поставьте пульт на план и отметьте, чем он управляет." };
    const fine = !s.lost.length && !s.silent.length && !s.free.length;
    return `<div class="sum"><b>Связь с Home Assistant</b>
      ${fine ? `<p class="hint">${s.linked.length ? "Все устройства на плане и на связи." : "Связанных устройств пока нет."}</p>` : ""}
      <div class="picks">${Object.entries(PARTS).filter(([k]) => s[k].length).map(([k, [title, bad]]) => `<button data-p="sum" data-v="${k}" aria-expanded="${k === open}" class="${k === open ? "on" : bad ? "warn" : ""}">${title}: ${s[k].length}</button>`).join("")}</div>
      ${open ? `${says[open] ? `<p class="hint">${says[open]}</p>` : ""}${open === "free" && s.free.length > 1 ? `<div class="acts" style="margin:0 0 8px"><button data-p="put-all">Расставить все по комнатам</button></div>` : ""}<div class="list">${s[open].map(rows[open] || usual).join("")}</div>` : ""}</div>`;
  }

  /** Кнопка сводки в верхней строке: видна и в 3D. */
  _linksButton() { const s = this._survey(), n = s.lost.length + s.silent.length; return `<button data-p="links" class="${n ? "warn" : ""}">${n ? `Связь с HA: ${n} ${n % 10 === 1 && n % 100 !== 11 ? "проблема" : n % 10 > 1 && n % 10 < 5 && (n % 100 < 10 || n % 100 > 20) ? "проблемы" : "проблем"}` : s.free.length ? `Связь с HA: ${s.free.length} не на плане` : "Связь с HA"}</button>`; }
  _markLinks() { const b = this.el.querySelector('[data-p="links"]'); if (b) b.outerHTML = this._linksButton(); }

  // ---------- история ----------
  /** Действие закончено: прошлое состояние уходит в «Отменить». */
  _changed(note = "") {
    this._stamp();
    const now = JSON.stringify(this.plan);
    if (now !== this.last) {
      this.past.push({ plan: this.last, floor: this.floorWas ?? this.floor });
      if (this.past.length > 100) this.past.shift();
      this.future = []; this.last = now;
    }
    this.floorWas = this.floor; this.dirty = now !== this.stored; this.note = note; this.render();
  }

  _travel(from, to) {
    const step = from.pop(); if (!step) return;
    to.push({ plan: this.last, floor: this.floor });
    this.plan = JSON.parse(step.plan); this.last = step.plan;
    this.floor = this.floorWas = clamp(step.floor, 0, this.plan.floors.length - 1);
    this.sel = null; this.drag = null; this.dirty = this.last !== this.stored; this.note = ""; this.render();
  }
  undo() {
    if (this.drag) return;
    if (this.naming) return this._forget();
    if (!this.poly) return this._travel(this.past, this.future);
    this.poly.pop(); if (!this.poly.length) this.poly = this.cursor = null; // пока рисуют по углам, отменяется последний угол
    this._draw();
  }
  redo() { if (!this.poly && !this.drag) this._travel(this.future, this.past); }

  _key(e) {
    if (!this.el.isConnected) { window.removeEventListener("keydown", this.onKey); this.keys = false; return; }
    if (this.ask) { if (e.key === "Escape") this._closeAsk(); return; }
    if (this.peek) return;
    if ((this.view !== "2d" && !this.edit3) || /^(INPUT|SELECT|TEXTAREA)$/.test(e.composedPath()[0]?.tagName)) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.code === "KeyZ") { if (e.shiftKey) this.redo(); else this.undo(); }
    else if (mod && e.code === "KeyY") this.redo();
    else if (e.key === "Escape" && this.naming) this._forget();
    else if (e.key === "Escape" && !this.drag && (this.poly || this.sel)) { this.poly = this.cursor = null; this.sel = null; this.render(); }
    else if (e.key === "Enter" && this.poly?.length > 2) this._closePoly();
    else if (e.key === "Delete" && this.sel && !this.drag) this._delete();
    else return;
    e.preventDefault();
  }

  // ---------- страница ----------
  render() {
    if (!this.keys) { window.addEventListener("keydown", this.onKey); this.keys = true; }
    if (this.view === "3d") return this.el.isConnected ? this._render3d() : undefined; // на другой вкладке дом не строим
    this._disposeView();
    const old = this.el.querySelector(".canvas"), scroll = old && [old.scrollLeft, old.scrollTop];
    const active = this.el.getRootNode().activeElement, d = active && this.el.contains(active) ? active.dataset : {};
    const focus = d.p ? `[data-p="${d.p}"]${d.i ? `[data-i="${d.i}"]` : ""}${d.v ? `[data-v="${CSS.escape(d.v)}"]` : ""}` : null;
    // лист растёт вместе с домом
    const rooms = this.plan.floors.flatMap((f) => f.rooms), things = this.plan.floors.flatMap((f) => [...f.items, ...Object.values(f.devices), ...(f.fixtures || []).flatMap(FIX.bodies)]);
    this.size = { w: Math.min(200, Math.ceil(Math.max(20, ...rooms.map((r) => r.x + r.w + 3), ...things.map((t) => t.x + 2)))), h: Math.min(200, Math.ceil(Math.max(14, ...rooms.map((r) => r.y + r.h + 3), ...things.map((t) => t.y + 2)))) };
    this.el.innerHTML = `<style>${STYLE}</style>
      ${this._bar()}
      <div class="pl ${this.peek ? "peek" : ""}"><div>
        <div class="bar">${TOOLS.map(([id, label]) => `<button data-p="tool" data-v="${id}" class="${this.tool === id ? "on" : ""}">${label}</button>`).join("")}
          <button data-p="ask">Собрать по плану с ИИ</button>
          <span class="gap"></span>
          <button data-p="undo" title="Ctrl+Z">Отменить</button><button data-p="redo" title="Ctrl+Y">Вернуть</button>
          <button data-p="zoom" data-v="-1" aria-label="Мельче">−</button><button data-p="zoom" data-v="1" aria-label="Крупнее">+</button><button data-p="fit">Весь план</button></div>
        <div class="canvas"><svg class="sheet ${this.tool === "move" ? "move" : ""}"></svg></div>
        <p class="hint" data-role="hint"></p>
        <div class="bar"><label class="tick"><input type="checkbox" data-p="ortho" ${this.ortho ? "checked" : ""}>Прямые углы</label>
          <label class="tick"><input type="checkbox" data-p="wires" ${this.wires ? "checked" : ""}>Инженерия на чертеже</label>
          <span class="gap"></span>
          <label class="tick">Фото плана для обводки <input type="file" accept="image/*" data-p="trace"></label>
          ${this.trace ? `<label class="tick">Ширина фото, м <input type="number" step="0.1" min="1" max="100" data-p="trace-w" value="${this.traceW}" style="width:80px"></label>` : ""}</div>
      </div><div class="side"></div></div>`;
    this._draw();
    const box = this.el.querySelector(".canvas");
    if (scroll) [box.scrollLeft, box.scrollTop] = scroll;
    if (focus) this.el.querySelector(focus)?.focus({ preventScroll: true });
    // первый показ: план целиком на экране
    if (!this.fitted) requestAnimationFrame(() => { if (!this.fitted && this.view === "2d" && this.el.querySelector(".canvas")?.clientWidth) { this.fitted = true; this._fit(); } });
  }

  /** Перерисовать лист, не трогая остальную страницу: так плавно тянется и не сбивается прокрутка. */
  _draw(side = true) {
    const svg = this.el.querySelector("svg.sheet"); if (!svg) return this.view === "3d" && side ? this._side3() : undefined;
    svg.setAttribute("width", this.size.w * this.m); svg.setAttribute("height", this.size.h * this.m);
    const done = draw({ floor: this.f, ghost: this.ghost, up: this.floor < this.plan.floors.length - 1 || this.floor === 0, sel: this.sel, drag: this.drag, tool: this.tool, wires: this.wires || this.sel?.kind === "fix", poly: this.poly, cursor: this.cursor, spot: this.drag?.kind === "spot" ? this.drag.area : this.naming?.area,
      trace: this.trace, traceW: this.traceW, size: this.size, m: this.m, roomName: (r) => this._roomName(r), entity: (id) => this._entity(id), ties: (id) => this._ties(id) });
    svg.innerHTML = done.svg;
    this.el.querySelector('[data-p="undo"]').disabled = !this.past.length && !this.poly;
    this.el.querySelector('[data-p="redo"]').disabled = !this.future.length || !!this.poly;
    const hint = this.el.querySelector('[data-role="hint"]');
    hint.textContent = this.peek ? "Копия открыта только для просмотра." : done.problems.join(" ") || HINTS[this.tool]; hint.classList.toggle("warn", !this.peek && !!done.problems.length);
    if (side) { this.el.querySelector(".side").innerHTML = this._side(); this._paintSnap(); this._paintShot(); this._paintLive(); }
  }

  _fit() {
    const box = this.el.querySelector(".canvas"), r = this.f.rooms; if (!box || !r.length) return;
    const x1 = Math.min(...r.map((a) => a.x)), y1 = Math.min(...r.map((a) => a.y)), x2 = Math.max(...r.map((a) => a.x + a.w)), y2 = Math.max(...r.map((a) => a.y + a.h));
    this.zoom = Math.max(0, ZOOM.findLastIndex((m) => (x2 - x1 + 1) * m <= box.clientWidth && (y2 - y1 + 1) * m <= box.clientHeight)); this._draw();
    box.scrollLeft = (x1 + x2) / 2 * this.m - box.clientWidth / 2; box.scrollTop = (y1 + y2) / 2 * this.m - box.clientHeight / 2;
  }

  _zoomBy(step) {
    const box = this.el.querySelector(".canvas"), x = (box.scrollLeft + box.clientWidth / 2) / this.m, y = (box.scrollTop + box.clientHeight / 2) / this.m;
    this.zoom = clamp(this.zoom + step, 0, ZOOM.length - 1); this._draw();
    box.scrollLeft = x * this.m - box.clientWidth / 2; box.scrollTop = y * this.m - box.clientHeight / 2;
  }

  _bar() {
    if (this.peek) return this._peekBar();
    return `<div class="bar top">
      ${this.plan.floors.map((fl, i) => `<button data-p="floor" data-v="${i}" class="${i === this.floor ? "on" : ""}">${esc(fl.name)}</button>`).join("")}
      <button data-p="add-floor">+ Этаж</button>
      ${this.plan.floors.some((f) => f.name === "Подвал") ? "" : `<button data-p="add-basement">+ Подвал</button>`}
      ${this.plan.floors.length > 1 ? `<button data-p="del-floor" class="danger">Удалить этаж</button>` : ""}
      <span class="hint said">${esc(this.note || (this.dirty ? "Есть несохранённые изменения" : ""))}</span>
      <span class="right">${this._linksButton()}
      ${this.view === "3d" ? `<button data-p="edit3" class="${this.edit3 ? "on" : ""}">${this.edit3 ? "Готово" : "Править"}</button>` : ""}
      <button data-p="copies">Копии</button>
      <button data-p="view">${this.view === "2d" ? "Показать 3D" : "К чертежу"}</button>
      <button data-p="save" class="primary">Сохранить</button></span></div>`;
  }

  /** Этаж в 3D сменился без новой постройки: переносим только отметку на кнопке. */
  _markFloor() { this.el.querySelectorAll('[data-p="floor"]').forEach((b) => b.classList.toggle("on", +b.dataset.v === this.floor)); }

  _side() {
    const said = this.report?.floor === this.f.name ? `<div class="report" role="status">${this.report.lines.map(esc).join("<br>")}<button data-p="report-ok">Понятно</button></div>` : "";
    return said + this._sideOf();
  }

  _sideOf() {
    if (this.peek) return this._peekBox();
    if (this.naming) return this._nameBox();
    if (this.tool === "fix") return this._fixShelf();
    if (this.sel?.kind === "fix" && this.f.fixtures[this.sel.id]) return this._fixBox(this.f.fixtures[this.sel.id], this.sel.id);
    const sel = this.sel, field = (label, p, value, min, max, i = "") => `<div><label>${label}</label><input type="number" inputmode="decimal" step="any" min="${min}" max="${max}" data-p="${p}" ${i !== "" ? `data-i="${i}"` : ""} value="${value}"></div>`;
    if (sel?.kind === "room" && this.f.rooms[sel.id]) {
      const r = this.f.rooms[sel.id];
      const area = this._area(r.area_id);
      const used = new Set(this.plan.floors.flatMap((fl) => fl.rooms.map((x) => x.area_id)));
      const free = area ? this._survey().free.filter((e) => e.area === area) : [];
      const things = this.f.items.map((it, i) => ({ it, i })).filter(({ it }) => FURNITURE[it.type] && G.roomAt(this.f.rooms, it.x, it.y) === sel.id);
      const walls = r.w && r.h ? G.edges(r).map((e) => cm(e.len)) : [0, 0];
      return `<b>${esc(this._roomName(r))}</b>
        <label>Зона в Home Assistant</label>
        <select data-p="area"><option value="">— не привязана —</option>
          ${this.ctx.areas().filter((a) => a.area_id === r.area_id || !used.has(a.area_id))
            .map((a) => `<option value="${esc(a.area_id)}" ${a.area_id === r.area_id ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select>
        <label>Что это</label><select data-p="room-kind"><option value="">Комната</option><option value="balcony" ${G.isBalcony(r) ? "selected" : ""}>Балкон или терраса</option></select>
        ${G.isBalcony(r) ? `<p class="hint">Вместо наружных стен перила. Выход на балкон: окно вида «Остекление в пол» или дверь на общей стене.</p>` : ""}
        <div class="two">${r.points ? walls.map((w, i) => field(`Стена ${i + 1}, м`, "wall", w, 0.1, 100, String(i))).join("") : field("Ширина, м", "wall", walls[0], 0.5, 100, "0") + field("Длина, м", "wall", walls[1], 0.5, 100, "1")}</div>
        <p class="hint">Площадь ${metres(Math.round(G.area(r) * 10) / 10)} м². Общая стена двигается сразу у обеих комнат.</p>
        ${this.ctx.openPhotos ? `<div class="acts" style="margin:0 0 12px"><button data-p="photos" data-v="${esc(r.id)}">Фото комнаты и сборка по ним</button></div>` : ""}
        ${this._finishBox(r)}
        ${things.length ? `<label>Мебель в комнате</label>${things.map(({ it, i }) => `<div class="dev"><span>${esc(callOf(it))}</span><button data-p="pick" data-v="${i}">Изменить</button></div>`).join("")}` : ""}
        ${this._fixList(sel.id)}
        <label>Устройства зоны, ещё не расставленные</label>
        ${free.map((e) => `<div class="dev"><span>${esc(e.name)}</span><button data-p="put" data-v="${esc(e.id)}">Поставить</button></div>`).join("")
          || `<div class="hint">${area ? "Все расставлены" : "Сначала выберите зону"}</div>`}
        <div class="acts">${sel.corner != null && G.corners(r).length > 3 ? `<button data-p="del-corner">Убрать угол</button>` : ""}<button data-p="delete" class="danger">Удалить комнату</button></div>`;
    }
    if (sel?.kind === "item" && this.f.items[sel.id]) {
      const it = this.f.items[sel.id], s = sizeOf(it), wall = !!G.OPENING[it.type];
      const own = !!FURNITURE[it.type], spec = LOOKS[it.type];
      return `<b>${own ? esc(callOf(it)) : titleOf(it.type)}</b>
        ${own ? `<img class="shot" data-role="shot" alt="Как предмет выглядит в 3D">
        <label>Название</label><input type="text" maxlength="60" data-p="item-name" value="${esc(it.name || "")}" placeholder="${esc(titleOf(it.type))}">
        <label>Готовая модель</label><select data-p="item-type">${Object.entries(FURNITURE).map(([id, [title]]) => `<option value="${id}" ${id === it.type ? "selected" : ""}>${title}</option>`).join("")}</select>` : ""}
        ${spec?.shapes && !it.look?.parts ? `<label>Форма</label><select data-p="look-shape">${Object.entries(spec.shapes).map(([id, t], i) => `<option value="${id}" ${(it.look?.shape || (i ? "" : id)) === id ? "selected" : ""}>${t}</option>`).join("")}</select>` : ""}
        <div class="two">${field("Ширина, м", "item-w", s.w, s.minW, s.maxW)}${wall ? "" : field(it.type === "stairs" ? "Длина, м" : "Глубина, м", "item-d", s.d, s.minD, s.maxD)}
        ${wall ? "" : field("Поворот, °", "item-rot", it.rot || 0, 0, 359)}${own && it.type !== "kitchen" ? field("Высота, м", "look-h", it.look?.h || s.h0, s.minH, s.maxH) : ""}</div>
        ${own ? this._lookBox(it, spec) : ""}
        ${wall ? this._kindBox(it) : ""}
        ${it.kind ? "" : it.type === "door" ? `<p class="hint">Шире 1,25 м дверь становится двустворчатой.</p>` : it.type === "window" ? `<p class="hint">До 0,8 м одна створка, до 1,9 м две, шире три и больше.</p>` : ""}
        ${it.kind === "open" ? "" : wall ? this._motor(it) + (it.motor ? this._liveBox(it.motor) : this._sensorOf(sel.id)) : LINK.linkable(it) ? this._entityOf(it) : ""}
        <div class="acts">${(it.type === "door" && it.kind !== "open") || it.kind === "balcony" ? `<button data-p="flip">Открывать иначе</button>` : wall ? "" : `<button data-p="rotate">Повернуть</button>`}
        ${it.w || it.d ? `<button data-p="own-size">Обычный размер</button>` : ""}<button data-p="delete" class="danger">Удалить</button></div>`;
    }
    if (sel?.kind === "device" && this.f.devices[sel.id]) {
      return this._deviceBox(sel.id, this.f.devices[sel.id]);
    }
    return `${this.ctx.areas().length && this.plan.floors.some((f) => f.rooms.length) ? this._sumBox() : ""}<b>Как начать</b><p class="hint">Есть план, скан или альбом чертежей? Нажмите «Собрать по плану с ИИ», а потом поправьте. Вручную:<br>1. Нарисуйте комнаты: прямоугольные инструментом «Комната», сложные «По углам».<br>2. Каждой выберите зону Home Assistant.<br>3. Поставьте двери и окна.<br>4. Инструментом «Мебель» обведите место предмета и напишите, что это. Инструментом «Инженерия» поставьте свет, розетки, шторы и климат.<br>5. Сохраните и откройте 3D.<br>6. Загрузите фото комнат на вкладке «Фон и фотографии»: по ним ИИ соберёт дом подробно.</p>
      <div class="acts"><button data-p="yard" title="Для квартиры двор не нужен">${this.plan.yard === false ? "Показать двор" : "Убрать двор"}</button></div><p class="hint">Двор: забор, улица, дорожка и деревья вокруг дома в 3D.</p>`;
  }

  _fixList(ri) {
    const list = this.f.fixtures.map((f, i) => [f, i]).filter(([f]) => G.roomAt(this.f.rooms, f.x, f.y) === ri); if (!list.length) return "";
    return `<details ${this.fixOpen ? "open" : ""}><summary data-p="fix-open">Инженерия в комнате: ${list.length}</summary>${list.map(([f, i]) => `<div class="dev"><span>${esc(FIX.fixName(f))}<small>${esc(FIX.describeFix(f))}</small></span><button data-p="fix-pick" data-v="${i}">Изменить</button></div>`).join("")}</details>`;
  }
  /** Что поставить инструментом «Инженерия». */
  _fixShelf() {
    return `<b>Инженерия</b><p class="hint">Выберите, что ставите, и нажмите на место. Розетки и выключатели сами встают на стену, шторы к окну.</p>${Object.entries(FIX.SHELVES).map(([title, list]) => `<label>${title}</label><div class="picks" style="margin:4px 0 0">${list.map((t) => `<button data-p="fix-type" data-v="${t}" class="${t === this.fixType ? "on" : ""}">${FIX.FIXTURES[t].title}</button>`).join("")}</div>`).join("")}`;
  }

  /** Выбранная розетка, лампа, штора: размеры, связь с группой света и с прибором. */
  _fixBox(f, id) {
    const F = FIX.FIXTURES[f.type], body = this.sel.body || 0, b = body ? f.more[body - 1] : f, num = (label, p, value, min, max) => `<div><label>${label}</label><input type="number" inputmode="decimal" step="any" min="${min}" max="${max}" data-p="${p}" value="${value}"></div>`, room = this.f.rooms[G.roomAt(this.f.rooms, f.x, f.y)], light = F.roles[0] === "light";
    const s = this._survey(), fits = (e) => F.roles.includes(e.role), rows = [...s.free, ...s.linked.filter((e) => e.kind === "device").map((e) => ({ ...e, note: "уже на плане, переедет сюда" }))].filter(fits), mine = f.entity && this._entity(f.entity); if (mine) rows.unshift(s.linked.concat(s.off).find((x) => x.id === f.entity) || { id: f.entity, name: mine.name, area: { name: "Не найдено" } });
    const by = light && f.group ? this.f.fixtures.filter((o) => o.type === "switch" && (o.keys || []).flat().includes(f.group)).length : 0;
    return `<b>${esc(FIX.fixName(f))}</b><p class="hint">${esc(FIX.describeFix(f))}${room ? `. ${esc(this._roomName(room))}` : ""}</p>
      <label>Название</label><input type="text" maxlength="60" data-p="fix-name" value="${esc(f.name || "")}" placeholder="${esc(F.title)}">
      <div class="two">${F.at === "wall" || F.at === "any" || f.type === "linear" ? num("Высота от пола, м", "fix-h", FIX.heightOf(f), 0, 6) : ""}${F.w ? num(F.line ? "Длина, м" : "Ширина, м", "fix-w", b.w || F.w[0], F.w[1], F.w[2]) : ""}${F.d ? num("Глубина, м", "fix-d", f.d || F.d[0], F.d[1], F.d[2]) : ""}</div>
      ${f.type === "socket" ? `<label>Посты</label>${[...(f.ports || "p")].map((p, i) => `<div class="dev"><select data-p="fix-port" data-i="${i}">${Object.entries(FIX.PORTS).map(([k, t]) => `<option value="${k}" ${k === p ? "selected" : ""}>${t}</option>`).join("")}</select>${(f.ports || "p").length > 1 ? `<button data-p="fix-port-off" data-v="${i}">Убрать</button>` : ""}</div>`).join("")}<div class="acts"><button data-p="fix-port-add">Добавить пост</button></div><label class="tick" style="display:flex;gap:8px"><input type="checkbox" style="width:auto" data-p="fix-ip" ${f.ip ? "checked" : ""}>Влагозащита</label>` : ""}
      ${f.type === "switch" ? `<label>Вид</label><select data-p="fix-kind"><option value="">Обычный</option>${Object.entries(FIX.SWITCHES).map(([k, t]) => `<option value="${k}" ${k === f.kind ? "selected" : ""}>${t}</option>`).join("")}</select>${(f.keys || [[]]).map((k, i) => `<label>Клавиша ${i + 1}: какие группы света включает</label><div class="dev"><input type="text" data-p="fix-key" data-i="${i}" value="${esc(k.join(", "))}" placeholder="Например, 4, 5">${(f.keys || [[]]).length > 1 ? `<button data-p="fix-key-off" data-v="${i}">Убрать</button>` : ""}</div>`).join("")}<div class="acts"><button data-p="fix-key-add">Добавить клавишу</button></div>` : ""}
      ${light || ["cassette", "trench", "thermostat"].includes(f.type) ? `<label>${light ? "Группа света" : "Группа: общая у прибора и его термостата"}</label><input type="text" maxlength="12" data-p="fix-group" value="${esc(f.group || "")}">${light ? `<p class="hint">${f.group ? (by ? `Включается выключателями: ${by}.` : "Ни одна клавиша на чертеже эту группу не включает.") : "По номеру группы её находят клавиши выключателей."}</p>` : ""}` : ""}
      ${F.many ? `<label>${F.line ? "Участки группы" : "Точки группы"}: ${1 + (f.more?.length || 0)}</label><div class="acts" style="margin-top:4px"><button data-p="fix-more">Добавить</button>${f.more?.length ? `<button data-p="fix-less">Убрать выбранную</button>` : ""}</div>` : ""}
      ${F.roles.length ? `<label>Прибор в Home Assistant</label><select data-p="fix-entity"><option value="">Не связан</option>${this._options(rows, f.entity, room && this._area(room.area_id))}</select>${f.entity ? this._liveBox(f.entity) : `<p class="hint">${rows.length ? "Свяжите, и вещью можно будет управлять из 3D." : "Подходящих устройств в зонах дома пока нет."}</p>`}
      <label class="tick" style="display:flex;gap:8px"><input type="checkbox" style="width:auto" data-p="fix-smart" ${FIX.expected(f, this.f.fixtures) ? "checked" : ""}>Должно быть в Home Assistant</label>` : ""}
      <div class="acts">${F.line || F.d ? `<button data-p="fix-turn">Повернуть</button>` : ""}<button data-p="delete" class="danger">Удалить</button></div>`;
  }

  /** Отделка комнаты: пол, стены, потолок. */
  _finishBox(r) {
    const f = r.finish || {}, row = (key, title, kinds, base) => `<div class="two"><div><label>${title}</label>${kinds ? `<select data-p="finish-m" data-i="${key}"><option value="">По названию комнаты</option>${Object.entries(kinds).map(([k, t]) => `<option value="${k}" ${f[key]?.m === k ? "selected" : ""}>${t}</option>`).join("")}</select>` : `<p class="hint">Цвет</p>`}</div><div><label>Цвет</label><input type="color" data-p="finish-c" data-i="${key}" value="${f[key]?.c || base}"></div></div>`, n = Object.keys(f.accents || {}).length;
    return `<label>Отделка</label>${row("floor", "Пол", FLOORS, "#b08a62")}${row("walls", "Стены", WALLS, "#ece4d6")}${row("ceiling", "Потолок", null, "#d8d4cc")}${n ? `<p class="hint">Своя отделка у стен: ${Object.keys(f.accents).join(", ")}.</p>` : ""}<label class="tick" style="display:flex;gap:8px"><input type="checkbox" style="width:auto" data-p="room-real" ${r.real ? "checked" : ""}>Без украшений от программы: только то, что на чертеже</label>${r.finish ? `<div class="acts" style="margin:6px 0 0"><button data-p="finish-off">Обычная отделка</button></div>` : ""}`;
  }

  /** Вид проёма: дверь бывает проходом и раздвижной, окно - остеклением в пол. */
  _kindBox(it) {
    const list = [["", it.type === "door" ? "Распашная дверь" : "Обычное окно"], ...Object.entries(G.KINDS[it.type]).map(([id, [title]]) => [id, title])];
    const hint = { open: "Стена с проёмом, двери нет: пройти можно всегда, свет идёт в соседнюю комнату.", slide: "Шире 1,25 м это стеклянные панели, уже - глухое полотно, которое уходит в стену.", balcony: "Стекло от пола, одна створка открывается: через неё выходят на балкон." }[it.kind];
    return `<label>Вид</label><select data-p="item-kind">${list.map(([id, t]) => `<option value="${id}" ${id === (it.kind || "") ? "selected" : ""}>${t}</option>`).join("")}</select>${hint ? `<p class="hint">${hint}</p>` : ""}`;
  }

  /** Привод двери или окна: без него в доме нет кнопки, они открываются только на картинке. */
  _motor(it) {
    const taken = this._placed();
    const list = this.ctx.areas().flatMap((a) => this.ctx.entitiesOf(a).filter((e) => e.entity_id.startsWith("cover.") && this.ctx.roleOf(a, e) !== "hidden").map((e) => ({ id: e.entity_id, name: `${e.name} · ${a.name}` }))).filter((e) => e.id === it.motor || !taken.has(e.id));
    if (it.motor && !list.some((e) => e.id === it.motor)) list.unshift({ id: it.motor, name: `${this._entity(it.motor).name} (не найден)` });
    return `<label>Мотор</label><select data-p="item-motor"><option value="">Нет, открывают руками</option>${list.map((e) => `<option value="${esc(e.id)}" ${e.id === it.motor ? "selected" : ""}>${esc(e.name)}</option>`).join("")}</select>
      <p class="hint">${it.motor ? "На планшете появится кнопка." : list.length ? "С мотором на планшете появится кнопка, без него дверь или окно только видно в 3D." : "Свободных моторов в зонах дома нет: дверь или окно только видно в 3D."}</p>`;
  }

  // ---------- мебель: область, название, вид ----------
  /** Область обведена, спрашиваем, что в ней стоит. */
  _nameBox() {
    const { area, q } = this.naming;
    return `<b>Что здесь стоит?</b><p class="hint">${area.w ? `Место ${metres(area.w)} × ${metres(area.h)} м. Предмет подгонится под него.` : "Предмет встанет обычного размера."}</p>
      <input type="text" data-p="name" maxlength="60" autocomplete="off" aria-label="Название предмета" placeholder="Например, угловой диван" value="${esc(q)}">
      <div data-role="picks">${this._picks()}</div>
      <div class="acts"><button data-p="name-ok" class="primary">Поставить</button><button data-p="name-no">Отмена</button></div>`;
  }
  _picks() {
    const { area, q } = this.naming, list = suggest(q, area.w ? area : null);
    return `<div class="picks">${list.map((t) => `<button data-p="name-pick" data-v="${t}">${titleOf(t)}</button>`).join("")}</div>${q.trim() && !list.length ? `<p class="hint">Готовой модели нет. Встанет простой формой, а вид соберётся по фото комнаты.</p>` : ""}`;
  }
  _forget() { this.naming = null; this.render(); }

  /** Назвали: готовая модель, прибор из Home Assistant или свой предмет. */
  _nameIt(picked = null) {
    const { area } = this.naming, q = this.naming.q.trim().replace(/\s+/g, " "), known = picked ? { type: picked } : guess(q), box = this.el.querySelector('[data-p="name"]');
    if (!known) { box?.focus(); return; }
    const f = this.f, usual = !area.w, it = fitTo(f.rooms, area, known.type, known.look, usual), kind = GEAR.find(([re]) => !picked && re.test(q))?.[1] || known.type;
    // такой прибор уже есть в зоне: ставим его, тогда им можно управлять
    const room = f.rooms[G.roomAt(f.rooms, it.x, it.y)], zone = room && this._area(room.area_id), placed = this._placed();
    const live = zone && this.ctx.entitiesOf(zone).find((e) => !placed.has(e.entity_id) && !["hidden", "remote"].includes(this.ctx.roleOf(zone, e)) && PHOTO.kindOf(e.name, this.ctx.roleOf(zone, e)) === kind);
    this.naming = null; this.tool = "move";
    if (live) { f.devices[live.entity_id] = { x: it.x, y: it.y, rot: it.rot }; this.sel = { kind: "device", id: live.entity_id }; return this._changed(`Поставлен прибор «${live.name}» из Home Assistant`); }
    if (!picked && q.toLowerCase() !== FURNITURE[it.type][0].toLowerCase()) it.name = q[0].toUpperCase() + q.slice(1);
    this._settle(it); f.items.push(it); this.sel = { kind: "item", id: f.items.length - 1 };
    const s = sizeOf(it), side = it.rot % 180 !== 0, cut = !usual && (Math.abs((side ? s.d : s.w) - area.w) > 0.06 || Math.abs((side ? s.w : s.d) - area.h) > 0.06);
    this._changed(cut ? `${callOf(it)}: размер ${metres(s.w)} × ${metres(s.d)} м, больше или меньше модель не бывает` : "");
  }

  /** Обведённое место: внутри одной комнаты, не заходя в стены. */
  _spot(a, b) {
    let x1 = snap(Math.min(a.x, b.x), 0.05), y1 = snap(Math.min(a.y, b.y), 0.05), x2 = snap(Math.max(a.x, b.x), 0.05), y2 = snap(Math.max(a.y, b.y), 0.05);
    const r = this.f.rooms[G.roomAt(this.f.rooms, a.x, a.y)] || this.f.rooms[G.roomAt(this.f.rooms, (x1 + x2) / 2, (y1 + y2) / 2)], t = G.WALL / 2;
    if (r) { x1 = Math.max(x1, r.x + t); y1 = Math.max(y1, r.y + t); x2 = Math.min(x2, r.x + r.w - t); y2 = Math.min(y2, r.y + r.h - t); }
    return { x: cm(x1), y: cm(y1), w: cm(Math.max(0, x2 - x1)), h: cm(Math.max(0, y2 - y1)) };
  }

  /** Цвет, материал, фото. */
  _lookBox(it, spec) {
    const look = it.look || {}, parts = look.parts?.length, color = (p, title, value) => `<div><label>${title}</label><input type="color" data-p="${p}" value="${value}"></div>`;
    const tone = this.snapFor === "color2" && spec?.extra ? "color2" : "color";
    return `${parts ? `<p class="hint">Собран по фото, деталей: ${parts}.</p>` : spec ? `<div class="two">${color("look-color", spec.main[0], look.color || spec.main[2])}${spec.extra ? color("look-color2", spec.extra[0], look.color2 || spec.extra[1]) : ""}</div>
        <label>Материал</label><select data-p="look-material">${Object.entries(MATERIALS).map(([id, t]) => `<option value="${id}" ${(look.material || spec.main[1]) === id ? "selected" : ""}>${t}</option>`).join("")}</select>
        <label>Взять цвет с фото</label><input type="file" accept="image/*" data-p="snap">
        ${this.snap ? `${spec.extra ? `<div class="picks">${[["color", spec.main[0]], ["color2", spec.extra[0]]].map(([id, t]) => `<button data-p="snap-for" data-v="${id}" class="${id === tone ? "on" : ""}">${t}</button>`).join("")}</div>` : ""}<canvas data-role="snap"></canvas><p class="hint">Нажмите на предмет на фото, цвет возьмётся оттуда.</p>` : ""}` : ""}
      ${it.look ? `<div class="acts"><button data-p="look-off">${parts && it.type !== "custom" ? "Готовая модель" : "Обычный вид"}</button></div>` : ""}`;
  }

  _setLook(it, patch) {
    const look = { ...it.look, ...patch }; for (const [k, v] of Object.entries(look)) if (v == null) delete look[k];
    if (Object.keys(look).length) it.look = look; else delete it.look;
  }

  /** Фото для выбора цвета живёт только в этой вкладке. */
  _paintSnap() {
    const c = this.el.querySelector('[data-role="snap"]'); if (!c || !this.snap) return;
    const k = Math.min(1, 900 / this.snap.width); c.width = Math.max(1, Math.round(this.snap.width * k)); c.height = Math.max(1, Math.round(this.snap.height * k)); c.getContext("2d", { willReadFrequently: true }).drawImage(this.snap, 0, 0, c.width, c.height);
  }
  _pickColor(e, c) {
    const it = this.sel?.kind === "item" ? this.f.items[this.sel.id] : null; if (!it) return;
    const box = c.getBoundingClientRect(), r = 4, x = clamp(Math.round((e.clientX - box.left) / box.width * c.width) - r, 0, Math.max(0, c.width - 2 * r - 1)), y = clamp(Math.round((e.clientY - box.top) / box.height * c.height) - r, 0, Math.max(0, c.height - 2 * r - 1));
    const d = c.getContext("2d").getImageData(x, y, Math.min(c.width, 2 * r + 1), Math.min(c.height, 2 * r + 1)).data, sum = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) for (let j = 0; j < 3; j++) sum[j] += d[i + j];
    const key = this.snapFor === "color2" && LOOKS[it.type]?.extra ? "color2" : "color"; this._setLook(it, { [key]: "#" + sum.map((v) => Math.round(v / (d.length / 4)).toString(16).padStart(2, "0")).join("") }); this._changed();
  }

  /** Картинка выбранного предмета: та же модель, что встанет в 3D. */
  _paintShot() {
    if (this.view !== "2d") return; // в 3D предмет и так перед глазами
    const img = this.el.querySelector('[data-role="shot"]'), dev = this.sel?.kind === "device" ? this._entity(this.sel.id) : null, it = this.sel?.kind === "item" ? this.f.items[this.sel.id] : dev && { type: modelOf(this.f.devices[this.sel.id], dev.name, dev.role), raw: true }; if (!img || !it) return;
    const own = { type: it.type, w: it.w, d: it.d, look: it.look, raw: it.raw }, key = JSON.stringify(own), ready = this.shots.get(key);
    if (ready) { img.src = this.lastShot = ready; return; }
    if (this.lastShot) img.src = this.lastShot;
    clearTimeout(this.shotTimer);
    this.shotTimer = setTimeout(async () => {
      try {
        const { snapshot } = await import(`./plan3d.js${VERSION}`); if (this.view !== "2d" || !this.el.isConnected) return;
        const url = await snapshot(structuredClone(own)); if (!url) return;
        if (this.shots.size > 40) this.shots.clear(); this.shots.set(key, url); this._paintShot();
      } catch (err) { console.warn("[bms] картинка предмета", err); this.el.querySelector('[data-role="shot"]')?.remove(); }
    }, 120);
  }

  // ---------- кнопки и поля ----------
  _click(e) {
    const b = e.target.closest("button[data-p]");
    if (!b) return;
    const { p, v } = b.dataset, it = this.sel?.kind === "device" ? this.f.devices[this.sel.id] : this.sel?.kind === "item" ? this.f.items[this.sel.id] : null;
    if (p.startsWith("copy-") || p === "copies") return this._copyClick(p, v);
    if (this.peek && !["zoom", "fit", "floor", "view"].includes(p)) return;
    if (p === "edit3") { this.edit3 = !this.edit3; this.tool = "move"; this.sel = this.naming = null; if (this.view3) { if (this.edit3 && this.view3.walking) this.view3.exitRoom(); this.view3.set({ clean: this.edit3 }); } this._frame3(); return this.render(); }
    if (p === "tool") { this.tool = v; this.poly = this.cursor = this.naming = null; if (v !== "move") this.sel = null; this.note = ""; this.render(); }
    else if (p === "undo") this.undo();
    else if (p === "redo") this.redo();
    else if (p === "zoom") this._zoomBy(+v);
    else if (p === "fit") this._fit();
    else if (p === "floor") { this.floor = this.floorWas = +v; this.sel = this.naming = null; this.poly = this.cursor = null; if (this.view === "3d" && this.view3?.show(this.floor)) { this.floor3 = this.floor; this._markFloor(); return this._side3(); } this.render(); this._fit(); }
    else if (p === "add-floor") { this.plan.floors.push(emptyFloor(`${this.plan.floors.filter((f) => f.name !== "Подвал").length + 1} этаж`)); this.floor = this.plan.floors.length - 1; this.sel = this.poly = null; this._changed(); }
    else if (p === "add-basement") { this.plan.floors.unshift(emptyFloor("Подвал")); this.floor = 0; this.sel = this.poly = null; this._changed(); }
    else if (p === "del-floor") {
      if (!window.confirm(`Удалить «${this.f.name}» со всеми комнатами?`)) return;
      this.plan.floors.splice(this.floor, 1); this.floor = 0; this.sel = this.poly = null; this._changed();
    } else if (p === "view") { this.view = this.view === "2d" ? "3d" : "2d"; this.poly = this.cursor = this.naming = null; this.render(); }
    else if (p === "save") this._save();
    else if (p === "yard") { if (this.plan.yard === false) delete this.plan.yard; else this.plan.yard = false; this._changed(); }
    else if (p === "put") {
      const e = this._survey().free.find((x) => x.id === v), here = this.sel?.kind === "room"; if (!e) return;
      if (!this._placeOne(e)) { this.note = `Нарисуйте комнату для зоны «${e.area.name}»`; return this.render(); }
      if (!here) this.sel = { kind: "device", id: v }; this.tool = "move"; this._changed(`«${e.name}» на плане. Перетащите на своё место`);
    }
    else if (p === "put-all") this._placeAll();
    else if (p === "sum") { this.sum = b.classList.contains("on") ? "" : v; this._draw(); }
    else if (p === "links") { this.sel = this.naming = null; this.sum = null; this.view = "2d"; this.render(); this.el.querySelector(".side").scrollIntoView({ block: "nearest" }); }
    else if (p === "goto") { const row = LINK.links(this.plan).find((l) => l.id === v); if (row) this._goto(row); }
    else if (p === "fix" || p === "relink") { const from = p === "fix" ? v : this.sel.id, row = LINK.links(this.plan).find((l) => l.id === from); if (row) this._relink(row, p === "fix" ? b.dataset.to : v); }
    else if (p === "probe") this._probe(v);
    else if (p === "untie") { const id = this.sel.id, c = this.ctx; this._tie(this._entity(id).role === "remote" ? c.setVia([v], null) : c.setLamps(id, c.lamps(id).filter((x) => x !== v))); }
    else if (p === "tie-room") { const id = this.sel.id, a = this._zone(id); this._tie(this.ctx.setVia(this._everything().filter((x) => x.area.area_id === a?.area_id && ["tv", "ac"].includes(x.role) && !x.id.startsWith("switch.") && !this.ctx.via(x.id)).map((x) => x.id), id)); }
    else if (p === "tie-find") { b.disabled = true; this._findLamps(this.sel.id).then((note) => this._tie(null, note), (err) => this._tie(Promise.reject(err))); }
    else if (p === "rotate") { it.rot = ((it.rot || 0) + 90) % 360; if (this.sel.kind === "item") this._settle(it); this._changed(); }
    else if (p === "flip") { it.flip = ((it.flip || 0) + 1) % (!it.kind ? 4 : it.kind === "slide" && it.w > 2.4 ? 3 : 2); if (!it.flip) delete it.flip; this._changed(); }
    else if (p === "own-size") { delete it.w; delete it.d; if (isCorner(it)) { it.w = 2.6; it.d = 1.7; } this._settle(it); this._changed(); }
    else if (p === "name-ok") this._nameIt();
    else if (p === "name-pick") this._nameIt(v);
    else if (p === "name-no") this._forget();
    else if (p === "snap-for") { this.snapFor = v; this._draw(); }
    else if (p === "look-off") { const keep = isCorner(it) && it.d > 1.3 ? it.look.shape : null; delete it.look; if (keep) it.look = { shape: keep }; this._changed(); }
    else if (p === "pick") { this.sel = { kind: "item", id: +v }; this.tool = "move"; this._draw(); }
    else if (p === "ask") this._openAsk();
    else if (p === "photos") this.ctx.openPhotos(v);
    else if (p === "fix-type") { this.fixType = v; this._draw(); }
    else if (p === "fix-pick") this._pickFix(+v);
    else if (p.startsWith("fix-") && this.sel?.kind === "fix") this._fixAct(p, v);
    else if (p === "finish-off") { delete this.f.rooms[this.sel.id].finish; this._changed(); }
    else if (p === "ask-close") this._closeAsk();
    else if (p === "report-ok") { this.report = null; this._draw(); }
    else if (p === "del-corner") this._delete();
    else if (p === "delete") { delete this.sel.corner; this._delete(); }
  }

  /** Кнопки выбранной инженерии. */
  _fixAct(p, v) {
    const f = this.f.fixtures[this.sel.id], F = FIX.FIXTURES[f.type], b = this.sel.body ? f.more[this.sel.body - 1] : f;
    if (p === "fix-turn") { b.rot = ((b.rot || 0) + 90) % (F.line ? 180 : 360); if (!b.rot) delete b.rot; }
    else if (p === "fix-port-add") f.ports = `${f.ports || "p"}p`.slice(0, 10);
    else if (p === "fix-port-off") f.ports = [...f.ports].filter((_, i) => i !== +v).join("");
    else if (p === "fix-key-add") f.keys = [...(f.keys || [[]]), []].slice(0, 6);
    else if (p === "fix-key-off") f.keys.splice(+v, 1);
    else if (p === "fix-more") { const last = f.more?.at(-1) || f, at = FIX.spotFor(this.f, f.type, { x: last.x + (F.line ? 0 : 0.8), y: last.y + (F.line ? 0.5 : 0), rot: last.rot }) || last; (f.more ||= []).push({ x: at.x, y: at.y, ...(at.rot ? { rot: at.rot } : {}), ...(last.w ? { w: last.w } : {}) }); this.sel.body = f.more.length; }
    else if (p === "fix-less") { if (this.sel.body) f.more.splice(this.sel.body - 1, 1); else { const next = f.more.shift(); for (const k of ["x", "y", "rot", "w"]) if (next[k] != null) f[k] = next[k]; else delete f[k]; } this.sel.body = 0; if (!f.more.length) delete f.more; }
    if (f.ports === "p") delete f.ports; this._changed();
  }
  /** Поля выбранной инженерии. */
  _fixEdit(p, t) {
    const f = this.f.fixtures[this.sel.id], F = FIX.FIXTURES[f.type], b = this.sel.body ? f.more[this.sel.body - 1] : f, value = parseFloat(t.value), i = +t.dataset.i, codes = (s) => [...new Set(String(s).split(/[,;\s]+/).filter(Boolean).map((c) => c.slice(0, 12)))].slice(0, 20);
    if (p === "fix-name") { const v = t.value.trim(); if (v) f.name = v; else delete f.name; }
    else if (p === "fix-h") { const v = cm(clamp(Number.isFinite(value) ? value : F.h, 0, 6)); if (Math.abs(v - F.h) < 0.005) delete f.h; else f.h = v; }
    else if (p === "fix-w") b.w = cm(clamp(value || F.w[0], F.w[1], F.w[2]));
    else if (p === "fix-d") f.d = cm(clamp(value || F.d[0], F.d[1], F.d[2]));
    else if (p === "fix-port") { const l = [...(f.ports || "p")]; l[i] = t.value; f.ports = l.join(""); if (f.ports === "p") delete f.ports; }
    else if (p === "fix-ip") { if (t.checked) f.ip = true; else delete f.ip; }
    else if (p === "fix-kind") { if (t.value) f.kind = t.value; else delete f.kind; }
    else if (p === "fix-key") { f.keys ||= [[]]; f.keys[i] = codes(t.value); }
    else if (p === "fix-group") { const v = t.value.trim(); if (v) f.group = v; else delete f.group; }
    else if (p === "fix-smart") f.smart = t.checked;
    else if (p === "fix-entity") { if (t.value) { this._lift(t.value); f.entity = t.value; } else delete f.entity; }
    setTimeout(() => this._changed(), 0);
  }

  // ---------- сборка с ИИ ----------
  /** Окно: собрать этаж по плану, скану или альбому чертежей. Комнаты по фото собираются на вкладке «Фон и фотографии». */
  _openAsk() {
    if (this.ask) return;
    this.poly = this.cursor = null; this.ask = { focus: this.el.getRootNode().activeElement };
    this.askBox ||= new AiBox({
      ws: this.ctx.ws, lead: "Скопируйте текст и отправьте его вместе с планом в Claude, ChatGPT или другой ИИ, который видит картинки. Подойдёт план, скан, рисунок от руки или весь альбом чертежей.",
      copied: () => "Скопировано. Приложите к нему план.",
      make: async () => ({ kind: "plan", title: `Собрать план: ${this.f.name}`, text: await this.task("plan"), photos: [] }),
      apply: async (text) => { this.applyAnswer(text, "plan"); this._closeAsk(); },
    });
    this.el.insertAdjacentHTML("beforeend", `<div class="ask"><style>${BOX_STYLE}</style><div role="dialog" aria-modal="true" aria-label="Собрать по плану с ИИ">
      <b>Собрать по плану с ИИ</b>
      <p class="hint">ИИ прочитает план и соберёт комнаты, двери, окна, мебель, свет, розетки и остальное, что есть на чертежах. ${this.f.rooms.length ? `Всё, что сейчас на «${esc(this.f.name)}», заменится. Вернуть можно кнопкой «Отменить».` : ""}</p>
      <label class="tick"><input type="checkbox" data-p="ask-gear" ${this.askGear === false ? "" : "checked"}>Дать ИИ названия приборов из Home Assistant, чтобы он расставил и их</label>
      <div data-role="ask-box" style="margin-top:14px"></div>
      <p class="hint">Когда чертёж готов, сфотографируйте комнаты и загрузите фото на вкладке «Фон и фотографии»: по ним ИИ соберёт дом подробно.</p>
      <div class="bar"><button data-p="ask-close">Закрыть</button></div>
    </div></div>`);
    this.el.querySelector('[data-role="ask-box"]').append(this.askBox.el); this.askBox.el.querySelector("button").focus({ preventScroll: true });
  }

  _closeAsk() { const back = this.ask?.focus; this.ask = null; this.askBox?.el.remove(); this.el.querySelector(".ask")?.remove(); back?.isConnected && back.focus?.({ preventScroll: true }); }
  /** Предметы, вид которых просят описать: [{it, number, room, ri}]. */
  _looksList(only) {
    const f = this.f; return f.items.map((it, i) => ({ it, i, ri: G.roomAt(f.rooms, it.x, it.y) })).filter(({ it, ri }) => FURNITURE[it.type] && only.includes(ri))
      .map(({ it, ri }, n) => ({ it, number: n + 1, ri, room: ri >= 0 ? this._roomName(f.rooms[ri]) : "" }));
  }
  /** Приборы зоны для задания. Номер один и тот же во всех заданиях: по порядку зон и устройств дома. */
  _gear() {
    const seen = new Set(), spots = new Map(this.plan.floors.flatMap((f) => Object.entries(f.devices)));
    return this.ctx.areas().flatMap((area) => this.ctx.entitiesOf(area).filter((e) => !seen.has(e.entity_id) && seen.add(e.entity_id)).map((e) => ({ id: e.entity_id, name: e.name, role: this.ctx.roleOf(area, e), area: area.area_id, off: this.ctx.off?.(area, e), at: spots.get(e.entity_id) })))
      .filter((e) => e.role !== "remote").map((e, i) => ({ ...e, number: i + 1 })).filter((e) => !e.off && e.role !== "hidden"); // ИК-пульт в задании лишний
  }
  /** Без моторов и приборов, уже связанных с мебелью: у них место есть. */
  _gearOf(r, all = this._gear()) { const busy = new Set(this.plan.floors.flatMap((f) => [...f.items, ...(f.fixtures || [])].flatMap((it) => [it.motor, it.entity]))); return r.area_id ? all.filter((e) => e.area === r.area_id && !busy.has(e.id)) : []; }

  // ---------- комнаты для вкладки с фото ----------
  /** Комнаты этажей: [{id, floor, ri, number, name, floorName, walls: [длина], stored}]. stored - комната уже записана в Home Assistant. */
  photoRooms() {
    const kept = new Set(JSON.parse(this.stored).floors.flatMap((f) => f.rooms.map((r) => r.id)));
    return this.plan.floors.flatMap((f, floor) => f.rooms.map((r, ri) => ({ id: r.id, floor, ri, number: ri + 1, name: this._roomName(r), floorName: f.name, walls: G.edges(r).map((e) => e.len), stored: kept.has(r.id) })));
  }
  /** Комната сверху с номерами стен: монтажник видит, где стена 1. */
  roomPicture(id, done = []) {
    const f = this.plan.floors.find((x) => x.rooms.some((r) => r.id === id)), r = f.rooms.find((x) => x.id === id), z = 150 / Math.max(r.w, r.h), W = r.w * z + 44, H = r.h * z + 44, at = (p) => ({ x: (p.x - r.x) * z + 22, y: (p.y - r.y) * z + 22 }), list = G.edges(r);
    const holes = f.items.filter((it) => G.OPENING[it.type] && G.nearWall(r, it).dist < 0.15).map((it) => { const w = (it.w || G.OPENING[it.type]) / 2, a = (it.rot || 0) * Math.PI / 180, p = at({ x: it.x - Math.cos(a) * w, y: it.y - Math.sin(a) * w }), q = at({ x: it.x + Math.cos(a) * w, y: it.y + Math.sin(a) * w }); return `<path d="M${p.x} ${p.y}L${q.x} ${q.y}" stroke="${it.type === "door" ? "#d39a63" : "#5bb8e8"}" stroke-width="6"/>`; }).join("");
    return `<svg viewBox="0 0 ${W.toFixed(0)} ${H.toFixed(0)}" width="${W.toFixed(0)}" height="${H.toFixed(0)}" role="img" aria-label="Номера стен">
      ${list.map((e) => { const p = at(e.a), q = at(e.b); return `<path d="M${p.x} ${p.y}L${q.x} ${q.y}" stroke="var(--primary-text-color)" stroke-width="3" stroke-linecap="square"/>`; }).join("")}${holes}
      ${list.map((e, i) => { if (e.len < 0.6) return ""; const m = at({ x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2 }), x = m.x - e.n.x * 12, y = m.y - e.n.y * 12, ok = done.includes(i + 1); return `<circle cx="${x}" cy="${y}" r="9" fill="${ok ? "#37c58e" : "var(--card-background-color)"}" stroke="${ok ? "#37c58e" : "#f3a83c"}"/><text x="${x}" y="${y + 4}" text-anchor="middle" font-size="11" fill="${ok ? "#10221a" : "var(--primary-text-color)"}">${i + 1}</text>`; }).join("")}</svg>`;
  }

  /** Сверка чертежа с Home Assistant без ИИ. */
  compare(keep) { return MATCH.compare(this.plan, this._survey(), (floor, ri) => this._roomName(this.plan.floors[floor].rooms[ri]), (e) => YARD.test(`${e.area.name} ${e.name}`), keep); }
  compareText(res = this.compare()) { return MATCH.report(res); }
  /** Связать вещь с чертежа и прибор. pairs: [{thing, e}], e = null - снять связь. */
  tie(pairs) {
    for (const { thing, e } of pairs) { const id = typeof e === "string" ? e : e?.id, slot = thing.slot || "entity"; if (id) { this._lift(id); thing.it[slot] = id; } else delete thing.it[slot]; }
    this._changed(pairs.some((p) => p.e) ? `Связано: ${pairs.length}` : "Связь снята");
  }
  /** Отдельный значок прибора: поменять прибор на том же месте или убрать с чертежа. */
  swap(row, id) { if (id) this._relink(row, id); else { this._lift(row.id); this._changed("Значок убран с чертежа"); } }

  /** Текст задания. kind: plan, check, detail, looks, gear. ids - комнаты, shots - фото по порядку. */
  async task(kind, ids = [], shots = []) {
    const guide = (await PHOTO.guide()).trim(), f = this.f, gear = kind === "looks" || kind === "check" || (kind === "plan" && this.askGear === false) ? [] : this._gear();
    const all = f.rooms.map((room, ri) => ({ room, ri, name: this._roomName(room), number: ri + 1, gear: this._gearOf(room, gear) })), mine = all.filter((l) => ids.includes(l.room.id)), called = (id) => this._entity(id).name;
    if (kind !== "plan" && !mine.length) throw new Error("Отметьте хотя бы одну комнату");
    let text;
    if (kind === "plan") text = PHOTO.planTask(this.ctx.areas().map((a) => a.name), this.ctx.areas().map((a) => ({ name: a.name, gear: gear.filter((e) => e.area === a.area_id).map((e) => ({ ...e, at: null })) })));
    else if (kind === "looks") { const looks = this._looksList(mine.map((l) => l.ri)); if (!looks.length) throw new Error("В этих комнатах нет мебели"); text = PHOTO.looksTask(f, looks, mine) + PHOTO.shotText(shots); }
    else if (kind === "gear") { const some = mine.filter((l) => l.gear.length); if (!some.length) throw new Error("В этих комнатах нет приборов, которые осталось расставить"); text = PHOTO.gearTask(f, some, called) + PHOTO.shotText(shots); }
    else {
      const res = this.compare(), here = res.rooms.filter((r) => r.floor === this.floor && mine.some((l) => l.ri === r.ri) && (r.plan.length || r.ha.length));
      text = PHOTO.detailTask(f, mine, { shots, check: kind === "check", nameOf: called, report: kind === "check" ? "" : here.map((r) => [r.name, ...MATCH.linesOf(r).map((t) => `  ${t}`)].join("\n")).join("\n") });
    }
    return `${guide}\n\n---\n\n${text}\n`;
  }

  /** Стены, двери и окна комнат так, как на фото. Возвращает строки для отчёта. */
  _refit(good, answer) {
    const f = this.f, lines = [], moved = [], refused = [], unseen = [];
    for (const [i, r] of good) if (r.points) {
      const before = G.edges(f.rooms[i]), done = G.reshape(f, i, r.points); if (done === "refused") { refused.push(this._roomName(f.rooms[i])); continue; } if (done === "same") continue; moved.push(this._roomName(f.rooms[i]));
      const now = G.edges(f.rooms[i]), wall = (n) => { const e = before[Math.round(n || 0) - 1]; if (!e || now.length === before.length) return n; const c = G.nearWall(f.rooms[i], { x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2 }); return now.findIndex((o) => o.a.x === c.a.x && o.a.y === c.a.y) + 1; };
      for (const o of [...r.objects, ...r.fixtures]) for (const k of ["wall", "faces"]) if (o[k]) o[k] = wall(o[k]);
      if (r.finish?.accents) r.finish.accents = Object.fromEntries(Object.entries(r.finish.accents).map(([n, v]) => [wall(+n), v]));
    }
    const rooms = good.map(([i]) => f.rooms[i]), beside = (it) => rooms.some((r) => G.nearWall(r, it).dist < 0.25); let fresh = 0, fixed = 0;
    for (const [type, list] of [["door", answer.doors], ["window", answer.windows]]) {
      const old = f.items.filter((it) => it.type === type && beside(it)), seen = new Set();
      for (const o of list) {
        if (!rooms.some((r) => G.nearWall(r, o).dist < 0.7)) continue;
        const near = old.filter((it) => !seen.has(it)).map((it) => [Math.hypot(it.x - o.x, it.y - o.y), it]).sort((a, b) => a[0] - b[0])[0], it = near?.[0] < 0.9 ? near[1] : null; if (it) seen.add(it);
        const own = o.kind && G.KINDS[type][o.kind], usual = own ? own[1] : G.OPENING[type], want = o.width > 0 ? clamp(cm(o.width), type === "door" ? 0.6 : 0.4, own ? 8 : type === "door" ? 3 : 6) : it?.w || usual, rest = f.items; f.items = f.items.filter((x) => x !== it);
        const wall = this._wallAt(o, want, 0.7); f.items = rest; if (!wall) continue;
        const w = Math.max(0.4, cm(Math.min(want, wall.room - 0.05))), to = it || { type }; if (it && Math.hypot(it.x - wall.x, it.y - wall.y) < 0.05 && Math.abs((it.w || G.OPENING[type]) - w) < 0.05 && (it.kind || "") === (o.kind || "")) continue;
        Object.assign(to, { x: wall.x, y: wall.y, rot: wall.rot }); if (own) to.kind = o.kind; else delete to.kind; if (Math.abs(w - G.OPENING[type]) > 0.06) to.w = w; else delete to.w;
        if (it) fixed++; else { f.items.push(to); fresh++; }
      }
      if (list.length) unseen.push(...old.filter((it) => !seen.has(it)).map((it) => `${holeName(it).toLowerCase()} ${metres(it.w || G.OPENING[it.type])} м`));
    }
    if (moved.length) lines.push(`Стены поправлены по фото: ${moved.join(", ")}.`); if (refused.length) lines.push(`Обмер с фото сильно расходится с чертежом, стены не тронуты: ${refused.join(", ")}.`);
    if (fixed || fresh) lines.push(`Двери и окна: поправлено ${fixed}, добавлено ${fresh}.`); if (unseen.length) lines.push(`ИИ не нашёл на фото, проверьте: ${unseen.join(", ")}.`);
    return lines;
  }

  /**
   * Ответ ИИ на чертёж. Одно действие: целиком возвращается кнопкой «Отменить». kind и ids те же, что в task().
   * Возвращает {lines, missing: {id комнаты: [чего не хватает на фото]}}. Ошибку бросает словами.
   */
  applyAnswer(text, kind, ids = []) {
    this._endPeek(); const before = JSON.stringify(this.plan), got = this._applyAnswer(text, kind, ids);
    if (JSON.stringify(this.plan) !== before) this._keep(before, kind === "plan" ? "Перед сборкой ИИ по плану" : kind === "gear" ? "Перед расстановкой приборов ИИ" : "Перед сборкой ИИ по фото");
    return { ...got, before };
  }
  _applyAnswer(text, kind, ids) {
    const mode = kind, f = this.f, lines = [], told = { unsure: [], skipped: [], absent: [], missing: [] }, only = mode === "gear", missing = {}, all = this._gear(); let things = 0, gear = 0, wrong = 0, fixed = 0;
    const furnish = (ri, objects) => {
      const room = f.rooms[ri], area = this._area(room.area_id), list = area ? this.ctx.entitiesOf(area).map((e) => ({ id: e.entity_id, name: e.name, role: this.ctx.roleOf(area, e) })) : [];
      const own = (it) => FURNITURE[it.type] && G.roomAt(f.rooms, it.x, it.y) === ri, mine = this._gearOf(room, all), small = [], big = [];
      for (const e of list) e.model = f.devices[e.id]?.model;
      for (const o of objects) { // приборы, которые ИИ назвал по номерам
        const dev = o.device && mine.find((e) => e.number === o.device && !small.concat(big).some((x) => x.device === e.id)); delete o.device;
        if (!dev) { if (only || !FURNITURE[o.type] && !PHOTO.ORDER.includes(o.type)) wrong++; else big.push(o); continue; }
        const tied = LINK.canBe({ id: dev.id, role: dev.role }), same = only && tied && f.items.filter((it) => own(it) && it.type === o.type && LINK.linkable(it) && !it.entity).sort((a, b) => Math.hypot(a.x - o.x, a.y - o.y) - Math.hypot(b.x - o.x, b.y - o.y))[0];
        if (same) { this._lift(dev.id); same.entity = dev.id; gear++; small.push({ device: dev.id, done: true }); continue; } // такая техника уже нарисована
        if (o.type === "custom") { if (tied) { this._lift(dev.id); big.push({ ...o, entity: dev.id }); gear++; } else wrong++; continue; }
        const row = list.find((e) => e.id === dev.id), sort = modelsFor(dev.role).includes(o.type) ? o.type : modelFor(dev.name, dev.role);
        if (PHOTO.kindOf(dev.name, dev.role, { model: sort })) { row.model = sort; if (sort !== o.type) o.sure = false; big.push({ ...o, type: sort, device: dev.id }); } else small.push({ ...o, device: dev.id, dev });
      }
      const others = only ? list.filter((e) => f.devices[e.id] && !big.some((o) => o.device === e.id)).map((e) => ({ type: PHOTO.kindOf(e.name, e.role, e), ...f.devices[e.id] })) : [];
      const done = PHOTO.arrange(only ? f : { ...f, items: f.items.filter((it) => !own(it)) }, ri, big, list, others);
      // связь с прибором переходит к такому же новому предмету, а если его нет, остаётся прежний
      const kept = !only && done.items.length ? f.items.filter((it) => own(it) && it.entity).filter((it) => { const same = done.items.find((o) => o.type === it.type && !o.entity); if (same) same.entity = it.entity; return !same; }) : [];
      if (done.items.length) f.items = f.items.filter((it) => only || !own(it)).concat(done.items, kept);
      for (const [id, at] of Object.entries(done.places)) { for (const fl of this.plan.floors) delete fl.devices[id]; f.devices[id] = at; }
      things += done.items.length; gear += Object.keys(done.places).length;
      for (const o of small) { // лампы, шторы, приводы, датчики: после мебели и техники
        if (o.done) continue;
        const spot = PHOTO.placeGear(f, ri, o, o.dev); if (!spot) { done.skipped.push(o.dev.name); continue; }
        this._lift(o.device); gear++; if (spot.motor != null) f.items[spot.motor].motor = o.device; else f.devices[o.device] = spot.place;
        if (spot.odd || o.sure === false) done.unsure.push(o.dev.name);
      }
      for (const k of Object.keys(told)) if (done[k]?.length) told[k].push(`${this._roomName(room)}: ${done[k].map(PHOTO.nameOf).join(", ")}`);
    };
    /** Свет, розетки, шторы и прочее этой комнаты. */
    const wire = (ri, r) => {
      if (!r.fixtures?.length && !r.gone?.length) return;
      const mine = this._gearOf(f.rooms[ri], all), got = FIX.equip(f, ri, r.fixtures || [], r.gone || [], (n) => mine.find((e) => e.number === n), (id) => this._lift(id)), name = this._roomName(f.rooms[ri]);
      fixed += got.count; gear += got.linked; wrong += got.wrong; for (const k of ["unsure", "skipped"]) if (got[k].length) told[k].push(`${name}: ${[...new Set(got[k])].join(", ").toLowerCase()}`);
    };
    if (mode === "looks") return this._applyLooks(text, ids);
    try {
      const answer = PHOTO.readAnswer(text);
      if (mode === "plan") {
        const made = PHOTO.buildRooms(answer); if (!made.rooms.length) throw new Error("Ни одна комната из ответа не сошлась. Попросите ИИ проверить углы");
        this._newFloor(made);
        made.rooms.forEach((r, i) => furnish(i, r.objects)); PHOTO.clearExits(f); made.rooms.forEach((r, i) => wire(i, r));
        this._placeRest();
        lines.push(`Комнат: ${made.rooms.length}, дверей и окон: ${f.items.filter((it) => G.OPENING[it.type]).length}.`);
        const count = (list, one) => list.length && `${one}: ${list.length}`, extra = [count(f.items.filter((it) => it.kind === "open"), "проходов без двери"), count(f.items.filter((it) => it.kind === "slide"), "раздвижных"), count(f.items.filter((it) => it.kind === "balcony"), "выходов на балкон"), count(f.rooms.filter(G.isBalcony), "балконов")].filter(Boolean);
        if (extra.length) lines.push(`Из них особые, ${extra.join(", ")}.`);
        if (made.bad.length) lines.push(`Не сошлись углы: ${made.bad.join(", ")}.`);
        if (made.lost) lines.push(`Не нашлась стена для дверей и окон: ${made.lost}.`);
        const loose = f.rooms.filter((r) => !r.area_id).map((r) => r.name || "без названия"); if (loose.length) lines.push(`Выберите зону HA: ${loose.join(", ")}.`);
      } else {
        const names = f.rooms.map((r) => this._roomName(r)), asked = f.rooms.flatMap((r, i) => (ids.includes(r.id) ? [i] : [])), pairs = answer.rooms.map((r) => [asked.length === 1 && answer.rooms.length === 1 ? asked[0] : PHOTO.matchRoom(names, r), r]);
        for (const [i, r] of pairs) if (asked.includes(i)) missing[f.rooms[i].id] = r.missing;
        if (mode === "check") { if (!Object.keys(missing).length) throw new Error("Комнаты в ответе не совпали с комнатами на плане"); return { lines: [], missing }; }
        const good = pairs.filter(([i, r]) => asked.includes(i) && (r.objects.length || r.fixtures.length || (mode === "detail" && (r.finish || r.points))));
        if (mode === "detail" && good.length) lines.push(...this._refit(good, answer));
        if (!good.length) throw new Error(pairs.some(([, r]) => r.objects.length) ? "Комнаты в ответе не совпали с комнатами на плане" : only ? "В ответе нет приборов с номерами из задания" : "В ответе нет мебели, которую можно поставить");
        good.forEach(([i, r]) => { if (r.objects.length) furnish(i, r.objects); wire(i, r); if (mode !== "detail") return; f.rooms[i].real = true; if (r.finish) f.rooms[i].finish = { ...f.rooms[i].finish, ...r.finish }; });
        if (mode === "detail") { PHOTO.clearExits(f); FIX.holdWalls(f); }
        const lost = pairs.filter(([i]) => i < 0).map(([, r]) => r.name || `номер ${r.number}`); if (lost.length) lines.push(`Нет таких комнат на плане: ${lost.join(", ")}.`);
      }
      lines.push(only ? `Расставлено приборов: ${gear}.` : `Расставлено: мебели ${things}, инженерии ${fixed}, приборов ${gear}.`);
      if (wrong) lines.push(`Пропущено записей: ${wrong}. Номер не из этой комнаты или вещь без номера.`);
      if (told.unsure.length) lines.push(`Проверьте место. ${told.unsure.join("; ")}.`);
      if (told.skipped.length) lines.push(`Не поместилось. ${told.skipped.join("; ")}.`);
      if (told.absent.length) lines.push(`Нет в зоне HA. ${told.absent.join("; ")}.`);
      if (answer.differs.length) lines.push("Отличается от проекта:", ...answer.differs.map((t) => `• ${t}`));
      if (answer.notes) lines.push(`ИИ пишет: ${answer.notes}`);
    } catch (err) { this.plan = JSON.parse(this.last); throw err; }
    this.report = { floor: f.name, lines }; this.tool = "move"; this.sel = null;
    this._changed(); if (mode === "plan" && this.el.querySelector(".canvas")?.clientWidth) this._fit(); return { lines, missing };
  }

  /** Вид предметов с фото: места и размеры не меняются. */
  _applyLooks(text, ids) {
    const list = this._looksList(this.f.rooms.flatMap((r, i) => (ids.includes(r.id) ? [i] : []))), got = PHOTO.readLooks(text, list);
    if (!got.looks.length) throw new Error("В ответе нет вида этих предметов. Проверьте, что задание и ответ от одних и тех же предметов");
    for (const { number, look } of got.looks) {
      const { it } = list.find((l) => l.number === number);
      if (it.type === "sofa" && look.shape && sizeOf(it).d < 1.3) delete look.shape; // на чертеже место под прямой диван
      this._setLook(it, { ...(it.type === "custom" ? {} : { parts: null }), ...look });
    }
    const rest = list.filter((l) => !got.looks.some((o) => o.number === l.number)).map((l) => callOf(l.it).toLowerCase()), lines = [`Вид с фото: предметов ${got.looks.length}.`];
    if (rest.length) lines.push(`Без изменений: ${rest.join(", ")}.`); if (got.notes) lines.push(`ИИ пишет: ${got.notes}`);
    this.report = { floor: this.f.name, lines }; this.tool = "move"; this._changed(); return { lines, missing: {} };
  }

  /** Комнаты, двери и окна из ответа вместо того, что было на этаже. */
  _newFloor(made) {
    const f = this.f, used = new Set(this.plan.floors.filter((x) => x !== f).flatMap((x) => x.rooms.map((r) => r.area_id)).filter(Boolean));
    f.items = []; f.devices = {}; f.fixtures = []; made.lost = 0;
    const known = new Map(f.rooms.map((r) => [this._roomName(r).toLowerCase(), r.id])); // фото остаются у комнаты с тем же именем
    f.rooms = made.rooms.map(({ room, name }) => { const id = known.get(name.toLowerCase()); if (id) { room.id = id; known.delete(name.toLowerCase()); } const area = PHOTO.matchArea(this.ctx.areas(), name, used); if (area) { used.add(area.area_id); room.area_id = area.area_id; room.name = area.name; } return room; });
    for (const [type, list] of [["door", made.doors], ["window", made.windows]]) for (const o of list) {
      const usual = G.OPENING[type], own = o.kind && G.KINDS[type][o.kind], want = o.width > 0 ? clamp(cm(o.width), type === "door" ? 0.6 : 0.4, own ? 8 : type === "door" ? 3 : 6) : own ? own[1] : usual, wall = this._wallAt(o, want, 0.7);
      if (!wall) { made.lost++; continue; }
      const w = Math.max(0.4, cm(Math.min(want, wall.room - 0.25)));
      if (f.items.some((it) => Math.hypot(it.x - wall.x, it.y - wall.y) < ((it.w || G.OPENING[it.type]) + w) / 2)) continue; // тот же проём, названный дважды
      f.items.push({ type, x: wall.x, y: wall.y, rot: wall.rot, ...(own ? { kind: o.kind } : {}), ...(Math.abs(w - usual) > 0.06 ? { w } : {}) });
    }
  }

  /** Лампы, датчики и прочее из зон, чего на фото не ищут: ставим на свободные места, чтобы дом сразу работал в 3D. */
  _placeRest(only = null) {
    const placed = this._placed();
    this.f.rooms.forEach((r, ri) => {
      const area = this._area(r.area_id), all = area ? this.ctx.entitiesOf(area).map((e) => ({ id: e.entity_id, name: e.name, role: this.ctx.roleOf(area, e) })).filter((e) => e.role !== "hidden" && (e.role !== "remote" || only?.has(e.id))) : [];
      const rest = all.filter((e) => !placed.has(e.id) && (!only || only.has(e.id))), big = rest.filter((e) => PHOTO.kindOf(e.name, e.role)), gear = all.filter((e) => placed.has(e.id) && this.f.devices[e.id]).map((e) => ({ type: PHOTO.kindOf(e.name, e.role, this.f.devices[e.id]), ...this.f.devices[e.id] }));
      Object.assign(this.f.devices, PHOTO.arrange(this.f, ri, big.map((e) => ({ type: PHOTO.kindOf(e.name, e.role), x: r.x + r.w / 2, y: r.y + r.h / 2 })), big, gear).places);
      for (const e of rest) {
        const hole = e.role === "sensor_contact" && this.f.items.findIndex((it, i) => G.OPENING[it.type] && !it.motor && it.kind !== "open" && G.nearWall(r, it).dist < 0.25 && ![...this._contacts().values()].includes(i));
        this.f.devices[e.id] ||= hole !== false && hole >= 0 ? LINK.besideOpening([r], this.f.items[hole]) : this._freeSpot(r); // датчику открытия место у двери или окна
      }
    });
  }

  /** Удаляет выбранный угол, а если угол не выбран, то сам предмет или комнату. */
  _delete() {
    const s = this.sel;
    if (s.kind === "room" && s.corner != null) {
      const r = this.f.rooms[s.id], pts = G.corners(r).filter((_, i) => i !== s.corner), clean = pts.length > 2 ? G.cleaned(pts) : pts;
      if (!G.valid(clean)) { this.note = "Этот угол убрать нельзя"; return this.render(); }
      G.setPoints(r, clean); delete s.corner; return this._changed();
    }
    if (s.kind === "room") this.f.rooms.splice(s.id, 1);
    else if (s.kind === "item") this.f.items.splice(s.id, 1);
    else if (s.kind === "fix") this.f.fixtures.splice(s.id, 1);
    else delete this.f.devices[s.id];
    this.sel = null; this._changed();
  }

  /** Свободное место в комнате: сетка с шагом метр, чтобы значки не слипались. */
  _freeSpot(r) {
    const taken = Object.values(this.f.devices), pts = G.corners(r);
    for (const [x0, y0, sx, sy, far] of [[0.8, 0.6, 1.4, 0.9, 0.3], [0.2, 0.2, 0.2, 0.2, 0.15]]) for (let y = r.y + y0; y < r.y + r.h; y += sy) for (let x = r.x + x0; x < r.x + r.w; x += sx) {
      if (G.inside(pts, x, y) && G.nearWall(r, { x, y }).dist > far && !taken.some((d) => Math.abs(d.x - x) < sx * 0.85 && Math.abs(d.y - y) < sy * 0.75)) return { x: snap(x), y: snap(y) };
    }
    return { x: snap(r.x + r.w / 2), y: snap(r.y + r.h / 2) };
  }

  async _save() {
    this.poly = this.cursor = null;
    for (const f of this.plan.floors) for (const r of f.rooms) if (r.points) G.setPoints(r, G.cleaned(r.points));
    const names = Object.fromEntries(LINK.links(this.plan).map(({ id }) => [id, this._entity(id).name]).filter(([id, name]) => name !== id)); // по имени потом узнают пропавшее
    if (Object.keys(names).length) this.plan.names = names; else delete this.plan.names;
    const sent = JSON.stringify(this.plan);
    this.last = sent; this.note = "Сохраняю…"; this.render();
    try { await this.ctx.save(JSON.parse(sent)); this.stored = sent; this.note = "Сохранено"; }
    catch (err) { this.note = "Не сохранилось: " + (err?.message || err); }
    this.dirty = this.last !== this.stored; this.render();
  }

  _change(e) {
    const t = e.target, p = t.dataset.p;
    if (p === "name") return;
    if (p === "snap") {
      if (t.files[0]) createImageBitmap(t.files[0]).then((img) => { this.snap?.close(); this.snap = img; this._draw(); }, () => { this.note = "Этот файл не открывается как фото"; this.render(); });
      return;
    }
    if (p === "ortho") { this.ortho = t.checked; return; }
    if (p === "wires") { this.wires = t.checked; return this._draw(); }
    if (p.startsWith("fix-") && this.sel?.kind === "fix") return this._fixEdit(p, t);
    if (p === "trace-w") { this.traceW = clamp(+t.value || 12, 1, 100); return this._draw(false); }
    if (p === "trace") {
      if (!t.files[0]) return;
      if (this.trace) URL.revokeObjectURL(this.trace);
      this.trace = URL.createObjectURL(t.files[0]); this.render();
      return;
    }
    if (p === "ask-gear") { this.askGear = t.checked; return; }
    if (p.startsWith("tie-")) { const id = this.sel?.id, c = this.ctx; if (p === "tie-via") this._tie(c.setVia([id], t.value || null)); else if (t.value) this._tie(p === "tie-run" ? c.setVia([t.value], id) : c.setLamps(id, [...c.lamps(id), t.value])); return; }
    if (p === "swap") { const row = LINK.links(this.plan).find((l) => l.kind === "device" && l.id === this.sel?.id); if (row && t.value) this._relink(row, t.value); return; }
    if (p === "device-model") { const at = this.f.devices[this.sel?.id]; if (!at) return; if (t.value) at.model = t.value; else delete at.model; this._stand(this.sel.id); return setTimeout(() => this._changed(), 0); }
    const f = this.f, o = this.sel?.kind === "room" ? f.rooms[this.sel.id] : this.sel?.kind === "item" ? f.items[this.sel.id] : null, value = parseFloat(t.value); let note = "";
    if (!o) return;
    if (p === "area") { o.area_id = t.value || null; o.name = this._area(o.area_id)?.name || ""; return this._changed(); }
    if (p === "wall") {
      const list = G.edges(o), i = +t.dataset.i, j = (i + 1) % list.length, a = list[i], b = list[j], reach = a.u.x * b.n.x + a.u.y * b.n.y;
      // стена становится длиннее, когда отодвигается следующая за ней
      if (!(value > 0) || Math.abs(reach) < 0.05 || !G.moveWall(f, this.sel.id, j, (value - a.len) * reach)) note = "С таким размером комната не сходится";
      delete this.sel.corner;
    } else if (p === "item-w" || p === "item-d") {
      const s = sizeOf(o), wide = p === "item-w", key = wide ? "w" : "d", usual = wide ? s.w0 : s.d0, v = cm(clamp(value || s[key], wide ? s.minW : s.minD, wide ? s.maxW : s.maxD));
      if (Math.abs(v - usual) < 0.005) delete o[key]; else o[key] = v;
      if (Math.abs(v - value) > 0.005) note = `Можно от ${metres(wide ? s.minW : s.minD)} до ${metres(wide ? s.maxW : s.maxD)} м`;
    } else if (p === "item-entity" || p === "item-sensor") {
      const was = p === "item-entity" ? o.entity : [...this._contacts()].find(([, n]) => n === this.sel.id)?.[0];
      if (was) this._lift(was); if (t.value) this._lift(t.value);
      if (t.value && p === "item-entity") o.entity = t.value; else if (t.value) f.devices[t.value] = LINK.besideOpening(f.rooms, o, this._zone(t.value)?.area_id);
      return setTimeout(() => this._changed(), 0);
    } else if (p === "finish-m" || p === "finish-c") {
      const key = t.dataset.i, skin = { ...o.finish?.[key] }, k = p.slice(-1); if (t.value) skin[k] = t.value; else delete skin[k];
      o.finish = { ...o.finish, [key]: skin }; if (!Object.keys(skin).length) delete o.finish[key]; if (!Object.keys(o.finish).length) delete o.finish;
    } else if (p === "room-real") { if (t.checked) o.real = true; else delete o.real;
    } else if (p === "room-kind") { if (t.value) o.kind = t.value; else delete o.kind;
    } else if (p === "item-kind") {
      const was = o.kind && G.KINDS[o.type][o.kind][1]; if (o.w && o.w === was) delete o.w;
      delete o.flip; if (t.value) { o.kind = t.value; if (o.kind === "open") { delete o.motor; const id = [...this._contacts()].find(([, n]) => n === this.sel.id)?.[0]; if (id) delete f.devices[id]; } } else delete o.kind;
      const wall = this._wallAt(o, 0.4), usual = o.kind && G.KINDS[o.type][o.kind][1], s = sizeOf(o);
      if (usual && !o.w) o.w = cm(Math.min(usual, Math.max(s.w0, (wall?.room || 9) - 0.25))); if (o.w > s.maxW) o.w = s.maxW;
    } else if (p === "item-motor") { if (t.value) this._lift(t.value); if (t.value) o.motor = t.value; else delete o.motor;
    } else if (p === "item-type") { // другая модель на том же месте
      const s = sizeOf(o), side = Math.round((o.rot || 0) / 90) % 2 !== 0, w = side ? s.d : s.w, h = side ? s.w : s.d, next = fitTo(f.rooms, { x: o.x - w / 2, y: o.y - h / 2, w, h }, t.value);
      for (const k of ["w", "d", "look"]) delete o[k]; Object.assign(o, next); if (o.entity && !LINK.linkable(o)) delete o.entity;
    } else if (p === "item-name") { const v = t.value.trim(); if (v) o.name = v; else delete o.name; }
    else if (p === "look-h") { const s = sizeOf(o), v = cm(clamp(value || s.h0, s.minH, s.maxH)); this._setLook(o, { h: Math.abs(v - s.h0) < 0.005 && !o.look?.parts ? null : v }); if (Math.abs(v - value) > 0.005) note = `Высота от ${metres(s.minH)} до ${metres(s.maxH)} м`; }
    else if (p === "look-color" || p === "look-color2") this._setLook(o, { [p.slice(5)]: t.value });
    else if (p === "look-material") this._setLook(o, { material: t.value === LOOKS[o.type].main[1] ? null : t.value });
    else if (p === "look-shape") {
      const was = isCorner(o); this._setLook(o, { shape: t.value === Object.keys(LOOKS[o.type].shapes)[0] ? null : t.value });
      if (isCorner(o) && sizeOf(o).d < 1.3) { o.w = Math.max(2.3, sizeOf(o).w); o.d = 1.7; } else if (was && !isCorner(o)) delete o.d;
    }
    else if (p === "item-rot") o.rot = (((Math.round(value) || 0) % 360) + 360) % 360;
    else return;
    if (this.sel?.kind === "item" && p.startsWith("item") || p === "look-shape") this._settle(o);
    // Tab должен успеть перейти в соседнее поле, поэтому страница обновляется чуть позже
    setTimeout(() => this._changed(note), 0);
  }

  // ---------- мышь и палец ----------
  _raw(e) {
    const box = this.el.querySelector("svg.sheet").getBoundingClientRect();
    return { x: clamp((e.clientX - box.left) / this.m, 0, this.size.w), y: clamp((e.clientY - box.top) / this.m, 0, this.size.h) };
  }

  /** Прилипание: к углам других комнат и соседнего этажа, иначе к сетке 10 см. */
  _magnet(pt, skip = new Set()) {
    const pts = [...this.f.rooms.filter((r, i) => !skip.has(i) && r.w), ...(this.ghost?.rooms || [])].flatMap(G.corners).concat(this.poly || []);
    const pull = (k) => { let best = null; for (const p of pts) { const miss = Math.abs(p[k] - pt[k]); if (miss < 0.13 && (best === null || miss < Math.abs(best - pt[k]))) best = p[k]; } return best ?? snap(pt[k]); };
    return { x: pull("x"), y: pull("y") };
  }

  /** Место двери или окна на ближайшей стене, целиком в её пределах. */
  _wallAt(pt, w, reach = 0.45) {
    let best = null;
    for (const r of this.f.rooms) { const e = r.w && r.h ? G.nearWall(r, pt) : null; if (e && e.dist <= reach && (!best || e.dist < best.dist - 1e-6)) best = e; }
    if (!best || best.len < 0.6) return null;
    const half = Math.min(w, best.len - 0.2) / 2 + 0.1, t = clamp(snap(best.t, 0.05), half, best.len - half);
    return { x: cm(best.a.x + best.u.x * t), y: cm(best.a.y + best.u.y * t), rot: G.turnDeg(best.u), room: best.len };
  }

  _polyPoint(raw) {
    const pt = this._magnet(raw), last = this.poly?.at(-1);
    if (last && this.ortho) { if (Math.abs(raw.x - last.x) >= Math.abs(raw.y - last.y)) pt.y = last.y; else pt.x = last.x; }
    return pt;
  }

  _closePoly() {
    const pts = [...this.poly], a = pts.at(-1), b = pts[0], c = pts.at(-2);
    // последний прямой угол достраивается сам
    if (this.ortho && Math.abs(a.x - b.x) > 0.01 && Math.abs(a.y - b.y) > 0.01) pts.push(Math.abs(c.y - a.y) < 0.01 ? { x: a.x, y: b.y } : { x: b.x, y: a.y });
    const clean = G.clockwise(G.cleaned(pts));
    if (!G.valid(clean)) { this.note = "Стены пересекаются. Отмените последние углы"; return this.render(); }
    this.f.rooms.push(G.setPoints({ area_id: null, name: "" }, clean));
    this.poly = this.cursor = null; this.sel = { kind: "room", id: this.f.rooms.length - 1 }; this.tool = "move"; this._changed();
  }

  _down(e) {
    if (this.peek) { if (e.target.closest("svg.sheet") && !(e.button > 0) && !this.drag) { this._grab(e, this._raw(e), null); try { this.el.querySelector("svg.sheet").setPointerCapture(e.pointerId); } catch { /* палец уже отпущен */ } } return; }
    const photo = e.target.closest('[data-role="snap"]'); if (photo) return this._pickColor(e, photo);
    if (!e.target.closest("svg.sheet") || e.button > 0 || this.drag) return;
    const raw = this._raw(e), hit = e.target.closest("[data-kind]");
    this.el.getRootNode().activeElement?.blur?.(); // недописанный размер применяется до перетаскивания
    // взялись за то, что уже стоит: двигаем его. На ковёр можно ставить новое
    if (this.tool === "furniture" && !this.naming && (hit?.dataset.kind === "device" || (hit?.dataset.kind === "item" && this.f.items[+hit.dataset.id].type !== "rug"))) {
      this.tool = "move"; this.el.querySelector("svg.sheet").classList.add("move");
      for (const b of this.el.querySelectorAll('[data-p="tool"]')) b.classList.toggle("on", b.dataset.v === "move");
    }
    if (this.tool === "move") this._grab(e, raw, hit);
    else if (this.tool === "room") { this.sel = null; this.drag = { kind: "draw", from: this._magnet(raw), room: null }; }
    else if (this.tool === "poly") {
      if (this.poly?.length > 2 && Math.hypot(raw.x - this.poly[0].x, raw.y - this.poly[0].y) * this.m < 18) return this._closePoly();
      const p = this._polyPoint(raw), last = this.poly?.at(-1);
      if (last && Math.hypot(p.x - last.x, p.y - last.y) < 0.1) return;
      (this.poly ||= []).push(p); this.cursor = null;
      return this._draw();
    } else if (this.tool === "fix") return hit?.dataset.kind === "fix" && !e.shiftKey && this.f.fixtures[+hit.dataset.id].type === this.fixType ? this._pickFix(+hit.dataset.id, +hit.dataset.body) : this._putFix(raw);
    else if (this.tool === "furniture") { this.sel = this.naming = null; this.drag = { kind: "spot", from: raw, at: [e.clientX, e.clientY], area: null }; }
    else return this._put(raw);
    if (!this.drag) return;
    this._draw();
    try { this.el.querySelector("svg.sheet").setPointerCapture(e.pointerId); } catch { /* палец уже отпущен */ }
  }

  /** Взяли лист, комнату, её стену или угол, предмет или прибор. */
  _grab(e, raw, hit) {
    const kind = hit?.dataset.kind, id = kind === "device" ? hit.dataset.id : +hit?.dataset.id;
    if (!hit) {
      const box = this.el.querySelector(".canvas"); this.sel = null;
      this.drag = { kind: "pan", box, x: e.clientX + box.scrollLeft, y: e.clientY + box.scrollTop }; return;
    }
    if (kind === "corner") this.sel.corner = id;
    else if (kind === "size") { /* тянут угол выбранного предмета */ }
    else if (kind === "wall" || kind === "plus") delete this.sel.corner;
    else this.sel = { kind, id, ...(kind === "fix" ? { body: +hit.dataset.body } : {}) };
    // за плюс можно и тянуть: тогда двигается сама стена
    this.drag = { kind: kind === "plus" ? "wall" : kind, split: kind === "plus", id, raw, base: structuredClone({ rooms: this.f.rooms, items: this.f.items, devices: this.f.devices, fixtures: this.f.fixtures }) };
  }

  /** Предмет не торчит из стен: после переноса, поворота и нового размера он сдвигается внутрь комнаты. */
  _settle(it) {
    if (G.OPENING[it.type]) return;
    const s = sizeOf(it), to = G.pushInside(this.f.rooms, it, s.w, s.d); if (to) { it.x = cm(to.x); it.y = cm(to.y); }
  }

  /** Новый угол посередине стены: дальше тянут половину стены или сам угол. */
  _split(i) {
    const r = this.f.rooms[this.sel.id], pts = G.corners(r).map((p) => ({ ...p })), a = pts[i], b = pts[(i + 1) % pts.length];
    pts.splice(i + 1, 0, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }); G.setPoints(r, pts); this.sel.corner = i + 1;
    this._changed("Угол добавлен. Потяните половину стены, получится уступ");
  }

  _pickFix(id, body = 0) { this.sel = { kind: "fix", id, body }; this.tool = "move"; this.render(); }
  /** Поставить розетку, лампу, шторы и прочее. */
  _putFix(raw) {
    const type = this.fixType, F = FIX.FIXTURES[type], at = FIX.spotFor(this.f, type, raw);
    if (!at) { this.note = F.at === "window" ? "Нажмите рядом с окном" : "Нажмите внутри комнаты"; return this.render(); }
    const fix = { type, x: at.x, y: at.y, ...(at.rot ? { rot: at.rot } : {}) }, ri = G.roomAt(this.f.rooms, at.x, at.y), room = this.f.rooms[ri];
    if (F.line && room) { const e = G.nearWall(room, raw), turn = G.turnDeg(e.u); fix.rot = turn; if (!turn) delete fix.rot; fix.w = cm(clamp(Math.min(F.w[0], e.len - 0.3), F.w[1], F.w[2])); }
    if (F.at === "window") { const w = FIX.atWindow(this.f, ri, raw); if (w) fix.w = cm(w.w + (type === "roller" ? 0 : 0.4)); }
    if (type === "switch") fix.keys = [[]];
    this.f.fixtures.push(fix); this.sel = { kind: "fix", id: this.f.fixtures.length - 1, body: 0 }; this.tool = "move"; this._changed();
  }

  /** Поставить лестницу, дверь или окно. */
  _put(raw) {
    const type = this.tool; let it;
    if (G.OPENING[type]) {
      const wall = this._wallAt(raw, G.OPENING[type]);
      if (!wall) { this.note = "Нажмите на стену комнаты"; return this.render(); }
      it = { type, x: wall.x, y: wall.y, rot: wall.rot }; if (wall.room - 0.25 < G.OPENING[type]) it.w = Math.max(0.4, cm(wall.room - 0.25));
    } else {
      it = { type, x: snap(raw.x, 0.05), y: snap(raw.y, 0.05), rot: 0 }; this.tool = "move";
    }
    this._settle(it); this.f.items.push(it); this.sel = { kind: "item", id: this.f.items.length - 1 }; this._changed();
  }

  /** at - точка на чертеже, если тянут в 3D; там мышь этого листа ни при чём. */
  _move(e, at = null) {
    const d = this.drag; if (d?.in3 && !at) return;
    if (!d) {
      if (this.poly && e.target.closest?.("svg.sheet")) { this.cursor = this._polyPoint(this._raw(e)); this._draw(false); }
      return;
    }
    if (d.kind === "pan") { d.box.scrollLeft = d.x - e.clientX; d.box.scrollTop = d.y - e.clientY; return; }
    const raw = at || this._raw(e);
    if (d.kind === "spot") { d.area = Math.hypot(e.clientX - d.at[0], e.clientY - d.at[1]) < 8 ? null : this._spot(d.from, raw); return this._draw(false); }
    if (d.kind === "draw") {
      const pt = this._magnet(raw, new Set(d.room ? [this.f.rooms.length - 1] : [])), x = Math.min(pt.x, d.from.x), y = Math.min(pt.y, d.from.y), w = Math.abs(pt.x - d.from.x), h = Math.abs(pt.y - d.from.y);
      if (w * h < 1e-6) return;
      if (!d.room) { d.room = { area_id: null, name: "" }; this.f.rooms.push(d.room); this.sel = { kind: "room", id: this.f.rooms.length - 1 }; }
      G.setPoints(d.room, [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }]);
      return this._draw(false);
    }
    if (!d.moved && Math.hypot(raw.x - d.raw.x, raw.y - d.raw.y) * (d.in3 ? 400 : this.m) < 4) return; // дрогнул палец - это ещё не перетаскивание
    d.moved = true;
    // каждый раз от начального положения, а не от прошлого кадра
    const next = structuredClone(d.base), dx = raw.x - d.raw.x, dy = raw.y - d.raw.y, ri = this.sel.id; let ok = true;
    if (d.kind === "wall") {
      const wall = G.edges(d.base.rooms[ri])[d.id], group = new Set(G.wallGroup(d.base.rooms, ri, d.id).map((g) => g.r)), way = dx * wall.n.x + dy * wall.n.y;
      let to = snap(way);
      if (Math.max(Math.abs(wall.n.x), Math.abs(wall.n.y)) > 0.999) { const at = this._magnet({ x: wall.a.x + wall.n.x * way, y: wall.a.y + wall.n.y * way }, group); to = (at.x - wall.a.x) * wall.n.x + (at.y - wall.a.y) * wall.n.y; }
      ok = Math.abs(to) < 0.005 || G.moveWall(next, ri, d.id, to);
    } else if (d.kind === "corner") ok = G.moveCorner(next, ri, d.id, this._magnet(raw, new Set([ri])), this.ortho);
    else if (d.kind === "size") { // противоположный угол стоит на месте
      const o = next.items[ri], s = sizeOf(o), pin = G.footprint(o, s.w, s.d)[(d.id + 2) % 4], a = (o.rot || 0) * Math.PI / 180, c = Math.cos(a), k = Math.sin(a), sx = d.id === 1 || d.id === 2 ? 1 : -1, sz = d.id > 1 ? 1 : -1;
      const vx = raw.x - pin.x, vy = raw.y - pin.y, w = cm(clamp(snap((vx * c + vy * k) * sx, 0.05), s.minW, s.maxW)), h = cm(clamp(snap((-vx * k + vy * c) * sz, 0.05), s.minD, s.maxD)), lx = sx * w / 2, lz = sz * h / 2;
      if (Math.abs(w - s.w0) < 0.005) delete o.w; else o.w = w; if (Math.abs(h - s.d0) < 0.005) delete o.d; else o.d = h; o.x = cm(pin.x + lx * c - lz * k); o.y = cm(pin.y + lx * k + lz * c);
    }
    else if (d.kind === "room") this._shiftRoom(next, ri, dx, dy);
    else if (d.kind === "fix") { // одна точка группы едет отдельно от остальных
      const o = next.fixtures[d.id], b = this.sel.body ? o.more[this.sel.body - 1] : o, F = FIX.FIXTURES[o.type], at = { x: Math.max(0, snap(b.x + dx, 0.05)), y: Math.max(0, snap(b.y + dy, 0.05)), rot: b.rot }, to = FIX.spotFor(next, o.type, F.at === "wall" ? { x: b.x + dx, y: b.y + dy } : at) || at;
      b.x = to.x; b.y = to.y; if (!F.line && ["wall", "window", "opening"].includes(F.at)) { if (to.rot) b.rot = to.rot; else delete b.rot; }
    }
    else {
      const o = d.kind === "device" ? next.devices[d.id] : next.items[d.id];
      if (d.kind === "item" && G.OPENING[o.type]) { const wall = this._wallAt({ x: o.x + dx, y: o.y + dy }, o.w || G.OPENING[o.type], 1.2); ok = !!wall; if (wall) { o.x = wall.x; o.y = wall.y; o.rot = wall.rot; } }
      else { o.x = Math.max(0, snap(o.x + dx, 0.05)); o.y = Math.max(0, snap(o.y + dy, 0.05)); }
    }
    if (ok) { Object.assign(this.f, next); this._draw(false); }
  }

  /** Комната переезжает со всем, что внутри; двери и окна на общих стенах остаются соседям. */
  _shiftRoom(next, ri, dx, dy) {
    const room = next.rooms[ri], pts = G.corners(room), skip = new Set([ri]);
    // прилипает той стороной, которая совпала с соседями
    const pull = (k, d) => {
      let best = { d: snap(room[k] + d) - room[k], miss: 1 };
      for (const p of pts) { const at = p[k] + d, to = this._magnet({ x: at, y: at }, skip)[k], miss = Math.abs(to - at); if (Math.abs(to - snap(at)) > 0.001 || this._aligned(to, k, skip)) if (miss < best.miss) best = { d: to - p[k], miss }; }
      return Math.max(best.d, -room[k]);
    };
    const v = { x: pull("x", dx), y: pull("y", dy) }, go = (o) => { o.x = cm(o.x + v.x); o.y = cm(o.y + v.y); }, touches = (r, it) => G.nearWall(r, it).dist < 0.06;
    for (const it of next.items) if (G.OPENING[it.type] ? touches(room, it) && !next.rooms.some((r, i) => i !== ri && touches(r, it)) : G.inside(pts, it.x, it.y)) go(it);
    for (const p of Object.values(next.devices)) if (G.inside(pts, p.x, p.y)) go(p);
    for (const o of next.fixtures || []) if (G.inside(pts, o.x, o.y)) FIX.shiftFix(o, v.x, v.y);
    G.setPoints(room, pts.map((p) => ({ x: p.x + v.x, y: p.y + v.y })));
  }
  _aligned(v, k, skip) { return this.f.rooms.some((r, i) => !skip.has(i) && G.corners(r).some((p) => Math.abs(p[k] - v) < 0.001)); }

  _up(in3 = false) {
    const d = this.drag;
    if (!d || !!d.in3 !== in3) return;
    this.drag = null;
    if (d.kind === "pan") return this._draw();
    if (d.kind === "spot") {
      const a = d.area; this.naming = { q: "", area: a && a.w >= 0.1 && a.h >= 0.1 ? a : { x: d.from.x, y: d.from.y, w: 0, h: 0 } }; this._draw();
      const box = this.el.querySelector('[data-p="name"]'); box.focus({ preventScroll: true }); if (window.matchMedia("(max-width:900px)").matches) box.scrollIntoView({ block: "center" }); return;
    }
    if (d.kind === "draw") {
      if (!d.room) return this._draw();
      if (d.room.w < 0.5 || d.room.h < 0.5) { this.f.rooms.pop(); this.sel = null; return this.render(); }
      this.tool = "move"; return this._changed();
    }
    if (!d.moved) return d.split ? this._split(d.id) : this._draw();
    if (d.kind === "item") this._settle(this.f.items[d.id]);
    if (d.kind === "size") this._settle(this.f.items[this.sel.id]);
    if (d.kind === "wall" || d.kind === "corner") {
      for (const r of this.f.rooms) if (r.points) G.setPoints(r, G.cleaned(r.points));
      FIX.holdWalls(this.f);
      if (d.kind === "wall" || !G.corners(this.f.rooms[this.sel.id])[this.sel.corner]) delete this.sel.corner;
    }
    this._changed();
  }

  // ---------- 3D ----------
  /** Страница вокруг 3D: сам дом при этом не перестраивается. */
  _frame3() {
    const tools = this.edit3 ? `<div class="bar">${TOOLS3.map(([id, label]) => `<button data-p="tool" data-v="${id}">${label}</button>`).join("")}<span class="gap"></span><button data-p="undo" title="Ctrl+Z">Отменить</button><button data-p="redo" title="Ctrl+Y">Вернуть</button></div>` : "", host = this.el.querySelector(".view3d") || document.createElement("div"); host.className = "view3d";
    this.el.innerHTML = `<style>${STYLE}</style>${this._bar()}${tools}<div class="${this.edit3 ? "pl in3" : ""}"><div data-role="stage"><p class="hint" data-role="hint"></p></div>${this.edit3 ? `<div class="side"></div>` : ""}</div>`;
    this.el.querySelector('[data-role="stage"]').prepend(host); return host;
  }
  _side3() {
    const hint = this.el.querySelector('[data-role="hint"]'); if (!hint) return;
    hint.textContent = this.peek ? "Копия открыта только для просмотра." : !this.edit3 ? "Крутите мышью, колесо приближает. Нажатие на прибор включает или выключает его в Home Assistant, на пустое место в комнате заходит внутрь, на лестницу меняет этаж. Чтобы двигать и менять вещи, нажмите «Править»." : HINTS3[this.tool] || HINTS3.move;
    if (!this.edit3) return;
    for (const b of this.el.querySelectorAll('[data-p="tool"]')) b.classList.toggle("on", b.dataset.v === this.tool);
    this.el.querySelector('[data-p="undo"]').disabled = !this.past.length; this.el.querySelector('[data-p="redo"]').disabled = !this.future.length;
    this.el.querySelector(".side").innerHTML = this._side(); this._paintSnap(); this._paintLive(); this.view3?.mark();
  }
  _render3d() {
    const active = this.el.getRootNode().activeElement, d = active && this.el.contains(active) ? active.dataset : {}, focus = d.p ? `[data-p="${d.p}"]${d.i ? `[data-i="${d.i}"]` : ""}${d.v ? `[data-v="${CSS.escape(d.v)}"]` : ""}` : null;
    if (!this.el.querySelector('[data-role="stage"]')) this._frame3(); else this.el.querySelector(".bar").outerHTML = this._bar();
    this._side3(); if (focus) this.el.querySelector(focus)?.focus({ preventScroll: true });
    return this._build3();
  }

  /** Строим дом, если чертёж изменился. Видеокарта одна, поэтому постройки идут по очереди, а в счёт идёт последняя правка. */
  async _build3() {
    if (this.building) { this.again3 = true; return; }
    const key = () => JSON.stringify(this.plan); if (this.view3 && this.built3 === key() && this.floor3 === this.floor) return;
    this.building = true;
    try {
      do {
        this.again3 = false; const host = this.el.querySelector(".view3d"), token = this.token || (this.token = {}), had = this.view3 && this.floor3 === this.floor ? this.view3.eye() : null;
        const begin = this.next3 ?? had ?? { clean: !!this.edit3 }; this.next3 = null; // с лестницы прогулка продолжается на другом этаже, а после правки взгляд остаётся на месте
        this.view3?.dispose(); this.view3 = null; const built = key(), floor = this.floor;
        try {
          const { mount3D } = await import(`./plan3d.js${VERSION}`); if (token !== this.token || !host) break;
          const made = await mount3D(host, this._house3(), floor, this._api3(), begin);
          if (token !== this.token) { made.dispose(); break; }
          this.view3 = made; this.built3 = built; this.floor3 = floor;
        } catch (err) { if (token === this.token) host.innerHTML = `<p style="color:#fff;padding:20px">3D не загрузился: ${esc(err?.message || err)}.</p>`; break; }
      } while (this.again3 && this.view === "3d" && (this.built3 !== key() || this.floor3 !== this.floor));
    } finally { this.building = false; }
    if (this.view === "3d" && this.el.isConnected) { if (!this.view3 && this.again3) return this._build3(); this.view3?.mark(); }
  }

  /** Пропавшее в доме не рисуем, как и на планшете: оно в сводке «Связь с HA». */
  _house3() {
    const live = (id) => !this._entity(id).lost;
    return structuredClone({ ...this.plan, floors: this.plan.floors.map((f) => ({ ...f, devices: Object.fromEntries(Object.entries(f.devices).filter(([id]) => live(id))),
      items: f.items.map((it) => { const o = { ...it }; if (o.motor && !live(o.motor)) delete o.motor; if (o.entity && !live(o.entity)) delete o.entity; return o; }),
      fixtures: (f.fixtures || []).map((it) => { if (!it.entity || live(it.entity)) return it; const { entity, ...rest } = it; return rest; }) })) });
  }

  _api3() {
    return {
      hass: () => this.ctx.hass(),
      name: (id) => this._entity(id).name,
      role: (id) => this._entity(id).role,
      lights: (id) => { const l = this.ctx.lamps?.(id) || []; return !l.length ? "" : l.length > 2 ? `включает ламп: ${l.length}` : `включает: ${l.map((x) => this._entity(x).name).join(", ")}`; },
      roomName: (r) => this._roomName(r),
      onFloor: (i, next) => {
        this.floor = this.floorWas = i; this.sel = null;
        if (next.alive || this.view3?.show(i)) { this.floor3 = i; return this._markFloor(); } // этаж уже на экране
        this.next3 = next; this.render();
      },
      edit: {
        on: () => !!this.edit3, tool: () => this.tool, sel: () => this.sel,
        at: (ref) => (ref.kind === "device" ? this.f.devices[ref.id] : ref.kind === "item" ? this.f.items[ref.id] : ref.kind === "fix" ? ((o) => (ref.body ? o?.more?.[ref.body - 1] : o))(this.f.fixtures[ref.id]) : null),
        pick: (ref) => { this.el.getRootNode().activeElement?.blur?.(); this.sel = ref; this.naming = null; this._side3(); },
        grab: (ref, p) => { this._grab(null, p, { dataset: { kind: ref.kind, id: ref.id, body: ref.body || 0 } }); this.drag.in3 = true; },
        move: (p) => this._move(null, p),
        drop: () => this._up(true),
        put: (p) => {
          if (this.tool === "fix") return this._putFix(p);
          this.sel = null; this.naming = { q: "", area: { x: p.x, y: p.y, w: 0, h: 0 } }; this._side3(); const box = this.el.querySelector('[data-p="name"]'); box?.focus({ preventScroll: true }); if (window.matchMedia("(max-width:900px)").matches) box?.scrollIntoView({ block: "center" });
        },
      },
    };
  }

  // ---------- копии чертежа ----------
  /** Копия на случай, если новое не понравится. Не получилось - работе это не мешает. */
  _keep(plan, why) { return this.ctx.ws("copies", { action: "add", plan: JSON.parse(plan), why, auto: true }).catch(() => {}); }

  async _openCopies() {
    this.el.querySelector(".ask")?.remove(); this.ask = { focus: this.el.querySelector('[data-p="copies"]') }; this.sureOf = "";
    this.el.insertAdjacentHTML("beforeend", `<div class="ask"><div role="dialog" aria-modal="true" aria-label="Копии чертежа"><b>Копии чертежа</b>
      <p class="hint">Программа сама делает копию перед каждым сохранением и перед сборкой ИИ и хранит 20 последних. Свои копии остаются, пока вы их не удалите.</p>
      <div class="bar"><input type="text" maxlength="80" data-p="copy-name" placeholder="Название, можно без него" aria-label="Название копии"><button data-p="copy-add" class="primary">Сохранить копию</button></div>
      <div class="copies" data-role="copies"><p class="hint">Загружаю…</p></div><p class="hint" role="status" data-role="copy-said"></p>
      <div class="bar"><button data-p="copy-close">Закрыть</button></div></div></div>`);
    this.el.querySelector('[data-p="copy-close"]').focus({ preventScroll: true });
    try { this.copies = (await this.ctx.ws("copies")).copies; this._listCopies(); } catch (err) { this._copySay("Список не загрузился: " + (err?.message || err)); }
  }
  _copySay(text) { const at = this.el.querySelector('[data-role="copy-said"]'); if (at) at.textContent = text; else { this.note = text; this.render(); } }
  _when(c) { return new Date(c.at).toLocaleString("ru-RU", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }); }
  _listCopies() {
    const at = this.el.querySelector('[data-role="copies"]'); if (!at) return;
    at.innerHTML = this.copies.map((c) => `<div class="copy"><span><b>${esc(c.name || this._when(c))}</b><small>${esc([c.name ? this._when(c) : c.why || "Своя копия", `комнат: ${c.rooms}`, `вещей: ${c.things}`, c.floors > 1 ? `этажей: ${c.floors}` : ""].filter(Boolean).join(" · "))}</small></span>
      <span class="do">${this.sureOf === c.id ? `<button data-p="copy-drop" data-v="${esc(c.id)}" class="danger">Удалить навсегда</button><button data-p="copy-sure" data-v="">Оставить</button>` : `<button data-p="copy-see" data-v="${esc(c.id)}">Посмотреть</button><button data-p="copy-back" data-v="${esc(c.id)}">Вернуть</button><button data-p="copy-sure" data-v="${esc(c.id)}" class="danger">Удалить</button>`}</span></div>`).join("") || `<p class="hint">Копий пока нет. Первая появится, когда вы сохраните изменённый чертёж.</p>`;
  }

  async _copyClick(p, v) {
    const one = this.copies?.find((c) => c.id === v);
    if (p === "copies") return this._openCopies();
    if (p === "copy-close") return this._closeAsk();
    if (p === "copy-sure") { this.sureOf = v; this._listCopies(); return this.el.querySelector(v ? `[data-p="copy-drop"]` : '[data-p="copy-close"]')?.focus({ preventScroll: true }); }
    if (p === "copy-list") { this._endPeek(); this.render(); return this._openCopies(); }
    if (p === "copy-end") { this._endPeek(); return this.render(); }
    if (p === "copy-use") { const { plan, title } = this.peek; this._endPeek(); return this._takeCopy(plan, title); }
    if (this.copyBusy) return; this.copyBusy = true;
    try {
      if (p === "copy-add") {
        const box = this.el.querySelector('[data-p="copy-name"]'); this.copies = (await this.ctx.ws("copies", { action: "add", plan: JSON.parse(JSON.stringify(this.peek?.draft || this.plan)), name: box.value.trim() })).copies; box.value = ""; this._listCopies(); this._copySay("Копия сохранена");
      } else if (p === "copy-drop") { this.copies = (await this.ctx.ws("copies", { action: "delete", copy: v })).copies; this.sureOf = ""; this._listCopies(); this._copySay("Копия удалена"); }
      else {
        const { plan } = await this.ctx.ws("copies", { action: "get", copy: v }), title = one.name || this._when(one); this._closeAsk();
        if (p === "copy-back") this._takeCopy(plan, title); else this._startPeek(plan, title);
      }
    } catch (err) { this._copySay("Не получилось: " + (err?.message || err)); } finally { this.copyBusy = false; }
  }

  /** Показываем копию вместо черновика; черновик ждёт рядом нетронутым. */
  _startPeek(plan, title) {
    this._endPeek(); this.peek = { plan: structuredClone(plan), title, draft: this.plan, floor: this.floor, tool: this.tool };
    this.plan = structuredClone(plan); this._stamp(); this.floor = Math.min(this.floor, this.plan.floors.length - 1); this.edit3 = false; this.tool = "move"; this.sel = this.naming = this.poly = this.drag = null; this.fitted = false; if (this.view === "3d") this._frame3(); this.render();
  }
  _endPeek() { if (!this.peek) return; const { draft, floor, tool } = this.peek; this.peek = null; this.plan = draft; this.floor = this.floorWas = floor; this.tool = tool; this.sel = this.drag = null; this.fitted = false; }
  /** Копия становится черновиком. То, что было на экране, уходит в копии и в «Отменить». */
  _takeCopy(plan, title) {
    this._keep(JSON.stringify(this.plan), "Перед возвратом копии"); this.backTo(plan, `Вернули копию «${title}». Нажмите «Сохранить», и она появится на планшете`);
  }
  backTo(plan, note = "") { this._endPeek(); this.plan = structuredClone(plan); this.floor = Math.min(this.floor, this.plan.floors.length - 1); this.sel = this.naming = this.poly = this.drag = null; this.fitted = false; this._changed(note); }

  _peekBar() {
    return `<div class="bar peekbar">${this.plan.floors.length > 1 ? this.plan.floors.map((f, i) => `<button data-p="floor" data-v="${i}" class="${i === this.floor ? "on" : ""}">${esc(f.name)}</button>`).join("") : ""}<b>Копия «${esc(this.peek.title)}»</b><span class="gap"></span>
      <button data-p="view">${this.view === "2d" ? "Показать 3D" : "К чертежу"}</button><button data-p="copy-list">К списку</button><button data-p="copy-end">Закрыть</button><button data-p="copy-use" class="primary">Вернуть эту копию</button></div>`;
  }
  _peekBox() {
    const f = this.f; return `<b>${esc(f.name)}</b><p class="hint">Ваш нынешний чертёж не изменился. Закройте копию, чтобы вернуться к нему.</p>${f.rooms.map((r) => `<div class="dev"><span>${esc(this._roomName(r))}</span><span>${metres(Math.round(G.area(r) * 10) / 10)} м²</span></div>`).join("")}`;
  }

  _disposeView() {
    this.token = null;
    this.view3?.dispose();
    this.view3 = null; this.built3 = null;
  }

  dispose() {
    this._disposeView();
    window.removeEventListener("keydown", this.onKey); this.keys = false;
    clearTimeout(this.shotTimer); clearTimeout(this.heard); this.snap?.close(); this.snap = null;
    if (this.trace) URL.revokeObjectURL(this.trace);
  }
}
