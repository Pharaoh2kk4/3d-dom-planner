/**
 * Мебель на чертеже: у каждого предмета своя форма, как на планах архитекторов.
 * Рисуется вокруг (0, 0), лицо смотрит вниз, w и d в пикселях листа.
 */
const VERSION = new URL(import.meta.url).search;
const { LOOKS, cornerOf, isCorner } = await import(`./catalog.js${VERSION}`);

const n = (v) => v.toFixed(1), times = (k, f) => Array.from({ length: k }, (_, i) => f(i)).join("");
const HEX = /^#[0-9a-f]{6}$/i;

/** it - предмет, M - пикселей в метре, on - выбран. Возвращает кусок SVG. */
export function symbol(it, w, d, M, on) {
  const accent = "#f3a83c", look = it.look || {}, own = HEX.test(look.color) ? look.color : LOOKS[it.type]?.main[2] || "#cfd4da", line = on ? accent : "#d8c7a8", x = -w / 2, y = -d / 2;
  const body = `fill="${on ? accent : own}" fill-opacity="${it.type === "rug" ? 0.28 : on ? 0.4 : 0.55}" stroke="${line}" stroke-width="1.3"`, thin = `fill="none" stroke="${line}" stroke-width="1" stroke-opacity=".85"`;
  const rect = (a, b, p, q, r = 3, s = body) => (p > 0 && q > 0 ? `<rect x="${n(a)}" y="${n(b)}" width="${n(p)}" height="${n(q)}" rx="${n(Math.min(r, p / 2, q / 2))}" ${s}/>` : ""), oval = (a, b, p, q, s = body) => `<ellipse cx="${n(a)}" cy="${n(b)}" rx="${n(Math.max(0.5, p))}" ry="${n(Math.max(0.5, q))}" ${s}/>`, path = (v, s = thin) => `<path d="${v}" ${s}/>`;
  // лицевая сторона у прямоугольных вещей
  const front = path(`M${n(x + w * 0.18)} ${n(-y - 3)}H${n(-x - w * 0.18)}`, `stroke="#f4f3ed" stroke-width="2.2" stroke-opacity=".75" fill="none"`);
  const m = (v) => v * M;

  if (look.parts?.length) { // собран по фото: вид сверху по его деталям
    const parts = [...look.parts].sort((a, b) => a.y + a.h - b.y - b.h).map((p) => { const s = `fill="${HEX.test(p.c) ? p.c : own}" fill-opacity=".8" stroke="${line}" stroke-width=".7"`; return p.s === "box" || p.a ? rect((p.x - p.w / 2) * w, (p.z - p.d / 2) * d, p.w * w, p.d * d, 1, s) : oval(p.x * w, p.z * d, p.w * w / 2, p.d * d / 2, s); }).join("");
    return rect(x, y, w, d, 3, `fill="${on ? accent : "transparent"}" fill-opacity=".2" stroke="${line}" stroke-width="1" stroke-dasharray="4 3"`) + `<g pointer-events="none">${parts}</g>`;
  }
  switch (it.type) {
    case "bed": { const k = w < m(1.25) ? 1 : 2, pw = Math.min(m(0.7), (w - 8) / k - 4); return rect(x, y, w, d, 4) + rect(x, y, w, Math.max(3, m(0.1)), 2, thin) + times(k, (i) => rect((i - (k - 1) / 2) * (pw + 4) - pw / 2, y + m(0.16), pw, m(0.36), 5, thin)) + path(`M${n(x)} ${n(y + d * 0.38)}H${n(-x)}M${n(x)} ${n(y + d * 0.47)}H${n(-x)}`); }
    case "sofa": case "armchair": {
      const back = m(0.2), arm = Math.min(m(0.2), w * 0.2);
      if (isCorner(it)) {
        const c = cornerOf(w / M, d / M), seat = c.seat * M, long = c.long * M, s = look.shape === "left" ? -1 : 1, X = (v) => n(v * s);
        return path(`M${X(x)} ${n(y)}H${X(-x)}V${n(-y)}H${X(-x - long)}V${n(y + seat)}H${X(x)}Z`, body + ` stroke-linejoin="round"`) + path(`M${X(x + arm)} ${n(y + seat)}V${n(y + back)}H${X(-x - back)}V${n(y + d * 0.72)}M${X(-x - long)} ${n(y + seat)}V${n(y + back)}`);
      }
      const k = it.type === "sofa" ? Math.max(1, Math.round((w - 2 * arm) / m(0.68))) : 1; return rect(x, y, w, d, 7) + path(`M${n(x + arm)} ${n(-y)}V${n(y + back)}H${n(-x - arm)}V${n(-y)}` + times(k - 1, (i) => `M${n(x + arm + (w - 2 * arm) * (i + 1) / k)} ${n(y + back)}V${n(-y)}`));
    }
    case "chair": return rect(x, y + d * 0.12, w, d * 0.88, 5) + rect(x, y, w, d * 0.14, 2);
    case "coffee": return look.shape === "round" ? oval(0, 0, w / 2, d / 2) + oval(0, 0, w / 2 - 4, d / 2 - 4, thin) : rect(x, y, w, d, 5) + rect(x + 4, y + 4, w - 8, d - 8, 3, thin);
    case "dining": {
      const seats = Math.min(w, d) >= m(1.05), cs = m(0.4), chair = (a, b, t) => `<g transform="translate(${n(a)} ${n(b)}) rotate(${n(t)})">${rect(-cs / 2, -cs / 2, cs, cs, 5)}${path(`M${n(-cs / 2 + 2)} ${n(cs / 2 - 3)}H${n(cs / 2 - 2)}`)}</g>`;
      if (look.shape === "round") { const tw = seats ? w - m(0.62) : w, td = seats ? d - m(0.62) : d, k = seats ? Math.min(10, Math.max(3, Math.round(Math.PI * (tw + td) / 2 / m(0.72)))) : 0; return times(k, (i) => { const a = i / k * Math.PI * 2; return chair(Math.sin(a) * (tw / 2 + m(0.06)), Math.cos(a) * (td / 2 + m(0.06)), -a * 180 / Math.PI); }) + oval(0, 0, tw / 2, td / 2); }
      const td = seats ? d - m(0.68) : d, k = seats ? Math.min(8, Math.max(1, Math.floor((w / M - 0.1) / 0.62))) : 0; return times(k, (i) => [-1, 1].map((s) => chair((i - (k - 1) / 2) * ((w - m(0.1)) / k), s * (td / 2 + m(0.08)), s > 0 ? 0 : 180)).join("")) + rect(x, -td / 2, w, td, 5);
    }
    case "desk": return rect(x, y, w, d, 3) + rect(-m(0.25), y + m(0.1), m(0.5), m(0.05), 1, thin) + rect(-m(0.2), y + d - m(0.24), m(0.4), m(0.13), 2, thin) + front;
    case "wardrobe": { const slide = look.shape && look.shape !== "doors", k = Math.max(slide ? 2 : 1, Math.round(w / m(slide ? 0.85 : 0.52))); return rect(x, y, w, d, 2) + path(`M${n(x + 3)} 0H${n(-x - 3)}` + times(Math.floor(w / m(0.16)), (i) => { const a = x + m(0.1) + i * m(0.16); return `M${n(a)} ${n(-d * 0.28)}L${n(a + m(0.04))} ${n(d * 0.24)}`; }) + times(k - 1, (i) => `M${n(x + w * (i + 1) / k)} ${n(-y)}v-5`)) + front; }
    case "shelf": return rect(x, y, w, d, 1) + path(times(Math.max(1, Math.round(w / m(0.75))) - 1, (i) => { const a = x + w * (i + 1) / Math.max(1, Math.round(w / m(0.75))); return `M${n(a)} ${n(y)}V${n(-y)}`; }) + `M${n(x)} ${n(y)}L${n(-x)} ${n(-y)}`);
    case "dresser": case "nightstand": case "tvstand": { const k = Math.max(1, Math.round(w / m(it.type === "tvstand" ? 0.55 : 0.7))); return rect(x, y, w, d, 3) + path(times(k - 1, (i) => `M${n(x + w * (i + 1) / k)} ${n(y)}V${n(-y)}`)) + (it.type === "nightstand" ? oval(0, 0, w * 0.22, w * 0.22, thin) : it.type === "tvstand" ? rect(-w * 0.32, y + 2, w * 0.64, 3, 1, thin) : "") + front; }
    case "kitchen": { const k = Math.max(1, Math.round(w / m(0.6))); return rect(x, y, w, d, 2) + path(times(k - 1, (i) => `M${n(x + w * (i + 1) / k)} ${n(-y)}v${n(-d * 0.16)}`)) + rect(-w / 4 - m(0.27), -m(0.18), m(0.54), m(0.36), 5, thin) + oval(-w / 4, -m(0.24), 2, 2, thin) + front; }
    case "bath": return rect(x, y, w, d, 6) + rect(x + m(0.08), y + m(0.08), w - m(0.16), d - m(0.16), d * 0.36, thin) + oval(x + m(0.26), 0, 2.5, 2.5, thin);
    case "shower": return rect(x, y, w, d, 2) + path(`M${n(x)} ${n(y)}L${n(-x)} ${n(-y)}M${n(-x)} ${n(y)}L${n(x)} ${n(-y)}`) + oval(0, 0, 4, 4);
    case "toilet": return rect(x, y, w, d * 0.28, 3) + oval(0, y + d * 0.64, w * 0.42, d * 0.36) + oval(0, y + d * 0.66, w * 0.27, d * 0.24, thin);
    case "sink": return rect(x, y, w, d, 3) + oval(0, d * 0.06, Math.min(w * 0.36, m(0.26)), d * 0.32, thin) + oval(0, y + d * 0.14, 2, 2, thin);
    case "hanger": return rect(x, y, w, Math.max(3, d * 0.35), 2) + path(times(Math.max(2, Math.round(w / m(0.3))), (i) => `M${n(x + w * (i + 0.5) / Math.max(2, Math.round(w / m(0.3))))} ${n(y + d * 0.3)}v${n(d * 0.6)}`));
    case "rug": return look.shape === "round" ? oval(0, 0, w / 2, d / 2) + oval(0, 0, w / 2 - 5, d / 2 - 5, thin) : rect(x, y, w, d, 2) + rect(x + 5, y + 5, w - 10, d - 10, 1, thin);
    case "plant": { const r = Math.min(w, d) / 2, leaf = HEX.test(look.color2) ? look.color2 : "#3f9156"; return oval(0, 0, r, r, `fill="${on ? accent : leaf}" fill-opacity=".45" stroke="${line}"`) + path(times(8, (i) => { const a = i * Math.PI / 4; return `M0 0L${n(Math.cos(a) * r * 0.85)} ${n(Math.sin(a) * r * 0.85)}`; })); }
    case "picture": case "mirror": case "towel": return rect(x, y, w, Math.max(4, d * 0.6), 1);
    case "panel": return rect(x, y, w, d, 1) + path(`M${n(x)} ${n(-y)}L${n(-x)} ${n(y)}`);
    case "basket": return oval(0, 0, w / 2, d / 2) + oval(0, 0, w * 0.32, d * 0.32, thin);
    case "furnace": return rect(x, y, w, d, 3) + oval(0, 0, d * 0.22, d * 0.22, thin) + front;
    case "microwave": return rect(x, y, w, d, 2) + rect(x + 3, y + 3, w * 0.62, d - 6, 1, thin) + front;
    case "fridge": return rect(x, y, w, d, 3) + path(`M${n(x)} ${n(-y - d * 0.14)}H${n(-x)}`) + front;
    case "stove": return rect(x, y, w, d, 2) + [-1, 1].map((a) => [-1, 1].map((b) => oval(a * w * 0.23, b * d * 0.21 - d * 0.04, w * 0.14, w * 0.14, thin)).join("")).join("") + front;
    case "washer": return rect(x, y, w, d, 3) + oval(0, 0, w * 0.3, w * 0.3, thin) + front;
    case "dishwasher": return rect(x, y, w, d, 3) + path(`M${n(x)} ${n(y)}L${n(-x)} ${n(-y)}`) + front;
    case "car": return rect(x, y, w, d, m(0.42)) + rect(x + w * 0.12, y + d * 0.2, w * 0.76, d * 0.42, m(0.2), thin) + path(`M${n(x + w * 0.12)} ${n(y + d * 0.66)}Q0 ${n(y + d * 0.74)} ${n(-x - w * 0.12)} ${n(y + d * 0.66)}`) + front;
    default: return rect(x, y, w, d, 3) + path(`M${n(x)} ${n(y)}L${n(-x)} ${n(-y)}M${n(-x)} ${n(y)}L${n(x)} ${n(-y)}`, thin.replace(".85", ".35")) + front;
  }
}
