// Экран голосового и видеозвонка: список устройств, входящий, разговор.
// Всё рисуется поверх страницы; действия — через data-act, как везде.
// Картинка собеседника (видео) живёт отдельно — в #ic-stage, его ведёт intercom.js.

import { h, icon } from './dom.js';
import { press } from './components.js';

function clock(since) {
  const sec = Math.max(0, Math.floor((Date.now() - since) / 1000));
  return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
}

function when(ts) {
  const d = new Date(ts), now = new Date();
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (d.toDateString() === now.toDateString()) return hm;
  const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return `вчера ${hm}`;
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')} ${hm}`;
}

function label(e) {
  if (e.outcome === 'missed') return 'Пропущенный';
  if (e.outcome === 'declined') return 'Отклонённый';
  if (e.outcome === 'noanswer') return 'Без ответа';
  const sec = e.sec || 0;
  return `${e.dir === 'in' ? 'Входящий' : 'Исходящий'} · ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

/** Уведомления о звонке при закрытом приложении. */
function pushBlock(s) {
  if (!s.secure || s.push === 'unknown' || s.push === 'unsupported') return null;
  if (s.push === 'on') {
    return h('div.ic-hist', h('div.ic-sub', 'Уведомления о звонках включены: вызов придёт, даже когда приложение закрыто.'),
      press('ic-x', { act: { ui: 'intercom-push-off' }, label: 'Выключить уведомления' }, h('span', 'Выключить уведомления')));
  }
  if (s.push === 'blocked') {
    return h('div.ic-sub', 'Чтобы звонки приходили при закрытом приложении, добавьте «BMS Дом» на экран «Домой» (Поделиться → На экран «Домой») и откройте его оттуда.');
  }
  if (s.push === 'denied') {
    return h('div.ic-sub', 'Уведомления запрещены в настройках браузера для этого сайта. Разрешите их там, чтобы звонки приходили при закрытом приложении.');
  }
  return press('ic-btn', { act: { ui: 'intercom-push-on' }, label: 'Включить уведомления о звонках' }, icon('ic_phone'), h('span', 'Включить уведомления о звонках'));
}

/** Последние вызовы: нажатие перезванивает, если устройство сейчас в сети. */
function historyList(s) {
  if (!s.history.length) return null;
  const rows = s.history.slice(0, 8).map((e, i) => {
    const online = s.secure && s.peers.some((p) => p.device_id === e.peerId && p.can_call !== false);
    const body = [icon(e.video ? 'ic_camera' : 'ic_phone'), h('span.ic-name', e.name), h('span.ic-who', `${label(e)} · ${when(e.at)}`)];
    const cls = 'ic-peer' + (e.outcome === 'missed' ? ' miss' : '');
    return h('div.ic-peer-row', { 'data-key': 'hist:' + i + ':' + e.at },
      online ? press(cls, { act: { ui: 'intercom-call', id: e.peerId, video: e.video }, label: `Перезвонить: ${e.name}` }, ...body)
        : h('div', { class: cls + ' off' }, ...body));
  });
  return h('div.ic-hist', h('div.ic-sub', 'Последние вызовы'), h('div.ic-list', rows),
    press('ic-x', { act: { ui: 'intercom-clear-history' }, label: 'Очистить историю' }, h('span', 'Очистить историю')));
}

function sheet(video, ...children) {
  return h('div.ic-overlay', { class: video ? 'video' : '', 'data-key': 'intercom' }, h('div.ic-card', ...children));
}

/** open — открыт список устройств; возвращает узел или null (ничего не показывать). */
export function intercomOverlay(call, open) {
  const s = call?.state;
  if (!s) return null;
  if (s.phase === 'incoming') {
    return sheet(false,
      h('div.ic-avatar', icon(s.incomingVideo ? 'ic_camera' : 'ic_phone')),
      h('div.ic-title', s.peer.name),
      h('div.ic-sub', s.incomingVideo ? 'Входящий видеозвонок…' : 'Входящий вызов…'),
      h('div.ic-row',
        press('ic-btn danger', { act: { ui: 'intercom-decline' }, label: 'Отклонить' }, icon('ic_close'), h('span', 'Отклонить')),
        press('ic-btn ok', { act: { ui: 'intercom-accept' }, label: s.incomingVideo ? 'Ответить с видео' : 'Ответить' },
          icon(s.incomingVideo ? 'ic_camera' : 'ic_phone'), h('span', s.incomingVideo ? 'Ответить с видео' : 'Ответить')),
        s.incomingVideo ? press('ic-btn', { act: { ui: 'intercom-accept', audio: true }, label: 'Ответить только голосом' }, icon('ic_phone'), h('span', 'Только голос')) : null));
  }
  if (s.phase === 'calling') {
    return sheet(s.video,
      h('div.ic-avatar', icon(s.video ? 'ic_camera' : 'ic_phone')),
      h('div.ic-title', s.peer.name),
      h('div.ic-sub', 'Вызов…'),
      h('div.ic-row', press('ic-btn danger', { act: { ui: 'intercom-hangup' }, label: 'Отбой' }, icon('ic_close'), h('span', 'Отбой'))));
  }
  if (s.phase === 'connected') {
    return sheet(s.video || s.remoteVideo,
      h('div.ic-avatar', { class: 'live' }, icon(s.video || s.remoteVideo ? 'ic_camera' : 'ic_phone')),
      h('div.ic-title', s.peer.name),
      h('div.ic-sub', s.route ? `${clock(s.since)} · ${s.route}` : clock(s.since)),
      h('div.ic-row',
        press('ic-btn', { act: { ui: 'intercom-mute' }, on: s.muted, label: 'Микрофон' }, icon('ic_mic'), h('span', s.muted ? 'Включить микрофон' : 'Выключить микрофон')),
        s.video ? press('ic-btn', { act: { ui: 'intercom-camera' }, on: s.camOff, label: s.camOff ? 'Включить видео' : 'Выключить видео' }, icon('ic_camera'), h('span', s.camOff ? 'Включить видео' : 'Выключить видео')) : null,
        press('ic-btn danger', { act: { ui: 'intercom-hangup' }, label: 'Завершить' }, icon('ic_close'), h('span', 'Завершить'))));
  }
  if (!open && !s.error) return null;
  const body = [];
  if (s.error) {
    body.push(h('div.ic-error', { role: 'alert' }, s.error,
      press('ic-x', { act: { ui: 'intercom-dismiss' }, label: 'Закрыть сообщение' }, icon('ic_close'))));
  }
  if (!open) return sheet(false, ...body, h('div.ic-row', press('ic-btn', { act: { ui: 'intercom-dismiss' } }, h('span', 'Понятно'))));
  if (!s.secure) {
    body.push(h('div.ic-sub', 'На этом устройстве звонить нельзя: нужен защищённый адрес (https). Откройте дом по защищённому адресу https://… Другие устройства вас в списке видят.'));
  } else if (s.media === 'denied') {
    body.push(h('div.ic-sub', 'Микрофон или камера запрещены в настройках браузера для этого сайта. Разрешите их там один раз, и больше спрашивать не будет.'));
  } else if (s.media !== 'granted') {
    body.push(press('ic-btn', { act: { ui: 'intercom-allow' }, label: 'Разрешить микрофон и камеру' }, icon('ic_mic'), h('span', 'Разрешить микрофон и камеру (один раз)')));
  }
  if (!s.peers.length) {
    body.push(h('div.ic-sub', s.ready ? 'Больше никого нет в сети. Откройте «BMS Дом» на втором устройстве.' : 'Подключение…'));
  } else {
    body.push(h('div.ic-list', s.peers.map((p) => (!s.secure || p.can_call === false)
      ? h('div.ic-peer-row', { 'data-key': 'peer:' + p.device_id },
        h('div.ic-peer.off', icon('ic_phone'), h('span.ic-name', p.name),
          h('span.ic-who', p.can_call === false ? 'нет https — позвонить нельзя' : (p.user || ''))))
      : h('div.ic-peer-row', { 'data-key': 'peer:' + p.device_id },
        press('ic-peer', { act: { ui: 'intercom-call', id: p.device_id }, label: `Позвонить: ${p.name}` },
          icon('ic_phone'), h('span.ic-name', p.name), h('span.ic-who', p.online === false ? 'не в сети · придёт уведомление' : (p.user || ''))),
        press('ic-vid', { act: { ui: 'intercom-call', id: p.device_id, video: true }, label: `Видеозвонок: ${p.name}` }, icon('ic_camera'))))));
  }
  const me = s.name ? h('div.ic-me', h('span', `Это устройство: ${s.name}`),
    press('ic-x', { act: { ui: 'intercom-rename' }, label: 'Переименовать это устройство' }, h('span', 'Переименовать'))) : null;
  return sheet(false, h('div.ic-title', 'Интерком'), me, ...body, pushBlock(s), historyList(s),
    h('div.ic-row', press('ic-btn', { act: { ui: 'intercom-close' }, label: 'Закрыть' }, h('span', 'Закрыть'))));
}
