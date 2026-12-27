// Домофон: вызов поверх любой страницы и просмотр панели по нажатию.

import { h, icon } from './dom.js';
import { press, holdButton } from './components.js';
import { mjpegUrl } from '../model/cameras.js';

/** Что сейчас с панелью: idle, ringing или answered. Датчик без call_state просто включён или выключен. */
export function doorCall(door, states) {
  const s = door?.call ? states.get(door.call) : null;
  if (!s || s.state === 'unavailable' || s.state === 'unknown') return { state: 'idle', since: null };
  const word = s.attributes?.call_state;
  return { state: ['idle', 'ringing', 'answered'].includes(word) ? word : s.state === 'on' ? 'ringing' : 'idle', since: s.last_changed ?? null };
}

const alive = (id, states) => !!id && !!states.get(id) && states.get(id).state !== 'unavailable';

export function doorOverlay(door, call, states, ctx) {
  const { ui } = ctx; const ringing = call.state === 'ringing';
  const picture = door.camera && alive(door.camera, states) ? states.get(door.camera).attributes?.entity_picture : null;
  const src = typeof picture === 'string' ? mjpegUrl({ picture }) : null; const still = ui.camFrames?.[door.camera];
  const button = (key, title, iconName, cls) => (door[key] ? press('ic-btn' + cls, { act: { ui: 'door-press', key }, enabled: ctx.live && alive(door[key], states), label: title }, icon(iconName), h('span', title)) : null);
  return h('div.sheet-back.cam-back.door-back', { 'data-key': 'door' },
    h('section.card.sheet.cam-sheet.door-sheet', { class: ringing ? 'ringing' : '' },
      h('div.card-head', h('div.title', door.name, h('small', ringing ? 'Звонят в дверь' : call.state === 'answered' ? 'Идёт разговор' : 'Сейчас у двери')),
        press('action', { act: { ui: 'door-close' }, label: 'Закрыть' }, icon('ic_close'), h('span', ringing ? 'Скрыть' : 'Закрыть'))),
      src ? h('div.cam-stage', { 'data-key': 'door-stage' }, still ? h('img.cam-still', { src: still, alt: '' }) : null, h('img.cam-live', { 'data-key': 'door:' + src, src, alt: 'Видео с вызывной панели' }))
        : h('div.door-none', icon('ic_doorstation'), h('span', door.camera ? 'Камера панели не отвечает' : 'У панели нет камеры')),
      h('div.door-row', ringing ? button('answer', 'Ответить', 'ic_phone', '.ok') : null, call.state !== 'idle' ? button('reject', call.state === 'answered' ? 'Завершить' : 'Сбросить', 'ic_close', '.danger') : null,
        door.door ? (ui.doorOpened ? h('div.done', { 'data-key': 'door-open' }, 'Замок: команда отправлена') : holdButton('Держите, чтобы открыть дверь', { iconName: 'ic_lock_open', label: 'Открыть дверь', key: 'door-hold', enabled: ctx.live && alive(door.door, states), act: { ui: 'door-press', key: 'door' } })) : null)));
}
