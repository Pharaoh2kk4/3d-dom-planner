/** «Сверка с чертежом»: что есть в Home Assistant и чего нет на плане, и наоборот. Считает plan-check.js, без ИИ. */
const VERSION = new URL(import.meta.url).search;
const { copyText, esc } = await import(`./ai-box.js${VERSION}`);
const { fits, keyOf, rolesOf } = await import(`./plan-check.js${VERSION}`);
const { describeFix } = await import(`./fixtures.js${VERSION}`);

const STYLE = `
.ck{border:1px solid var(--divider-color);border-radius:16px;background:var(--card-background-color);padding:16px 18px;margin-bottom:20px}
.ck h2{font-size:18px;font-weight:500;margin:0 0 4px}.ck .hint{margin:4px 0 10px}.ck .sum{display:flex;flex-wrap:wrap;gap:6px 22px;margin:8px 0 12px;font-size:14px}.ck .sum b{font-size:18px;font-weight:600;margin-right:6px}
.ck .acts{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.ck details{border-top:1px solid var(--divider-color)}.ck summary{cursor:pointer;padding:11px 0;font-size:15px}.ck summary small{opacity:.7;margin-left:8px;font-size:13px}
.ck .list{padding:0 0 12px}.ck .ln{display:grid;grid-template-columns:12px minmax(0,1fr) minmax(0,1fr) 262px;gap:4px 12px;align-items:center;padding:7px 0;border-top:1px solid var(--divider-color);font-size:14px;overflow-wrap:anywhere}
.ck .ln small{display:block;opacity:.65;font-size:12px}.ck .ln .acts{gap:6px;justify-content:flex-end}.ck .ln button{padding:7px 11px;font-size:13px}.ck .ln select{width:100%;min-width:0;padding:7px 9px;font-size:13px}.ck .ln .none{font-size:13px;opacity:.65}
.ck .ln [data-role=checked]{grid-column:2/-1;margin:0;font-size:12px}.ck .ln [data-role=checked]:empty{display:none}
.ck i.d{display:inline-block;width:11px;height:11px;border-radius:50%;background:var(--dot)}
.ck summary .cnt{display:inline-flex;gap:12px;margin-left:12px;font-size:13px;vertical-align:middle}.ck summary .cnt span{display:inline-flex;align-items:center;gap:5px;opacity:.9}.ck summary i.d{width:9px;height:9px}
.ck .key{position:sticky;bottom:-80px;display:flex;flex-wrap:wrap;gap:6px 18px;margin:12px -18px -16px;padding:11px 18px;border-top:1px solid var(--divider-color);border-radius:0 0 16px 16px;background:var(--card-background-color);font-size:13px}.ck .key span{display:inline-flex;align-items:center;gap:7px}
@media (max-width:760px){.ck .key{position:static}.ck .ln{grid-template-columns:12px minmax(0,1fr)}.ck .ln>*{grid-column:2}.ck .ln>i.d{grid-column:1}.ck .ln .acts{justify-content:flex-start;margin-top:3px}.ck summary .cnt{margin-left:8px;gap:9px}}
`;

/** Что значит цвет точки: порядок и подписи общие для строк, счёта в комнате и расшифровки внизу. */
const TONES = {
  ok: ["#37c58e", "связан и работает"], look: ["#f5d547", "связан сам, проверьте"], none: ["#f0883e", "на чертеже есть, прибор не выбран"],
  extra: ["#4aa3f0", "в Home Assistant есть, на чертеже нет"], mute: ["#8b929c", "не отвечает или снят с планшета"], lost: ["#e5484d", "удалён из Home Assistant"],
};
const dot = (tone) => `<i class="d" style="--dot:${TONES[tone][0]}" title="${TONES[tone][1]}"></i>`;
/** Порядок в списке: свет, шторы и двери, климат, техника, датчики. От связи он не зависит, строки не прыгают. */
const ORDER = ["light", "cover", "ac", "floor", "convector", "radiator", "fan", "tv", "media", "other", "camera"], rank = (role) => { const n = ORDER.indexOf(role); return n < 0 ? 50 : n; };

export class CheckTab {
  /** ctx: {plan: PlanEditor, openPlan(view), rerender()} */
  constructor(ctx) {
    this.ctx = ctx; this.open = new Set(); this.say = ""; this.shown = false;
    this.keep = new Set();  // вещи, у которых связь сняли здесь: из списка они не уходят
    this.fresh = new Set(); // связано кнопкой, человек ещё не проверил
    this.no = new Set();    // «Не связан» выбрали руками: быстрая привязка такое не трогает
    this.el = document.createElement("div"); this.el.className = "ck"; ctx.plan.beside = this.el;
    this.el.addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return; e.stopPropagation();
      if (b.dataset.p === "probe") return this.ctx.plan._probe(b.dataset.v); if (b.dataset.k) this._act(b.dataset.k, b.dataset.r, b.dataset.v);
    });
    this.el.addEventListener("change", (e) => { const { k, r, v } = e.target.dataset; if (!["tie", "swap", "swap-gone"].includes(k)) return; e.stopPropagation(); const room = this.res.rooms[r]; if (k === "tie") this._choose(room, v, e.target.value); else this._swap((k === "swap" ? room.added : room.gone)[v], e.target.value); });
    this.el.addEventListener("toggle", (e) => { const r = e.target.dataset?.room; if (r) this.open[e.target.open ? "add" : "delete"](r); }, true);
  }

  /** Новые состояния из Home Assistant: меняются только подписи, выбор не сбивается. */
  hear() { if (this.el.isConnected) this.timer ||= setTimeout(() => { this.timer = 0; if (!this.el.isConnected) return;
    const at = this.el.getRootNode().activeElement; if (this.res && this._quiet() !== this.quiet && !(at?.tagName === "SELECT" && this.el.contains(at))) this.draw(); else this.ctx.plan._paintLive(); }, 200); }
  /** Кто сейчас не отвечает: от этого зависит цвет точки. */
  _quiet() { const s = this.ctx.plan.states; return this.res.all.filter((e) => s[e.id]?.state === "unavailable").map((e) => e.id).join(); }

  draw() {
    const p = this.ctx.plan, at = this.el.getRootNode().activeElement, back = this.el.contains(at) ? at.dataset.row : null;
    if (!p.plan.floors.some((f) => f.rooms.length)) { this.el.innerHTML = `<style>${STYLE}</style><h2>Сверка с чертежом</h2><p class="hint">Чертежа ещё нет. Когда он появится, здесь будет видно, каких приборов не хватает в Home Assistant, а каких на чертеже.</p><button data-k="plan">Открыть «План и 3D»</button>`; return; }
    const res = (this.res = p.compare(this.keep)), t = res.total, sure = this._sure().length, list = res.rooms.map((r, i) => [r, i]).filter(([r]) => r.things.length || r.ha.length || r.gone.length || r.added.length), all = list.slice(0, this.shown ? undefined : 12);
    this.el.innerHTML = `<style>${STYLE}</style><h2>Сверка с чертежом</h2>
      <p class="hint">Программа сама сравнивает устройства Home Assistant с тем, что нарисовано: свет, шторы, климат, датчики, технику. Прибор у каждой строки можно выбрать или поменять, внизу сказано, что значит цвет. Обычные розетки и выключатели не считаются.</p>
      <div class="sum"><span><b>${t.linked}</b>связано</span><span><b>${t.plan}</b>на чертеже есть, в Home Assistant нет</span><span><b>${t.ha}</b>в Home Assistant есть, на чертеже нет</span></div>
      <div class="acts">${sure ? `<button data-k="sure" class="primary">Связать совпавшие: ${sure}</button>` : ""}<button data-k="copy">Скопировать список</button>${p.dirty ? `<button data-k="save">Сохранить чертёж</button>` : ""}<span class="hint" style="margin:0" role="status">${esc(this.say)}</span></div>
      <div style="margin-top:12px">${all.map(([r, i]) => this._room(r, i)).join("") || `<p class="hint">Сверять пока нечего.</p>`}</div>
      ${list.length > all.length ? `<button data-k="more" style="margin-top:8px">Показать ещё ${list.length - all.length}</button>` : ""}
      ${res.homeless.length ? `<p class="hint" style="margin-top:12px">Зоны без комнаты на чертеже: ${[...new Set(res.homeless.map((e) => e.area.name))].map(esc).join(", ")}. Привяжите зону к комнате на вкладке «План и 3D».</p>` : ""}
      ${list.length ? `<div class="key">${Object.entries(TONES).map(([k, [, text]]) => `<span>${dot(k)}${text}</span>`).join("")}</div>` : ""}`;
    this.quiet = this._quiet(); p._paintLive(); if (back) [...this.el.querySelectorAll("[data-row]")].find((o) => o.dataset.row === back)?.focus({ preventScroll: true });
  }

  /** Приборы для выбора: сначала зона этой комнаты, у занятых сказано, чем они заняты. */
  _options(t, r, like) {
    const { all, busy } = this.res, icons = new Set(this.res.rooms.flatMap((x) => x.added.map((e) => e.id))), zones = new Map();
    for (const e of all) if (e.role !== "hidden" && (e.id === t.id || fits(t, e))) zones.set(e.area, [...(zones.get(e.area) || []), e]);
    const note = (e) => (e.id === t.id ? "" : busy.has(e.id) ? `, сейчас: ${busy.get(e.id).title}` : e.id === like?.id ? ", похоже" : icons.has(e.id) ? ", стоит отдельным значком" : "");
    return [...zones].sort(([a], [b]) => (b.area_id === r.area) - (a.area_id === r.area)).map(([a, list]) => `<optgroup label="${esc(a.name)}">${list.map((e) => `<option value="${esc(e.id)}" ${e.id === t.id ? "selected" : ""}>${esc(e.name + note(e))}</option>`).join("")}</optgroup>`).join("");
  }

  _sure() { return this.res.rooms.flatMap((r) => r.pairs.filter((q) => q.sure && !this.no.has(keyOf(q.thing))).map((q) => ({ ...q, r }))); }

  /** Строка списка: точка, имя с подписью, выбор прибора, кнопки. id - прибор, чьё состояние показать. */
  _line(tone, title, notes, pick, acts, id = "") {
    return `<div class="ln">${dot(tone)}<span${id ? ` title="${esc(id)}"` : ""}>${esc(title)}<small>${[...notes.filter(Boolean).map(esc), id && `<span data-live="${esc(id)}"></span>`].filter(Boolean).join(" · ")}</small></span><div>${pick}</div><div class="acts">${id ? `<button data-p="probe" data-v="${esc(id)}" hidden></button>` : ""}${acts}</div>${id ? `<span class="hint" role="status" data-role="checked"></span>` : ""}</div>`;
  }
  _tone(e) { return e.off || this.ctx.plan.states[e.id]?.state === "unavailable" ? "mute" : "ok"; }

  /** Вещь чертежа: светильник, штора, кондиционер, техника. */
  _thing(t, n, r, i, like) {
    const options = this._options(t, r, like), id = keyOf(t), tone = t.lost ? "lost" : !t.id ? "none" : this.fresh.has(id) ? "look" : t.e ? this._tone(t.e) : "ok";
    const pick = options || t.id ? `<select data-k="tie" data-r="${i}" data-v="${n}" data-row="${esc(id)}" aria-label="Прибор: ${esc(t.title)}"><option value="">Не выбран</option>${t.lost ? `<option value="${esc(t.lost)}" selected>Удалён, выберите замену</option>` : ""}${options}</select>` : `<span class="none">Подходящих приборов нет</span>`;
    return { tone, role: t.e?.role || rolesOf(t)[0] || "other", html: this._line(tone, t.title, [t.kind === "fix" && describeFix(t.it), t.lost, t.e?.off && "снят с планшета"], pick, `${tone === "look" ? `<button data-k="right" data-v="${esc(id)}">Верно</button>` : ""}<button data-k="show" data-r="${i}" data-v="${n}">Показать</button>`, t.lost ? "" : t.id) };
  }

  /** Прибор стоит на чертеже своим значком. gone - из Home Assistant его уже удалили. */
  _icon(e, n, i, r, gone = false) {
    const kind = e.id.split(".")[0], same = this.res.all.filter((x) => x.id === e.id || ((gone ? x.id.split(".")[0] === kind : x.role === e.role) && !this.res.busy.has(x.id) && x.kind !== "device")), tone = gone ? "lost" : this._tone(e);
    const pick = `<select data-k="${gone ? "swap-gone" : "swap"}" data-r="${i}" data-v="${n}" data-row="icon:${esc(e.id)}" aria-label="Прибор на этом месте: ${esc(e.name)}">${gone ? `<option value="${esc(e.id)}" selected>Удалён, выберите замену</option>` : ""}${same.map((x) => `<option value="${esc(x.id)}" ${x.id === e.id ? "selected" : ""}>${esc(x.area.area_id === r.area ? x.name : `${x.name}, ${x.area.name}`)}</option>`).join("")}<option value="">Убрать с чертежа</option></select>`;
    return { tone, role: e.role || (kind === "climate" ? "ac" : kind === "media_player" ? "tv" : ORDER.includes(kind) ? kind : ""), html: this._line(tone, e.name, [gone && e.name !== e.id && e.id], pick, `<button data-k="see" data-v="${esc(e.id)}">Показать</button>`, gone ? "" : e.id) };
  }

  /** Все устройства комнаты одним списком. */
  _room(r, i) {
    const key = `${r.floor}:${r.ri}`, like = new Map(r.pairs.map((p) => [`${p.thing.kind}:${p.thing.key}:${p.thing.slot}`, p.e]));
    const rows = [...r.things.map((t, n) => this._thing(t, n, r, i, like.get(`${t.kind}:${t.key}:${t.slot}`))), ...r.added.map((e, n) => this._icon(e, n, i, r)), ...r.gone.map((e, n) => this._icon(e, n, i, r, true)),
      ...r.ha.map((e, n) => ({ tone: "extra", role: e.role, html: this._line("extra", e.name, [], `<span class="none">Нет на чертеже</span>`, `<button data-k="put" data-r="${i}" data-v="${n}">Поставить</button>`, e.id) }))].sort((a, b) => rank(a.role) - rank(b.role));
    const count = Object.keys(TONES).map((k) => [k, rows.filter((x) => x.tone === k).length]).filter(([, n]) => n);
    return `<details data-room="${key}" ${this.open.has(key) ? "open" : ""}><summary>${esc(r.name)}<span class="cnt">${count.map(([k, n]) => `<span title="${TONES[k][1]}">${dot(k)}${n}</span>`).join("")}</span></summary><div class="list">
      ${r.area || r.ri < 0 ? "" : `<p class="hint">Комната не привязана к зоне Home Assistant.</p>`}${rows.map((x) => x.html).join("")}
      ${r.ha.length > 1 ? `<div class="acts" style="padding-top:10px"><button data-k="put-all" data-r="${i}">${r.ri < 0 ? "Поставить все рядом с домом" : `Поставить на чертёж все, которых нет: ${r.ha.length}`}</button></div>` : ""}</div></details>`;
  }

  /** Прибор выбран руками. */
  _choose(r, v, id) {
    const t = r.things[v], had = this.res.busy.get(id), e = this.res.all.find((x) => x.id === id); this.fresh.delete(keyOf(t)); this.keep.add(keyOf(t)); this.no[id ? "delete" : "add"](keyOf(t));
    if (had) { this.keep.add(keyOf(had)); this.fresh.delete(keyOf(had)); }
    this.ctx.plan.tie([{ thing: t, e: id || null }]);
    this.say = !id ? `«${t.title}»: связь снята. Сохраните чертёж.` : `«${t.title}» теперь «${e?.name || id}»${had ? `, у «${had.title}» связи больше нет` : ""}. Сохраните чертёж.`; this.draw();
  }
  _swap(row, id) { this.ctx.plan.swap(row, id); this.say = id ? `На месте «${row.name}» теперь другой прибор. Сохраните чертёж.` : `«${row.name}» убран с чертежа. Сохраните чертёж.`; this.draw(); }

  /** Быстрая привязка: связанное остаётся в списке с пометкой, комнаты раскрываются для проверки. */
  _quick() {
    const pairs = this._sure();
    for (const { r, thing } of pairs) { this.open.add(`${r.floor}:${r.ri}`); this.fresh.add(keyOf(thing)); }
    this.ctx.plan.tie(pairs); this.say = `Связано: ${pairs.length}. Проверьте отмеченные строки и сохраните чертёж.`; this.draw();
  }

  async _act(k, r, v) {
    const p = this.ctx.plan, room = this.res?.rooms[r];
    if (k === "plan") return this.ctx.openPlan("2d");
    if (k === "see") { this.ctx.openPlan("2d"); return p.see(v); }
    if (k === "show") { const t = room.things[v]; this.ctx.openPlan("2d"); return p._goto({ ...t, at: t.it }); }
    if (k === "right") this.fresh.delete(v);
    else if (k === "more") this.shown = true;
    else if (k === "sure") return this._quick();
    else if (k === "copy") this.say = (await copyText(p.compareText(this.res), this.el)) ? "Список скопирован." : "Браузер не дал скопировать.";
    else if (k === "save") { await p._save(); this.say = p.note; }
    else if (k === "put" || k === "put-all") { const list = k === "put" ? [room.ha[v]] : room.ha, left = p.put(list); this.say = left ? `Не поместилось: ${left}.` : "Поставлено. Проверьте места на чертеже и сохраните."; }
    this.draw();
  }
}
