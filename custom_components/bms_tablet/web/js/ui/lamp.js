// Панель одной лампы: яркость, оттенок, цвет. Показывает ровно то, что лампа
// умеет, и не закрывает собой 3D-дом: видно, как меняется свет.

import { h, icon } from './dom.js';
import { press } from './components.js';
import { pageOf } from '../model/navigation.js';
import { SWATCHES, TONE, nearestSwatch, percentOf, kelvinAt } from '../model/tuning.js';

/** Ползунок панели; ключ перетаскивания - «id#что». app.js ведёт его тем же кодом, что вентиляцию. */
function slide(lamp, what, percent, text, title, { live, cls = '', empty = false }) {
  return h('div.slider', { class: `${cls}${percent > 0 && !empty ? ' on' : ''}${live ? '' : ' disabled'}`, 'data-slider': `${lamp.id}#${what}`, role: 'slider',
    'aria-label': `${title} · ${lamp.name}`, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(percent), 'aria-valuetext': text },
  what === 'dim' ? h('i.fill', { style: `width:${percent}%` }) : null,
  empty || (what === 'dim' && percent <= 2) ? null : h('i.knob', { style: `left:${what === 'dim' ? percent : 2 + percent * 0.97}%` }),
  h('span.value', text));
}

const whiteName = (k) => (k < 3300 ? 'Тёплый' : k < 5000 ? 'Нейтральный' : 'Холодный');

export function lampPanel(rooms, ctx) {
  const { tune, drag } = ctx.ui;
  if (!tune) return null;
  const room = rooms.find((r) => r.lights.some((l) => l.id === tune.id)); const lamp = room?.lights.find((l) => l.id === tune.id);
  if (!lamp?.tune) return null;
  const live = lamp.available && ctx.live; const { dim, white, color, tones } = lamp.tune; const parts = [];
  if (dim) {
    const now = drag[lamp.id + '#dim'] ?? (lamp.isOn ? lamp.brightness ?? 100 : 0);
    parts.push(h('small', 'Яркость'), slide(lamp, 'dim', now, now > 0 ? `${now}%` : 'Выключена', 'Яркость', { live }));
  }
  if (white) {
    const dragged = drag[lamp.id + '#white']; const kelvin = dragged != null ? kelvinAt(white, dragged) : white.now;
    parts.push(h('small', 'Оттенок белого'), slide(lamp, 'white', kelvin == null ? 50 : percentOf(white, kelvin), kelvin == null ? 'Сейчас цветной' : whiteName(kelvin), 'Оттенок белого', { live, cls: 'white', empty: kelvin == null }));
  }
  if (color) {
    const near = nearestSwatch(color.now);
    parts.push(h('small', 'Цвет'), h('div.swatches', SWATCHES.map(([name, rgb], i) => press('swatch', { on: i === near && lamp.isOn, enabled: live, label: name, key: 'sw:' + i, act: { type: 'LightColor', id: lamp.id, rgb } },
      h('i', { style: `background:rgb(${rgb.join(',')})` })))));
  }
  if (tones) {
    const busy = ctx.ui.toneBusy === lamp.id;
    parts.push(h('small', tune.fix ? 'Какой цвет горит на самом деле?' : 'Цвет'),
      h('div.tones', tones.order.map((t) => press('tone', { on: !tune.fix && lamp.isOn && t === tones.now, enabled: live && !busy, key: 'tn:' + t, label: TONE[t].title, act: { ui: 'tone', id: lamp.id, tone: t, fix: !!tune.fix } },
        h(`i.tone-${t}`), h('span', TONE[t].title)))),
      busy ? h('div.lamp-note', 'Лампа переключается, она мигнёт пару раз') : press('lamp-fix', { act: { ui: 'tune-fix' }, label: tune.fix ? 'Отмена' : 'Горит другой цвет' }, tune.fix ? 'Отмена' : 'Горит другой цвет?'));
  }
  return h('section.card.lamp-panel', { 'data-key': 'lamp:' + lamp.id, 'aria-label': lamp.name },
    h('div.card-head', h('div.title', lamp.name, h('small', pageOf(room))),
      press('heat-switch', { on: lamp.isOn && lamp.available, enabled: live, label: `${lamp.name}: ${lamp.isOn ? 'включено' : 'выключено'}`, act: { type: 'LightSet', id: lamp.id, on: !lamp.isOn } }, h('i.knob')),
      press('btn-icon', { act: { ui: 'tune', id: null }, label: 'Закрыть' }, icon('ic_close'))),
    ...parts);
}
