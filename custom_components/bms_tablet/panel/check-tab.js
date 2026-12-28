/** «Сверка с чертежом»: что есть в Home Assistant и чего нет на плане, и наоборот. Считает plan-check.js, без ИИ. */
const VERSION = new URL(import.meta.url).search;
const { copyText, esc } = await import(`./ai-box.js${VERSION}`);
const { rolesOf } = await import(`./plan-check.js${VERSION}`);
const { describeFix } = await import(`./fixtures.js${VERSION}`);

const STYLE = `
.ck{border:1px solid var(--divider-color);border-radius:16px;background:var(--card-background-color);padding:16px 18px;margin-bottom:20px}
.ck h2{font-size:18px;font-weight:500;margin:0 0 4px}.ck .hint{margin:4px 0 10px}.ck .sum{display:flex;flex-wrap:wrap;gap:6px 22px;margin:8px 0 12px;font-size:14px}.ck .sum b{font-size:18px;font-weight:600;margin-right:6px}
.ck .acts{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.ck details{border-top:1px solid var(--divider-color)}.ck summary{cursor:pointer;padding:11px 0;font-size:15px}.ck summary small{opacity:.7;margin-left:8px;font-size:13px}
.ck .two{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(320px,100%),1fr));gap:6px 28px;padding:0 0 14px}.ck h4{margin:6px 0 4px;font-size:13px;font-weight:500;opacity:.75}
.ck .ln{display:flex;align-items:center;gap:10px;padding:7px 0;border-bottom:1px solid var(--divider-color);font-size:14px}.ck .ln:last-child{border:0}.ck .ln>span{flex:1;min-width:0;overflow-wrap:anywhere}.ck .ln small{display:block;opacity:.65;font-size:12px}
.ck .ln select{max-width:210px;padding:7px 9px;font-size:13px}.ck .ln button{padding:7px 12px;font-size:13px}
`;

export class CheckTab {
  /** ctx: {plan: PlanEditor, openPlan(view), rerender()} */
  constructor(ctx) {
    this.ctx = ctx; this.open = new Set(); this.say = ""; this.shown = false;
    this.el = document.createElement("div"); this.el.className = "ck";
    this.el.addEventListener("click", (e) => { const b = e.target.closest("[data-k]"); if (b?.tagName === "BUTTON") { e.stopPropagation(); this._act(b.dataset.k, b.dataset.r, b.dataset.v); } });
    this.el.addEventListener("change", (e) => { if (e.target.dataset.k === "tie") { e.stopPropagation(); const { r, v } = e.target.dataset, t = this.res.rooms[r].plan[v]; if (e.target.value) this._tie([{ thing: t, e: e.target.value }]); } });
    this.el.addEventListener("toggle", (e) => { const r = e.target.dataset?.room; if (r) this.open[e.target.open ? "add" : "delete"](r); }, true);
  }

  draw() {
    const p = this.ctx.plan;
    if (!p.plan.floors.some((f) => f.rooms.length)) { this.el.innerHTML = `<style>${STYLE}</style><h2>Сверка с чертежом</h2><p class="hint">Чертежа ещё нет. Когда он появится, здесь будет видно, каких приборов не хватает в Home Assistant, а каких на чертеже.</p><button data-k="plan">Открыть «План и 3D»</button>`; return; }
    const res = (this.res = p.compare()), t = res.total, list = res.rooms.map((r, i) => [r, i]).filter(([r]) => r.plan.length || r.ha.length), all = list.slice(0, this.shown ? undefined : 6);
    this.el.innerHTML = `<style>${STYLE}</style><h2>Сверка с чертежом</h2>
      <p class="hint">Программа сама сравнивает устройства Home Assistant с тем, что нарисовано: свет, шторы, климат, датчики, технику. Обычные розетки и выключатели не считаются.</p>
      <div class="sum"><span><b>${t.linked}</b>связано</span><span><b>${t.plan}</b>на чертеже есть, в Home Assistant нет</span><span><b>${t.ha}</b>в Home Assistant есть, на чертеже нет</span></div>
      <div class="acts">${t.sure ? `<button data-k="sure" class="primary">Связать совпавшие: ${t.sure}</button>` : ""}<button data-k="copy">Скопировать список</button>${p.dirty ? `<button data-k="save">Сохранить чертёж</button>` : ""}<span class="hint" style="margin:0" role="status">${esc(this.say)}</span></div>
      <div style="margin-top:12px">${all.map(([r, i]) => this._room(r, i)).join("") || `<p class="hint">Всё сходится.</p>`}</div>
      ${list.length > all.length ? `<button data-k="more" style="margin-top:8px">Показать ещё ${list.length - all.length}</button>` : ""}
      ${res.homeless.length ? `<p class="hint" style="margin-top:12px">Зоны без комнаты на чертеже: ${[...new Set(res.homeless.map((e) => e.area.name))].map(esc).join(", ")}. Привяжите зону к комнате на вкладке «План и 3D».</p>` : ""}`;
  }

  _room(r, i) {
    const key = `${r.floor}:${r.ri}`, twin = new Map(r.pairs.map((p) => [p.thing, p.e])), free = [...r.ha, ...r.added.map((e) => ({ ...e, moved: true }))];
    return `<details data-room="${key}" ${this.open.has(key) ? "open" : ""}><summary>${esc(r.name)}<small>${[r.plan.length && `нет в Home Assistant: ${r.plan.length}`, r.ha.length && `нет на чертеже: ${r.ha.length}`].filter(Boolean).join(", ")}</small></summary><div class="two">
      ${r.plan.length ? `<div><h4>Есть на чертеже, нет в Home Assistant</h4>${r.area ? "" : `<p class="hint">Комната не привязана к зоне Home Assistant.</p>`}${r.plan.map((t, n) => { const fits = free.filter((e) => rolesOf(t).includes(e.role)), like = twin.get(t); return `<div class="ln"><span>${esc(t.title)}${t.kind === "fix" ? `<small>${esc(describeFix(t.it))}</small>` : ""}</span>${fits.length ? `<select data-k="tie" data-r="${i}" data-v="${n}" aria-label="Связать: ${esc(t.title)}"><option value="">Связать с…</option>${fits.map((e) => `<option value="${esc(e.id)}">${esc(e.name)}${e.id === like?.id ? ", похоже" : ""}</option>`).join("")}</select>` : ""}</div>`; }).join("")}</div>` : ""}
      ${r.ha.length ? `<div><h4>Есть в Home Assistant, нет на чертеже</h4>${r.ha.map((e, n) => `<div class="ln"><span>${esc(e.name)}<small>${esc(e.id)}</small></span><button data-k="put" data-r="${i}" data-v="${n}">Поставить</button></div>`).join("")}<div class="acts" style="padding-top:8px"><button data-k="put-all" data-r="${i}">Поставить все в комнату</button></div></div>` : ""}</div></details>`;
  }

  _tie(pairs) { this.ctx.plan.tie(pairs); this.say = `Связано: ${pairs.length}. Сохраните чертёж.`; this.draw(); }

  async _act(k, r, v) {
    const p = this.ctx.plan, room = this.res?.rooms[r];
    if (k === "plan") return this.ctx.openPlan("2d");
    if (k === "more") this.shown = true;
    else if (k === "sure") return this._tie(this.res.rooms.flatMap((x) => x.pairs.filter((q) => q.sure)));
    else if (k === "copy") this.say = (await copyText(p.compareText(this.res), this.el)) ? "Список скопирован." : "Браузер не дал скопировать.";
    else if (k === "save") { await p._save(); this.say = p.note; }
    else if (k === "put" || k === "put-all") { const list = k === "put" ? [room.ha[v]] : room.ha, left = p.put(list); this.say = left ? `Не поместилось: ${left}.` : "Поставлено. Проверьте места на чертеже и сохраните."; }
    this.draw();
  }
}
