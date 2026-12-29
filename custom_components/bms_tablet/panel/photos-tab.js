/**
 * «Фото комнат»: после чертежа монтажник загружает сюда снимки каждой комнаты со всех сторон.
 * Программа следит, все ли стороны сняты, ИИ собирает по ним дом подробно и говорит, чего на фото не видно.
 * Комнаты берутся с чертежа, поэтому вкладка работает с тем же редактором плана.
 */
const VERSION = new URL(import.meta.url).search;
const { AiBox, BOX_STYLE, esc } = await import(`./ai-box.js${VERSION}`);

const SHORT = 0.6; // стену короче отдельно не снимают: она попадает на соседние снимки
const KINDS = {
  detail: ["Собрать комнаты заново по фото", "Стены, проёмы, отделка, мебель, техника, свет, розетки: всё как на снимках. Прежняя мебель этих комнат заменится."],
  check: ["Проверить, всё ли снято", "ИИ посмотрит фото и скажет, что доснять. Чертёж не изменится."],
  looks: ["Только вид расставленной мебели", "Места и размеры останутся, с фото возьмутся форма, цвет и материал."],
  gear: ["Только приборы Home Assistant", "Мебель останется как есть. ИИ поставит приборы, которых ещё нет на чертеже, и свяжет их с тем, что заложено в проекте."],
};
const plural = (n, a, b, c) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? a : n % 10 > 1 && n % 10 < 5 && (n % 100 < 10 || n % 100 > 20) ? b : c}`;

const STYLE = `${BOX_STYLE}
.ph h2{font-size:19px;font-weight:500;margin:0 0 4px}.ph .bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 14px}
.ph .bar button.on{background:var(--primary-color);color:var(--text-primary-color,#fff);border-color:transparent}
.ph .room{border:1px solid var(--divider-color);border-radius:16px;margin-bottom:12px;background:var(--card-background-color);overflow:hidden}
.ph .top{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;padding:12px 16px}
.ph .top input{width:20px;height:20px;flex:none}.ph .top .nm{flex:1;min-width:150px;font-size:16px;font-weight:500}
.ph .top .nm small{display:block;font-size:13px;font-weight:400;opacity:.7}.ph .top .nm small.ok{color:#37c58e;opacity:1}.ph .top .nm small.warn{color:var(--warning-color,#f3a83c);opacity:1}
.ph .in{display:grid;grid-template-columns:auto minmax(0,1fr);gap:16px;padding:4px 16px 16px;border-top:1px solid var(--divider-color)}
.ph .in>svg{margin-top:12px}.ph .sides{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}
.ph .side1{display:flex;align-items:center;gap:7px;padding:8px 12px;font-size:14px}.ph .side1::before{content:"";width:9px;height:9px;border-radius:50%;box-sizing:border-box;border:2px solid var(--warning-color,#f3a83c)}
.ph .side1.has::before{background:#37c58e;border-color:#37c58e}.ph .side1.free::before{display:none}
.ph .pics{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px}
.ph figure{margin:0}.ph figure .im{display:block;width:100%;aspect-ratio:4/3;border-radius:10px;background:var(--secondary-background-color) center/cover no-repeat;border:0;padding:0}
.ph figure .bt{display:flex;gap:6px;margin-top:6px}.ph figure select{flex:1;min-width:0;padding:6px 8px;font-size:13px}.ph figure button.x{padding:6px 10px;font-size:13px}
.ph .miss{margin:12px 0 0;padding:10px 14px;border-left:3px solid var(--warning-color,#f3a83c);background:var(--secondary-background-color);border-radius:0 10px 10px 0;font-size:14px;line-height:1.5}
.ph .miss ul{margin:4px 0 0;padding-left:18px}.ph .task{padding:18px 18px 20px;border:1px solid var(--divider-color);border-radius:16px;background:var(--card-background-color);margin:0 0 22px}
.ph .task h2{margin-bottom:10px}.ph .task select[data-h=kind]{width:min(420px,100%);margin-bottom:4px}
.ph .done{margin:16px 0 0;padding:12px 16px;border-left:3px solid #37c58e;background:var(--secondary-background-color);border-radius:0 12px 12px 0;font-size:14px;line-height:1.55}
.ph .done.warn{border-color:var(--warning-color,#f3a83c)}.ph .none{padding:26px 20px;text-align:center;border:1px dashed var(--divider-color);border-radius:16px;margin-bottom:22px}
.ph .hint{margin:4px 0 12px}.ph .big{position:fixed;inset:0;z-index:9;display:grid;place-items:center;background:#000c;padding:16px;border:0;border-radius:0;width:100%;height:100%}.ph .big img{max-width:100%;max-height:92vh;border-radius:10px}
.ph .room.over{outline:2px solid var(--primary-color)}
@media(max-width:640px){.ph .in{grid-template-columns:minmax(0,1fr)}.ph .in>svg{justify-self:center}}
`;

export class PhotosTab {
  /** ctx: {ws(type, extra), fetch(path, init), plan: PlanEditor, openPlan(view)} */
  constructor(ctx) {
    this.ctx = ctx; this.photos = {}; this.open = new Set(); this.picked = null; this.kind = "detail"; this.busy = ""; this.done = null; this.thumbs = new Map();
    this.el = document.createElement("div"); this.el.className = "ph";
    this.el.innerHTML = `<style>${STYLE}</style><div data-h="list"></div><div class="task" data-h="task" hidden><h2>Собрать по фото с ИИ</h2><select data-h="kind" aria-label="Что сделать">${Object.entries(KINDS).map(([k, [t]]) => `<option value="${k}">${t}</option>`).join("")}</select><p class="hint" data-h="kind-note"></p><div data-h="box"></div><div data-h="result"></div></div>`;
    this.box = new AiBox({
      ws: ctx.ws, lead: "Скопируйте текст, скачайте листы с подписанными фото и отправьте всё вместе в Claude, ChatGPT или другой ИИ, который видит картинки.",
      extra: `<button data-h="sheets">Скачать фото для чата</button>`, copied: (t) => `Скопировано. Приложите фото, их ${t.photos.length}.`,
      make: () => this._task(), apply: (text) => this._apply(text),
    });
    this._h("box").append(this.box.el);
    this.el.addEventListener("click", (e) => this._click(e)); this.el.addEventListener("change", (e) => this._change(e));
    const card = (e) => e.target.closest?.("[data-room]");
    this.el.addEventListener("dragover", (e) => { const c = card(e); if (c && e.dataTransfer?.types.includes("Files")) { e.preventDefault(); c.classList.add("over"); } });
    this.el.addEventListener("dragleave", (e) => card(e)?.classList.remove("over"));
    this.el.addEventListener("drop", (e) => { const c = card(e); if (!c || !e.dataTransfer?.files.length) return; e.preventDefault(); c.classList.remove("over"); this._upload(c.dataset.room, "", [...e.dataTransfer.files]); });
  }

  _h(name) { return this.el.querySelector(`[data-h="${name}"]`); }
  get plan() { return this.ctx.plan; }
  _rooms() { return this.plan.photoRooms().filter((r) => r.floor === this.plan.floor); }
  _shots(id) { return this.photos[id]?.shots || []; }

  /** Показать вкладку: список фото всегда свежий. room - какую комнату раскрыть. */
  async show(room = null) {
    if (room) { const r = this.plan.photoRooms().find((x) => x.id === room); if (r) { this.plan.floor = r.floor; this.open.add(room); this.picked = new Set([room]); } }
    this.draw();
    try { this.photos = (await this.ctx.ws("photos")).photos || {}; this.error = ""; } catch (err) { this.error = err?.message || "Список фото не загрузился"; }
    this.draw(); if (room) this.el.querySelector(`[data-room="${CSS.escape(room)}"]`)?.scrollIntoView({ block: "start" });
  }

  /** Что снято и чего не хватает: стены по номерам, потолок, пол. */
  cover(r) {
    const has = new Set(this._shots(r.id).map((s) => s.side)), need = [...r.walls.flatMap((len, i) => (len >= SHORT ? [[`wall${i + 1}`, `Стена ${i + 1}`]] : [])), ["ceiling", "Потолок"], ["floor", "Пол"]];
    return { need, has, left: need.filter(([k]) => !has.has(k)).map(([, t]) => t.toLowerCase()), loose: this._shots(r.id).filter((s) => !s.side).length };
  }

  draw() {
    const all = this.plan.photoRooms(), rooms = this._rooms(), floors = [...new Map(all.map((r) => [r.floor, r.floorName]))], list = this._h("list");
    this._h("task").hidden = !rooms.length;
    if (!all.length) { list.innerHTML = `<h2>Фото комнат</h2><div class="none"><p>Сначала нужен чертёж: комнаты для фото берутся с него.</p><button data-h="to-plan" class="primary">Открыть «План и 3D»</button></div>`; return; }
    this.picked ||= new Set(rooms.filter((r) => this._shots(r.id).length).map((r) => r.id));
    const lost = Object.entries(this.photos).filter(([id]) => !all.some((r) => r.id === id)), ready = rooms.filter((r) => { const c = this.cover(r); return this._shots(r.id).length && !c.left.length && !this.photos[r.id]?.missing.length; }).length;
    list.innerHTML = `<h2>Фото комнат</h2>
      <p class="hint">Снимите каждую комнату: все стены целиком, потолок и пол, отдельно мелочи: розетки, выключатели, термостаты, конвекторы. Номера стен на рисунке. По этим фото ИИ соберёт комнаты подробно. Клиент их на планшете не видит.</p>
      ${this.error ? `<p class="hint" style="color:var(--error-color,#e06666)" role="alert">${esc(this.error)}</p>` : ""}
      <div class="bar">${floors.length > 1 ? floors.map(([i, name]) => `<button data-h="floor" data-v="${i}" class="${i === this.plan.floor ? "on" : ""}">${esc(name)}</button>`).join("") : ""}<span class="hint" style="margin:0" role="status">${esc(this.busy || `Снято полностью: ${ready} из ${rooms.length}`)}</span></div>
      ${rooms.length ? rooms.map((r) => this._card(r)).join("") : `<div class="none">На этом этаже нет комнат.</div>`}
      ${lost.length ? `<div class="miss" style="margin-bottom:16px">Есть фото комнат, которых больше нет на чертеже: ${plural(lost.reduce((s, [, r]) => s + r.shots.length, 0), "снимок", "снимка", "снимков")}. <button data-h="drop-lost" style="margin-left:8px">Удалить их</button></div>` : ""}`;
    const kind = this._h("kind"); kind.value = this.kind; this._h("kind-note").textContent = KINDS[this.kind][1]; this._result(); this._paint();
  }

  _card(r) {
    const c = this.cover(r), shots = this._shots(r.id), info = this.photos[r.id] || {}, open = this.open.has(r.id), miss = info.missing || [];
    const state = !shots.length ? ["warn", "Фото нет"] : miss.length ? ["warn", `${plural(shots.length, "фото", "фото", "фото")}. ИИ не хватило: ${miss.length}`] : c.left.length ? ["warn", `${shots.length} фото. Не снято: ${c.left.join(", ")}`] : ["ok", `${shots.length} фото, сняты все стороны${info.done ? ", ИИ разобрал" : ""}`];
    const names = Object.fromEntries([...r.walls.map((_, i) => [`wall${i + 1}`, `Стена ${i + 1}`]), ["ceiling", "Потолок"], ["floor", "Пол"], ["detail", "Деталь"]]);
    return `<div class="room" data-room="${esc(r.id)}"><div class="top"><input type="checkbox" data-h="pick" aria-label="Взять в задание: ${esc(r.name)}" ${this.picked.has(r.id) ? "checked" : ""}>
      <span class="nm">${esc(r.name)}<small class="${state[0]}">${esc(state[1])}</small></span><button data-h="add" data-v="">Загрузить фото</button><button data-h="toggle" aria-expanded="${open}">${open ? "Свернуть" : "Подробно"}</button></div>
      ${open ? `<div class="in">${this.plan.roomPicture(r.id, [...c.has].filter((s) => s?.startsWith("wall")).map((s) => +s.slice(4)))}<div>
        <div class="sides">${c.need.map(([k, t]) => `<button class="side1 ${c.has.has(k) ? "has" : ""}" data-h="add" data-v="${k}" title="Загрузить снимок этой стороны">${t}</button>`).join("")}<button class="side1 free" data-h="add" data-v="detail">+ Деталь крупно</button></div>
        ${c.loose ? `<p class="hint">Без стороны: ${c.loose}. Укажите её под снимком, если знаете: ИИ меньше ошибётся.</p>` : ""}
        ${miss.length ? `<div class="miss" style="margin:0 0 12px">Доснимите, ИИ этого не увидел:<ul>${miss.map((t) => `<li>${esc(t)}</li>`).join("")}</ul></div>` : ""}
        <div class="pics">${shots.map((s, i) => `<figure><button class="im" data-h="zoom" data-v="${s.id}" data-thumb="${s.id}" aria-label="Фото ${i + 1}, показать крупно"></button><div class="bt"><select data-h="side" data-v="${s.id}" aria-label="Сторона на фото ${i + 1}"><option value="">Сторона?</option>${Object.entries(names).map(([k, t]) => `<option value="${k}" ${s.side === k ? "selected" : ""}>${t}</option>`).join("")}</select><button class="x danger" data-h="del" data-v="${s.id}" aria-label="Удалить фото ${i + 1}">Удалить</button></div></figure>`).join("")}</div></div></div>` : ""}</div>`;
  }

  // ---------- снимки ----------
  /** Снимок с сервера: он закрыт входом, поэтому через fetch. */
  async _blob(id) { const res = await this.ctx.fetch(`/api/bms_tablet/photo/${id}`, { cache: "no-store" }); if (!res.ok) throw new Error("Фото не загрузилось"); return res.blob(); }
  async _paint() {
    if (this.painting) { this.again = true; return; } this.painting = true;
    do {
      this.again = false;
      for (const at of this.el.querySelectorAll("[data-thumb]")) {
        const id = at.dataset.thumb;
        if (!this.thumbs.has(id)) try { const img = await createImageBitmap(await this._blob(id)), k = Math.min(1, 360 / img.width), c = document.createElement("canvas"); c.width = img.width * k; c.height = img.height * k; c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); img.close(); this.thumbs.set(id, c.toDataURL("image/jpeg", 0.8)); } catch { continue; }
        if (at.isConnected) at.style.backgroundImage = `url(${this.thumbs.get(id)})`;
      }
    } while (this.again); this.painting = false;
  }

  /** Уменьшаем до 2000 точек: ИИ больше не нужно, а телефонные снимки весят по 10 МБ. */
  async _shrink(file) {
    try {
      const img = await createImageBitmap(file), k = Math.min(1, 2000 / Math.max(img.width, img.height)), c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); img.close();
      return (await new Promise((r) => c.toBlob(r, "image/jpeg", 0.88))) || file;
    } catch { return file; }
  }

  _choose(room, side) {
    const input = document.createElement("input"); input.type = "file"; input.accept = "image/*"; input.multiple = true;
    input.addEventListener("change", () => this._upload(room, side, [...input.files])); input.click();
  }

  async _upload(room, side, files) {
    if (!files.length) return; const bad = [], mine = this.plan.photoRooms().find((r) => r.id === room); this.open.add(room); this.picked?.add(room); this.error = "";
    // номер комнаты должен лежать в Home Assistant, иначе после перезагрузки фото останутся ничьими
    if (!mine.stored) { this.busy = "Сохраняю чертёж…"; this.draw(); await this.plan._save(); if (!this.plan.photoRooms().find((r) => r.id === room)?.stored) { this.busy = ""; this.error = "Чертёж не сохранился, поэтому фото не загружены. Сохраните его на вкладке «План и 3D»."; return this.draw(); } }
    for (const [i, file] of files.entries()) {
      this.busy = `Загружаю ${i + 1} из ${files.length}…`; this.draw();
      try {
        const form = new FormData(); form.append("file", await this._shrink(file), "photo.jpg");
        const res = await this.ctx.fetch(`/api/bms_tablet/photo/${encodeURIComponent(room)}${side ? `?side=${side}` : ""}`, { method: "POST", body: form }), data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.message || `ошибка ${res.status}`); this.photos = data.photos;
      } catch (err) { bad.push(`${file.name}: ${err.message}`); }
    }
    this.busy = ""; this.error = bad.length ? `Не загрузились: ${bad.join("; ")}` : ""; this.draw();
  }

  async _edit(change) { try { this.photos = (await this.ctx.ws("photos", { change })).photos; this.error = ""; } catch (err) { this.error = err?.message || "Не сохранилось"; } this.draw(); }

  // ---------- задание ----------
  /** Фото отмеченных комнат по порядку комнат: номер в задании равен номеру на листе. */
  _order() {
    let n = 0; const side = (s) => (!s ? "сторона не указана" : { ceiling: "потолок", floor: "пол", detail: "деталь" }[s] || `стена ${s.slice(4)}`);
    return this._rooms().filter((r) => this.picked.has(r.id)).flatMap((r) => this._shots(r.id).map((s) => ({ number: ++n, id: s.id, room: r.name, side: s.side, title: `Фото ${n}: ${r.name}, ${side(s.side)}` })));
  }
  async _task() {
    const shots = this._order(), ids = this._rooms().filter((r) => this.picked.has(r.id)).map((r) => r.id), bare = this._rooms().filter((r) => this.picked.has(r.id) && !this._shots(r.id).length);
    if (!ids.length) throw new Error("Отметьте комнаты галочкой"); if (this.kind !== "gear" && bare.length) throw new Error(`Нет фото: ${bare.map((r) => r.name).join(", ")}. Загрузите их или снимите галочку`);
    this.asked = { kind: this.kind, ids, floor: this.plan.floor };
    return { kind: "photos", title: `${KINDS[this.kind][0]}: ${ids.length === 1 ? this._rooms().find((r) => r.id === ids[0]).name : plural(ids.length, "комната", "комнаты", "комнат")}`, text: await this.plan.task(this.kind, ids, shots), photos: shots.map(({ id, title }) => ({ id, title })) };
  }

  async _apply(text) {
    const asked = this.asked || { kind: this.kind, ids: this._rooms().filter((r) => this.picked.has(r.id)).map((r) => r.id), floor: this.plan.floor }; this.plan.floor = asked.floor;
    const got = this.plan.applyAnswer(text, asked.kind, asked.ids); this.done = { kind: asked.kind, lines: got.lines, missing: got.missing, before: got.before };
    if (asked.kind === "check" || asked.kind === "detail") for (const [room, missing] of Object.entries(got.missing)) { try { this.photos = (await this.ctx.ws("photos", { change: { action: "result", room, missing } })).photos; } catch { /* список останется в отчёте ниже */ } if (missing.length) this.open.add(room); }
    this.draw(); this._h("result").scrollIntoView({ block: "nearest" });
  }

  _result() {
    const d = this.done, at = this._h("result"); if (!d) { at.innerHTML = ""; return; }
    const names = Object.fromEntries(this.plan.photoRooms().map((r) => [r.id, r.name])), miss = Object.entries(d.missing).filter(([, l]) => l.length);
    at.innerHTML = `<div class="done ${miss.length ? "warn" : ""}">${d.lines.map((t) => `<div>${esc(t)}</div>`).join("")}
      ${miss.length ? `<div style="margin-top:6px">Нужно доснять:</div><ul style="margin:4px 0 0;padding-left:18px">${miss.map(([id, l]) => `<li>${esc(names[id] || "")}: ${l.map(esc).join("; ")}</li>`).join("")}</ul>` : d.kind === "check" ? "<div>Фото хватает, можно собирать комнаты.</div>" : ""}
      ${d.kind === "check" ? "" : `<div class="acts" style="margin-top:12px;display:flex;flex-wrap:wrap;gap:8px"><button data-h="see" data-v="3d" class="primary">Показать в 3D</button><button data-h="see" data-v="2d">Открыть чертёж</button><button data-h="keep" ${this.plan.dirty ? "" : "disabled"}>${this.plan.dirty ? "Сохранить" : "Сохранено"}</button><button data-h="undo">Вернуть как было</button></div>`}</div>`;
  }

  /** Листы для чата: по четыре фото с подписями, чтобы номера не потерялись. */
  async _sheets() {
    const shots = this._order(); if (!shots.length) throw new Error("У отмеченных комнат нет фото");
    const pages = Math.ceil(shots.length / 4), W = 1000, H = 750, cap = 44;
    for (let p = 0; p < pages; p++) {
      const part = shots.slice(p * 4, p * 4 + 4), c = document.createElement("canvas"), rows = Math.ceil(part.length / 2); c.width = part.length > 1 ? W * 2 : W; c.height = rows * (H + cap); const g = c.getContext("2d"); g.fillStyle = "#15171a"; g.fillRect(0, 0, c.width, c.height); g.font = "600 26px Roboto, Arial, sans-serif"; g.fillStyle = "#fff";
      for (const [i, s] of part.entries()) { const img = await createImageBitmap(await this._blob(s.id)), k = Math.min((W - 8) / img.width, H / img.height), x = (i % 2) * W, y = Math.floor(i / 2) * (H + cap); g.fillText(s.title, x + 12, y + 31, W - 24); g.drawImage(img, x + (W - img.width * k) / 2, y + cap + (H - img.height * k) / 2, img.width * k, img.height * k); img.close(); }
      const a = document.createElement("a"); a.href = URL.createObjectURL(await new Promise((r) => c.toBlob(r, "image/jpeg", 0.88))); a.download = `foto-komnat-${p + 1}.jpg`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 20000);
      this.box.say("copy", `Скачиваю лист ${p + 1} из ${pages}…`); await new Promise((r) => setTimeout(r, 350));
    }
    this.box.say("copy", `Скачано листов: ${pages}. На каждом до 4 фото с номерами.`);
  }

  // ---------- нажатия ----------
  async _click(e) {
    const big = e.target.closest(".big"); if (big) { URL.revokeObjectURL(big.querySelector("img").src); return big.remove(); }
    const b = e.target.closest("[data-h]"); if (!b || b.tagName !== "BUTTON") return; e.stopPropagation();
    const act = b.dataset.h, v = b.dataset.v, room = b.closest("[data-room]")?.dataset.room;
    if (act === "to-plan") this.ctx.openPlan("2d");
    else if (act === "floor") { this.plan.floor = +v; this.picked = null; this.draw(); }
    else if (act === "toggle") { if (!this.open.delete(room)) this.open.add(room); this.draw(); }
    else if (act === "add") this._choose(room, v);
    else if (act === "del") { if (window.confirm("Удалить это фото? Вернуть его будет нельзя.")) { this.thumbs.delete(v); this._edit({ action: "delete", room, id: v }); } }
    else if (act === "drop-lost") { const all = this.plan.photoRooms(), ids = Object.keys(this.photos).filter((id) => !all.some((r) => r.id === id)); if (window.confirm("Удалить фото комнат, которых нет на чертеже? Вернуть их будет нельзя.")) for (const id of ids) await this._edit({ action: "clear", room: id }); }
    else if (act === "zoom") { try { const url = URL.createObjectURL(await this._blob(v)); this.el.insertAdjacentHTML("beforeend", `<button class="big" aria-label="Закрыть фото"><img alt="Фото крупно" src="${url}"></button>`); this.el.lastElementChild.focus(); } catch (err) { this.error = err.message; this.draw(); } }
    else if (act === "sheets") this._sheets().catch((err) => this.box.say("error", err.message));
    else if (act === "see") this.ctx.openPlan(v);
    else if (act === "keep") { await this.plan._save(); this.draw(); }
    else if (act === "undo") { this.plan.backTo(JSON.parse(this.done.before), "Вернули чертёж, каким он был до ответа ИИ"); this.done = null; this.draw(); }
  }
  _change(e) {
    const t = e.target, act = t.dataset.h, room = t.closest("[data-room]")?.dataset.room;
    if (act === "pick") { if (t.checked) this.picked.add(room); else this.picked.delete(room); }
    else if (act === "side") this._edit({ action: "side", room, id: t.dataset.v, side: t.value });
    else if (act === "kind") { this.kind = t.value; this.asked = null; this._h("kind-note").textContent = KINDS[this.kind][1]; }
    else return; e.stopPropagation();
  }
}
