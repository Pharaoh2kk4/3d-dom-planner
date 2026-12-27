// «Сценарии»: сценарии Home Assistant кнопками, «Я ухожу» и выключение по времени.

import { h, icon } from './dom.js';
import { press, sectionTitle, grid, holdButton, actionButton } from './components.js';
import { openToStreet } from '../model/health.js';
import { plural } from '../model/summary.js';

export const SCENES = 'Сценарии';
export const hasScenes = (settings) => !!settings && (settings.scenes?.length > 0 || !!settings.leave);

const OFF_IN = [[15, '15 мин'], [30, '30 мин'], [60, '1 час'], [120, '2 часа']];
export const hhmm = (at) => new Date(at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });

/** Что сейчас работает из того, что гасит «Я ухожу» (OFF_ROLES в house.py). */
export function goingOff(rooms) {
  const once = (list) => [...new Map(list.filter((d) => d.available).map((d) => [d.id, d])).values()];
  const lights = once(rooms.flatMap((r) => r.lights)).filter((l) => l.isOn);
  const other = [...once(rooms.flatMap((r) => r.climates)).filter((c) => c.kind === 'AC' && c.mode !== 'off'), ...once(rooms.flatMap((r) => r.toggles)).filter((t) => t.isOn && ['TV', 'MEDIA', 'FAN'].includes(t.kind))];
  return { lights, other };
}

export function scenesPage(rooms, g, ctx) {
  const { scenes, leave, offAt } = ctx.settings; const out = [];
  if (leave) {
    const { lights, other } = goingOff(rooms); const open = openToStreet(rooms);
    const will = [lights.length ? `${lights.length} ${plural(lights.length, 'лампа', 'лампы', 'ламп')}` : null, ...other.slice(0, 4).map((d) => d.name), other.length > 4 ? `ещё ${other.length - 4}` : null].filter(Boolean);
    out.push(grid(g.columns > 1 ? 2 : 1, [
      h('section.card.leave', { 'data-key': 'leave' }, h('div.card-head', h('div.title', 'Я ухожу')),
        h('p', will.length ? `Выключится: ${will.join(', ')}.` : 'Свет, кондиционеры и телевизоры уже выключены.'),
        h('p.soft', 'Отопление, холодильник и другая техника работают дальше.'),
        open.length ? h('p.open', `Останется открыто: ${open.map((o) => o.name).join(', ')}.`) : null,
        ctx.ui.leftAt && Date.now() - ctx.ui.leftAt < 6000 ? h('div.done', { 'data-key': 'left' }, 'Всё выключено') :
          holdButton('Держите, чтобы выключить', { iconName: 'ic_power', label: 'Я ухожу: выключить всё', key: 'leave-btn', enabled: ctx.live && will.length > 0, act: { ui: 'leave' } })),
      h('section.card.leave', { 'data-key': 'offin' }, h('div.card-head', h('div.title', 'Выключить через')),
        offAt ? [h('p', 'Всё выключится в ', h('b', hhmm(offAt)), '.'), h('p.soft', 'Сработает, даже если планшет выключен.'), actionButton('Отменить', { iconName: 'ic_close', act: { ui: 'off-in', minutes: 0 }, enabled: ctx.live, key: 'off-cancel' })]
          : [h('p', 'Погаснет то же самое, что по кнопке «Я ухожу».'), h('div.chips', OFF_IN.map(([m, title]) => actionButton(title, { act: { ui: 'off-in', minutes: m }, enabled: ctx.live, key: 'off:' + m })))]),
    ], 'leave'));
  }
  if (scenes.length) {
    if (leave) out.push(sectionTitle('Сценарии дома'));
    out.push(grid(g.columns > 1 ? Math.min(4, g.columns + 1) : 2, scenes.map((s) => {
      const done = ctx.ui.sceneDone === s.id; const failed = ctx.ui.sceneFailed === s.id;
      return press('scene', { act: { ui: 'scene', id: s.id }, on: done, enabled: ctx.live, key: 'sc:' + s.id, label: s.name },
        icon(done ? 'ok' : 'scene'), h('span.name', s.name), h('span.state', done ? 'Включён' : failed ? 'Не включился' : 'Включить'));
    }), 'scenes'));
  }
  return out;
}
