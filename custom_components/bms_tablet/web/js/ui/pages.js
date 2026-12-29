// Страницы: главная (вариант «В»), зона, комната, разделы Свет/Климат/
// Отопление/Шторы. Порядок и состав — как в PremiumHouse (PremiumHome.kt).

import { h, icon } from './dom.js';
import {
  press, sectionTitle, emptySection, grid, fullCell, bulkPair, navTile, actionButton, holdButton, equipmentIcon, configured, lightIcon, litIcon,
} from './components.js';
import { zoneGroup, floorHeatingCard, irrigationCard, equipmentCard, fanGroup, climateCard, climateGroupCard, coverCard, coverGroupCard } from './controls.js';
import { roomCard } from './photos.js';
import { musicPage, MUSIC } from './music.js';
import { cameraPage } from './cameras.js';
import { SCENES, hasScenes, scenesPage } from './scenes.js';
import { DEVICES, REPORT, CALENDAR, MORE, devicesPage, reportPage, calendarPage, morePage, sensorsCard } from './extra.js';
import { GUARD, alarmsOf, openingsOf } from '../model/devices.js';
import { CAMERAS, hasCameras } from '../model/cameras.js';
import { roomPages, pageKey, pageOf, isCurtain, floorCards, coverGroups, isHallRoom, isFloorHeatingRelay } from '../model/navigation.js';
import { availableModes, hasSpeed } from '../model/devices.js';
import { formatTemp, gatesLabel, plural, pageModel, roomAir } from '../model/summary.js';
import { climatesOn, climatesOff, relaysSet, lightsSet, curtainsCommand } from '../model/actions.js';

const TILES_PER_CARD = 2;

/** Сетка страницы от ширины, как PageGrid: 1 / 2 / 3 / 4 колонки. */
export function pageGrid(width) {
  const columns = width < 616 ? 1 : width < 960 ? 2 : width >= 1500 ? 4 : 3;
  return {
    columns,
    phone: width < 616,
    cardWidth: (width - (columns - 1) * 16) / columns,
    spansFull: (tiles) => columns > 1 && tiles > TILES_PER_CARD * 2,
    tilesPerRow: (full) => (full ? TILES_PER_CARD * columns : TILES_PER_CARD),
    navColumnsFor(count) {
      const nav = columns * 2;
      if (count <= 0) return nav;
      const empty = (c) => (c - (count % c)) % c;
      const rows = (c) => Math.ceil(count / c);
      return [columns, nav].sort((a, b) => empty(a) - empty(b) || rows(a) - rows(b))[0];
    },
  };
}

export function renderPage(route, rooms, selected, ctx) {
  const model = pageModel(rooms, selected);
  const g = ctx.grid;
  if (!rooms.length) return [h('div.empty', 'В доме пока нет устройств. Их добавляют в Home Assistant: «3D Dom Planner».')];
  if (route === 'home') return dashboardPage(model, { ...ctx, rooms });
  if (route === DEVICES) return devicesPage(rooms, g, ctx);
  if (route === REPORT) return reportPage(rooms, g, ctx);
  if (route === CALENDAR) return calendarPage(ctx);
  if (route === SCENES) return hasScenes(ctx.settings) ? scenesPage(rooms, g, ctx) : [emptySection()];
  if (route === MORE) return morePage(phoneSections({ ...ctx, rooms }).more, SECTION_ICON);
  const title = ctx.title;
  if (route.startsWith('zone:') && !['Терраса', 'Двор', 'Бассейн'].includes(title)) return floorPage(selected, title, ctx);
  // Группа комнат — та же страница этажа, карточки её комнат.
  if (route.startsWith('group:')) return floorPage(selected, title, ctx, false);
  const outdoor = ctx.weather?.temperature ?? null;
  if (route === 'Отопление') return heatingPage(model, outdoor, g, ctx);
  if (route === 'Климат') return climatePage(model, outdoor, g, ctx);
  if (route === 'Свет') return lightPage(model, g, ctx);
  if (route === 'Шторы') return curtainPage(model, g, ctx);
  if (route === MUSIC) return musicPage(ctx.speakers ?? [], g, ctx);
  if (route === CAMERAS) return cameraPage(rooms, g, ctx);
  return roomPage(model, selected, g, ctx);
}

/** Есть ли в доме что показать в разделе. Пустых разделов на экране нет: появится прибор, появится и раздел. */
function filled(ctx) {
  const rooms = ctx.rooms ?? [];
  const warm = (r) => r.climates.some((d) => d.kind !== 'AC');
  const has = {
    'Свет': () => rooms.some((r) => r.lights.length),
    'Климат': () => rooms.some((r) => r.climates.length || r.toggles.some((d) => d.kind === 'FAN' || isFloorHeatingRelay(d))),
    [DEVICES]: () => rooms.some((r) => r.climates.some((d) => d.kind === 'AC') || r.toggles.some((d) => d.kind !== 'IRRIGATION')),
    'Отопление': () => ctx.heatingTab || rooms.some((r) => warm(r) || r.toggles.some(isFloorHeatingRelay)),
    'Шторы': () => rooms.some((r) => r.covers.some(isCurtain)),
  };
  return (section) => !has[section] || has[section]();
}

/** Телефон: внизу первые три раздела, остальное за «Ещё». */
function phoneSections(ctx) {
  const all = dashSections(ctx);
  return all.length <= 4 ? { bar: all, more: [] } : { bar: all.slice(0, 3), more: all.slice(3) };
}
/** Разделы главной с 3D-домом. */
function dashSections(ctx) {
  return ['Свет', 'Климат', DEVICES, REPORT, ...(ctx.showHeating !== false ? ['Отопление'] : []), 'Шторы', ...(hasScenes(ctx.settings) ? [SCENES] : []), CALENDAR,
    ...(ctx.showMusic !== false && ctx.speakers?.length ? [MUSIC] : []), ...(hasCameras(ctx.rooms) ? [CAMERAS] : [])].filter(filled(ctx));
}
/** Разделы кнопками: внизу главной, на ноутбуке слева на всех страницах, на телефоне снизу. */
export function sectionBar(ctx, route) {
  const phone = ctx.device === 'phone' ? phoneSections(ctx) : null;
  const list = phone ? ['home', ...phone.bar, ...(phone.more.length ? [MORE] : [])] : ctx.device === 'laptop' ? ['home', ...dashSections(ctx)] : dashSections(ctx);
  const open = route === 'home' || list.includes(route) ? route : route.startsWith('room:') || route.startsWith('zone:') ? 'home' : MORE;
  return h('nav.dash-nav', { 'data-key': 'nav', 'aria-label': 'Разделы' }, list.map((s) => {
    const tile = navTile(s === 'home' ? 'Дом' : s, s === 'home' ? 'premium_home' : SECTION_ICON[s], s, 'nav:' + s, false);
    if (ctx.device !== 'tablet' && s === open) { tile.classList.add('on'); tile.setAttribute('aria-current', 'page'); }
    return tile;
  }));
}

/**
 * Главная: цифры, 3D-дом, комнаты и разделы на одном экране. Пока чертежа нет,
 * на месте дома просторнее стоят комнаты.
 */
function dashboardPage(model, ctx) {
  const s = model.summary;
  const all = model.allLights;
  const damp = ctx.rooms.map((r) => r.sensors.humidity).filter((v) => v != null);
  const busy = ctx.rooms.flatMap((r) => [...r.toggles.filter((d) => d.available).map((d) => d.isOn), ...r.climates.filter((d) => d.available && d.kind === 'AC').map((d) => d.mode !== 'off')]);
  const working = busy.filter(Boolean).length;
  const doors = openingsOf(ctx.rooms, isCurtain).filter((d) => d.available); const opened = doors.filter((d) => d.open).length;
  const leaks = ctx.rooms.flatMap((r) => (r.guards ?? []).filter((x) => x.kind === 'leak' && x.available)); const wet = leaks.some((x) => x.isOn);
  const water = leaks.length ? (wet ? 'протечка!' : 'сухо') : null;
  const energy = ctx.data?.energy(); const used = energy?.today > 0 ? ` · ${energy.today.toLocaleString('ru-RU', { maximumFractionDigits: 1 })}\u00a0кВт·ч` : '';
  const stats = [
    ctx.rooms.some((r) => r.lights.length) ? stat('Свет в доме', 'ic_light', s.lightsOn > 0 ? String(s.lightsOn) : 'Выкл.',
      s.lightsOn > 0 ? plural(s.lightsOn, 'лампа горит', 'лампы горят', 'ламп горят') : 'свет', 'Свет') : null,
    s.airTemp != null ? stat('Температура в доме', 'ic_thermo', formatTemp(s.airTemp) + '°', damp.length ? `в доме · ${Math.round(damp.reduce((a, b) => a + b, 0) / damp.length)}% влажн.` : 'в доме', 'Климат') : null,
    busy.length ? stat('Приборы', 'ic_power', working ? String(working) : 'Выкл.', working ? (used ? plural(working, 'прибор', 'прибора', 'приборов') : plural(working, 'прибор работает', 'прибора работают', 'приборов работают')) + used : 'приборы' + used, DEVICES) : null,
    doors.length || leaks.length ? stat('Двери, окна и датчики', doors.length ? (opened ? 'ic_lock_open' : 'ic_lock') : 'drop', doors.length ? (opened ? String(opened) : 'Закрыто') : wet ? 'Вода!' : 'Сухо',
      doors.length ? ['двери и окна', water].filter(Boolean).join(' · ') : 'датчики воды', { ui: 'report', tab: 'sensors', page: REPORT }) : null,
    s.gates > 0 && s.gateZone ? stat('Ворота', 'premium_gate', gatesLabel(s.gates, s.gatesOpen), 'ворота', 'zone:' + s.gateZone) : null,
    all.length ? holdButton('Всё', { iconName: 'ic_power', label: 'Выключить весь свет', act: { batch: lightsSet(all, false) }, key: 'all-off' }) : null,
  ].filter(Boolean);
  return [h('div.dash', { 'data-key': 'dash', class: [!stats.length && 'plain', !ctx.house3d && 'no-house'].filter(Boolean).join(' ') },
    stats.length ? h('div.dash-stats', { 'data-key': 'stats' }, stats) : null,
    !ctx.house3d ? null : h('div.dash-house', { 'data-key': 'house' },
      h('div.home3d-slot', { 'data-live': true }),
      press('action.dash-full', { act: { ui: 'max3d' }, label: 'На весь экран' }, h('span', 'На весь экран'))),
    h('div.dash-side', { 'data-key': 'side' }, h('div.dash-rooms', { 'data-key': 'rooms' }, roomPages(ctx.rooms).map((room) => dashRoom(room, ctx))),
      h('button.rooms-more', { type: 'button', hidden: true, 'data-live': true })), // сколько комнат ниже края: app.js
    ctx.device === 'tablet' ? sectionBar(ctx, 'home') : null)];
}

/** Вода или дым: полоса поверх любой страницы, пока датчик не успокоится или её не скроют. */
export function alarmBar(alarms, in3d) {
  if (!alarms.length) return null;
  const { room, kind, id } = alarms[0];
  return h('div.alarm-bar', { 'data-key': 'alarm', role: 'alert' }, icon(kind === 'leak' ? 'drop' : 'smoke'),
    h('div.alarm-text', h('b', GUARD[kind].alarm), h('span', [...new Set(alarms.map((a) => a.room.name))].join(', '))),
    press('action', in3d(room.id) ? { act: { ui: 'see3d', id: room.id, device: id }, label: 'Показать' } : { nav: 'room:' + pageKey(room), label: 'Показать' }, h('span', 'Показать')),
    press('action', { act: { ui: 'hush' }, label: 'Скрыть предупреждение' }, h('span', 'Скрыть')));
}

/**
 * Всё, что есть в комнате кроме света, маленькими значками: золотой - работает или открыто, серый - нет.
 * Одинаковые приборы одним значком, а у каждой лампы значок свой (roomLamps). Это только показ: включают их в комнате, случайно не заденешь.
 */
const COOL_ICON = { AC: 'ic_ac', FLOOR: 'ic_floor', RADIATOR: 'ic_radiator', CONVECTOR: 'ic_convector' };
const COOL_NAME = { AC: 'кондиционер', FLOOR: 'тёплый пол', RADIATOR: 'радиатор', CONVECTOR: 'конвектор' };
function roomBits(room) {
  const seen = new Map();
  const put = (iconName, name, d, on) => {
    const b = seen.get(iconName) ?? { iconName, name, on: false, live: false };
    b.on ||= d.available && on; b.live ||= d.available; seen.set(iconName, b);
  };
  room.climates.forEach((d) => put(COOL_ICON[d.kind], COOL_NAME[d.kind], d, d.mode !== 'off'));
  room.toggles.filter(isFloorHeatingRelay).forEach((d) => put('ic_floor', 'тёплый пол', d, d.isOn));
  const open = (d) => (d.position != null ? d.position > 0 : !!d.isOpen);
  room.covers.filter(isCurtain).forEach((d) => put('ic_curtain', 'шторы', d, open(d)));
  room.covers.filter((d) => !isCurtain(d)).forEach((d) => (/ворот|гараж|gate|garage/i.test(d.name) ? put('premium_gate', 'ворота', d, open(d)) : put('ic_lock_open', 'двери и окна', d, open(d))));
  room.toggles.filter((d) => !isFloorHeatingRelay(d)).forEach((d) => put(configured(d.icon, d.kind === 'FAN' ? 'ic_fan' : d.kind === 'IRRIGATION' ? 'premium_irrigation' : equipmentIcon(d)), d.name, d, d.isOn));
  if (room.cameras?.length) put('ic_camera', 'камера', { available: true }, false);
  for (const kind of ['leak', 'smoke']) (room.guards ?? []).filter((g) => g.kind === kind).forEach((g) => put(kind === 'leak' ? 'drop' : 'smoke', kind === 'leak' ? 'датчик воды' : 'датчик дыма', g, g.isOn));
  return [...seen.values()].map((b) => (b.iconName === 'ic_lock_open' && !b.on ? { ...b, iconName: b.live ? 'ic_lock' : 'ic_door' } : b)); // всё закрыто - и замок закрыт
}
const roomLamps = (room) => (room.lights ?? []).map((l) => { const name = configured(l.icon, lightIcon(l.name, l.id)), on = l.available && l.isOn; return { iconName: (on && litIcon(name)) || name, name: l.name, on, live: l.available }; });
/** Рисунки в наборе разной величины. Здесь каждый занимает свой квадрат целиком, и рядом они одного роста. */
const boxes = new Map();
function evenIcon(name) {
  const span = icon(name), svg = span.querySelector('svg');
  span.setAttribute('data-icon', 'even:' + name);
  if (!svg) return span;
  if (!boxes.has(name)) {
    const probe = svg.cloneNode(true); probe.setAttribute('style', 'position:absolute;width:24px;height:24px;visibility:hidden');
    document.body.append(probe); const b = probe.getBBox(); probe.remove();
    const side = Math.max(b.width, b.height) * 1.1;
    boxes.set(name, side ? [b.x + b.width / 2 - side / 2, b.y + b.height / 2 - side / 2, side, side].map((n) => +n.toFixed(2)).join(' ') : '0 0 24 24');
  }
  svg.setAttribute('viewBox', boxes.get(name));
  return span;
}
const IN_ROW = 5;
/** Значки по пять в ряд; что не влезло, числом. */
function bitRow(bits, cls, rows = 1) {
  if (!bits.length) return null;
  const few = bits.length > IN_ROW * rows ? bits.slice(0, IN_ROW * rows - 1) : bits;
  return h('div.bits' + cls, { 'aria-hidden': 'true' }, few.map((b) => h('i', { class: b.on ? 'on' : b.live ? '' : 'off', title: b.name }, evenIcon(b.iconName))), bits.length > few.length ? h('span.rest', '+' + (bits.length - few.length)) : null);
}
/** Плитка комнаты: что внутри и что работает. Нажатие открывает комнату, там всё и включают. */
function dashRoom(room, ctx) {
  const trouble = alarmsOf([room]);
  const lights = room.lights ?? [];
  const lit = lights.filter((l) => l.available && l.isOn).length;
  const temp = roomAir(room)?.value ?? (/двор|улиц|участок|террас|(^|\s)сад(\s|$)/i.test(pageOf(room)) ? ctx.weather?.temperature : null); // у двора погода
  const on = room.toggles.filter((d) => d.available && d.isOn).length + room.climates.filter((d) => d.available && d.kind === 'AC' && d.mode !== 'off').length;
  const curtains = room.covers.filter((c) => c.available && isCurtain(c));
  const info = [...new Set(trouble.map((a) => GUARD[a.kind].alarm)), lights.length ? (lit ? `свет ${lit} из ${lights.length}` : 'свет выкл.') : null, on ? `приборы: ${on}` : null,
    room.climates.some((d) => d.available && d.kind !== 'AC' && d.mode !== 'off') ? 'отопление' : null,
    curtains.length ? (curtains.some((c) => (c.position ?? 0) > 0) ? 'шторы открыты' : 'шторы закрыты') : null].filter(Boolean).join(' · ');
  const bits = roomBits(room), lamps = roomLamps(room);
  const card = h('div.dash-room', { 'data-key': 'dr:' + room.id },
    press('dash-open', { nav: 'room:' + pageKey(room), label: `${pageOf(room)}: ${info || (bits.length ? bits.map((b) => b.name).join(', ') : 'приборов нет')}` },
      h('span.top', h('span.name', { class: pageOf(room).length > 12 ? 'long' : '' }, pageOf(room)), trouble.length ? icon(trouble[0].kind === 'leak' ? 'drop' : 'smoke') : temp != null ? h('span.temp', formatTemp(temp) + '°') : null),
      trouble.length ? h('span.info', [...new Set(trouble.map((a) => GUARD[a.kind].alarm))].join(', ')) : !lamps.length && !bits.length ? h('span.info', 'приборов пока нет') : null),
    bitRow(lamps, '.lamps'), bitRow(bits, '', trouble.length ? 1 : 2));
  if (lit) card.classList.add('lit');
  if (trouble.length) card.classList.add('trouble');
  return card;
}

const roomy = (g) => !g.phone && (g.cardWidth - 16) / 2 >= 190;

const SECTION_ICON = { [DEVICES]: 'ic_power', [REPORT]: 'report', [CALENDAR]: 'calendar', [SCENES]: 'scene', [MORE]: 'dots', 'Свет': 'ic_light', 'Климат': 'ic_fan', 'Отопление': 'ic_radiator', 'Шторы': 'ic_curtain', [MUSIC]: 'ic_music', 'Камеры': 'ic_camera' };

/** to: раздел, куда ведёт плитка, или готовая команда. */
function stat(description, iconName, big, small, to) {
  return press('stat', { ...(typeof to === 'string' ? { nav: to } : { act: to }), label: description },
    h('span.big', icon(iconName), big), h('span.small', small));
}

/** Страница этажа: карточки комнат с фото (FloorOverview); grouped — группы комнат одной плиткой. */
function floorPage(rooms, title, ctx, grouped = true) {
  const pages = roomPages(rooms);
  const { cards, others } = floorCards(grouped ? pages : pages.map((r) => ({ ...r, group: null })), []);
  const out = [];
  if (cards.length) {
    out.push(sectionTitle('Комнаты'));
    out.push(grid(ctx.grid.phone ? 2 : ctx.grid.columns,
      cards.map((c) => roomCard(c.room, c.nav, c.title, ctx)), 'rooms'));
  }
  // Санузлы — маленькими плитками внизу (как FloorOverview на планшете).
  const small = others.map((room) => navTile(pageOf(room), utilityIcon(pageOf(room)), 'room:' + pageKey(room), 'other:' + room.id, roomy(ctx.grid)));
  if (title === 'Подвал') small.push(navTile('Отопление', 'ic_radiator', 'Отопление', 'nav:heat', roomy(ctx.grid)));
  if (small.length) {
    out.push(sectionTitle('Прочие помещения'));
    out.push(grid(ctx.grid.navColumnsFor(small.length), small, 'others'));
  }
  return out;
}

function utilityIcon(name) {
  const n = name.toLowerCase();
  if (n.includes('лестниц')) return 'premium_stairs';
  if (n.includes('санузел') || n.includes('туалет')) return 'premium_bath';
  if (n.includes('гардероб')) return 'premium_wardrobe';
  if (n.includes('кладов')) return 'premium_storage';
  if (n.includes('постир')) return 'premium_laundry';
  return 'premium_home';
}

/** Ряд карточек как cardRows: CSS-сетка сама ровняет высоту ряда. */
function cards(list, g, key) {
  return grid(g.columns, list, key);
}

function lightCards(blocks, g, ctx) {
  return blocks.map(({ key, title, lights }) => {
    const full = g.spansFull(lights.length);
    return zoneGroup(title, lights, [], { perRow: g.tilesPerRow(full), full, key: 'l:' + key, ctx });
  });
}

function lightPage(model, g, ctx) {
  const out = [];
  if (model.allLights.length) {
    out.push(bulkPair(null, 'Включить весь свет', 'Выключить весь свет', 'ic_light', 'ic_power',
      lightsSet(model.allLights, true), lightsSet(model.allLights, false), 'bulk-light'));
  }
  const blocks = model.allLightBlocks;
  if (!blocks.length) out.push(emptySection());
  else out.push(cards(lightCards(blocks, g, ctx), g, 'light'));
  return out;
}

function climatePage(model, outdoor, g, ctx) {
  const out = [];
  if (!model.climateByKind.length && !model.floorRelaysAll.length) out.push(emptySection());
  for (const { kind, items: group } of model.climateByKind) {
    const what = { AC: 'Кондиционеры', FLOOR: 'Тёплый пол', RADIATOR: 'Радиаторы', CONVECTOR: 'Конвекторы' }[kind];
    const devices = group.map(({ device }) => device);
    const relays = kind === 'FLOOR' ? model.floorRelaysAll : [];
    out.push(sectionTitle(what, 'ct:' + kind));
    out.push(bulkPair(what, 'Включить все', 'Выключить все', KIND_ICON[kind], 'ic_power',
      [...climatesOn(devices, outdoor), ...relaysSet(relays, true)],
      [...climatesOff(devices), ...relaysSet(relays, false)], 'cb:' + kind));
    out.push(cards(group.map(({ room, device }) => climateCard(device, room.name, { ctx })), g, 'cc:' + kind));
  }
  if (!model.climateByKind.some((c) => c.kind === 'FLOOR') && model.floorRelaysAll.length) {
    out.push(sectionTitle('Тёплый пол', 'ct:relays'));
    out.push(bulkPair('Тёплый пол', 'Включить все', 'Выключить все', 'ic_floor', 'ic_power',
      relaysSet(model.floorRelaysAll, true), relaysSet(model.floorRelaysAll, false), 'cb:relays'));
  }
  out.push(...fanRows(model.allFans, g, ctx));
  return out;
}

const KIND_ICON = { AC: 'ic_fan', FLOOR: 'ic_floor', RADIATOR: 'ic_radiator', CONVECTOR: 'ic_radiator' };

function heatingPage(model, outdoor, g, ctx) {
  // Вкладка «Отопление» есть в панели Home Assistant — раздел ровно как она.
  if (ctx.heating?.length) return [heatingPanel(ctx.heating, g, ctx)];
  const out = [];
  if (model.heaters.length || model.floorRelaysAll.length) {
    out.push(bulkPair('Отопление', 'Включить отопление', 'Выключить отопление', 'ic_radiator', 'ic_power',
      [...climatesOn(model.heaters, outdoor), ...relaysSet(model.floorRelaysAll, true)],
      [...climatesOff(model.heaters), ...relaysSet(model.floorRelaysAll, false)], 'bulk-heating'));
  }
  if (!model.heating.length) out.push(emptySection());
  out.push(cards(model.heating.map(({ title: label, items: devices }) => {
    const seen = new Set();
    const rows = devices.filter(({ device: d }) => !seen.has(d.id) && seen.add(d.id)).map(({ room, device: d }) => {
      const isOn = d.mode !== 'off';
      const modes = availableModes(d);
      const target = ctx.ui.pendingTarget?.[d.id] ?? d.target;
      const heat = modes.find((m) => m === 'heat') ?? modes.find((m) => m !== 'off') ?? null;
      return h('div.heat-row', { 'data-key': d.id },
        h('div.who', room.name, h('small', !d.available ? 'Недоступно' : d.current != null ? `сейчас ${formatTemp(d.current)}°` : isOn ? 'Включено' : 'Выключено')),
        h('div.heat-set', { class: isOn && d.available ? '' : 'idle' },
          press('step', { enabled: d.available && ctx.live && isOn && target > d.min, act: { ui: 'target', id: d.id, up: false }, label: `Холоднее: ${room.name}` }, '−'),
          h('b', d.available ? `${formatTemp(target)}°` : '—'),
          press('step', { enabled: d.available && ctx.live && isOn && target < d.max, act: { ui: 'target', id: d.id, up: true }, label: `Теплее: ${room.name}` }, '+')),
        press('heat-switch', { on: isOn && d.available, enabled: d.available && ctx.live && (isOn || !!heat), label: `${label}: ${room.name}`, act: isOn ? { type: 'ClimateMode', id: d.id, mode: 'off' } : heat ? { type: 'ClimateMode', id: d.id, mode: heat } : null }, h('i.knob')));
    });
    return h('section.card.heat-card', { 'data-key': 'heat:' + label }, h('div.card-head', h('div.title', label)), ...rows);
  }), g, 'heating'));
  return out;
}

/** Группы вкладки «Отопление» из HA: значок контура, «1 Детская», переключатель. */
function heatingPanel(groups, g, ctx) {
  const wanted = ctx.ui.heatWanted ?? {};
  return grid(Math.min(g.columns, 2), groups.map((group, gi) => h('section.card', { 'data-key': `hp:${gi}:${group.title}` },
    h('div.card-head', h('div.title', group.title)),
    ...group.rows.map((row, ri) => {
      if (wanted[row.entityId] === row.isOn) delete wanted[row.entityId];
      const shown = wanted[row.entityId] ?? row.isOn;
      return h('div.heat-panel-row', { 'data-key': `${ri}:${row.entityId}`, class: row.available ? '' : 'off-line' },
        icon(row.kind === 'radiator' ? 'ic_radiator' : 'ic_floor'),
        h('span.n', row.name, row.available ? null : h('small', 'Недоступно')),
        press('heat-switch', { on: shown, enabled: row.available && ctx.live, label: row.name, act: { ui: 'heat-toggle', id: row.entityId, on: !shown } }, h('i.knob')));
    }))), 'heating-panel');
}

function curtainPage(model, g, ctx) {
  const out = [];
  if (model.allCurtains.length) {
    out.push(bulkPair(null, 'Открыть все шторы', 'Закрыть все шторы', 'ic_curtain', 'ic_curtain',
      curtainsCommand(model.allCurtains, true), curtainsCommand(model.allCurtains, false), 'bulk-curtains'));
  }
  if (!model.curtainRooms.length) out.push(emptySection());
  for (const room of model.curtainRooms) {
    out.push(sectionTitle(room.name, 'cr:' + room.id));
    const roomCurtains = room.covers.filter(isCurtain);
    const grouped = coverGroups(roomCurtains, isHallRoom(String(room.originalName ?? room.name).toLowerCase().replaceAll('ё', 'е').trim()));
    out.push(cards(grouped ? grouped.map((gr) => coverGroupCard(gr, { key: `cgr:${room.id}:${gr.title}`, ctx }))
      : roomCurtains.map((d) => coverCard(d, { key: 'cv:' + d.id, ctx })), g, 'cg:' + room.id));
  }
  return out;
}

/** Вытяжки: со скоростью — своей карточкой, простые — плитками в «Вытяжки». */
function fanRows(fans, g, ctx) {
  if (!fans.length) return [];
  const speed = fans.filter(({ device }) => hasSpeed(device));
  const simple = fans.filter(({ device }) => !hasSpeed(device));
  const list = [];
  if (simple.length) {
    const full = simple.length > TILES_PER_CARD * 2 && g.columns > 1;
    list.push(h('section.card', { class: full ? 'full' : '', 'data-key': 'fans' },
      h('div.card-head', h('div.title', 'Вытяжки')),
      h('div.tiles', { style: `--per-row:${g.tilesPerRow(full)}` }, simple.map(({ room, device }) => fanGroup(room.name, device, { ctx })))));
  }
  for (const { room, device } of speed) list.push(fanGroup(room.name, device, { key: 'fan/' + device.id, ctx }));
  return [cards(list, g, 'fans-grid')];
}

function roomPage(model, selected, g, ctx) {
  const out = [];
  const layout = model.layout;
  const room = selected[0];
  if (layout && room) {
    if (layout.lights.length) {
      out.push(cards([zoneGroup('Освещение', layout.lights, [], { perRow: g.tilesPerRow(true), full: true, key: 'room-lights', ctx })], g, 'room-lights'));
    }
  } else if (model.lightBlocks.length) {
    if (!model.isHall) out.push(sectionTitle('Освещение', 'room-light-title'));
    out.push(cards(lightCards(model.lightBlocks, g, ctx), g, 'room-light-grid'));
  }
  const multi = selected.length > 1;
  // Термостаты общей карточки — только когда она раскрыта.
  const render = (card) => {
    const full = g.spansFull(card.tiles ?? 0);
    const opts = { perRow: g.tilesPerRow(full), full, key: 'pc:' + card.key, ctx };
    switch (card.type) {
      case 'stack': return h('div.stack', { 'data-key': 'pc:' + card.key }, ...card.items.map(render));
      case 'cover': return coverCard(card.cover, opts);
      case 'covers': return coverGroupCard(card.group, opts);
      case 'zone': return zoneGroup(card.zone.title, card.zone.lights, card.zone.toggles, opts);
      case 'floor': return floorHeatingCard(card.relays, opts);
      case 'irrigation': return irrigationCard(card.zones, opts);
      case 'media': return equipmentCard(card.devices, opts);
      case 'climateGroup': return climateGroupCard({ ...card }, { key: 'pc:' + card.key, ctx });
      case 'climate': return climateCard(card.device, multi ? card.room.name : KIND_RU[card.device.kind], { key: 'pc:' + card.key, ctx });
      default: return null;
    }
  };
  const list = model.cards().filter((card) => !card.memberOf || ctx.ui.climateOpen?.[card.memberOf]).map(render)
    .filter(Boolean).map((el) => fullCell(el, el.classList.contains('full')));
  if (list.length) out.push(cards(list, g, 'room-cards'));
  out.push(...fanRows(model.fans, g, ctx));
  if (!selected.length) out.push(emptySection());
  {
    if (room && !ctx.side && ctx.in3d(room.id)) out.unshift(h('div', { 'data-key': 'see3d' }, actionButton('Осмотреть комнату в 3D', { iconName: 'premium_home', act: { ui: 'see3d', id: room.id } })));
    out.push(...selected.map((r) => sensorsCard(r, ctx)).filter(Boolean));
  }
  return out;
}

const KIND_RU = { AC: 'Кондиционер', FLOOR: 'Тёплый пол', RADIATOR: 'Радиатор', CONVECTOR: 'Конвектор' };

