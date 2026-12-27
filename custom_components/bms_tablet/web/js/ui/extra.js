// Страницы новой главной: «Приборы», «Отчёт», «Календарь», «Ещё», графики
// датчиков и спящий экран.

import { h, icon } from './dom.js';
import { press, sectionTitle, grid, navTile, emptySection, actionButton } from './components.js';
import { climateCard, equipmentCard, fanGroup } from './controls.js';
import { roomPages, pageOf, isCurtain } from '../model/navigation.js';
import { hasSpeed, GUARD, openingsOf } from '../model/devices.js';
import { formatTemp, plural } from '../model/summary.js';
import { withCosts, sum } from '../model/tariff.js';
import { energyWindow, perDay } from '../model/energy.js';

export const DEVICES = 'Приборы';
export const REPORT = 'Отчёт';
export const CALENDAR = 'Календарь';
export const MORE = 'Ещё';

const KIND = {
  temp: { title: 'Температура', field: 'airTemp', unit: '°', color: '#E0C79C' },
  floor: { title: 'Тёплый пол', field: 'floorTemp', unit: '°', color: '#E08A5F' },
  hum: { title: 'Влажность', field: 'humidity', unit: '%', color: '#A7CDE2' },
};

/** SVG рисуется строкой: внутри только числа и цвета из этого файла. */
function svg(cls, key, markup) {
  const el = h('div.' + cls, { 'data-key': key });
  el.innerHTML = markup;
  return el;
}
const two = (n) => String(n).padStart(2, '0');

/** График за сутки. lines: [{points, color}] с одной единицей измерения. */
export function chart(lines, unit, key) {
  const all = lines.flatMap((l) => l.points.map((p) => p[1]));
  const from = lines[0].points[0][0]; const to = lines[0].points.at(-1)[0];
  const lo = Math.floor(Math.min(...all) - 1); const hi = Math.ceil(Math.max(...all) + 1);
  const x = (t) => (30 + ((t - from) / Math.max(1, to - from)) * 280).toFixed(1); const y = (v) => (84 - ((v - lo) / (hi - lo)) * 74).toFixed(1);
  const hours = []; const tick = new Date(from); tick.setMinutes(0, 0, 0);
  while (+tick <= to) { if (+tick >= from && tick.getHours() % 6 === 0) hours.push(new Date(tick)); tick.setHours(tick.getHours() + 1); }
  return svg('chart', key, `<svg viewBox="0 0 320 100" aria-hidden="true">${[lo, (lo + hi) / 2, hi].map((v) => `<line x1="30" x2="310" y1="${y(v)}" y2="${y(v)}" stroke="#ffffff18"/><text x="2" y="${+y(v) + 3}">${Math.round(v)}${unit}</text>`).join('')}
    ${hours.map((d) => `<text x="${x(+d)}" y="97" text-anchor="middle">${two(d.getHours())}:00</text>`).join('')}
    ${lines.map((l) => `<polyline points="${l.points.map(([t, v]) => `${x(t)},${y(v)}`).join(' ')}" fill="none" stroke="${l.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`).join('')}</svg>`);
}

/** Чем меряют в комнате: свой датчик, а если его нет, термостат (пол) или кондиционер. */
function gauge(room, kind) {
  const { field } = KIND[kind];
  if (room?.sensors?.[field + 'Id']) return { id: room.sensors[field + 'Id'], now: room.sensors[field] };
  if (kind === 'hum') return null;
  const order = kind === 'floor' ? ['FLOOR'] : ['RADIATOR', 'CONVECTOR', 'AC'];
  const d = order.flatMap((k) => (room?.climates ?? []).filter((c) => c.kind === k)).find((c) => c.available && c.current != null);
  return d ? { id: d.id, attribute: 'current_temperature', now: d.current, by: d.kind === 'AC' ? 'по кондиционеру' : 'по термостату' } : null;
}
/** Заряд батарейки: значок с уровнем и проценты. */
const batteryChip = (b) => (!b ? null : h('span.bat', { class: b.low ? 'low' : '', title: 'Заряд батареи' }, h('u', h('i', { style: `width:${b.level ?? (b.low ? 8 : 100)}%` })), b.level === null ? (b.low ? 'села' : 'в норме') : `${b.level}%`));

const wait = (loading) => h('div.chart-none', loading ? 'Загружаем историю…' : 'За сутки записей нет');

/** Карточка «Датчики» в комнате: температура и пол вместе, влажность отдельно. */
export function sensorsCard(room, ctx) {
  const got = Object.entries(KIND).map(([id, k]) => ({ ...k, kind: id, from: gauge(room, id) })).filter((k) => k.from)
    .map((k) => ({ ...k, now: k.from.now, battery: room.probes?.find((p) => p.id === k.from.id)?.battery, ...ctx.data.history(k.from.id, k.from.attribute) }));
  const guards = room?.guards ?? [];
  if (!got.length && !guards.length) return null;
  const heat = got.filter((k) => k.unit === '°' && k.points.length > 1); const hum = got.filter((k) => k.unit === '%' && k.points.length > 1);
  return h('section.card.full', { 'data-key': 'sensors:' + room.id },
    h('div.card-head', h('div.title', 'Датчики'), h('div.legend', got.map((k) => h('span', { style: `--c:${k.color}` }, `${k.title} ${formatTemp(k.now)}${k.unit}`, batteryChip(k.battery))))),
    guards.length ? h('div.guards', guards.map((g) => h('div.guard', { class: g.available && g.isOn ? (GUARD[g.kind].alarm ? 'alarm' : 'on') : '', 'data-key': 'g:' + g.id }, h('span', g.name, g.lights ? h('small', g.lights) : null), h('b', !g.available ? 'Нет связи' : g.isOn ? GUARD[g.kind].on : GUARD[g.kind].off), batteryChip(g.battery)))) : null,
    !got.length ? null : h('div.charts', heat.length ? chart(heat, '°', 'c:heat') : null, hum.length ? chart(hum, '%', 'c:hum') : null, !heat.length && !hum.length ? wait(got.some((k) => k.loading)) : null));
}

// ------------------------------------------------------------------ приборы

/** Все приборы дома по комнатам: кондиционеры, техника, вытяжки. */
export function devicesPage(rooms, g, ctx) {
  const out = [];
  for (const room of rooms) {
    const cards = room.climates.filter((d) => d.kind === 'AC').map((d) => climateCard(d, room.name, { key: 'da:' + d.id, ctx }));
    const fans = room.toggles.filter((d) => d.kind === 'FAN' && hasSpeed(d));
    const simple = room.toggles.filter((d) => !fans.includes(d) && d.kind !== 'IRRIGATION');
    if (simple.length) cards.push(equipmentCard(simple, { perRow: 2, key: 'de:' + room.id, ctx }));
    fans.forEach((d) => cards.push(fanGroup(room.name, d, { key: 'df:' + d.id, ctx })));
    if (cards.length) out.push(sectionTitle(pageOf(room), 'dt:' + room.id), grid(g.columns, cards, 'dg:' + room.id));
  }
  return out.length ? out : [emptySection()];
}

// -------------------------------------------------------------------- отчёт

/** Все датчики дома по комнатам: что показывают и сколько осталось заряда. */
function sensorCards(rooms, g) {
  const list = rooms.map((r) => ({ room: r, rows: [
    ...(r.probes ?? []).map((p) => { const k = Object.values(KIND).find((x) => x.field === p.field); return { id: p.id, name: p.name, battery: p.battery, text: p.available ? `${formatTemp(p.value)}${k.unit}` : 'Нет связи', off: !p.available }; }),
    ...(r.guards ?? []).map((x) => ({ id: x.id, name: x.name, note: x.lights, battery: x.battery, text: !x.available ? 'Нет связи' : x.isOn ? GUARD[x.kind].on : GUARD[x.kind].off, off: !x.available, alarm: x.available && x.isOn && !!GUARD[x.kind].alarm })),
    ...(r.climates ?? []).filter((c) => c.battery).map((c) => ({ id: c.id, name: c.name, battery: c.battery, text: c.available ? (c.current != null ? `${formatTemp(c.current)}°` : 'На связи') : 'Нет связи', off: !c.available })),
  ] })).filter((x) => x.rows.length);
  const row = (s, where) => h('div.sensor-row', { class: s.alarm ? 'alarm' : s.off ? 'off-line' : '', 'data-key': 's:' + s.id }, h('span', s.name, where || s.note ? h('small', where || s.note) : null), h('b', s.text), batteryChip(s.battery) ?? h('span.bat.none', '—'));
  const low = list.flatMap((x) => x.rows.filter((s) => s.battery?.low).map((s) => ({ ...s, where: pageOf(x.room) }))).sort((a, b) => (a.battery.level ?? 0) - (b.battery.level ?? 0));
  const doors = openingsOf(rooms, isCurtain); const open = doors.filter((d) => d.open);
  const all = list.flatMap((x) => x.rows); const lost = all.filter((s) => s.off).length;
  return [
    h('div.chart-none', { 'data-key': 'sen:sum' }, `${all.length} ${plural(all.length, 'датчик', 'датчика', 'датчиков')}${lost ? ` · без связи: ${lost}` : ' · все на связи'}${all.some((s) => s.battery) ? (low.length ? ` · пора менять батарейки: ${low.length}` : ' · батарейки в порядке') : ''}`),
    low.length ? h('section.card.warn', { 'data-key': 'sen:low' }, h('div.card-head', h('div.title', 'Пора менять батарейки')), low.map((s) => row(s, s.where))) : null,
    doors.length ? h('section.card', { 'data-key': 'sen:open' }, h('div.card-head', h('div.title', 'Двери и окна'), h('div.now-value', open.length ? `открыто: ${open.length}` : 'всё закрыто')),
      doors.map((d) => h('div.sensor-row', { class: d.available ? '' : 'off-line', 'data-key': 'o:' + d.id }, h('span', d.name, h('small', pageOf(d.room))), h('b', !d.available ? 'Нет связи' : d.open ? 'Открыто' : 'Закрыто')))) : null,
    grid(g.columns, list.map((x) => h('section.card', { 'data-key': 'sen:' + x.room.id }, h('div.card-head', h('div.title', pageOf(x.room))), x.rows.map((s) => row(s)))), 'sensors'),
  ].filter(Boolean);
}

export function reportPage(rooms, g, ctx) {
  const tabs = Object.entries(KIND).filter(([id]) => rooms.some((r) => gauge(r, id))).map(([id, k]) => [id, k.title]);
  if (rooms.some((r) => r.probes?.length || r.guards?.length || r.climates?.some((c) => c.battery))) tabs.push(['sensors', 'Датчики']);
  const energy = ctx.data.energy();
  if (energy) tabs.unshift(['energy', 'Энергия']);
  if (!tabs.length) return [h('div.empty', 'Для отчёта нужны датчики температуры или влажности в комнатах либо панель «Энергия» в Home Assistant.')];
  const now = tabs.some(([id]) => id === ctx.ui.report) ? ctx.ui.report : tabs[0][0];
  const out = [h('div.tabs-row', { 'data-key': 'tabs' }, tabs.map(([id, title]) => actionButton(title, { act: { ui: 'report', tab: id }, on: id === now, key: 'rt:' + id })))];
  if (now === 'energy') return [...out, ...energyCards(ctx, g, ctx.data.tariff())];
  if (now === 'sensors') return [...out, ...sensorCards(rooms, g)];
  const k = KIND[now];
  out.push(grid(g.columns, rooms.map((r) => [r, gauge(r, now)]).filter(([, from]) => from).map(([r, from]) => {
    const { points, loading } = ctx.data.history(from.id, from.attribute); const v = points.map((p) => p[1]);
    return h('section.card', { 'data-key': `rep:${now}:${r.id}` },
      h('div.card-head', h('div.title', pageOf(r), from.by ? h('small.by', from.by) : null), h('div.now-value', `${formatTemp(from.now)}${k.unit}`)),
      points.length > 1 ? chart([{ points, color: k.color }], k.unit, 'c') : wait(loading),
      v.length ? h('div.chart-foot', `мин ${formatTemp(Math.min(...v))}${k.unit} · средн ${formatTemp(v.reduce((a, b) => a + b, 0) / v.length)}${k.unit} · макс ${formatTemp(Math.max(...v))}${k.unit}`) : null);
  }), 'report'));
  return out;
}

const kwh = (v) => `${v.toLocaleString('ru-RU', { maximumFractionDigits: 1 })} кВт·ч`;
const PERIODS = [['day', 'Дни'], ['week', 'Недели'], ['month', 'Месяцы']];
const dayName = (d) => d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
/** «22–28 декабря», «29 декабря – 4 января», с годом, если он не нынешний. */
function spanName(from, to) {
  const year = to.getFullYear() === new Date().getFullYear() ? '' : ` ${to.getFullYear()}`;
  if (+from === +to) return dayName(to) + year;
  return (from.getMonth() === to.getMonth() ? `${from.getDate()}–${dayName(to)}` : `${dayName(from)} – ${dayName(to)}`) + year;
}
function barName(b, mode) {
  if (mode === 'day') return b.now ? 'Сегодня' : cap(b.from.toLocaleDateString('ru-RU', { weekday: 'long' })) + ', ' + spanName(b.from, b.from);
  if (mode === 'week') return spanName(b.from, b.to);
  return cap(b.from.toLocaleDateString('ru-RU', { month: 'long' })) + ` ${b.from.getFullYear()}`;
}
const barLabel = (b, mode) => (mode === 'day' ? b.from.toLocaleDateString('ru-RU', { weekday: 'short' }) : mode === 'week' ? `${b.from.getDate()}.${two(b.from.getMonth() + 1)}` : b.from.toLocaleDateString('ru-RU', { month: 'long' }).slice(0, 3));

function energyCards(ctx, g, tariff) {
  const { value: past, loading } = ctx.data.energyPast();
  if (!past) return [h('div.chart-none', { 'data-key': 'en:none' }, loading ? 'Загружаем расход…' : 'Расход не загрузился. Повторим через минуту')];
  const { mode = 'day', back = 0, pick = null } = ctx.ui.energy ?? {};
  const rows = tariff ? withCosts(past.rows, tariff.tiers) : past.rows;
  const now = energyWindow(rows, mode, back); const { bars } = now;
  const known = bars.filter((b) => b.known); const chosen = known.find((b) => b.key === pick) ?? known.at(-1) ?? null;
  const most = Math.max(0.1, ...bars.map((b) => b.kwh)); const tight = mode === 'month';
  const go = (next) => ({ ui: 'energy', mode, back, ...next });
  // с прошлым окном сравниваем средний день: иначе неполная неделя всегда выглядит экономной
  const mean = perDay(rows, bars); const prev = now.older ? energyWindow(rows, mode, back + 1) : null;
  const before = prev && prev.bars[0].days && +rows.find((r) => r.known).day <= +prev.bars[0].from ? perDay(rows, prev.bars) : null; // прошлое окно записано целиком
  const shift = mean && before ? Math.round((mean / before - 1) * 100) : null;
  const total = bars.every((b) => b.cost != null) ? bars.reduce((s, b) => s + b.cost, 0) : null;
  const last = rows.at(-1); const month = rows.filter((d) => d.day.getMonth() === last.day.getMonth() && d.day.getFullYear() === last.day.getFullYear());

  const rest = chosen && past.grid ? chosen.kwh - chosen.parts.reduce((s, v) => s + v, 0) : 0;
  const parts = chosen ? past.names.map((name, i) => ({ name, kwh: chosen.parts[i] })).sort((a, b) => b.kwh - a.kwh) : [];
  if (rest > 0.05 && parts.length) parts.push({ name: 'Остальной дом', kwh: rest, rest: true });
  const top = Math.max(0.1, ...parts.map((d) => d.kwh)); const price = chosen?.kwh > 0 && chosen.cost != null ? chosen.cost / chosen.kwh : 0;

  return [
    h('div.energy-nav', { 'data-key': 'en:nav' },
      h('div.seg', PERIODS.map(([id, title]) => press('seg-item', { act: { ui: 'energy', mode: id }, on: id === mode, key: 'en:' + id, label: title }, title))),
      h('div.energy-span', press('action', { act: go({ back: back + 1, pick: null }), enabled: now.older, label: 'Раньше', key: 'en:old' }, h('span', '‹')),
        h('span', spanName(bars[0].from, bars.at(-1).to)), press('action', { act: go({ back: back - 1, pick: null }), enabled: now.newer, label: 'Позже', key: 'en:new' }, h('span', '›')))),
    grid(Math.min(2, g.columns), [
      h('section.card', { 'data-key': 'en:days' }, h('div.card-head', h('div.title', { day: 'По дням', week: 'По неделям', month: 'По месяцам' }[mode]), h('div.now-value', kwh(now.kwh), total != null ? h('small.by', `≈ ${sum(total)}`) : null)),
        h('div.bars', { class: tight ? 'tight' : '' }, bars.map((b) => press('bar', { act: go({ pick: b.key }), on: b === chosen, enabled: b.known, key: 'b:' + mode + b.key, label: `${barName(b, mode)}: ${b.known ? kwh(b.kwh) : 'нет данных'}` },
          h('small', b.known ? b.kwh.toLocaleString('ru-RU', { maximumFractionDigits: b.kwh < 100 ? 1 : 0 }) : '—'), h('i', { style: `height:${Math.round((b.kwh / most) * 120)}px` }), h('small', barLabel(b, mode)),
          b.cost != null && b.known && !tight ? h('small.price', sum(b.cost).replace(' сум', '')) : null))),
        mean ? h('div.month-cost', h('span', `В среднем за день ${kwh(mean)}`), shift ? h('b', `на ${Math.abs(shift)}% ${shift > 0 ? 'больше' : 'меньше'}, чем ${{ day: 'неделей раньше', week: 'за 8 недель до этого', month: 'годом раньше' }[mode]}`) : null) : null,
        last.cost != null && !back ? h('div.month-cost', h('span', `С 1 ${dayName(last.day).split(' ')[1]}: ${kwh(last.month)}`), h('b', `≈ ${sum(month.reduce((s, d) => s + d.cost, 0))}`)) : null,
        last.cost != null ? h('div.chart-foot', `Цена примерная, в сумах, по нынешнему тарифу het.uz от ${tariff.updated.toLocaleDateString('ru-RU')}`) : null),
      chosen ? h('section.card', { 'data-key': 'en:dev' }, h('div.card-head', h('div.title', barName(chosen, mode)), h('div.now-value', kwh(chosen.kwh), chosen.cost != null ? h('small.by', `≈ ${sum(chosen.cost)}`) : null)),
        parts.length ? parts.map((d) => h('div.meter', { class: d.rest ? 'rest' : '', 'data-key': 'm:' + d.name }, h('span', d.name), h('b', h('i', { style: `width:${Math.round((d.kwh / top) * 100)}%` })), h('span', kwh(d.kwh), price && d.kwh ? h('small.price', `≈ ${sum(d.kwh * price)}`) : null)))
          : h('div.chart-foot', 'Чтобы видеть расход по приборам, добавьте их в панель «Энергия» Home Assistant'),
        chosen.now && mode !== 'day' ? h('div.chart-foot', 'Ещё не закончилось, считаем по сегодня') : null) : null,
    ].filter(Boolean), 'energy')];
}

// ---------------------------------------------------------------- календарь

export const isoDay = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const cap = (s) => s[0].toUpperCase() + s.slice(1);

export function calendarPage(ctx) {
  const today = isoDay(new Date()); const day = ctx.ui.day ?? today; const [y, m] = (ctx.ui.month ?? day.slice(0, 7)).split('-').map(Number);
  const { plans, failed } = ctx.data.agenda(); const first = new Date(y, m - 1, 1);
  const busy = new Set(plans.filter((p) => !p.done).map((p) => p.day));
  const list = plans.filter((p) => p.day === day).sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));
  const cells = Array.from({ length: (first.getDay() + 6) % 7 }, () => h('span'));
  for (let n = 1; n <= new Date(y, m, 0).getDate(); n++) {
    const id = isoDay(new Date(y, m - 1, n));
    cells.push(press('day', { act: { ui: 'day', day: id }, on: id === day, key: 'd:' + id, label: `${n}${busy.has(id) ? ', есть планы' : ''}` }, String(n), busy.has(id) ? h('u') : null));
    if (id === today) cells.at(-1).classList.add('today');
  }
  const step = (by) => { const d = new Date(y, m - 1 + by, 1); return isoDay(d).slice(0, 7); };
  return [h('div.cal', { 'data-key': 'cal' },
    h('section.card', { 'data-key': 'cal:month' },
      h('div.card-head', press('action', { act: { ui: 'month', month: step(-1) }, label: 'Предыдущий месяц' }, h('span', '‹')), h('div.title.mid', cap(first.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' }))), press('action', { act: { ui: 'month', month: step(1) }, label: 'Следующий месяц' }, h('span', '›'))),
      h('div.days', { 'data-key': 'days:' + y + '-' + m }, ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((d) => h('small', d)), cells)),
    h('section.card', { 'data-key': 'cal:day' },
      h('div.card-head', h('div.title', cap(new Date(day + 'T00:00').toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })))),
      failed ? h('div.chart-none', 'Планы не загрузились. Обновите интеграцию «3D Dom Planner» в Home Assistant.') : null,
      list.map((p) => h('div.plan', { class: p.done ? 'done' : '', 'data-key': 'p:' + p.id },
        press('action', { act: { ui: 'plan-done', id: p.id, done: !p.done }, on: p.done, label: p.done ? 'Вернуть в планы' : 'Отметить выполненным' }, h('span', p.done ? '✓' : '')),
        h('b', p.time || 'весь день'), h('span', p.text),
        press('action', { act: { ui: 'plan-delete', id: p.id }, label: 'Удалить: ' + p.text }, icon('ic_close')))),
      !list.length && !failed ? h('div.chart-none', { 'data-key': 'none' }, 'На этот день планов нет') : null,
      h('form.plan-add', { 'data-plan-form': day, 'data-key': 'form' }, h('input.search', { name: 'time', type: 'time', 'aria-label': 'Время' }),
        h('input.search.wide', { name: 'text', placeholder: 'Новый план', maxlength: 120, autocomplete: 'off', required: true }), h('button.press.action', { type: 'submit' }, h('span', 'Добавить')))))];
}

export const morePage = (sections, icons) => [grid(1, sections.map((s) => navTile(s, icons[s], s, 'more:' + s)), 'more')];

// ------------------------------------------------------------ спящий экран

export function saver(ctx, summary) {
  const cell = (big, small) => h('div', h('b', big), h('small', small));
  return h('div.saver', { 'data-key': 'saver' },
    h('div.saver-day', cap(new Date().toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' }))),
    h('div.saver-time', ctx.clock),
    h('div.saver-row', summary.airTemp != null ? cell(formatTemp(summary.airTemp) + '°', 'в доме') : null,
      ctx.weather?.temperature != null ? cell(Math.trunc(ctx.weather.temperature) + '°', 'на улице') : null,
      cell(String(summary.lightsOn), plural(summary.lightsOn, 'лампа горит', 'лампы горят', 'ламп горят'))));
}
