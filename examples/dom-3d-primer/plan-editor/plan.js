/**
 * Вкладка «План»: монтажник рисует комнаты в метрах, привязывает их к зонам HA
 * и расставляет устройства. Из этих же данных строится 3D.
 *
 * Данные: {floors:[{name, rooms:[{area_id,name,x,y,w,h}], items:[{type,x,y,rot}],
 *                   devices:{entity_id:{x,y}}}]}
 */
import { FURNITURE } from "./furniture.js";

const M = 48; // пикселей в метре
const SIZE = { w: 20, h: 14 };
const OPENING = { door: 0.9, window: 1.2 };
const TOOLS = [["move", "Выбрать"], ["room", "Комната"], ["door", "Дверь"], ["window", "Окно"], ["stairs", "Лестница"]];

const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const snap = (v) => Math.round(v * 10) / 10;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const emptyFloor = (name) => ({ name, rooms: [], items: [], devices: {} });

const CSS = `
.pl{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:16px}
.pl .bar{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px;align-items:center}
.pl button.on{background:var(--primary-color);color:var(--text-primary-color,#fff);border-color:transparent}
.pl .canvas{overflow:auto;border:1px solid var(--divider-color);border-radius:14px;background:var(--card-background-color);max-height:66vh}
.pl svg{display:block;touch-action:none;user-select:none;cursor:crosshair}
.pl svg.move{cursor:default}
.pl .side{border:1px solid var(--divider-color);border-radius:14px;padding:14px;background:var(--card-background-color);align-self:start}
.pl .side label{display:block;font-size:12px;opacity:.7;margin:10px 0 4px}
.pl .side select{width:100%}
.pl .dev{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid var(--divider-color);font-size:13px}
.view3d{height:66vh;min-height:360px;border-radius:14px;overflow:hidden;background:#14171c}
@media(max-width:900px){.pl{grid-template-columns:minmax(0,1fr)}}
`;

export class PlanEditor {
  /** ctx: {areas(), entitiesOf(area), roleOf(area,entity), save(plan), hass()} */
  constructor(ctx, plan) {
    this.ctx = ctx;
    this.plan = structuredClone(plan?.floors?.length ? plan : { floors: [emptyFloor("1 этаж")] });
    this.floor = 0;
    this.tool = "room";
    this.piece = "bed";
    this.sel = null; // {kind:"room"|"item"|"device", id}
    this.drag = null;
    this.dirty = false;
    this.view = "2d";
    this.trace = null; // фото плана только на время рисования, не сохраняется
    this.note = "";
    this.el = document.createElement("div");
    this.el.addEventListener("click", (e) => this._click(e));
    this.el.addEventListener("change", (e) => this._change(e));
    this.el.addEventListener("pointerdown", (e) => this._down(e));
    this.el.addEventListener("pointermove", (e) => this._move(e));
    this.el.addEventListener("pointerup", () => this._up());
    this.el.addEventListener("pointercancel", () => this._up());
    this.render();
  }

  get f() { return this.plan.floors[this.floor]; }

  _area(id) { return this.ctx.areas().find((a) => a.area_id === id); }

  _roomName(r) { return this._area(r.area_id)?.name || r.name || "Комната без зоны"; }

  _entity(id) {
    for (const area of this.ctx.areas()) {
      const found = this.ctx.entitiesOf(area).find((e) => e.entity_id === id);
      if (found) return { ...found, role: this.ctx.roleOf(area, found) };
    }
    return { entity_id: id, name: id, role: "other" };
  }

  _changed() { this.dirty = true; this.note = ""; this.render(); }

  render() {
    if (this.view === "3d") return this._render3d();
    this._disposeView();
    const f = this.f;
    const sel = this.sel;
    const grid = [];
    for (let x = 0; x <= SIZE.w; x++) grid.push(`<line x1="${x * M}" y1="0" x2="${x * M}" y2="${SIZE.h * M}"/>`);
    for (let y = 0; y <= SIZE.h; y++) grid.push(`<line x1="0" y1="${y * M}" x2="${SIZE.w * M}" y2="${y * M}"/>`);
    const rooms = f.rooms.map((r, i) => `
      <g data-kind="room" data-id="${i}">
        <rect x="${r.x * M}" y="${r.y * M}" width="${r.w * M}" height="${r.h * M}"
          fill="var(--primary-color)" fill-opacity="${sel?.kind === "room" && sel.id === i ? 0.28 : 0.12}"
          stroke="var(--primary-text-color)" stroke-width="5"/>
        <text x="${(r.x + r.w / 2) * M}" y="${(r.y + r.h / 2) * M}" text-anchor="middle" fill="var(--primary-text-color)" font-size="14">${esc(this._roomName(r))}</text>
        <text x="${(r.x + r.w / 2) * M}" y="${(r.y + r.h / 2) * M + 18}" text-anchor="middle" fill="var(--secondary-text-color)" font-size="12">${r.w} × ${r.h} м</text>
      </g>`).join("");
    const items = f.items.map((it, i) => {
      const on = sel?.kind === "item" && sel.id === i;
      const piece = FURNITURE[it.type];
      if (piece) {
        const [title, fw, fd] = piece, pw = fw * M, pd = fd * M;
        return `<g data-kind="item" data-id="${i}" transform="translate(${it.x * M} ${it.y * M}) rotate(${it.rot || 0})">
          <rect x="${-pw / 2}" y="${-pd / 2}" width="${pw}" height="${pd}" rx="4" fill="${on ? "#f3a83c" : "#8a7a66"}" fill-opacity="${it.type === "rug" ? 0.25 : 0.55}" stroke="#d9cfc0"/>
          <line x1="${-pw / 3}" x2="${pw / 3}" y1="${pd / 2 - 3}" y2="${pd / 2 - 3}" stroke="#f4f3ed" stroke-width="3"/>
          <text text-anchor="middle" y="4" font-size="10" fill="var(--primary-text-color)">${title}</text></g>`;
      }
      const w = (it.type === "stairs" ? 1 : OPENING[it.type]) * M;
      const h = it.type === "stairs" ? 2.4 * M : 10;
      const color = on ? "#f3a83c" : it.type === "window" ? "#5bb8e8" : it.type === "door" ? "#c98f5b" : "#9aa2ae";
      const steps = it.type === "stairs" ? Array.from({ length: 8 }, (_, k) => `<line x1="${-w / 2}" x2="${w / 2}" y1="${-h / 2 + (k + 1) * h / 9}" y2="${-h / 2 + (k + 1) * h / 9}" stroke="#555"/>`).join("") : "";
      return `<g data-kind="item" data-id="${i}" transform="translate(${it.x * M} ${it.y * M}) rotate(${it.rot || 0})">
        <rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="2" fill="${color}" fill-opacity="${it.type === "stairs" ? 0.35 : 1}"/>${steps}</g>`;
    }).join("");
    const devices = Object.entries(f.devices).map(([id, p]) => `
      <g data-kind="device" data-id="${esc(id)}">
        <circle cx="${p.x * M}" cy="${p.y * M}" r="9" fill="${sel?.kind === "device" && sel.id === id ? "#f3a83c" : "#37c58e"}"/>
        <text x="${p.x * M}" y="${p.y * M + 22}" text-anchor="middle" font-size="11" fill="var(--primary-text-color)">${esc(this._entity(id).name)}</text>
      </g>`).join("");
    this.el.innerHTML = `<style>${CSS}</style>
      ${this._bar()}
      <div class="pl"><div>
        <div class="bar">${TOOLS.map(([id, label]) => `<button data-p="tool" data-v="${id}" class="${this.tool === id ? "on" : ""}">${label}</button>`).join("")}
          <button data-p="tool" data-v="furniture" class="${this.tool === "furniture" ? "on" : ""}">Мебель</button>
          <select data-p="piece">${Object.entries(FURNITURE).map(([id, [title]]) => `<option value="${id}" ${id === this.piece ? "selected" : ""}>${title}</option>`).join("")}</select>
          <label>Фото плана для обводки <input type="file" accept="image/*" data-p="trace"></label></div>
        <div class="canvas"><svg class="${this.tool === "move" ? "move" : ""}" width="${SIZE.w * M}" height="${SIZE.h * M}">
          ${this.trace ? `<image href="${this.trace}" x="0" y="0" width="${SIZE.w * M}" opacity=".45" preserveAspectRatio="xMinYMin meet"/>` : ""}
          <g stroke="var(--divider-color)" stroke-width="1">${grid.join("")}</g>${rooms}${items}${devices}
        </svg></div>
        <p class="hint">Клетка — 1 метр. «Комната»: протяните по диагонали. «Дверь» и «Окно»: нажмите на стену. «Мебель»: выберите предмет и нажмите на место. В режиме «Выбрать» всё можно перетаскивать.</p>
      </div><div class="side">${this._side()}</div></div>`;
  }

  _bar() {
    return `<div class="bar">
      ${this.plan.floors.map((fl, i) => `<button data-p="floor" data-v="${i}" class="${i === this.floor ? "on" : ""}">${esc(fl.name)}</button>`).join("")}
      <button data-p="add-floor">+ Этаж</button>
      <button data-p="add-basement">+ Подвал</button>
      ${this.plan.floors.length > 1 ? `<button data-p="del-floor" class="danger">Удалить этаж</button>` : ""}
      <span style="flex:1"></span>
      <span class="hint" style="margin:0">${esc(this.note || (this.dirty ? "Есть несохранённые изменения" : ""))}</span>
      <button data-p="view">${this.view === "2d" ? "Показать 3D" : "К чертежу"}</button>
      <button data-p="save" class="primary">Сохранить</button></div>`;
  }

  _side() {
    const sel = this.sel;
    if (sel?.kind === "room" && this.f.rooms[sel.id]) {
      const r = this.f.rooms[sel.id];
      const area = this._area(r.area_id);
      const used = new Set(this.plan.floors.flatMap((fl) => fl.rooms.map((x) => x.area_id)));
      const placed = new Set(this.plan.floors.flatMap((fl) => Object.keys(fl.devices)));
      const free = area ? this.ctx.entitiesOf(area).filter((e) => !placed.has(e.entity_id) && this.ctx.roleOf(area, e) !== "hidden") : [];
      return `<b>${esc(this._roomName(r))}</b>
        <label>Зона в Home Assistant</label>
        <select data-p="area"><option value="">— не привязана —</option>
          ${this.ctx.areas().filter((a) => a.area_id === r.area_id || !used.has(a.area_id))
            .map((a) => `<option value="${esc(a.area_id)}" ${a.area_id === r.area_id ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select>
        <label>Ширина, м</label><input type="number" step="0.1" min="0.5" data-p="w" value="${r.w}">
        <label>Длина, м</label><input type="number" step="0.1" min="0.5" data-p="h" value="${r.h}">
        <label>Устройства зоны, ещё не расставленные</label>
        ${free.map((e) => `<div class="dev"><span>${esc(e.name)}</span><button data-p="place" data-v="${esc(e.entity_id)}">Поставить</button></div>`).join("")
          || `<div class="hint">${area ? "Все расставлены" : "Сначала выберите зону"}</div>`}
        <p><button data-p="delete" class="danger">Удалить комнату</button></p>`;
    }
    if (sel?.kind === "item" && this.f.items[sel.id]) {
      const type = this.f.items[sel.id].type;
      return `<b>${{ door: "Дверь", window: "Окно", stairs: "Лестница" }[type] || FURNITURE[type]?.[0]}</b>
        <p><button data-p="rotate">Повернуть</button> <button data-p="delete" class="danger">Удалить</button></p>`;
    }
    if (sel?.kind === "device" && this.f.devices[sel.id]) {
      return `<b>${esc(this._entity(sel.id).name)}</b><p class="hint">${esc(sel.id)}</p>
        <p><button data-p="rotate">Повернуть</button> <button data-p="delete" class="danger">Убрать с плана</button></p>`;
    }
    return `<b>Как начать</b><p class="hint">1. Нарисуйте комнаты.<br>2. Каждой выберите зону Home Assistant.<br>3. Поставьте двери, окна, мебель и устройства.<br>4. Сохраните и откройте 3D.</p>`;
  }

  _click(e) {
    const b = e.target.closest("button[data-p]");
    if (!b) return;
    const { p, v } = b.dataset;
    if (p === "tool") { this.tool = v; this.render(); }
    else if (p === "floor") { this.floor = +v; this.sel = null; this.render(); }
    else if (p === "add-floor") { this.plan.floors.push(emptyFloor(`${this.plan.floors.filter((f) => f.name !== "Подвал").length + 1} этаж`)); this.floor = this.plan.floors.length - 1; this.sel = null; this._changed(); }
    else if (p === "add-basement") {
      if (this.plan.floors.some((f) => f.name === "Подвал")) return;
      this.plan.floors.unshift(emptyFloor("Подвал")); this.floor = 0; this.sel = null; this._changed();
    } else if (p === "del-floor") {
      if (!window.confirm(`Удалить «${this.f.name}» со всеми комнатами?`)) return;
      this.plan.floors.splice(this.floor, 1); this.floor = 0; this.sel = null; this._changed();
    } else if (p === "view") { this.view = this.view === "2d" ? "3d" : "2d"; this.render(); }
    else if (p === "save") this._save();
    else if (p === "place") {
      const r = this.f.rooms[this.sel.id];
      this.f.devices[v] = this._freeSpot(r);
      this.tool = "move"; this._changed();
    } else if (p === "rotate") { const it = this.sel.kind === "device" ? this.f.devices[this.sel.id] : this.f.items[this.sel.id]; it.rot = ((it.rot || 0) + 90) % 360; this._changed(); }
    else if (p === "delete") {
      if (this.sel.kind === "room") this.f.rooms.splice(this.sel.id, 1);
      else if (this.sel.kind === "item") this.f.items.splice(this.sel.id, 1);
      else delete this.f.devices[this.sel.id];
      this.sel = null; this._changed();
    }
  }

  /** Свободное место в комнате: сетка с шагом метр, чтобы подписи не слипались. */
  _freeSpot(r) {
    const taken = Object.values(this.f.devices);
    for (let y = r.y + 0.6; y <= r.y + r.h - 0.4; y += 0.9) {
      for (let x = r.x + 0.8; x <= r.x + r.w - 0.6; x += 1.4) {
        if (!taken.some((d) => Math.abs(d.x - x) < 1.2 && Math.abs(d.y - y) < 0.7)) return { x: snap(x), y: snap(y) };
      }
    }
    return { x: snap(r.x + r.w / 2), y: snap(r.y + r.h / 2) };
  }

  async _save() {
    this.note = "Сохраняю…"; this.render();
    try { await this.ctx.save(this.plan); this.dirty = false; this.note = "Сохранено"; }
    catch (err) { this.note = "Не сохранилось: " + (err?.message || err); }
    this.render();
  }

  _change(e) {
    const t = e.target;
    if (t.dataset.p === "piece") { this.piece = t.value; this.tool = "furniture"; this.render(); return; }
    if (t.dataset.p === "trace") {
      if (!t.files[0]) return;
      if (this.trace) URL.revokeObjectURL(this.trace);
      this.trace = URL.createObjectURL(t.files[0]); this.render();
      return;
    }
    const r = this.sel?.kind === "room" && this.f.rooms[this.sel.id];
    if (!r) return;
    if (t.dataset.p === "area") {
      r.area_id = t.value || null;
      r.name = this._area(r.area_id)?.name || "";
    } else if (t.dataset.p === "w") r.w = snap(clamp(+t.value || r.w, 0.5, SIZE.w - r.x));
    else if (t.dataset.p === "h") r.h = snap(clamp(+t.value || r.h, 0.5, SIZE.h - r.y));
    else return;
    this._changed();
  }

  _point(e) {
    const box = this.el.querySelector("svg").getBoundingClientRect();
    return { x: clamp(snap((e.clientX - box.left) / M), 0, SIZE.w), y: clamp(snap((e.clientY - box.top) / M), 0, SIZE.h) };
  }

  /** Ближайшая стена в пределах 40 см: дверь и окно прилипают к ней. */
  _wallAt(pt) {
    let best = null;
    for (const r of this.f.rooms) {
      for (const [d, x, y, rot] of [
        [Math.abs(pt.y - r.y), pt.x, r.y, 0], [Math.abs(pt.y - r.y - r.h), pt.x, r.y + r.h, 0],
        [Math.abs(pt.x - r.x), r.x, pt.y, 90], [Math.abs(pt.x - r.x - r.w), r.x + r.w, pt.y, 90],
      ]) {
        const inside = rot ? pt.y >= r.y && pt.y <= r.y + r.h : pt.x >= r.x && pt.x <= r.x + r.w;
        if (inside && d <= 0.4 && (!best || d < best.d)) best = { d, x: snap(x), y: snap(y), rot };
      }
    }
    return best;
  }

  _down(e) {
    if (!e.target.closest("svg")) return;
    const pt = this._point(e);
    const hit = e.target.closest("[data-kind]");
    if (this.tool === "move") {
      this.sel = hit ? { kind: hit.dataset.kind, id: hit.dataset.kind === "device" ? hit.dataset.id : +hit.dataset.id } : null;
      if (this.sel) {
        const o = this.sel.kind === "room" ? this.f.rooms[this.sel.id] : this.sel.kind === "item" ? this.f.items[this.sel.id] : this.f.devices[this.sel.id];
        this.drag = { o, dx: pt.x - o.x, dy: pt.y - o.y, moved: false };
      }
    } else if (this.tool === "room") {
      this.f.rooms.push({ area_id: null, name: "", x: pt.x, y: pt.y, w: 0, h: 0 });
      this.sel = { kind: "room", id: this.f.rooms.length - 1 };
      this.drag = { draw: this.f.rooms.at(-1), from: pt };
    } else if (this.tool === "furniture") {
      this.f.items.push({ type: this.piece, x: pt.x, y: pt.y, rot: 0 });
      this.sel = { kind: "item", id: this.f.items.length - 1 }; this.tool = "move"; this._changed();
      return;
    } else if (this.tool === "stairs") {
      this.f.items.push({ type: "stairs", x: pt.x, y: pt.y, rot: 0 });
      this.sel = { kind: "item", id: this.f.items.length - 1 }; this.tool = "move"; this._changed();
      return;
    } else {
      const wall = this._wallAt(pt);
      if (!wall) { this.note = "Нажмите на стену комнаты"; return this.render(); }
      this.f.items.push({ type: this.tool, x: wall.x, y: wall.y, rot: wall.rot });
      this.sel = { kind: "item", id: this.f.items.length - 1 }; this._changed();
      return;
    }
    this.render();
    if (this.drag) this.el.querySelector("svg").setPointerCapture?.(e.pointerId);
  }

  _move(e) {
    const d = this.drag;
    if (!d) return;
    const pt = this._point(e);
    if (d.draw) {
      d.draw.x = Math.min(pt.x, d.from.x); d.draw.y = Math.min(pt.y, d.from.y);
      d.draw.w = snap(Math.abs(pt.x - d.from.x)); d.draw.h = snap(Math.abs(pt.y - d.from.y));
    } else {
      let x = snap(pt.x - d.dx), y = snap(pt.y - d.dy);
      if (x === d.o.x && y === d.o.y) return;
      if (this.sel.kind === "room") { x = clamp(x, 0, SIZE.w - d.o.w); y = clamp(y, 0, SIZE.h - d.o.h); }
      d.o.x = x; d.o.y = y; d.moved = true;
    }
    this.render();
  }

  _up() {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    if (d.draw) {
      if (d.draw.w < 0.5 || d.draw.h < 0.5) { this.f.rooms.pop(); this.sel = null; return this.render(); }
      this._changed();
    } else if (d.moved) this._changed();
  }

  async _render3d() {
    this._disposeView();
    this.el.innerHTML = `<style>${CSS}</style>${this._bar()}<div class="view3d"></div>
      <p class="hint">Крутите мышью, колесо — ближе. Нажатие на устройство включает или выключает его в Home Assistant.</p>`;
    const host = this.el.querySelector(".view3d");
    const token = (this.token = {});
    try {
      const { mount3D } = await import("./plan3d.js");
      if (token !== this.token) return;
      this.view3 = await mount3D(host, this.plan, this.floor, {
        hass: () => this.ctx.hass(),
        name: (id) => this._entity(id).name,
        role: (id) => this._entity(id).role,
        roomName: (r) => this._roomName(r),
      });
      if (token !== this.token) this._disposeView();
    } catch (err) {
      host.innerHTML = `<p style="color:#fff;padding:20px">3D не загрузился: ${esc(err?.message || err)}. Нужен интернет для библиотеки three.js.</p>`;
    }
  }

  _disposeView() {
    this.token = null;
    this.view3?.dispose();
    this.view3 = null;
  }

  dispose() {
    this._disposeView();
    if (this.trace) URL.revokeObjectURL(this.trace);
  }
}
