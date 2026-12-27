// Плашка «Всё в порядке» в шапке и список под ней.

import { h, icon } from './dom.js';
import { press } from './components.js';
import { healthTitle } from '../model/health.js';
import { hhmm } from './scenes.js';

const ICON = { ok: 'ok', warn: 'warn', alarm: 'warn' };

export function healthBadge(health, open) {
  const title = healthTitle(health);
  return press('health', { act: { ui: 'health' }, on: open, label: `Состояние дома: ${title}`, key: 'health' }, icon(ICON[health.level], health.level),
    h('span.long', title), health.level === 'ok' ? null : h('span.short', health.level === 'alarm' ? 'Тревога' : String(health.items.length)));
}

export function healthBox(health, offAt) {
  return h('div.menu.health-box', { 'data-key': 'health-box' },
    h('div.health-head', icon(ICON[health.level], health.level), h('b', health.level === 'ok' ? 'Всё в порядке' : health.level === 'alarm' ? 'Тревога' : 'Стоит взглянуть')),
    health.items.map((i) => press('health-row', { ...(i.act ? { act: i.act } : { nav: i.nav }), key: 'hi:' + i.key, label: `${i.text}, ${i.where}` },
      h('i', { class: i.level }), h('span', i.text, h('small', i.where)), icon('premium_next', 'next'))),
    offAt ? press('health-row', { nav: 'Сценарии', key: 'hi:off', label: 'Таймер выключения' }, h('i'), h('span', `Всё выключится в ${hhmm(offAt)}`, h('small', 'таймер из раздела «Сценарии»')), icon('premium_next', 'next')) : null,
    health.fine.length ? h('div.health-fine', health.fine.map((f) => h('span', icon('ok', 'ok'), f))) : null);
}
