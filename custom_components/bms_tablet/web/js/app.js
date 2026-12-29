// Веб-версия BMS Планшета для iPad: вход в Home Assistant, состояние дома,
// маршруты, отрисовка и все нажатия. Дом собирается из того же конфига
// интеграции (sensor.bms_tablet_*), что у Android-планшета.

import { getAuth, logout } from './ha/auth.js';
import { createConnection } from './ha/connection.js';
import { buildHouse } from './model/house.js';
import { buildSpeakers } from './model/music.js';
import { setupMusic, sendMusic, musicUiCommand, startVolume, loadRegistry } from './music-controller.js';
import { loadHeatingView, resolve as resolveHeating } from './model/heating.js';
import { CAMERAS, mjpegUrl, snapshotUrl, dueCameras } from './model/cameras.js';
import { serviceCalls, applyAction, lightsSet, bulkOnMode } from './model/actions.js';
import { markHallSections, zones, zoneOf } from './model/navigation.js';
import { selectedRooms, pageTitle, houseSummary } from './model/summary.js';
import { stepTarget, snapSpeed, alarmsOf } from './model/devices.js';
import { houseHealth, healthTitle } from './model/health.js';
import { kelvinAt } from './model/tuning.js';
import { h, icon, morph } from './ui/dom.js';
import { press, lampsFromPlan } from './ui/components.js';
import { renderPage, pageGrid, sectionBar, alarmBar } from './ui/pages.js';
import { isoDay, saver } from './ui/extra.js';
import { weatherIcon } from './ui/icons-extra.js';
import { createHouseData } from './house-data.js';
import { roomPages, pageKey, pageOf } from './model/navigation.js';
import { setupPhotos, backdrop } from './ui/photos.js';
import { createHome3D } from './ui/home3d.js';
import { cameraViewer } from './ui/cameras.js';
import { lampPanel } from './ui/lamp.js';
import { healthBadge, healthBox } from './ui/health.js';
import { doorCall, doorOverlay } from './ui/door.js';
import { createIntercom } from './intercom/intercom.js';
import { intercomOverlay } from './ui/intercom.js';

const TARGET_DEBOUNCE_MS = 500;
const TARGET_CONFIRM_MS = 5000;
const OVERRIDE_MS = 4000;
const GATE_COOLDOWN_MS = 2000;
const HOLD_MS = 1000;

let intercom = null;
const root = document.getElementById('app');
const states = new Map();
// «Отопление» по вкладке «Отопление» из панелей Home Assistant; пусто — раздел собирается сам.
let heatingSpec = [];
const ui = { pendingTarget: {}, rememberedMode: {}, drag: {}, gateCooling: {}, menu: false, heatWanted: {}, climateOpen: {},
  music: readFlag('bms-show-music'), heating: readFlag('bms-show-heating') };

// «Музыка» и «Отопление» на главной: меню по удержанию логотипа, своё на каждом устройстве.
function readFlag(key) {
  try { return localStorage.getItem(key) !== '0'; } catch { return true; }
}
function saveFlag(key, on) {
  try { localStorage.setItem(key, on ? '1' : '0'); } catch { /* без памяти */ }
}
let house = { rooms: [], settings: {}, weather: null, configured: false };
let speakers = [];
/** Реестры для колонок: интеграция плеера и комната. null — не получили (колонки без комнат). */
let registry = null;
let overrides = []; // {action, ids, until}: нажали — показываем сразу, не дожидаясь дома
let status = 'connecting';
let statusText = '';
// Полосу «Нет связи» показываем, только если обрыв держится дольше 20 с:
// iPad, проснувшись, переподключается за секунду, и полоса мигала бы зря.
const BANNER_DELAY_MS = 20_000;
let offlineSince = null;
let everConnected = false;
let loaded = false;
let conn = null;
let auth = null;
let route = routeFromHash();
let parent = 'home';

const home3d = createHome3D({
  rooms: () => rooms(),
  states: () => states,
  toggle: (id, on) => switchDevice(id, on),
  render: () => render(),
  // В маленьком окне на главной приборы нажимаются, а комнаты не открываются.
  compact: () => !ui.max3d,
  step: (id, up) => stepClimate(id, up),
  target: (id) => ui.pendingTarget[id],
  allOff: () => dispatch({ batch: lightsSet(rooms().flatMap((r) => r.lights), false) }),
  close: () => closeHouse(),
  clock: () => clock,
  forecast: () => data.forecast(),
  onTune: (id) => { ui.tune = { id }; render(); },
  door: () => house.settings?.door ?? null,
  ringing: () => doorCall(house.settings?.door, states).state === 'ringing',
  onDoor: () => showDoor(),
  onCamera: (id) => { if (house.settings?.door?.camera === id) showDoor(); else { freeMouse(); openCamera(id); } },
  // Кнопка «Управление» в комнате: панель сбоку, только поверх 3D на весь экран.
  onRoom: (areaId) => {
    const room = roomPages(rooms()).find((r) => r.id === areaId) ?? rooms().find((r) => r.id === areaId);
    if (!room) return;
    if (ui.max3d) { ui.side = pageKey(room); render(); }
  },
});

/** История датчиков, энергия, прогноз и планы на день: загружаются, когда их показывают. */
const data = createHouseData({ send: (msg) => conn.sendMessage(msg), states: () => states, onChange: () => render() });

/** Прогулка с мышью держит курсор: окну поверх 3D он нужен свободным. */
const freeMouse = () => { if (document.pointerLockElement) document.exitPointerLock(); };
function showDoor() { freeMouse(); ui.door = true; render(); }

/** Состояние дома для плашки: погода нужна, чтобы открытое окно не ругали летом. */
const health = () => houseHealth(rooms(), house.weather);

function closeHouse() {
  ui.max3d = false; ui.side = null; ui.tune = null;
  home3d.reset();
  render();
}

/** Под какой экран рисуем главную с 3D-домом: телефон, планшет или ноутбук с мышью. */
function deviceKind() {
  const w = window.innerWidth; const h = window.innerHeight;
  if (w >= 1100 && w > h && matchMedia('(hover: hover) and (pointer: fine)').matches) return 'laptop';
  return Math.min(w, h) < 560 ? 'phone' : 'tablet';
}

/** Боковая панель комнаты: те же карточки и кнопки, что на странице комнаты. */
function drawer(list, ctx) {
  if (!ui.max3d || !ui.side) return null;
  const path = 'room:' + ui.side;
  const selected = selectedRooms(list, path);
  if (!selected.length) return null;
  return h('aside.drawer', { 'data-key': 'drawer' },
    h('div.drawer-head', h('div.title', pageOf(selected[0])),
      press('action', { act: { ui: 'side-close' }, label: 'Закрыть' }, h('span', 'Закрыть'))),
    renderPage(path, list, selected, { ...ctx, side: true, grid: pageGrid(368), title: pageOf(selected[0]) }));
}
/** План рисуют в Home Assistant; планшет только читает его. Пока ответа нет, место под дом держим. */
let planKnown = false;
function loadPlan() {
  conn?.sendMessage({ type: 'bms_tablet/plan' }).then((r) => { home3d.setPlan(r?.plan ?? null); lampsFromPlan(r?.plan); }).catch(() => {}).then(() => { planKnown = true; render(); });
}

// ------------------------------------------------------------------ маршрут

function routeFromHash() {
  const raw = decodeURIComponent(location.hash.slice(1));
  return raw || 'home';
}

function go(next) {
  parent = route;
  route = next;
  ui.menu = false;
  ui.camera = null; // ушли со страницы — видео закрыто
  ui.tune = null; ui.health = false; ui.door = false;
  ui.max3d = false; ui.side = null; ui.day = null; ui.month = null;
  home3d.reset();
  loadPlan(); // монтажник мог перерисовать план

  // Полный путь: у страницы <base href>, и голый «#…» увёл бы адрес на /bms_tablet_web/.
  history.replaceState(null, '', location.pathname + location.search + '#' + encodeURIComponent(next));
  render({ scrollTop: true });
}

function back() {
  // Комната → этаж или группа, откуда пришли; группа → её этаж (дом в одну зону — главная).
  let next = 'home';
  if (route.startsWith('room:') && (parent.startsWith('zone:') || parent.startsWith('group:'))) next = parent;
  else if (route.startsWith('group:')) {
    const list = rooms(); const first = selectedRooms(list, route)[0];
    if (first && zones(list).length > 1) next = 'zone:' + zoneOf(first);
  }
  parent = 'home';
  go(next);
  parent = 'home';
}

// ------------------------------------------------------------------- данные

function rebuild() {
  house = buildHouse(states, location.origin, house.config ?? null);
  speakers = buildSpeakers(states, registry);
  const now = Date.now();
  overrides = overrides.filter((o) => o.until > now);
}

function rooms() {
  let list = house.rooms;
  for (const o of overrides) list = applyAction(list, o.action);
  return markHallSections(list);
}

function idsOf(action) {
  return action.ids ?? (action.id ? [action.id] : []);
}

async function dispatch(action) {
  if (!action) return;
  if (action.batch) { action.batch.forEach(dispatch); return; }
  if (action.type === 'Cover' && action.gate) {
    ui.gateCooling[action.id] = Date.now() + GATE_COOLDOWN_MS;
    setTimeout(() => render(), GATE_COOLDOWN_MS + 50);
  }
  const clean = { ...action };
  delete clean.gate;
  const entry = { action: clean, ids: idsOf(clean), until: Date.now() + OVERRIDE_MS };
  overrides.push(entry);
  render();
  try {
    for (const call of serviceCalls(clean, house.rooms)) {
      await conn.sendMessage({ type: 'call_service', domain: call.domain, service: call.service, service_data: call.service_data ?? {}, target: call.target });
    }
    return true;
  } catch {
    // Не прошло — снимаем предположение и показываем, как есть на самом деле.
    overrides = overrides.filter((o) => o !== entry);
    render();
    return false;
  }
}

/** Прибор тронули в 3D: команда та же, что у его карточки. false — не дошла до дома. */
function switchDevice(id, on) {
  const d = findDevice(id);
  if (!d) return false;
  const kind = id.split('.')[0];
  if (kind === 'cover') return dispatch({ type: 'Cover', id, command: 'toggle' });
  if (kind === 'climate') {
    const mode = on ? bulkOnMode(d, house.weather?.temperature ?? null) : 'off';
    return mode ? dispatch({ type: 'ClimateMode', id, mode }) : false;
  }
  return dispatch({ type: rooms().some((r) => r.lights.some((l) => l.id === id)) ? 'LightSet' : 'ToggleSet', id, on });
}

function findDevice(id) {
  for (const room of rooms()) {
    for (const list of [room.climates, room.toggles, room.lights, room.covers]) {
      const d = list.find((x) => x.id === id);
      if (d) return d;
    }
  }
  return null;
}

/** «+» и «−» копятся на экране, в дом уходит одна команда через полсекунды. */
const targetTimers = {};
function stepClimate(id, up) {
  const device = findDevice(id);
  if (!device) return;
  const current = ui.pendingTarget[id] ?? device.target;
  ui.pendingTarget[id] = stepTarget({ ...device, target: current }, up);
  render();
  clearTimeout(targetTimers[id]);
  targetTimers[id] = setTimeout(() => {
    dispatch({ type: 'ClimateTarget', id, target: ui.pendingTarget[id] });
    targetTimers[id] = setTimeout(() => { delete ui.pendingTarget[id]; render(); }, TARGET_CONFIRM_MS);
  }, TARGET_DEBOUNCE_MS);
}

/** «+/−» общей карточки: одна цель всем доступным термостатам, каждому — своя команда. */
function stepClimateGroup(ids, up) {
  const devices = ids.map(findDevice).filter((d) => d && d.available);
  if (!devices.length) return;
  const lead = devices.find((d) => d.mode !== 'off') ?? devices[0];
  const next = stepTarget({ ...lead, target: ui.pendingTarget[lead.id] ?? lead.target }, up);
  for (const d of devices) ui.pendingTarget[d.id] = Math.min(d.max, Math.max(d.min, next));
  render();
  const key = 'group:' + ids.join(',');
  clearTimeout(targetTimers[key]);
  targetTimers[key] = setTimeout(() => {
    dispatch({ batch: devices.map((d) => ({ type: 'ClimateTarget', id: d.id, target: ui.pendingTarget[d.id] })) });
    targetTimers[key] = setTimeout(() => { for (const d of devices) delete ui.pendingTarget[d.id]; render(); }, TARGET_CONFIRM_MS);
  }, TARGET_DEBOUNCE_MS);
}

// ---------------------------------------------------------------- отрисовка

let clock = '';
function header(title) {
  const home = route === 'home';
  const live = status === 'connected';
  const parts = [];
  if (!home) {
    parts.push(press('btn-home', { act: { ui: 'home' }, label: 'Дом' }, icon('premium_home'), h('span', 'Дом')));
    if (!grid().phone) parts.push(press('btn-icon', { act: { ui: 'back' }, label: 'Назад' }, icon('premium_back')));
    parts.push(h('div.title', title));
  } else {
    // Кнопки настроек в шапке нет: меню открывает удержание логотипа.
    const logo = h('img.wordmark', { src: 'img/bms_wordmark.png', alt: 'BMS Smart Home' });
    parts.push(press('logo', { act: { ui: 'menu' }, hold: true, label: 'BMS: удерживайте, чтобы открыть меню' }, logo), h('div.grow'));
    const w = house.weather;
    if (w) parts.push(h('div.weather', icon(weatherIcon(w.condition, isNight())), `${w.ru ? w.ru[0].toUpperCase() + w.ru.slice(1) : 'Погода'} · ${w.temperature != null ? Math.trunc(w.temperature) + '°' : '—'}`));
  }
  if (loaded && house.configured) { const now = health(); if (home || (now.level !== 'ok' && !grid().phone)) parts.push(healthBadge(now, Boolean(ui.health))); }
  parts.push(h('div.clock', clock));
  if (intercom) parts.push(press('btn-icon', { act: { ui: 'intercom-open' }, label: intercom.state.unseen ? `Интерком, пропущено: ${intercom.state.unseen}` : 'Интерком' }, icon('ic_phone'), intercom.state.unseen ? h('span.ic-badge', String(intercom.state.unseen)) : null));
  return [
    h('header.header', { 'data-key': 'header' }, parts),
    live || !loaded || !bannerDue() ? null : h('div.conn-bar', { class: status === 'connecting' ? '' : 'error', 'data-key': 'conn' },
      status === 'connecting' ? 'Подключение к дому…' : [h('b', 'Нет связи'), h('span', statusText || 'Пробуем подключиться снова…')]),
  ];
}

/** Вода и дым, которые ещё не скрыли. Датчик успокоился - следующая тревога покажется снова. */
const hushed = new Set();
function alarms() {
  const now = alarmsOf(house.rooms ?? []);
  for (const id of hushed) if (!now.some((a) => a.id === id)) hushed.delete(id);
  return now.filter((a) => !hushed.has(a.id));
}

/** Ночь по солнцу из Home Assistant, без него по часам. */
function isNight() {
  const sun = states.get('sun.sun');
  if (sun) return sun.state === 'below_horizon';
  const hour = new Date().getHours();
  return hour >= 18 || hour < 7;
}

function bannerDue() {
  if (!everConnected) return true;
  return offlineSince != null && Date.now() - offlineSince >= BANNER_DELAY_MS;
}

function menu() {
  if (!ui.menu) return null;
  return h('div.menu', { 'data-key': 'menu' },
    press('action', { act: { ui: 'flag-toggle', flag: 'music' }, on: ui.music, label: 'Кнопка «Музыка»' }, icon('ic_music'),
      h('span', `Кнопка «Музыка»: ${ui.music ? 'вкл.' : 'выкл.'}`)),
    press('action', { act: { ui: 'flag-toggle', flag: 'heating' }, on: ui.heating, label: 'Кнопка «Отопление»' }, icon('ic_radiator'),
      h('span', `Кнопка «Отопление»: ${ui.heating ? 'вкл.' : 'выкл.'}`)),
    intercom ? press('action', { act: { ui: 'intercom-open' }, label: 'Интерком' }, icon('ic_phone'), h('span', `Интерком${intercom.state.peers.length ? ` · в сети: ${intercom.state.peers.length}` : ''}${intercom.state.unseen ? ` · пропущено: ${intercom.state.unseen}` : ''}${intercom.state.secure ? '' : ' (нужен https)'}`)) : null,
    press('action', { act: { ui: 'reload' }, label: 'Обновить' }, icon('ic_grid'), h('span', 'Обновить страницу')),
    press('action', { act: { ui: 'logout' }, label: 'Выйти' }, icon('ic_close'), h('span', 'Выйти из Home Assistant')));
}

function grid() {
  const page = root.querySelector('.page');
  const width = (page ? page.clientWidth : window.innerWidth) - 2 * (window.innerWidth < 616 ? 16 : 24);
  return pageGrid(width);
}

let scheduled = false;
function render(opts = {}) {
  if (opts.scrollTop) {
    scheduled = false;
    draw(true);
    return;
  }
  if (scheduled) return;
  scheduled = true;
  // Кадр — когда страницу видно; скрытой вкладке кадров не дают, рисуем по таймеру.
  const next = document.visibilityState === 'visible' ? requestAnimationFrame : (f) => setTimeout(f, 16);
  next(() => { scheduled = false; draw(false); });
}

function draw(scrollTop) {
  const list = rooms();
  const selected = selectedRooms(list, route);
  const title = pageTitle(route, selected, house.settings?.homeName);
  const g = grid();
  const ctx = { ui, grid: g, live: status === 'connected', title, weather: house.weather, speakers, showMusic: ui.music, showHeating: ui.heating, heatingTab: heatingSpec.length > 0, house3d: home3d.available || !planKnown, in3d: home3d.has, data, device: deviceKind(), clock, settings: house.settings, intercom: intercom ? intercom.state : null,
    heating: route === 'Отопление' && heatingSpec.length ? resolveHeating(heatingSpec, states) : [] };
  let body;
  if (!loaded) body = [h('div.splash', h('div', h('img', { src: 'img/bms_wordmark.png', alt: 'BMS' }), status === 'auth_failed' ? 'Не удалось войти в Home Assistant' : 'Подключение к дому…'))];
  else if (!house.configured) body = [h('div.empty', 'Интеграция «3D Dom Planner» не настроена в Home Assistant.')];
  else body = renderPage(route, list, selected, ctx);
  const bg = route.startsWith('room:') ? (selected[0]?.background?.imageUrl ? selected[0].background : house.settings?.background) : house.settings?.background;
  const bar = loaded && house.configured && ctx.device !== 'tablet' ? sectionBar({ ...ctx, rooms: list }, route) : null;
  const trouble = alarms();
  const door = house.settings?.door; const call = doorCall(door, states); const ringing = rings(call);
  const tree = h('div', { id: 'app', class: [ui.max3d && route === 'home' && 'max3d', 'has3d ' + ctx.device].filter(Boolean).join(' ') },
    bg ? backdrop(bg) : null,
    header(title),
    alarmBar(trouble, home3d.has),
    h('main.page', { 'data-key': 'page:' + route }, body, route === 'home' ? drawer(list, ctx) : null),
    bar,
    menu(),
    lampPanel(list, ctx),
    ui.camera ? cameraViewer(ui.camera, list, ctx) : null,
    ui.health && loaded ? healthBox(health(), house.settings?.offAt) : null,
    door && (ringing || ui.door) ? doorOverlay(door, call, states, ctx) : null,
    ui.saver && !trouble.length && !ringing ? saver(ctx, houseSummary(list)) : null,
    intercomOverlay(intercom, ui.intercomOpen));
  morph(root, tree);
  home3d.attach(root.querySelector('.home3d-slot'));
  restoreHold(); moreRooms();
  if (scrollTop) root.querySelector('.page')?.scrollTo(0, 0);
}

/** Звонят ли сейчас так, чтобы это показывать: скрытый на этом экране вызов больше не мешает. */
let bellOn = false;
function rings(call) {
  if (call.state !== 'ringing') ui.doorHushed = null;
  const on = call.state === 'ringing' && ui.doorHushed !== (call.since ?? 'сейчас');
  if (on !== bellOn) { bellOn = on; intercom?.ring(on); if (on) freeMouse(); }
  return on;
}

// ----------------------------------------------------------------- нажатия

root.addEventListener('click', (event) => {
  const el = event.target.closest('[data-act],[data-nav]');
  // Касание мимо открытого меню закрывает его (сама кнопка меню переключает).
  if (ui.menu && !menuJustOpened && !event.target.closest('.menu') && el?.getAttribute('aria-label') !== 'Настройки') {
    ui.menu = false;
    if (!el) { render(); return; }
  }
  if (ui.health && !event.target.closest('.health-box') && !el?.classList.contains('health')) { ui.health = false; render(); }
  if (!el || el.disabled || el.hasAttribute('data-hold')) return;
  if (el.dataset.nav) { go(el.dataset.nav); return; }
  const act = JSON.parse(el.dataset.act);
  if (doubled(act)) return;
  if (act.ui) return uiCommand(act);
  if (act.music) return sendMusic(act.music);
  ui.menu = false;
  dispatch(act);
});

/** Двойное касание «вкл/выкл» - одно нажатие: иначе лампа зажглась бы и тут же погасла. Кнопок «−» и «+» это не касается. */
let flipped = { key: '', at: 0 };
function doubled(act) {
  const list = act.batch ?? [act];
  if (!list.length || !list.every((a) => typeof a.on === 'boolean')) return false;
  const key = list.map((a) => a.id ?? a.ui).join(), now = performance.now(), twice = key === flipped.key && now - flipped.at < 350;
  if (!twice) flipped = { key, at: now };
  return twice;
}

/** Комнат больше, чем влезло: внизу списка видно, сколько ещё. */
function moreRooms() {
  const list = root.querySelector('.dash-rooms'), more = root.querySelector('.rooms-more');
  if (!list || !more) return;
  const edge = list.getBoundingClientRect().bottom, scrolls = list.scrollHeight > list.clientHeight + 4 && getComputedStyle(list).overflowY === 'auto';
  const n = scrolls ? [...list.children].filter((c) => { const b = c.getBoundingClientRect(); return b.top + b.height / 2 > edge; }).length : 0;
  more.hidden = !n; if (n) more.textContent = `ещё ${n} ↓`;
}
root.addEventListener('scroll', (e) => { if (e.target.classList?.contains('dash-rooms')) moreRooms(); }, true);
window.addEventListener('resize', () => requestAnimationFrame(moreRooms));
root.addEventListener('click', (e) => { if (e.target.closest('.rooms-more')) { const l = root.querySelector('.dash-rooms'); l.scrollBy({ top: l.clientHeight * 0.8, behavior: 'smooth' }); } });

function uiCommand(act) {
  switch (act.ui) {
    case 'home': return go('home');
    case 'back': return back();
    case 'max3d': ui.max3d = true; ui.side = null; return render();
    case 'health': ui.health = !ui.health; ui.menu = false; return render();
    case 'tune': ui.tune = act.id ? { id: act.id } : null; return render();
    case 'tune-fix': if (ui.tune) ui.tune.fix = !ui.tune.fix; return render();
    case 'tone': return setTone(act);
    case 'scene': return runScene(act.id);
    case 'leave': return leaveHome();
    case 'off-in': conn.sendMessage({ type: 'bms_tablet/off', minutes: act.minutes }).catch((e) => console.warn('[bms] таймер', e)); return undefined;
    case 'door-close': ui.door = false; ui.doorOpened = false; ui.doorHushed = doorCall(house.settings?.door, states).since ?? 'сейчас'; return render();
    case 'door-press': return pressDoor(act.key);
    case 'hush': alarmsOf(rooms()).forEach((a) => hushed.add(a.id)); return render();
    case 'see3d': home3d.open(act.id, act.device); go('home'); ui.max3d = true; return render();
    case 'report': ui.report = act.tab; if (route !== act.page && act.page) return go(act.page); return render();
    case 'energy': ui.energy = { mode: act.mode, back: act.back ?? 0, pick: act.pick ?? null }; return render();
    case 'day': ui.day = act.day; return render();
    case 'month': ui.month = act.month; return render();
    case 'plan-done': return changePlan({ action: 'done', plan_id: act.id, done: act.done });
    case 'plan-delete': return changePlan({ action: 'delete', plan_id: act.id });
    case 'side-close': ui.side = null; return render();
    case 'menu': ui.menu = !ui.menu; return render();
    case 'reload': return location.reload();
    case 'heat-toggle': {
      // Переключатель отвечает сразу; правду через миг приносит Home Assistant.
      ui.heatWanted[act.id] = act.on;
      setTimeout(() => { if (ui.heatWanted[act.id] === act.on) { delete ui.heatWanted[act.id]; render(); } }, 5000);
      dispatch({ type: 'ToggleSet', id: act.id, on: act.on });
      return render();
    }
    case 'camera-open': openCamera(act.id); return undefined;
    case 'camera-close': ui.camera = null; return render();
    case 'flag-toggle': ui[act.flag] = !ui[act.flag]; saveFlag(`bms-show-${act.flag}`, ui[act.flag]); return render();
    case 'intercom-open': ui.menu = false; ui.intercomOpen = true; intercom?.markSeen(); return render();
    case 'intercom-clear-history': intercom?.clearHistory(); return undefined;
    case 'intercom-close': ui.intercomOpen = false; return render();
    case 'intercom-call': ui.intercomOpen = false; intercom?.call(act.id, { video: Boolean(act.video) }); return render();
    case 'intercom-accept': intercom?.accept({ audioOnly: Boolean(act.audio) }); return undefined;
    case 'intercom-push-on': intercom?.enablePush(); return undefined;
    case 'intercom-push-off': intercom?.disablePush(); return undefined;
    case 'intercom-allow': intercom?.allowMedia(); return undefined;
    case 'intercom-camera': intercom?.toggleCamera(); return undefined;
    case 'intercom-rename': {
      const value = globalThis.prompt('Название этого устройства (его увидят в списке интеркома)', intercom?.state.name || '');
      if (value) intercom?.rename(value);
      return undefined;
    }
    case 'intercom-decline': intercom?.decline(); return undefined;
    case 'intercom-hangup': intercom?.hangup(); return undefined;
    case 'intercom-mute': intercom?.toggleMute(); return undefined;
    case 'intercom-dismiss': intercom?.dismissError(); ui.intercomOpen = false; return render();
    case 'logout': return logout({ base: location.origin }).finally(() => location.reload());
    case 'target': return stepClimate(act.id, act.up);
    case 'group-target': return stepClimateGroup(act.ids, act.up);
    case 'climate-open': ui.climateOpen[act.key] = !ui.climateOpen[act.key]; return render();
    default: musicUiCommand(act); return undefined;
  }
}

/** Команда сценария, двери или кнопки панели: у каждого вида сущности своя служба. */
const PRESS = { button: 'press', input_button: 'press', scene: 'turn_on', script: 'turn_on', switch: 'turn_on' };
function pressEntity(id) {
  const domain = id.split('.')[0];
  return conn.sendMessage({ type: 'call_service', domain, service: PRESS[domain] ?? 'turn_on', service_data: {}, target: { entity_id: id } });
}

/** Отметка на экране, которая сама исчезает. */
function flash(key, value, ms = 3000) {
  ui[key] = value; render();
  setTimeout(() => { if (ui[key] === value) { ui[key] = null; render(); } }, ms);
}

function runScene(id) {
  pressEntity(id).then(() => flash('sceneDone', id), () => flash('sceneFailed', id));
}

function leaveHome() {
  conn.sendMessage({ type: 'bms_tablet/off', now: true }).then(() => flash('leftAt', Date.now(), 6000), (e) => console.warn('[bms] выключить всё', e));
}

function pressDoor(key) {
  const id = house.settings?.door?.[key];
  if (!id) return;
  if (key === 'answer') ui.door = true;
  if (key === 'reject') ui.door = false;
  pressEntity(id).then(() => { if (key === 'door') flash('doorOpened', true, 5000); }, (e) => console.warn('[bms] домофон', e));
  render();
}

function setTone({ id, tone, fix }) {
  if (!fix) ui.toneBusy = id;
  if (ui.tune) ui.tune.fix = false;
  render();
  conn.sendMessage({ type: 'bms_tablet/tone', entity_id: id, tone, fix }).catch((e) => console.warn('[bms] цвет лампы', e))
    .then(() => { if (ui.toneBusy === id) ui.toneBusy = null; render(); });
}

// Поиск музыки: Enter на клавиатуре iPad («Найти») — как кнопка «Найти».
function changePlan(action) {
  return data.changeAgenda(action).catch((error) => { console.warn('[bms] планы', error); render(); });
}
root.addEventListener('submit', (event) => {
  const form = event.target.closest('[data-plan-form]');
  if (!form) return;
  event.preventDefault();
  const text = form.elements.text.value.trim();
  if (!text) return;
  changePlan({ action: 'add', day: form.dataset.planForm || isoDay(new Date()), time: form.elements.time.value, text });
  form.reset();
  document.activeElement?.blur();
});

root.addEventListener('submit', (event) => {
  if (!event.target.closest('[data-search-form]')) return;
  event.preventDefault();
  musicUiCommand({ ui: 'find-run' });
});

root.addEventListener('change', (event) => {
  const select = event.target.closest('select[data-choice]');
  if (!select) return;
  const act = JSON.parse(select.dataset.choice);
  const value = select.value;
  select.blur();
  if (act.ui === 'mode') {
    ui.rememberedMode[act.id] = value;
    if (act.on) dispatch({ type: 'ClimateMode', id: act.id, mode: value });
    else render();
  } else if (act.type === 'ClimateFanMode') {
    dispatch({ type: 'ClimateFanMode', id: act.id, mode: value });
  }
});

// Держать секунду: заливка идёт, пока палец на кнопке; отпустил раньше — ничего.
let holding = null;
let menuJustOpened = false;
root.addEventListener('pointerdown', (event) => {
  const el = event.target.closest('[data-hold]');
  if (el && !el.disabled && el.dataset.act) startHold(el);
  const slider = event.target.closest('[data-slider]');
  if (slider) startSlide(slider, event);
  const vol = event.target.closest('[data-volume]');
  if (vol) startVolume(vol, event);
});

function startHold(el) {
  cancelHold();
  const act = JSON.parse(el.dataset.act);
  const label = el.getAttribute('aria-label');
  el.classList.add('holding');
  holding = { label, timer: setTimeout(() => {
    cancelHold();
    if (!act.ui) return dispatch(act);
    // палец ещё на логотипе: нажатие после удержания не должно тут же закрыть меню
    menuJustOpened = true; setTimeout(() => { menuJustOpened = false; }, 700);
    return uiCommand(act);
  }, HOLD_MS) };
}

function cancelHold() {
  if (!holding) return;
  clearTimeout(holding.timer);
  root.querySelectorAll('.holding').forEach((n) => n.classList.remove('holding'));
  holding = null;
}

function restoreHold() {
  if (!holding) return;
  const el = [...root.querySelectorAll('[data-hold]')].find((n) => n.getAttribute('aria-label') === holding.label);
  if (el) el.classList.add('holding');
}

for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
  root.addEventListener(type, (event) => { if (holding && event.target.closest?.('[data-hold]')) cancelHold(); }, true);
}
// Долгое касание на iPad вызывает меню «копировать» — у кнопок его быть не должно.
root.addEventListener('contextmenu', (event) => event.preventDefault());

// Ползунок скорости: прилипает к ступеням, команда одна — на отпускании.
function startSlide(el, event) {
  // «id» - скорость вытяжки, «id#dim» и «id#white» - яркость и оттенок лампы
  const id = el.dataset.slider; const [entity, what] = id.split('#');
  const device = findDevice(entity);
  if (!device || el.classList.contains('disabled')) return;
  // Палец может уйти с полосы — захват держит движение за ней. Не дали — не страшно.
  try { el.setPointerCapture(event.pointerId); } catch { /* без захвата */ }
  const valueAt = (x) => {
    const r = el.getBoundingClientRect();
    const percent = Math.round(((x - r.left) / r.width) * 100);
    return what ? Math.min(100, Math.max(0, percent)) : snapSpeed(device, percent);
  };
  ui.drag[id] = valueAt(event.clientX);
  render();
  const move = (e) => { ui.drag[id] = valueAt(e.clientX); render(); };
  const end = (e) => {
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', end);
    el.removeEventListener('pointercancel', end);
    if (e.type === 'pointercancel') { delete ui.drag[id]; render(); return; }
    const value = ui.drag[id];
    // Нулём вытяжку выключают — отдельная команда понятнее любому железу.
    if (what === 'dim') dispatch(value <= 0 ? { type: 'LightSet', id: entity, on: false } : { type: 'LightDim', id: entity, percent: value });
    else if (what === 'white') dispatch({ type: 'LightWhite', id: entity, kelvin: kelvinAt(device.tune.white, value) });
    else dispatch(value <= 0 ? { type: 'ToggleSet', id, on: false } : { type: 'FanSpeed', id, percent: value });
    setTimeout(() => { delete ui.drag[id]; render(); }, 2500);
  };
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}

// --------------------------------------------------------------- подключение

function tickClock() {
  const now = new Date();
  clock = now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  render();
  setTimeout(tickClock, 60_000 - (Date.now() % 60_000) + 50);
}

async function loadStates() {
  const list = await conn.getStates();
  states.clear();
  for (const s of list) states.set(s.entity_id, s);
  rebuild();
  loaded = true;
  render();
}

function onStateChanged(event) {
  const { entity_id: id, new_state: next } = event.data ?? {};
  if (!id) return;
  if (next) states.set(id, next); else states.delete(id);
  // Дом ответил — предположение по этому устройству больше не нужно.
  overrides = overrides.filter((o) => !o.ids.includes(id));
  for (const [key, value] of Object.entries(ui.pendingTarget)) {
    if (key === id && next && Math.abs((next.attributes?.temperature ?? NaN) - value) < 0.01) delete ui.pendingTarget[key];
  }
  rebuild();
  render();
}

async function keepAwake() {
  // iPad гаснет сам; на iPadOS 18.4+ у приложения с экрана «Домой» это можно запретить.
  try { if (document.visibilityState === 'visible') await navigator.wakeLock?.request('screen'); } catch { /* нельзя — не беда */ }
}

/**
 * Живое видео камеры. iPhone/iPad играют HLS сами — просим у Home Assistant
 * поток (camera/stream). Где HLS не играется (Chrome на компьютере), — поток
 * кадров camera_proxy_stream. Видео не вышло — так и пишем.
 */
/**
 * Живая картинка камеры — поток кадров (camera_proxy_stream): открывается сразу
 * и на iPhone, и на компьютере. HLS через туннель на доме владельца так и не
 * запустился (список потока отдавался 5–13 с на запрос) — человек ждал бы
 * чёрный экран.
 */
function openCamera(id) {
  const camera = rooms().flatMap((r) => r.cameras ?? []).find((c) => c.id === id);
  if (!camera) return;
  const mjpeg = mjpegUrl(camera);
  ui.camera = { id, mjpeg, failed: !mjpeg };
  render();
}

// Снимки на странице «Камеры»: в фоне, по одному на камеру, следующий — через
// 10 с после того, как дошёл предыдущий; на экран — только загруженный целиком.
const camLoads = {};
ui.camFrames = {};
setInterval(() => {
  if (route !== CAMERAS || ui.camera || document.visibilityState !== 'visible') return;
  const cameras = rooms().flatMap((r) => r.cameras ?? []);
  const now = Date.now();
  for (const id of dueCameras(cameras, camLoads, now)) {
    const camera = cameras.find((c) => c.id === id);
    const url = snapshotUrl(camera, now);
    camLoads[id] = { busy: true, doneAt: camLoads[id]?.doneAt ?? 0 };
    const img = new Image();
    img.onload = () => { camLoads[id] = { busy: false, doneAt: Date.now() }; ui.camFrames[id] = url; render(); };
    img.onerror = () => { camLoads[id] = { busy: false, doneAt: Date.now() }; };
    img.src = url;
  }
}, 1000);

// ------------------------------------------------------------ спящий экран
// Включают его в Home Assistant («Спящий экран»): по времени или по датчику движения.

let touchedAt = Date.now();
let wokenAt = 0;
function wake(event) {
  touchedAt = Date.now();
  if (!ui.saver) return;
  ui.saver = false; wokenAt = touchedAt;
  event?.preventDefault(); event?.stopPropagation();
  render();
}
for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, wake, true);
// касание, которым разбудили экран, ничего в доме не нажимает
window.addEventListener('click', (event) => { if (Date.now() - wokenAt < 600) { event.preventDefault(); event.stopPropagation(); } }, true);
setInterval(() => {
  const s = house.settings;
  if (!home3d.available || !s || s.ambientMode === 'never' || ui.camera) return;
  const calm = Date.now() - touchedAt; const busy = intercom && intercom.state.phase !== 'idle';
  const motion = s.ambientMode === 'motion' ? states.get(s.motionEntity)?.state : null;
  const sleep = !busy && !bellOn && !ui.door && !alarms().length && (s.ambientMode === 'timeout' ? calm > s.ambientTimeoutSec * 1000 : motion === 'off' && calm > 30_000);
  if (sleep !== Boolean(ui.saver)) { ui.saver = sleep; render(); }
}, 2000);

async function start() {
  tickClock();
  window.addEventListener('resize', () => render());
  window.addEventListener('hashchange', () => { const r = routeFromHash(); if (r !== route) { parent = 'home'; route = r; render({ scrollTop: true }); } });
  document.addEventListener('visibilitychange', keepAwake);
  keepAwake();
  try {
    auth = await getAuth({ base: location.origin });
  } catch (error) {
    status = 'auth_failed';
    statusText = String(error?.message ?? error);
    render();
    return;
  }
  if (!auth) return; // ушли на страницу входа Home Assistant
  setupPhotos(async () => {
    if (auth.expired) await auth.refresh();
    return auth.accessToken;
  }, () => render());
  conn = createConnection(auth);
  setupMusic({ conn: () => conn, ui, render, findSpeaker: (id) => speakers.find((s) => s.id === id), allSpeakers: () => speakers });
  intercom = createIntercom({ conn, onChange: () => render() });
  conn.onStatus((next, detail) => {
    status = next;
    if (next === 'connected') { everConnected = true; offlineSince = null; }
    else if (offlineSince == null) { offlineSince = Date.now(); setTimeout(() => render(), BANNER_DELAY_MS + 100); }
    statusText = detail ? String(detail) : '';
    if (next === 'connected') loadRegistry().then((r) => { registry = r; }).then(loadStates).catch(() => {});
    if (next === 'connected') loadHeatingView((msg) => conn.sendMessage(msg)).then((spec) => { heatingSpec = spec; render(); }).catch(() => {});
    if (next === 'connected') loadPlan();
    render();
  });
  await conn.connect();
  await conn.subscribeEvents(onStateChanged, 'state_changed');
  intercom.start().catch((error) => console.warn('[bms] intercom', error));
}

start();
