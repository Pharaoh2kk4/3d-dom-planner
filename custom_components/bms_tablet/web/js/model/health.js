// Одна плашка на весь дом: всё в порядке, есть на что взглянуть или тревога.

import { GUARD, alarmsOf, openingsOf } from './devices.js';
import { isCurtain, pageOf } from './navigation.js';
import { plural } from './summary.js';

export const FROST = 5; // ниже этого открытое окно уже выстужает дом
const COLD_ROOM = 10;
const LOST_LIST = 3;
/** Двери и окна, через которые дом открыт улице; межкомнатные двери могут стоять открытыми. */
const OUTER_DOOR = /входн|калитк|ворот|гараж|балкон|террас/i;
const WINDOW = /окн|форточк|window/i;
/** Открытые двери и окна, ведущие на улицу. */
export const openToStreet = (rooms) => openingsOf(rooms, isCurtain).filter((o) => o.open && (OUTER_DOOR.test(o.name) || WINDOW.test(o.name)));
const REPORT = { ui: 'report', tab: 'sensors', page: 'Отчёт' };

/**
 * {level: 'ok'|'warn'|'alarm', items: [{level, text, where, act|nav}], fine: [строки о том, что проверено]}.
 * weather - {condition, temperature} или null.
 */
export function houseHealth(rooms, weather = null) {
  const items = [];
  const inRoom = (room) => ({ nav: 'room:' + room.id });
  for (const a of alarmsOf(rooms)) items.push({ level: 'alarm', key: a.id, text: GUARD[a.kind].alarm, where: pageOf(a.room), ...inRoom(a.room) });

  const wet = /rain|pour|hail|snow|lightning/.test(weather?.condition ?? ''); const frost = weather?.temperature != null && weather.temperature < FROST;
  const openings = openingsOf(rooms, isCurtain);
  for (const o of openings.filter((x) => x.open)) {
    if (WINDOW.test(o.name)) {
      const cooling = o.room.climates.some((c) => c.kind === 'AC' && c.available && c.mode !== 'off');
      const why = cooling ? 'а кондиционер работает' : frost ? 'а на улице холодно' : wet ? 'а на улице осадки' : null;
      if (why) items.push({ level: 'warn', key: o.id, text: `Открыто: ${o.name}, ${why}`, where: pageOf(o.room), ...inRoom(o.room) });
    } else if (OUTER_DOOR.test(o.name)) items.push({ level: 'warn', key: o.id, text: `Открыто: ${o.name}`, where: pageOf(o.room), ...inRoom(o.room) });
  }
  for (const r of rooms) if (r.sensors.airTemp != null && r.sensors.airTemp < COLD_ROOM && !/двор|улиц|террас|гараж/i.test(pageOf(r))) items.push({ level: 'warn', key: 'cold:' + r.id, text: `Холодно: ${Math.round(r.sensors.airTemp)}°`, where: pageOf(r), ...inRoom(r) });

  const seen = new Set(); const once = (d) => !seen.has(d.id) && seen.add(d.id);
  const things = rooms.flatMap((room) => [...room.lights, ...room.climates, ...room.covers, ...room.toggles, ...room.cameras, ...(room.guards ?? []), ...(room.probes ?? [])].filter(once).map((d) => ({ ...d, room })));
  const lost = things.filter((d) => d.available === false);
  if (lost.length > LOST_LIST) items.push({ level: 'warn', key: 'lost', text: `Нет связи: ${lost.length} ${plural(lost.length, 'устройство', 'устройства', 'устройств')}`, where: [...new Set(lost.map((d) => pageOf(d.room)))].join(', '), act: REPORT });
  else for (const d of lost) items.push({ level: 'warn', key: d.id, text: `Нет связи: ${d.name}`, where: pageOf(d.room), ...inRoom(d.room) });
  for (const d of things.filter((x) => x.battery?.low && x.available !== false)) items.push({ level: 'warn', key: 'bat:' + d.id, text: `Пора менять батарейку: ${d.name}${d.battery.level != null ? `, ${d.battery.level}%` : ''}`, where: pageOf(d.room), act: REPORT });

  const has = (kind) => rooms.some((r) => (r.guards ?? []).some((g) => g.kind === kind && g.available));
  const any = (test) => items.some((i) => test.test(i.text));
  const fine = [
    has('leak') && !any(/Протечка/) ? 'Протечек нет' : null, has('smoke') && !any(/Дым/) ? 'Дыма и газа нет' : null,
    openings.some((o) => OUTER_DOOR.test(o.name) || WINDOW.test(o.name)) && !any(/^Открыто/) ? 'Двери и окна на улицу в порядке' : null,
    things.length && !lost.length ? 'Все устройства на связи' : null, things.some((d) => d.battery) && !any(/батарейку/) ? 'Батарейки в порядке' : null,
  ].filter(Boolean);
  return { level: items.some((i) => i.level === 'alarm') ? 'alarm' : items.length ? 'warn' : 'ok', items, fine };
}

/** Что написать на самой плашке. */
export const healthTitle = ({ level, items }) => (level === 'ok' ? 'Всё в порядке' : level === 'alarm' ? items[0].text : `Внимание: ${items.length}`);
