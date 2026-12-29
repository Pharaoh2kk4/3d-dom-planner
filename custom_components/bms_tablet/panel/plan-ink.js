/**
 * Рисунок листа чертежа: по состоянию редактора собирает SVG.
 * Всё, что здесь видно (место двери в стене, сторона открывания, направление лестницы),
 * считает та же геометрия, что и 3D, поэтому чертёж и дом не расходятся.
 */
const VERSION = new URL(import.meta.url).search;
const { modelOf } = await import(`./furniture.js${VERSION}`);
const { FURNITURE, callOf, sizeLimits } = await import(`./catalog.js${VERSION}`);
const { blocking, standing } = await import(`./plan-photo.js${VERSION}`);
const { symbol } = await import(`./plan-symbols.js${VERSION}`);
const G = await import(`./plan-geo.js${VERSION}`);
const { FIXTURES, bodies, describeFix, expected, fixName } = await import(`./fixtures.js${VERSION}`);
const { iconFor } = await import(`./icons3d.js${VERSION}`);

export const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const metres = (v) => String(Math.round(v * 100) / 100).replace(".", ",");

const NAMES = { door: "Дверь", window: "Окно", stairs: "Лестница" };
export const titleOf = (type) => NAMES[type] || FURNITURE[type]?.[0] || type;
/** Проём словами: «Проход без двери», «Окно». */
export const holeName = (it) => G.KINDS[it.type]?.[it.kind]?.[0] || titleOf(it.type);

const SIZES = { door: { w0: G.OPENING.door, d0: 0, minW: 0.6, maxW: 3 }, window: { w0: G.OPENING.window, d0: 0, minW: 0.4, maxW: 6 }, stairs: { w0: 1, d0: 2.4, minW: 0.7, maxW: 2.5, minD: 1.6, maxD: 6 } };
/** Размер предмета сейчас (w, d), обычный (w0, d0) и пределы. */
export function sizeOf(it) {
  const s = it.kind && SIZES[it.type] ? { ...SIZES[it.type], maxW: 8 } : SIZES[it.type] || sizeLimits(it.type);
  return { ...s, w: it.w || s.w0, d: it.d || s.d0 };
}

const clamp3 = (v, a, b) => Math.min(b, Math.max(a, v));
const pen = document.createElement("canvas").getContext("2d");
const textW = (text, size) => { pen.font = `500 ${size}px Roboto, "Segoe UI", sans-serif`; return pen.measureText(text).width; };
const ACCENT = "#f3a83c", ERROR = "var(--error-color,#e06666)", CARD = "var(--card-background-color)", INK = "var(--primary-text-color)";
// порядок важности подписей: размеры и выбранное, комнаты, приборы, мебель
const rank = (l) => (l.first ? 0 : l.room ? 1 : l.own === undefined ? 2 : 3);

/**
 * s: {ties(id), floor, ghost, up, sel, drag, tool, poly, cursor, spot, trace, traceW, size, m, roomName(r), entity(id)}
 * spot - обведённая область {x, y, w, h}, в которой сейчас называют предмет.
 * Возвращает {svg, problems}: рисунок и что на плане не сходится.
 */
export function draw(s) {
  const f = s.floor, sel = s.sel, M = s.m, out = [], labels = [], taken = [], problems = [];
  const n1 = (v) => (v * M).toFixed(1), poly = (pts) => pts.map((p) => `${n1(p.x)},${n1(p.y)}`).join(" ");
  const line = (a, b, extra = "") => `<line x1="${n1(a.x)}" y1="${n1(a.y)}" x2="${n1(b.x)}" y2="${n1(b.y)}" ${extra}/>`;
  /** Подпись; lines - строки [текст, размер, класс], at - где ей можно стоять. */
  const label = (lines, at, more = {}) => labels.push({ lines, at, w: Math.max(...lines.map(([t, z]) => textW(t, z))) + 6, h: lines.reduce((v, l) => v + l[1] * 1.25, 0) + 2, ...more });
  const chosen = (kind, id) => sel?.kind === kind && sel.id === id;

  if (s.trace) out.push(`<image href="${s.trace}" x="0" y="0" width="${s.traceW * M}" opacity=".45" preserveAspectRatio="xMinYMin meet"/>`);
  const grid = [];
  for (let x = 0; x <= s.size.w; x++) grid.push(`M${x * M} 0V${s.size.h * M}`);
  for (let y = 0; y <= s.size.h; y++) grid.push(`M0 ${y * M}H${s.size.w * M}`);
  out.push(`<path d="${grid.join("")}" stroke="var(--divider-color)" stroke-width="1" fill="none"/>`);

  // соседний этаж пунктиром: по нему ровняют стены и лестницы
  if (s.ghost) {
    const flights = s.ghost.items.filter((it) => it.type === "stairs").map((it) => { const z = sizeOf(it); return `<rect transform="translate(${it.x * M} ${it.y * M}) rotate(${it.rot || 0})" x="${-z.w * M / 2}" y="${-z.d * M / 2}" width="${z.w * M}" height="${z.d * M}"/>`; });
    out.push(`<g fill="none" stroke="var(--secondary-text-color)" stroke-opacity=".45" stroke-dasharray="6 5" pointer-events="none">${s.ghost.rooms.map((r) => `<polygon points="${poly(G.corners(r))}"/>`).join("")}${flights.join("")}</g>`);
  }

  // ---------- комнаты и стены ----------
  const names = f.rooms.map((r) => s.roomName(r)), clash = new Set();
  f.rooms.forEach((a, i) => f.rooms.forEach((b, j) => {
    if (j <= i || !G.overlap(a, b)) return;
    clash.add(i); clash.add(j); if (problems.length < 2) problems.push(`Накладываются комнаты «${names[i]}» и «${names[j]}».`);
  }));
  f.rooms.forEach((r, i) => out.push(`<polygon data-kind="room" data-id="${i}" points="${poly(G.corners(r))}" fill="${clash.has(i) ? ERROR : G.isBalcony(r) ? "#7fc4b0" : "var(--primary-color)"}" fill-opacity="${chosen("room", i) ? 0.26 : 0.1}"/>`));

  const runs = G.wallRuns(f.rooms, f.items), wall = Math.max(3, G.WALL * M);
  out.push(`<g stroke="${INK}" stroke-width="${wall.toFixed(1)}" stroke-linecap="square" pointer-events="none">${runs.filter((r) => !r.rail).map((r) => line(G.onRun(r, r.from), G.onRun(r, r.to))).join("")}</g>`);
  // край балкона: две тонкие линии, как перила на рабочих чертежах
  out.push(`<g stroke="${INK}" stroke-opacity=".7" stroke-width="1.4" pointer-events="none">${runs.filter((r) => r.rail).flatMap((r) => [0.04, -0.04].map((s) => line(G.onRun(r, r.from, s), G.onRun(r, r.to, s)))).join("")}</g>`);
  const room = sel?.kind === "room" && s.tool === "move" ? f.rooms[sel.id] : null, sides = room?.w && room.h ? G.edges(room) : [];
  sides.forEach((e, i) => out.push(line(e.a, e.b, `data-kind="wall" data-id="${i}" class="${s.drag?.kind === "wall" && s.drag.id === i ? "h" : ""}" stroke="${ACCENT}" stroke-opacity="0" stroke-width="18"`)));

  // ---------- мебель, двери, окна ----------
  // ковёр и крупная мебель снизу, мелкая сверху
  const weight = (it) => { const z = sizeOf(it); return z.w * z.d + (it.type === "rug" ? 100 : 0); };
  f.items.map((it, i) => [it, i]).filter(([it]) => !G.OPENING[it.type]).sort(([a], [b]) => weight(b) - weight(a)).forEach(([it, i]) => out.push(thing(it, i)));
  const placed = new Set();
  for (const run of runs) for (const h of run.holes) { const i = f.items.indexOf(h.it); placed.add(i); out.push(opening(run, h, i)); }
  const lost = f.items.map((it, i) => [it, i]).filter(([it, i]) => G.OPENING[it.type] && !placed.has(i));
  for (const [it, i] of lost) { const w = sizeOf(it).w * M; out.push(`<g data-kind="item" data-id="${i}" transform="translate(${it.x * M} ${it.y * M}) rotate(${it.rot || 0})"><rect x="${-w / 2}" y="-6" width="${w}" height="12" rx="2" fill="${ERROR}"/><title>${titleOf(it.type)} не на стене</title></g>`); }
  if (lost.length) problems.push(`Не на стене или не помещается: ${lost.map(([it]) => holeName(it).toLowerCase()).join(", ")}. В 3D не появится, перетащите на свободную стену.`);

  const tight = f.items.filter((it) => { const z = sizeOf(it); return it.type === "stairs" && !G.pushInside(f.rooms, it, z.w * 1.04, z.d); });
  if (tight.length) problems.push("Лестница не помещается в комнату: проёма в 3D не будет.");

  const shut = blocking(f, s.entity);
  if (shut.length) problems.push(`Мешает пройти в дверь: ${shut.map((n) => n.toLowerCase()).join(", ")}. Отодвиньте.`);

  function thing(it, i) {
    const z = sizeOf(it), w = z.w * M, d = z.d * M, on = chosen("item", i), name = FURNITURE[it.type] ? callOf(it) : titleOf(it.type), x = it.x * M, y = it.y * M;
    const a = (it.rot || 0) * Math.PI / 180, c = Math.abs(Math.cos(a)), t = Math.abs(Math.sin(a)), bw = c * w + t * d, bh = t * w + c * d;
    taken.push({ x, y, w: bw, h: bh, id: i, hard: false });
    const head = `<g data-kind="item" data-id="${i}" transform="translate(${x} ${y}) rotate(${it.rot || 0})">`;
    if (it.type === "stairs") {
      // верх марша со стороны +y при повороте 0, как в 3D
      const n = Math.max(6, Math.round(z.d / 0.27)), end = (s.up ? 1 : -1) * (d / 2 - 8), k = s.up ? -1 : 1, sx = Math.cos(a) * (w / 2 + 20), sy = Math.sin(a) * (w / 2 + 20);
      const steps = Array.from({ length: n - 1 }, (_, j) => `M${-w / 2} ${(-d / 2 + (j + 1) * d / n).toFixed(1)}h${w}`).join("");
      label([[s.up ? "вверх" : "вниз", 11, "dim"]], [[x + sx, y + sy], [x - sx, y - sy], [x, y]], { own: i, must: on });
      return `${head}<rect x="${-w / 2}" y="${-d / 2}" width="${w}" height="${d}" rx="2" fill="${on ? ACCENT : "#b08a5c"}" fill-opacity=".35" stroke="#b08a5c"/>
        <path d="${steps}" stroke="#b08a5c" stroke-opacity=".8"/><path d="M0 ${-end}V${end}M-6 ${end + 9 * k}L0 ${end}L6 ${end + 9 * k}" stroke="${INK}" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/><title>Лестница ${s.up ? "вверх" : "вниз"}</title></g>`;
    }
    const lines = [[name.length > 24 ? name.slice(0, 23) + "…" : name, 10, "dim"]]; if (on) lines.push([`${metres(z.w)} × ${metres(z.d)}`, 11, "size"]);
    label(lines, [[x, y], [x, y - bh / 2 + 9], [x, y + bh / 2 - 9]], { own: i, must: on, first: on });
    const tied = it.entity ? s.entity(it.entity) : null; // отметка: за предметом стоит прибор
    // прозрачная подложка: предмет берётся за любое место, а мелкий ещё и рядом
    const px = Math.max(0, 12 - w / 2), py = Math.max(0, 12 - d / 2);
    return `${head}<rect x="${-w / 2 - px}" y="${-d / 2 - py}" width="${w + 2 * px}" height="${d + 2 * py}" fill="transparent"/>${symbol(it, w, d, M, on)}${tied ? `<circle cx="${w / 2 - 5}" cy="${-d / 2 + 5}" r="4.5" fill="${tied.lost ? "#e06666" : "#7fc4b0"}" stroke="${CARD}" stroke-width="1.5"/>` : ""}<title>${esc(name)}${tied ? `, ${tied.lost ? "прибора нет в Home Assistant" : `прибор «${esc(tied.name)}»`}` : ""}</title></g>`;
  }

  /** Дверь с дугой открывания или окно на своём месте в стене. */
  function opening(run, h, i) {
    const on = chosen("item", i), P = (t, side) => { const p = G.onRun(run, t, side); return `${n1(p.x)} ${n1(p.y)}`; }, bar = (t1, t2, side = 0) => `M${P(t1, side)}L${P(t2, side)}`;
    const a = h.t - h.w / 2, b = h.t + h.w / 2, color = on ? ACCENT : h.it.type === "window" ? "#5bb8e8" : "#d39a63", head = `<g data-kind="item" data-id="${i}"><path d="${bar(a, b)}" stroke="${CARD}" stroke-width="${wall + 1}"/><path d="${bar(a, b)}" stroke="transparent" stroke-width="24"/>`;
    if (on) label([[`${metres(h.w)} м`, 12, "size"]], [0.34, -0.34, 0.6, -0.6].map((side) => { const p = G.onRun(run, h.t, side); return [p.x * M, p.y * M]; }), { must: true, first: true });
    const m = G.onRun(run, h.t), motor = h.it.motor ? `<circle cx="${n1(m.x)}" cy="${n1(m.y)}" r="8" fill="${s.entity(h.it.motor).lost ? "#e06666" : "#e0c79c"}"/><path d="M${n1(m.x)} ${n1(m.y)}m-3.5 3.5v-7l3.5 4 3.5-4v7" fill="none" stroke="#171a17" stroke-width="1.6" stroke-linejoin="round"/>` : "", note = h.it.motor ? " с мотором" : "";
    if (h.it.kind === "open") { // края проёма пунктиром, полотна нет
      const e = wall / M / 2; return `${head}<path d="${bar(a, b, e)}${bar(a, b, -e)}" stroke="${color}" stroke-width="1.6" stroke-dasharray="5 4"/><title>Проход без двери ${metres(h.w)} м</title></g>`;
    }
    if (h.it.kind === "slide") { // полотна внахлёст и стрелка, куда едут
      const glass = h.w > G.GLASS, sl = G.slidePanels(h.w, h.it.flip), e = 0.045, tint = on ? ACCENT : glass ? "#5bb8e8" : color;
      const panels = glass ? sl.panels.map((q) => bar(h.t + q.x - sl.step / 2, h.t + q.x + sl.step / 2, q.by ? -e : e)).join("") : bar(a, b), moves = glass ? sl.panels.filter((q) => q.by) : [];
      const way = (from, to) => { const k = Math.sign(to - from) * 0.1; return `M${P(from, -0.17)}L${P(to, -0.17)}M${P(to - k, -0.11)}L${P(to, -0.17)}L${P(to - k, -0.23)}`; }, left = (h.it.flip || 0) & 1;
      const arrows = moves.map((q) => way(h.t + q.x, h.t + q.x + Math.sign(q.by) * sl.step * 0.7)).join("") || (left ? way(h.t - h.w * 0.2, h.t + h.w * 0.25) : way(h.t + h.w * 0.2, h.t - h.w * 0.25));
      return `${head}<path d="${panels}" stroke="${tint}" stroke-width="3.2"/><path d="${arrows}" stroke="${tint}" stroke-width="1.4" fill="none"/>${motor}<title>Раздвижная ${metres(h.w)} м${note}</title></g>`;
    }
    if (h.it.kind === "balcony") { // стекло во всю ширину и дуга балконной двери внутрь
      const e = wall / M / 2, airy = (s) => { const p = G.onRun(run, h.t, s * 0.3), r = f.rooms[G.roomAt(f.rooms, p.x, p.y)]; return !r || G.isBalcony(r); }, outer = airy(1) || !airy(-1) ? 1 : -1, n = G.panesOf(h.w), lw = h.w / n, k = ((h.it.flip || 0) & 1 ? -1 : 1) * outer;
      const hinge = h.t + k * h.w / 2, end = hinge - k * lw, r = n1(lw), mid = G.onRun(run, (hinge + end) / 2, -outer * lw / 2); taken.push({ x: mid.x * M, y: mid.y * M, w: lw * M * 0.8, h: lw * M * 0.8, hard: false });
      const posts = Array.from({ length: n - 1 }, (_, j) => `M${P(a + lw * (j + 1), e)}L${P(a + lw * (j + 1), -e)}`).join("");
      return `${head}<path d="${bar(a, b, e)}L${P(b, -e)}L${P(a, -e)}Z${bar(a, b)}${posts}" fill="${CARD}" stroke="${color}" stroke-width="2"/><path d="M${P(hinge, 0)}L${P(hinge, -outer * lw)}" stroke="${color}" stroke-width="3"/><path d="M${P(hinge, -outer * lw)}A${r} ${r} 0 0 ${k * outer > 0 ? 0 : 1} ${P(end, 0)}" stroke="${color}" stroke-opacity=".7" stroke-width="1.2" stroke-dasharray="4 3" fill="none"/>${motor}<title>Остекление в пол с балконной дверью ${metres(h.w)} м${note}</title></g>`;
    }
    if (h.it.type === "window") {
      const e = wall / M / 2;
      return `${head}<path d="${bar(a, b, e)}L${P(b, -e)}L${P(a, -e)}Z${bar(a, b)}" fill="${CARD}" stroke="${color}" stroke-width="2"/>${motor}<title>Окно ${metres(h.w)} м${note}</title></g>`;
    }
    const w = G.doorSwing(f.rooms, names, run, h), lw = h.w / w.leaves, r = n1(lw), c = G.onRun(run, h.t);
    const leaf = (start) => { // петля в начале или в конце проёма, створка нарисована открытой
      const hinge = start ? a : b, end = start ? a + lw : b - lw, mid = G.onRun(run, (hinge + end) / 2, w.sign * lw / 2);
      taken.push({ x: mid.x * M, y: mid.y * M, w: lw * M * 0.8, h: lw * M * 0.8, hard: false });
      return `<path d="M${P(hinge, 0)}L${P(hinge, w.sign * lw)}" stroke="${color}" stroke-width="3"/><path d="M${P(hinge, w.sign * lw)}A${r} ${r} 0 0 ${start === w.sign > 0 ? 0 : 1} ${P(end, 0)}" stroke="${color}" stroke-opacity=".7" stroke-width="1.2" stroke-dasharray="4 3" fill="none"/>`;
    };
    return `${head}<path d="${bar(a, b)}" stroke="${color}" stroke-width="2"/>${w.leaves === 2 ? leaf(true) + leaf(false) : leaf(w.start)}<circle cx="${n1(c.x)}" cy="${n1(c.y)}" r="3" fill="${color}"/>${motor}<title>Дверь ${metres(h.w)} м${note}</title></g>`;
  }

  // ---------- инженерия ----------
  /** Значок вещи: такие же условные знаки, как на листах проекта. Центр в нуле, стена сверху. */
  function sign(f, w, d) {
    const z = clamp3(M * 0.16, 5, 11), c = "currentColor", ln = (p, more = "") => `<path d="${p}" fill="none" stroke="${c}" stroke-width="1.5" ${more}/>`, disk = (r, fill = c) => `<circle r="${r}" fill="${fill}" stroke="${c}" stroke-width="1.3"/>`, tag = (t) => `<rect x="${-z}" y="${-z * 0.75}" width="${2 * z}" height="${1.5 * z}" rx="2" fill="${CARD}" stroke="${c}" stroke-width="1.3"/><path d="${t}" transform="scale(${z / 10})" fill="none" stroke="${c}" stroke-width="1.6"/>`;
    switch (f.type) {
      case "spots": return disk(z * 0.62, CARD) + disk(z * 0.22);
      case "lamp": case "floorlamp": return disk(z * 0.85, CARD) + ln(`M${-z * 0.6} ${-z * 0.6}L${z * 0.6} ${z * 0.6}M${z * 0.6} ${-z * 0.6}L${-z * 0.6} ${z * 0.6}`);
      case "sconce": return `<path d="M${-z * 0.8} ${-z * 0.4}h${z * 1.6}a${z * 0.8} ${z * 0.8} 0 0 1 ${-z * 1.6} 0Z" fill="${CARD}" stroke="${c}" stroke-width="1.5"/>`;
      case "track": { const n = Math.max(2, Math.round(w / M / 0.85)); return ln(`M${-w / 2} 0H${w / 2}`, 'stroke-width="3"') + Array.from({ length: n }, (_, i) => `<circle cx="${((i + 0.5) / n - 0.5) * w}" r="${z * 0.36}" fill="${CARD}" stroke="${c}" stroke-width="1.3"/>`).join(""); }
      case "strip": return ln(`M${-w / 2} 0H${w / 2}`, 'stroke-width="2.6" stroke-dasharray="7 4"');
      case "linear": return `<rect x="${-w / 2}" y="${-z * 0.3}" width="${w}" height="${z * 0.6}" rx="2" fill="${CARD}" stroke="${c}" stroke-width="1.5"/>`;
      case "lightbox": return `<rect x="${-w / 2}" y="${-d / 2}" width="${w}" height="${d}" rx="2" fill="${c}" fill-opacity=".14" stroke="${c}" stroke-width="1.4" stroke-dasharray="6 3"/>`;
      case "cassette": return `<rect x="${-w / 2}" y="${-d / 2}" width="${w}" height="${d}" rx="2" fill="${CARD}" fill-opacity=".7" stroke="${c}" stroke-width="1.5"/>${ln(`M${-w * 0.4} ${-d * 0.25}H${w * 0.4}M${-w * 0.4} ${d * 0.25}H${w * 0.4}`)}`;
      case "trench": return `<rect x="${-w / 2}" y="${-Math.max(d, 6) / 2}" width="${w}" height="${Math.max(d, 6)}" fill="${CARD}" stroke="${c}" stroke-width="1.4"/>${ln(Array.from({ length: Math.max(2, Math.round(w / 7)) }, (_, i, a) => `M${(-w / 2 + (i + 1) * w / (Math.round(w / 7) + 1)).toFixed(1)} ${-Math.max(d, 6) / 2}v${Math.max(d, 6)}`).join(""), 'stroke-opacity=".7"')}`;
      case "curtain": case "tulle": case "roller": { const n = Math.max(4, Math.round(w / 9)), a = f.type === "roller" ? 0 : f.type === "tulle" ? 2 : 4; return a ? ln(`M${-w / 2} 0${Array.from({ length: n }, (_, i) => `q${w / n / 2} ${i % 2 ? a * 2 : -a * 2} ${w / n} 0`).join("")}`) : ln(`M${-w / 2} 0H${w / 2}`, 'stroke-width="4"'); }
      case "socket": { const n = Math.min(6, (f.ports || "p").length), s = z * 1.05; return Array.from({ length: n }, (_, i) => { const x = (i - (n - 1) / 2) * s, p = (f.ports || "p")[i], net = p === "l" || p === "t"; return `<g transform="translate(${x} 0)">${net ? `<path d="M${-s * 0.42} ${-z * 0.4}h${s * 0.84}l${-s * 0.42} ${z * 0.8}Z" fill="${CARD}" stroke="${c}" stroke-width="1.4"/>` : `<path d="M${-s * 0.45} ${z * 0.45}a${s * 0.45} ${s * 0.45} 0 0 1 ${s * 0.9} 0" fill="${f.ip ? c : CARD}" fill-opacity="${f.ip ? 0.35 : 1}" stroke="${c}" stroke-width="1.5"/>${ln(`M0 ${-z * 0.02}V${-z * 0.45}M${-s * 0.45} ${-z * 0.02}h${s * 0.9}`)}`}</g>`; }).join(""); }
      case "switch": { const n = Math.min(4, f.keys?.length || 1); return `<circle r="${z * 0.42}" fill="${f.kind === "master" ? c : CARD}" stroke="${c}" stroke-width="1.5"/>${ln(Array.from({ length: n }, (_, i) => `M${z * 0.3} ${-z * 0.3 + i * z * 0.3}l${z * 0.75} ${-z * 0.0}l0 ${z * 0.25}`).join(""))}${f.kind === "pass" ? ln(`M${-z * 0.3} ${z * 0.3}l${-z * 0.6} ${z * 0.5}`) : ""}`; }
      case "thermostat": return tag("M-4 4V-4M-4 0H-1L3 -4M-1 0L3 4");
      case "intercom": return tag("M-5 -3h10v6h-10Z"); case "router": return tag("M-6 1q6 -8 12 0M-3 3q3 -4 6 0"); case "hood": return tag("M-6 4L-3 -3H3L6 4Z");
      case "fan": return disk(z * 0.9, CARD) + ln(`M0 0q${z * 0.7} ${-z * 0.7} 0 ${-z * 0.75}M0 0q${z * 0.75} ${z * 0.3} ${z * 0.6} ${z * 0.5}M0 0q${-z * 0.75} ${z * 0.5} ${-z * 0.65} ${z * 0.4}`);
      case "towelrail": return ln(`M${-w / 2} ${-z * 0.3}H${w / 2}M${-w / 2} ${z * 0.3}H${w / 2}M${-w / 2} ${-z * 0.6}V${z * 0.6}M${w / 2} ${-z * 0.6}V${z * 0.6}`);
      case "valve": return `<path d="M${-z * 0.8} ${-z * 0.5}L${z * 0.8} ${z * 0.5}V${-z * 0.5}L${-z * 0.8} ${z * 0.5}Z" fill="${CARD}" stroke="${c}" stroke-width="1.5"/>`;
      case "leak": return `<path d="M0 ${-z * 0.9}q${z * 0.9} ${z} 0 ${z * 1.6}q${-z * 0.9} ${-z * 0.6} 0 ${-z * 1.6}Z" fill="${CARD}" stroke="${c}" stroke-width="1.5"/>`;
      default: return `<rect x="${-z * 0.7}" y="${-z * 0.7}" width="${z * 1.4}" height="${z * 1.4}" rx="3" fill="${CARD}" stroke="${c}" stroke-width="1.5"/>${disk(z * 0.22)}`;
    }
  }
  const HUE = { light: "#d9a441", cover: "#9a86d8", heat: "#e0795a", cool: "#4fa8d8", power: "#8a93a0", guard: "#4bb39a" }, hueOf = (f) => (f.type === "cassette" || f.type === "fan" || f.type === "hood" ? HUE.cool : ["trench", "thermostat", "towelrail"].includes(f.type) ? HUE.heat : FIXTURES[f.type].roles[0] === "light" ? HUE.light : FIXTURES[f.type].at === "window" ? HUE.cover : ["socket", "switch", "router", "intercom"].includes(f.type) ? HUE.power : HUE.guard);
  if (s.wires !== false) (f.fixtures || []).forEach((fx, i) => {
    const on = chosen("fix", i), tied = fx.entity ? s.entity(fx.entity) : null, wait = !fx.entity && expected(fx, f.fixtures), list = bodies(fx), many = list.length > 1;
    const title = `${fixName(fx)}: ${describeFix(fx)}${tied ? (tied.lost ? ", прибора нет в Home Assistant" : `, прибор «${tied.name}»`) : wait ? ", с прибором не связано" : ""}`;
    list.forEach((b, j) => {
      const x = b.x * M, y = b.y * M, w = b.w * M, d = b.d * M, wide = Math.max(22, w), high = Math.max(22, FIXTURES[fx.type].at === "ceiling" ? d : 0), here = on && (sel.body || 0) === j;
      out.push(`<g data-kind="fix" data-id="${i}" data-body="${j}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${b.rot})" style="color:${on ? ACCENT : hueOf(fx)}"><rect x="${-wide / 2}" y="${-high / 2}" width="${wide}" height="${high}" fill="${here && many ? ACCENT : "transparent"}" fill-opacity=".18" rx="4"/>${sign(fx, w, d)}${j ? "" : tied ? `<circle cx="${Math.max(9, w / 2)}" cy="-8" r="3.6" fill="${tied.lost ? "#e06666" : "#37c58e"}" stroke="${CARD}" stroke-width="1.3"/>` : wait ? `<circle cx="${Math.max(9, w / 2)}" cy="-8" r="3.4" fill="${CARD}" stroke="${ACCENT}" stroke-width="1.8"/>` : ""}<title>${esc(title)}</title></g>`);
      taken.push({ x, y, w: Math.max(16, Math.abs(Math.cos(b.rot * Math.PI / 180)) * w), h: Math.max(16, Math.abs(Math.sin(b.rot * Math.PI / 180)) * w), hard: false });
    });
    if (!on) return;
    if (many) out.push(`<path d="${list.map((b, j) => `${j ? "L" : "M"}${n1(b.x)} ${n1(b.y)}`).join("")}" fill="none" stroke="${ACCENT}" stroke-opacity=".5" stroke-dasharray="3 4" pointer-events="none"/>`);
    label([[fixName(fx), 12, "size"]], [[list[0].x * M, list[0].y * M - 22], [list[0].x * M, list[0].y * M + 22]], { must: true, first: true });
    // кто чем управляет: клавиши и лампы, пульт и его прибор
    const mine = new Set(fx.type === "switch" ? (fx.keys || []).flat() : fx.group ? [fx.group] : []);
    for (const o of f.fixtures) if (o !== fx && (mine.has(o.group) || (o.keys || []).flat().some((g) => mine.has(g) && fx.type !== "switch"))) out.push(line(list[0], o, `stroke="${ACCENT}" stroke-width="1.6" stroke-dasharray="5 5" pointer-events="none"`));
  });

  // ---------- приборы ----------
  // чем управляет выбранный ИК-пульт или датчик: пунктиром до прибора
  if (sel?.kind === "device" && f.devices[sel.id]) for (const id of s.ties?.(sel.id) || []) {
    const to = f.devices[id] || f.items.find((it) => it.entity === id); if (to) out.push(line(f.devices[sel.id], to, `stroke="${ACCENT}" stroke-width="2" stroke-dasharray="5 5" pointer-events="none"`));
  }
  for (const [id, p] of Object.entries(f.devices)) {
    const e = s.entity(id), on = chosen("device", id), x = p.x * M, y = p.y * M, r = M >= 40 ? 12 : 9;
    const icon = iconFor(modelOf(p, e.name, e.role), e.role, id, e.name).replace("<svg ", `<svg x="${x - r * 0.66}" y="${y - r * 0.66}" width="${r * 1.32}" height="${r * 1.32}" pointer-events="none" style="color:#14171c" `);
    const box = standing(e.name, e.role, p); // сколько места занимает на полу
    out.push(`<g data-kind="device" data-id="${esc(id)}">${box ? `<rect x="${n1(-box.w / 2)}" y="${n1(-box.d / 2)}" width="${n1(box.w)}" height="${n1(box.d)}" rx="3" transform="translate(${n1(p.x)} ${n1(p.y)}) rotate(${p.rot || 0})" fill="${on ? ACCENT : "#7fc4b0"}" fill-opacity=".22" stroke="${on ? ACCENT : "#7fc4b0"}" stroke-width="1.2"/>` : ""}<circle cx="${x}" cy="${y}" r="${r}" fill="${on ? ACCENT : e.lost ? "#e06666" : e.role === "light" ? "#e0c79c" : e.role === "remote" ? "#aab1bc" : "#7fc4b0"}" stroke="${CARD}" stroke-width="1.5"/>${icon}${e.lost ? `<circle cx="${x}" cy="${y}" r="${r + 4}" fill="none" stroke="#e06666" stroke-width="2" stroke-dasharray="4 3"/>` : ""}<title>${esc(e.name)}${e.lost ? ": нет в Home Assistant" : ""}</title></g>`);
    taken.push({ x, y, w: r * 2, h: r * 2, hard: true });
    const text = e.name.length > 22 ? e.name.slice(0, 21) + "…" : e.name, half = textW(text, 11) / 2 + 5, v = r + 8;
    label([[text, 11, ""]], [[x, y + v], [x, y - v], [x + r + half, y], [x - r - half, y], [x + half, y + v], [x - half, y + v], [x + half, y - v], [x - half, y - v]], { must: on, first: on });
  }

  // ---------- названия комнат и размеры стен ----------
  f.rooms.forEach((r, i) => {
    if (!r.w || !r.h) return;
    const pts = G.corners(r), c = { x: pts.reduce((v, p) => v + p.x, 0) / pts.length, y: pts.reduce((v, p) => v + p.y, 0) / pts.length };
    const full = [[names[i], 14, ""], [`${metres(Math.round(G.area(r) * 10) / 10)} м²`, 12, "dim"]], short = [[names[i], 12, ""]];
    for (const lines of [full, short]) {
      const w = Math.max(...lines.map(([t, z]) => textW(t, z))) / M + 0.1, h = lines.reduce((v, l) => v + l[1] * 1.25, 0) / M + 0.05, at = [];
      for (let y = r.y + h / 2 + 0.08; y <= r.y + r.h - h / 2 - 0.08; y += 0.25) for (let x = r.x + w / 2 + 0.08; x <= r.x + r.w - w / 2 - 0.08; x += 0.25)
        if ([[-1, -1], [0, -1], [1, -1], [-1, 1], [0, 1], [1, 1]].every(([a, b]) => G.inside(pts, x + a * w / 2, y + b * h / 2))) at.push([x * M, y * M, Math.hypot(x - c.x, y - c.y)]);
      if (!at.length && lines === full) continue;
      label(lines, at.length ? at.sort((a, b) => a[2] - b[2]) : [[c.x * M, c.y * M]], { must: at.length > 0 || chosen("room", i), room: true });
      break;
    }
  });
  sides.forEach((e) => {
    if (e.len * M < 26) return;
    const at = [0, 0.25, -0.25].flatMap((k) => [-1, 1].map((side) => [((e.a.x + e.b.x) / 2 + e.u.x * e.len * k) * M + e.n.x * side * 22, ((e.a.y + e.b.y) / 2 + e.u.y * e.len * k) * M + e.n.y * side * 16]));
    label([[`${metres(e.len)} м`, 12, "size"]], at, { must: true, first: true });
  });

  // ---------- ручки выбранной комнаты ----------
  if (!s.drag) sides.forEach((e, i) => {
    if (e.len * M < 60) return;
    const x = (e.a.x + e.b.x) / 2 * M, y = (e.a.y + e.b.y) / 2 * M; taken.push({ x, y, w: 18, h: 18, hard: true });
    out.push(`<g data-kind="plus" data-id="${i}" style="cursor:copy"><circle cx="${x}" cy="${y}" r="13" fill="transparent"/><circle cx="${x}" cy="${y}" r="8" fill="${CARD}" stroke="${ACCENT}" stroke-width="1.5"/><path d="M${x - 4} ${y}h8M${x} ${y - 4}v8" stroke="${ACCENT}" stroke-width="1.5"/><title>Добавить угол</title></g>`);
  });
  sides.forEach((e, i) => {
    const x = e.a.x * M, y = e.a.y * M, on = sel.corner === i; taken.push({ x, y, w: 14, h: 14, hard: true });
    out.push(`<g data-kind="corner" data-id="${i}"><circle cx="${x}" cy="${y}" r="15" fill="transparent"/><rect x="${x - 6}" y="${y - 6}" width="12" height="12" rx="3" fill="${on ? "#fff" : ACCENT}" stroke="${on ? ACCENT : CARD}" stroke-width="2"/></g>`);
  });

  // ---------- ручки выбранной мебели ----------
  const held = sel?.kind === "item" && s.tool === "move" && !s.drag ? f.items[sel.id] : null;
  if (held && FURNITURE[held.type]) {
    const z = sizeOf(held), near = Math.min(z.w, z.d) * M, r = near < 34 ? 5 : 6;
    G.footprint(held, z.w + 10 / M, z.d + 10 / M).forEach((p, i) => { taken.push({ x: p.x * M, y: p.y * M, w: 14, h: 14, hard: true }); out.push(`<g data-kind="size" data-id="${i}" style="cursor:${(i % 2 === 0) === (Math.round((held.rot || 0) / 90) % 2 === 0) ? "nwse" : "nesw"}-resize"><circle cx="${n1(p.x)}" cy="${n1(p.y)}" r="13" fill="transparent"/><circle cx="${n1(p.x)}" cy="${n1(p.y)}" r="${r}" fill="${ACCENT}" stroke="${CARD}" stroke-width="2"/><title>Потяните, чтобы изменить размер</title></g>`); });
  }

  // ---------- область под новый предмет ----------
  if (s.spot) {
    const { x, y, w, h } = s.spot; out.push(w && h ? `<rect x="${n1(x)}" y="${n1(y)}" width="${n1(w)}" height="${n1(h)}" rx="4" fill="${ACCENT}" fill-opacity=".22" stroke="${ACCENT}" stroke-width="2" stroke-dasharray="7 4" pointer-events="none"/>` : `<circle cx="${n1(x)}" cy="${n1(y)}" r="9" fill="${ACCENT}" fill-opacity=".35" stroke="${ACCENT}" stroke-width="2" pointer-events="none"/>`);
    if (w && h) label([[`${metres(w)} × ${metres(h)} м`, 13, "size"]], [[(x + w / 2) * M, y * M - 12], [(x + w / 2) * M, (y + h) * M + 12], [(x + w / 2) * M, (y + h / 2) * M]], { must: true, first: true });
  }

  // ---------- комната, которую рисуют по углам ----------
  if (s.poly) {
    const pts = [...s.poly, ...(s.cursor ? [s.cursor] : [])], first = s.poly[0];
    out.push(`<polyline points="${poly(pts)}" fill="none" stroke="${ACCENT}" stroke-width="${wall}" stroke-linejoin="round" pointer-events="none"/>`);
    s.poly.forEach((p, i) => out.push(`<circle cx="${n1(p.x)}" cy="${n1(p.y)}" r="${i ? 5 : 9}" fill="${i ? ACCENT : CARD}" stroke="${ACCENT}" stroke-width="2.5" pointer-events="none"/>`));
    if (s.cursor) { const a = s.poly.at(-1), b = s.cursor, len = Math.hypot(b.x - a.x, b.y - a.y), x = (a.x + b.x) / 2 * M, y = (a.y + b.y) / 2 * M; if (len > 0.3) label([[`${metres(len)} м`, 13, "size"]], [[x, y - 18], [x + 34, y]], { must: true, first: true }); }
    if (s.poly.length > 2) label([["Закончить", 11, "size"]], [[first.x * M, first.y * M - 20], [first.x * M, first.y * M + 20]], { must: true, first: true });
  }

  // подписи не вылезают за лист и по возможности не лежат на стенах
  for (const l of labels) { const fits = l.at.filter(([x, y]) => x > l.w / 2 && x < s.size.w * M - l.w / 2 && y > l.h / 2 && y < s.size.h * M - l.h / 2); if (fits.length) l.at = fits; }
  for (const w of runs) { const a = G.onRun(w, w.from), b = G.onRun(w, w.to); if (Math.min(Math.abs(w.u.x), Math.abs(w.u.y)) < 0.02) taken.push({ x: (a.x + b.x) / 2 * M, y: (a.y + b.y) / 2 * M, w: Math.abs(a.x - b.x) * M + wall, h: Math.abs(a.y - b.y) * M + wall, hard: false }); }
  labels.sort((a, b) => rank(a) - rank(b));
  G.placeLabels(labels, taken).forEach((at, i) => {
    if (!at) return;
    let y = at.y - labels[i].h / 2 + 1;
    for (const [t, z, cls] of labels[i].lines) { y += z * 0.625; out.push(`<text x="${at.x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${z}" class="${cls}">${esc(t)}</text>`); y += z * 0.625; }
  });
  return { svg: out.join(""), problems };
}
