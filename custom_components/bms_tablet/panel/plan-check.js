/**
 * Сверка: что заложено на чертеже и что заведено в Home Assistant. Без ИИ, только расчёт.
 * Монтажник видит по комнатам, чего не хватает в Home Assistant, что добавили после согласования и чего поэтому
 * нет на чертеже, и какие пары уже можно связать.
 */
const VERSION = new URL(import.meta.url).search;
const { FIXTURES, expected, fixName } = await import(`./fixtures.js${VERSION}`);
const { callOf } = await import(`./catalog.js${VERSION}`);
const { modelFor } = await import(`./furniture.js${VERSION}`);
const G = await import(`./plan-geo.js${VERSION}`);

/** Техника из мебели, которую в умном доме обычно тоже ждут в Home Assistant. */
const TECH = { tv: ["tv", "media"], ac: ["ac"] };
export const rolesOf = (t) => (t.kind === "fix" ? FIXTURES[t.it.type].roles : TECH[t.it.type] || []);

/** Всё, что проект ждёт в Home Assistant: [{kind, key, floor, it, room, title}]. */
export function wanted(plan) {
  return plan.floors.flatMap((f, floor) => [
    ...(f.fixtures || []).map((it, key) => ({ kind: "fix", key, floor, it, title: fixName(it) })).filter((t) => expected(t.it, f.fixtures)),
    ...f.items.map((it, key) => ({ kind: "item", key, floor, it, title: callOf(it) })).filter((t) => TECH[t.it.type]),
  ].map((t) => ({ ...t, room: G.roomAt(f.rooms, t.it.x, t.it.y) })));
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
    out.push({ thing: p.t, e: p.e, sure: !rivals.length ? p.v >= 1 : p.v >= 3 && p.v - best >= 1 });
  }
  return out;
}

/**
 * survey - сводка из plan-link.js, names(floor, ri) - имя комнаты.
 * Возвращает {rooms: [{floor, ri, name, area, linked, plan, ha, pairs}], homeless: приборы зон, которых нет на плане, total}.
 */
export function compare(plan, survey, names) {
  const want = wanted(plan), rooms = plan.floors.flatMap((f, floor) => f.rooms.map((r, ri) => {
    const mine = want.filter((t) => t.floor === floor && t.room === ri), ha = r.area_id ? survey.free.filter((e) => e.area.area_id === r.area_id) : [], open = mine.filter((t) => !t.it.entity), name = names(floor, ri);
    const linked = survey.linked.filter((l) => l.floor === floor && G.roomAt(f.rooms, l.at.x, l.at.y) === ri), added = linked.filter((l) => l.kind === "device");
    return { floor, ri, name, area: r.area_id || null, linked, added, plan: open, ha, pairs: pairs(open, [...ha, ...added], name) };
  }));
  const drawn = new Set(plan.floors.flatMap((f) => f.rooms.map((r) => r.area_id).filter(Boolean))), homeless = survey.free.filter((e) => !drawn.has(e.area.area_id));
  const lost = want.filter((t) => t.room < 0 && !t.it.entity);
  return { rooms, homeless, outside: lost, total: { linked: survey.linked.length, plan: rooms.reduce((s, r) => s + r.plan.length, 0) + lost.length, ha: survey.free.length, sure: rooms.reduce((s, r) => s + r.pairs.filter((p) => p.sure).length, 0) } };
}

/** Одна комната строками; пустой список - всё сошлось. */
export function linesOf(r) {
  if (!r.plan.length && !r.ha.length) return []; const twins = r.added.filter((e) => r.plan.some((t) => rolesOf(t).includes(e.role)));
  return [r.plan.length && `есть на чертеже, нет в Home Assistant: ${r.plan.map((t) => t.title).join("; ")}`, r.ha.length && `есть в Home Assistant, нет на чертеже: ${r.ha.map((e) => e.name).join("; ")}`,
    twins.length && `стоят на чертеже отдельными значками, возможно, это они и есть: ${twins.map((e) => e.name).join("; ")}`].filter(Boolean);
}

/** Сверка текстом: в чат, в письмо или в задание для ИИ. */
export function report(res) {
  const out = [`На чертеже и в Home Assistant: ${res.total.linked}. Только на чертеже: ${res.total.plan}. Только в Home Assistant: ${res.total.ha}.`];
  for (const r of res.rooms) {
    const l = linesOf(r); if (l.length) out.push("", r.name + (r.area ? "" : " (комната не привязана к зоне)"), ...l.map((t) => `  ${t}`));
  }
  if (res.outside.length) out.push("", `Стоят на чертеже вне комнат: ${res.outside.map((t) => t.title).join("; ")}`);
  if (res.homeless.length) out.push("", `Зоны без комнаты на чертеже: ${res.homeless.map((e) => `${e.name} (${e.area.name})`).join("; ")}`);
  return out.join("\n");
}
