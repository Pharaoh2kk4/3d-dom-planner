// История расхода: дни складываются в недели и месяцы, назад листается окнами.

const KEY = (d) => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
const plus = (d, days) => { const x = new Date(d); x.setDate(x.getDate() + days); return x; };
const monday = (d) => plus(d, -((d.getDay() + 6) % 7));
/** Сколько столбиков видно сразу. */
export const WINDOW = { day: 7, week: 8, month: 12 };

/**
 * Суточная статистика Home Assistant → дни подряд от first до today.
 * known: false - записей за день нет (датчика ещё не было), это не то же, что ноль.
 */
export function dayRows(stats, whole, devices, first, today) {
  const table = new Map();
  for (const id of new Set([...whole, ...devices])) {
    const days = new Map(); table.set(id, days);
    for (const x of stats?.[id] ?? []) if (x.change != null) { const k = KEY(new Date(x.start)); days.set(k, (days.get(k) ?? 0) + x.change); }
  }
  const out = [];
  for (let day = new Date(first); +day <= +today; day = plus(day, 1)) {
    const k = KEY(day); const of = (id) => table.get(id)?.get(k) ?? 0;
    out.push({ day, kwh: whole.reduce((s, id) => s + of(id), 0), parts: devices.map(of), known: whole.some((id) => table.get(id)?.has(k)) });
  }
  return out;
}

/** Столбики одного окна. back - на сколько окон листнули назад, 0 - сейчас. */
export function energyWindow(rows, mode, back = 0) {
  const n = WINDOW[mode]; const today = rows.at(-1).day;
  const start = (i) => { // начало i-го столбика; последний в текущем окне - сегодняшний
    const step = i - n + 1 - back * n;
    return mode === 'day' ? plus(today, step) : mode === 'week' ? plus(monday(today), step * 7) : new Date(today.getFullYear(), today.getMonth() + step, 1);
  };
  const bars = Array.from({ length: n }, (_, i) => {
    const from = start(i); const to = plus(start(i + 1), -1);
    const list = rows.filter((r) => r.known && +r.day >= +from && +r.day <= +to);
    return { key: String(KEY(from)), from, to: +to > +today ? today : to, now: +to >= +today, known: list.length > 0, days: list.length,
      kwh: list.reduce((s, r) => s + r.kwh, 0), cost: list.every((r) => r.cost != null) ? list.reduce((s, r) => s + r.cost, 0) : null,
      parts: rows[0].parts.map((_, k) => list.reduce((s, r) => s + r.parts[k], 0)) };
  });
  const oldest = rows.find((r) => r.known)?.day;
  return { bars, older: !!oldest && +oldest < +bars[0].from, newer: back > 0, kwh: bars.reduce((s, b) => s + b.kwh, 0) };
}

/** Средний расход за сутки в окне; сегодня не считаем, день ещё не кончился. null - сравнивать нечего. */
export function perDay(rows, bars) {
  const today = +rows.at(-1).day; const list = rows.filter((r) => r.known && +r.day >= +bars[0].from && +r.day <= +bars.at(-1).to && +r.day !== today);
  return list.length ? list.reduce((s, r) => s + r.kwh, 0) / list.length : null;
}
