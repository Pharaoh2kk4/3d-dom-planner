/**
 * Сверка: что заложено на чертеже и что заведено в Home Assistant. Без ИИ, только расчёт.
 * Монтажник видит по комнатам, чего не хватает в Home Assistant, что добавили после согласования и чего поэтому
 * нет на чертеже, и какие пары уже можно связать.
 */
const VERSION = new URL(import.meta.url).search;
const { FIXTURES, expected, fixName } = await import(`./fixtures.js${VERSION}`);
const { callOf } = await import(`./catalog.js${VERSION}`);
const { modelFor } = await import(`./furniture.js${VERSION}`);
const { canBe } = await import(`./plan-link.js${VERSION}`);
const G = await import(`./plan-geo.js${VERSION}`);

/** Техника из мебели, которую в умном доме обычно тоже ждут в Home Assistant. */
const TECH = { tv: ["tv", "media"], ac: ["ac"] };
export const rolesOf = (t) => (t.slot === "motor" ? ["cover"] : t.kind === "fix" ? FIXTURES[t.it.type].roles : TECH[t.it.type] || []);

/** Можно ли связать вещь с прибором вручную. Технику часто включают через умную розетку, поэтому ей годится и реле. */
export const fits = (t, e) => rolesOf(t).includes(e.role) || (t.kind === "item" && t.slot !== "motor" && canBe(e));
export const keyOf = (t) => [t.floor, t.kind, t.key, t.it.type, t.slot].join(":");

/**
 * Вещи чертежа, у которых бывает прибор: [{kind, key, floor, it, room, title, slot, wait}]. slot - поле связи: entity или motor.
 * wait - проект ждёт её в Home Assistant. Остальные попадают сюда, только если уже связаны или названы в keep.
 */
export function things(plan, keep = new Set()) {
  return plan.floors.flatMap((f, floor) => [
    ...(f.fixtures || []).map((it, key) => ({ kind: "fix", key, floor, it, slot: "entity", title: fixName(it), wait: expected(it, f.fixtures) })),
    ...f.items.flatMap((it, key) => [{ kind: "item", key, floor, it, slot: "entity", title: callOf(it), wait: !!TECH[it.type] }, { kind: "item", key, floor, it, slot: "motor", title: `${{ door: "Дверь", window: "Окно" }[it.type] || callOf(it)}: мотор`, wait: false }]),
  ].filter((t) => t.wait || t.it[t.slot] || keep.has(keyOf(t))).map((t) => ({ ...t, room: G.roomAt(f.rooms, t.it.x, t.it.y) })));
}

const words = (v) => String(v || "").toLowerCase().replace(/ё/g, "е").split(/[^a-zа-я0-9]+/).filter((w) => w.length > 2).map((w) => w.slice(0, 5));
const EMPTY = new Set(["свет", "лампа", "ламп", "групп", "комна", "для", "под", "над"].map((w) => w.slice(0, 5)));
/** Насколько прибор похож на вещь с чертежа: 0 - не подходит совсем. */
export function likeness(t, e, roomName = "") {
  if (!rolesOf(t).includes(e.role)) return 0;
  let v = 1; const F = t.kind === "fix" ? FIXTURES[t.it.type] : null, model = modelFor(e.name, e.role);
  if (F && model === F.model) v += e.role === "light" && model === "lamp" ? 0.5 : 2;
  else if (F && e.role === "light" && model !== "lamp") v -= 0.6; // назван другим видом света
  const skip = new Set([...EMPTY, ...words(roomName)]), mine = new Set([...words(t.it.name), ...words(F?.title || t.title)].filter((w) => !skip.has(w)));
  v += 2 * [...new Set(words(e.name))].filter((w) => mine.has(w)).length;
  if (t.it.type === "tulle" !== /тюл|tulle|sheer/i.test(e.name) && rolesOf(t).includes("cover")) v -= 0.8;
  if (t.it.group && new RegExp(`(^|[^0-9])${t.it.group.replace(/\W/g, "")}([^0-9]|$)`).test(e.name)) v += 1.5;
  return Math.max(0.1, v);
}

/** Пары «вещь - прибор» внутри одной комнаты. sure - других вариантов нет или имя совпало явно. */
export function pairs(things, list, roomName = "") {
  const all = things.flatMap((t) => list.map((e) => ({ t, e, v: likeness(t, e, roomName) }))).filter((p) => p.v > 0).sort((a, b) => b.v - a.v), out = [], busy = new Set();
  for (const p of all) {
    if (busy.has(p.t) || busy.has(p.e)) continue; busy.add(p.t); busy.add(p.e);
    const rivals = all.filter((q) => q !== p && (q.t === p.t) !== (q.e === p.e)), best = Math.max(0, ...rivals.map((q) => q.v));
    const model = modelFor(p.e.name, p.e.role), other = p.e.role === "light" && p.t.kind === "fix" && !["lamp", FIXTURES[p.t.it.type].model].includes(model); // назван другим видом света: само не свяжется
    out.push({ thing: p.t, e: p.e, sure: !other && (!rivals.length ? p.v >= 1 : p.v >= 3 && p.v - best >= 1) });
  }
  return out;
}

/**
 * survey - сводка из plan-link.js, names(floor, ri) - имя комнаты, yard(e) - прибор двора: комнаты у него не бывает.
 * Возвращает {rooms: [{floor, ri, name, area, things, linked, added, plan, gone, ha, pairs}], homeless: приборы зон, которых нет на плане, all, busy, total}.
 * things - все вещи комнаты со связью и без: из списка они не пропадают. all - все приборы дома, busy - какой вещью занят прибор.
 * plan - вещи чертежа без прибора, в том числе те, чей прибор из Home Assistant удалили (lost - его номер).
 * gone - значки таких удалённых приборов. ri = -1 - всё, что стоит вне комнат: двор, фасад, забор.
 */
export function compare(plan, survey, names, yard = () => false, keep = new Set()) {
  const dead = new Map((survey.lost || []).map((l) => [l.id, l])), known = new Map([...survey.free, ...survey.linked, ...(survey.off || [])].map((e) => [e.id, e])),
    list = things(plan, keep).map((t) => { const id = t.it[t.slot]; return { ...t, id: id || null, e: known.get(id) || null, ...(dead.has(id) ? { lost: id } : {}) }; }), want = list.filter((t) => t.lost || (t.wait && !t.id)), told = new Set(want.map((t) => t.lost).filter(Boolean));
  const drawn = new Set(plan.floors.flatMap((f) => f.rooms.map((r) => r.area_id).filter(Boolean))), homeless = survey.free.filter((e) => !drawn.has(e.area.area_id)), outer = homeless.filter(yard), first = plan.floors.findIndex((f) => f.name !== "Подвал" && f.rooms.length);
  const rooms = plan.floors.flatMap((f, floor) => [...f.rooms.keys(), -1].map((ri) => {
    const r = f.rooms[ri], here = (l) => l.floor === floor && G.roomAt(f.rooms, l.at.x, l.at.y) === ri, name = r ? names(floor, ri) : plan.floors.length > 1 ? `Двор и вне комнат, ${f.name}` : "Двор и вне комнат";
    const open = want.filter((t) => t.floor === floor && t.room === ri), ha = r ? (r.area_id ? survey.free.filter((e) => e.area.area_id === r.area_id) : []) : floor === first ? outer : [];
    const linked = survey.linked.filter(here), added = linked.filter((l) => l.kind === "device"), gone = [...dead.values()].filter((l) => here(l) && !told.has(l.id));
    return { floor, ri, name, area: r?.area_id || null, things: list.filter((t) => t.floor === floor && t.room === ri), linked, added, plan: open, gone, ha, pairs: pairs(open, [...ha, ...added], name) };
  })).filter((r) => r.ri >= 0 || r.things.length || r.ha.length || r.gone.length), sum = (get) => rooms.reduce((s, r) => s + get(r).length, 0);
  return { rooms, homeless: homeless.filter((e) => first < 0 || !outer.includes(e)), all: [...known.values()], busy: new Map(list.filter((t) => t.e).map((t) => [t.id, t])), total: { linked: survey.linked.length, plan: sum((r) => r.plan) + sum((r) => r.gone), ha: survey.free.length, sure: sum((r) => r.pairs.filter((p) => p.sure)) } };
}

/** Одна комната строками; пустой список - всё сошлось. */
export function linesOf(r) {
  if (!r.plan.length && !r.ha.length && !r.gone.length) return []; const twins = r.added.filter((e) => r.plan.some((t) => rolesOf(t).includes(e.role)));
  return [r.plan.length && `есть на чертеже, нет в Home Assistant: ${r.plan.map((t) => t.title + (t.lost ? " (прибор удалили)" : "")).join("; ")}`, r.gone.length && `удалены из Home Assistant, а на чертеже остались: ${r.gone.map((l) => l.name).join("; ")}`, r.ha.length && `есть в Home Assistant, нет на чертеже: ${r.ha.map((e) => e.name).join("; ")}`,
    twins.length && `стоят на чертеже отдельными значками, возможно, это они и есть: ${twins.map((e) => e.name).join("; ")}`].filter(Boolean);
}

/** Сверка текстом: в чат, в письмо или в задание для ИИ. */
export function report(res) {
  const out = [`На чертеже и в Home Assistant: ${res.total.linked}. Только на чертеже: ${res.total.plan}. Только в Home Assistant: ${res.total.ha}.`];
  for (const r of res.rooms) {
    const l = linesOf(r); if (l.length) out.push("", r.name + (r.area || r.ri < 0 ? "" : " (комната не привязана к зоне)"), ...l.map((t) => `  ${t}`));
  }
  if (res.homeless.length) out.push("", `Зоны без комнаты на чертеже: ${res.homeless.map((e) => `${e.name} (${e.area.name})`).join("; ")}`);
  return out.join("\n");
}
