// Примерная стоимость электричества по ступеням het.uz: чем больше набежало
// за месяц, тем дороже следующий киловатт-час.

/** tiers: [[верхняя граница или null, цена]…]. Стоимость расхода kwh с начала месяца. */
export function monthCost(tiers, kwh) {
  let sum = 0; let from = 0;
  for (const [to, price] of tiers) {
    const end = to ?? Infinity;
    if (kwh > from) sum += (Math.min(kwh, end) - from) * price;
    from = end;
  }
  return sum;
}

/** Цена следующего киловатт-часа при уже набежавшем за месяц kwh. */
export const priceAt = (tiers, kwh) => (tiers.find(([to]) => to == null || kwh < to) ?? tiers.at(-1))[1];

/**
 * days: [{day: Date, kwh}] подряд, первый - первое число месяца. К каждому добавляется
 * cost: сколько стоил именно этот день с учётом ступени, до которой дошёл месяц.
 */
export function withCosts(days, tiers) {
  let month = -1; let total = 0;
  return days.map((d) => {
    if (d.day.getMonth() !== month) { month = d.day.getMonth(); total = 0; }
    const before = monthCost(tiers, total); total += d.kwh;
    return { ...d, month: total, cost: monthCost(tiers, total) - before };
  });
}

/** 6 370 → «6 400 сум»: цена примерная, лишняя точность только путает. */
export function sum(value) {
  const step = value >= 10_000 ? 1000 : value >= 1000 ? 100 : 10;
  return `${(Math.round(value / step) * step).toLocaleString('ru-RU')} сум`;
}
