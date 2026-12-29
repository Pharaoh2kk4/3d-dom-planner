// 3D-дом на планшете: только показывает дом, нарисованный монтажником в Home
// Assistant, и включает/выключает приборы. Редактирования здесь нет: кнопки
// вокруг дома меняют лишь вид на этом устройстве.

import { h, icon, morph } from './dom.js';
import { isVital } from './components.js';
import { isCurtain } from '../model/navigation.js';
import { formatTemp, roomAir } from '../model/summary.js';
import { TONE } from '../model/tuning.js';

// Из 3D только простое вкл./выкл. и приводы. Краны, ворота и двери — удержанием кнопки.
const TOGGLE_FROM_3D = new Set(['light', 'switch', 'fan', 'media_player', 'climate', 'input_boolean', 'cover', 'valve']);
const VIEW_KEY = 'bms-3d-view';

const MODES = [['over', 'Обзор', 'premium_home'], ['light', 'Свет', 'ic_light'], ['devices', 'Приборы', 'ic_power'], ['openings', 'Двери и окна', 'ic_lock_open', 'Двери']];
const TIMES = [['auto', 'По солнцу'], ['dawn', 'Восход'], ['day', 'День'], ['dusk', 'Закат'], ['night', 'Ночь']];
const SKIES = [['forecast', 'Как на улице'], ['clear', 'Ясно'], ['cloud', 'Пасмурно'], ['rain', 'Дождь'], ['snow', 'Снег']];
/** Что вокруг дома: те же имена, что у SCENES в panel/around.js. */
const PLACES = [['forest', 'Лес'], ['village', 'Посёлок'], ['city', 'Город'], ['mountains', 'Горы'], ['sea', 'Море'], ['mahalla', 'Махалля'], ['studio', 'Студия']];
const SKY_NAME = (c) => (/snow/.test(c) ? 'Снег' : /rain|pour|hail|light/.test(c) ? 'Дождь' : /cloudy|fog/.test(c) && c !== 'partlycloudy' ? 'Пасмурно' : 'Ясно');

/** Имя и роль каждого устройства, которое планшету вообще разрешено показывать. */
function deviceIndex(rooms) {
  const index = new Map();
  for (const room of rooms) {
    for (const d of room.lights ?? []) index.set(d.id, { name: d.name, role: 'light', on: d.available && d.isOn, tunable: !!d.tune, kelvin: d.tune?.tones ? TONE[d.tune.tones.now].kelvin : null });
    for (const d of room.climates ?? []) index.set(d.id, { name: d.name, role: d.kind.toLowerCase(), battery: d.battery, down: !d.available });
    for (const d of room.covers ?? []) index.set(d.id, { name: d.name, role: 'cover', free: isCurtain(d) });
    for (const d of room.toggles ?? []) index.set(d.id, { name: d.name, role: d.kind === 'TV' ? 'tv' : d.kind === 'MEDIA' ? 'media' : 'other', down: !d.available, vital: d.available && d.isOn && isVital(d.id, d.name) });
    for (const [field, role, name] of [['airTempId', 'sensor_air_temp', 'Воздух'], ['floorTempId', 'sensor_floor_temp', 'Пол'], ['humidityId', 'sensor_humidity', 'Влажность']]) {
      const id = room.sensors?.[field];
      if (id) index.set(id, { name, role, battery: room.probes?.find((p) => p.id === id)?.battery });
    }
    for (const c of room.cameras ?? []) index.set(c.id, { name: c.name, role: 'camera' });
    for (const g of room.guards ?? []) index.set(g.id, { name: g.name, role: 'sensor_' + g.kind, battery: g.battery, lights: g.lights, alarm: g.isOn && (g.kind === 'leak' || g.kind === 'smoke') });
  }
  return index;
}

function readView() {
  try { return JSON.parse(localStorage.getItem(VIEW_KEY)) || {}; } catch { return {}; }
}

/**
 * api: rooms(), states(), toggle(id, on) - та же команда, что у карточек, render(), onRoom(area_id), compact(),
 * step(id, up), target(id), allOff(), close(), clock(), forecast(), onTune(id),
 * onCamera(id), door(), ringing(), onDoor()
 */
export function createHome3D(api) {
  const { rooms, states, render, onRoom, compact } = api;
  const el = document.createElement('div');
  el.className = 'home3d';
  const host = document.createElement('div');
  host.className = 'home3d-view';
  let hud = h('div.hud');
  el.append(host, hud);
  let plan = null;
  let floor = null;
  let view = null;
  let token = null;
  let shown = '';
  let built = ''; // план и набор устройств, для которых дом построен: на соседний этаж переходим без новой постройки
  let start = {};   // с чего начать новый показ: прогулка продолжается на другом этаже
  let wanted = null; // комната и прибор, которые попросили показать, пока дом ещё строится
  let last = null;   // последний кадр: пока дом строится снова, на его месте не пустота
  let index = new Map();
  let envOpen = false;
  let more = false; // телефон: раскрыты ли кнопки вида
  const look = { mode: 'over', labels: true, low: false, top: false, clean: false, heat: false };
  const saved = readView();
  if (typeof saved.labels === 'boolean') look.labels = saved.labels;
  const env = { time: saved.time ?? 'auto', sky: saved.sky ?? 'forecast', place: PLACES.some(([id]) => id === saved.place) ? saved.place : 'forest' };
  const save = () => { try { localStorage.setItem(VIEW_KEY, JSON.stringify({ labels: look.labels, ...env })); } catch { /* без памяти */ } };

  const can = (id) => index.has(id) && TOGGLE_FROM_3D.has(id.split('.')[0]);
  // состояния читаются прямо из общего списка: копировать весь дом дважды в секунду незачем
  const hass = {
    states: new Proxy({}, {
      get: (_, id) => { const s = states().get(id); return s && index.get(id)?.down ? { ...s, state: 'unavailable' } : s; }, // и когда пропал его ИК-пульт
      ownKeys: () => [...states().keys()],
      getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
    }),
  };

  const keepFrame = () => { try { last = !view.walking && view.room < 0 ? view.eye().veil : null; } catch { last = null; } if (last) last.style.objectFit = 'cover'; };
  const dispose = () => { token = null; shown = ''; view?.dispose(); view = null; };
  const floors = () => plan?.floors ?? [];
  const current = () => Math.min(floors().length - 1, floor ?? Math.max(0, floors().findIndex((f) => f.name !== 'Подвал')));
  /** Приборы и моторы, которых нет в настройках планшета, не показываем. */
  const allowed = (f) => ({ ...f, devices: Object.fromEntries(Object.entries(f.devices).filter(([id]) => index.has(id))),
    items: f.items.map((it) => { if ((!it.motor || index.has(it.motor)) && (!it.entity || index.has(it.entity))) return it; const { motor, entity, ...rest } = it; return rest; }),
    fixtures: (f.fixtures || []).map((it) => { if (!it.entity || index.has(it.entity)) return it; const { entity, ...rest } = it; return rest; }) });

  async function mount() {
    index = deviceIndex(rooms());
    // Перестраиваем, только если сменился план, этаж или набор устройств.
    const base = JSON.stringify([plan, [...index.keys()]]);
    const key = current() + base;
    if (key !== shown && view && base === built && !compact() && view.show(current())) { shown = key; start = {}; }
    if (key === shown) {
      if (wanted != null && view && !compact()) { // этот этаж уже на экране: сразу летим в комнату
        const [i, device] = wanted; wanted = null; if (view.walking) view.exitRoom(); view.set({}); view.enterRoom(i, device);
      }
      return;
    }
    const begin = { ...look, ...(last && !wanted ? { veil: last } : {}), ...start }; start = {};
    dispose();
    shown = key;
    built = base;
    const mine = (token = {});
    host.replaceChildren();
    const safe = { ...plan, floors: floors().map(allowed) };
    try {
      const { mount3D } = await import('../plan3d/plan3d.js');
      if (mine !== token) return;
      const mounted = await mount3D(host, safe, current(), {
        hass: () => hass,
        can,
        compact,
        hold: (id) => id.startsWith('valve.') || !!index.get(id)?.vital || (index.get(id)?.role === 'cover' && !index.get(id).free),
        toggle: (id, on) => (can(id) ? api.toggle(id, on) : false),
        step: api.step,
        target: api.target,
        low: (id) => { const b = index.get(id)?.battery; return b?.low ? (b.level === null ? 'батарея села' : `батарея ${b.level}%`) : ''; },
        lights: (id) => index.get(id)?.lights || '',
        env: () => env,
        tunable: (id) => !!index.get(id)?.tunable,
        kelvin: (id) => index.get(id)?.kelvin ?? null,
        onTune: api.onTune,
        onCamera: api.onCamera,
        door: api.door,
        ringing: api.ringing,
        onDoor: api.onDoor,
        temp: (r) => roomAir(rooms().find((q) => q.id === r.area_id))?.value ?? null,
        // кнопки вокруг дома: сверху и снизу, по бокам
        keep: () => { // подписи приборов не должны прятаться под кнопками
          const at = host.getBoundingClientRect();
          return [...el.querySelectorAll('.hud-side, .hud-dock, .hud-status, .hud-clock, .hud-heat'), ...document.querySelectorAll('.alarm-bar, .drawer')].map((x) => [x.getBoundingClientRect(), x.classList.contains('drawer')]).filter(([r]) => r.width)
            .map(([r, over]) => ({ over, x1: Math.round(r.left - at.left), x2: Math.round(r.right - at.left), y1: Math.round(r.top - at.top), y2: Math.round(r.bottom - at.top) }));
        },
        margin: () => (window.innerWidth < 700 ? [96, 14] : window.innerHeight <= 500 ? [56, 14] : [92, 60]),
        onFloor: (i, next) => { floor = i; if (next?.alive) { mount(); paint(); return; } start = next ?? {}; render(); },
        name: (id) => index.get(id)?.name ?? id,
        role: (id) => index.get(id)?.role ?? 'other',
        roomName: (r) => rooms().find((x) => x.id === r.area_id)?.name ?? r.name ?? '',
        onRoom,
        onChange: () => paint(),
      }, begin);
      if (mine !== token) { mounted.dispose(); return; }
      view = mounted; last = null;
      if (wanted != null) { view.enterRoom(...wanted); wanted = null; }
      paint();
    } catch (error) {
      console.warn('[bms] 3D', error);
      if (mine === token) host.replaceChildren(h('div.empty', '3D-вид не загрузился.'));
    }
  }

  // ------------------------------------------------------- кнопки вокруг дома

  const button = (does, title, { on = false, ic = null, cls = '', label = null, short = null } = {}) => h('button.press' + (cls ? '.' + cls : ''),
    { type: 'button', class: on ? 'on' : '', 'data-hud': does, 'aria-pressed': on ? 'true' : null, 'aria-label': label ?? title, 'data-key': does },
    ic ? icon(ic) : null, h('span', { class: short ? 'long' : '' }, title), short ? h('span.short', short) : null);

  function floorButtons() {
    return floors().length > 1 ? floors().map((f, i) => {
      const has = (key) => i !== current() && [...Object.keys(f.devices), ...[...f.items, ...(f.fixtures || [])].map((it) => it.entity)].some((id) => index.get(id)?.[key]);
      const alarm = has('alarm'); const lit = has('on');
      return button('floor:' + i, f.name, { on: i === current(), cls: alarm ? 'alarm-dot' : lit ? 'lit-dot' : '', label: f.name + (alarm ? ', тревога' : lit ? ', горит свет' : '') });
    }) : [];
  }

  function environment() {
    if (!envOpen) return null;
    const chips = (key, list) => h('div.hud-chips', list.map(([v, title]) => button(`env:${key}:${v}`, title, { on: env[key] === v })));
    const now = Date.now(); const ahead = api.forecast().filter((f) => +f.at > now - 3_600_000).filter((_, i) => i % 2 === 0).slice(0, 5);
    return h('div.hud-env.glass', { 'data-key': 'env' }, h('small', 'Время суток'), chips('time', TIMES), h('small', 'Погода в 3D'), chips('sky', SKIES),
      env.sky === 'forecast' && ahead.length ? h('div.hud-ahead', ahead.map((f, i) => h('span', i ? `${String(f.at.getHours()).padStart(2, '0')}:00` : 'Сейчас', h('b', f.temperature != null ? `${formatTemp(Math.round(f.temperature))}°` : ''), SKY_NAME(f.condition ?? '')))) : null,
      view?.scenic ? [h('small', 'Вокруг дома'), chips('place', PLACES)] : null);
  }

  function paint() {
    const small = compact();
    const parts = [];
    if (small) parts.push(h('div.hud-floors', { 'data-key': 'floors' }, floorButtons()));
    else if (look.clean) parts.push(button('clean', 'Показать кнопки', { ic: 'ic_grid', cls: 'hud-exit' }));
    else if (!view?.walking) {
      const lights = [...index.values()].filter((d) => d.role === 'light'); const lit = lights.filter((d) => d.on).length; const inside = view && view.room >= 0;
      parts.push(h('div.hud-clock', { class: inside ? 'inside' : '', 'data-key': 'clock' }, h('span', new Date().toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })), h('b', api.clock())));
      const row = [];
      if (lights.length) {
        const off = button('alloff', 'Выключить свет'); off.disabled = !lit; if (!lit) off.setAttribute('disabled', '');
        row.push(h('span', `Свет: ${lit} из ${lights.length}`), off);
      }
      if (row.length) parts.push(h('div.hud-status.glass', { class: inside ? 'inside' : '', 'data-key': 'status' }, row));
      if (look.heat && !inside) parts.push(h('div.hud-heat.glass', { 'data-key': 'heat' }, h('span', 'Холодно'), h('i'), h('span', 'Жарко'), h('div', ['17°', '20°', '23°', '26°', '29°'].map((t) => h('small', t)))));
      parts.push(h('div.hud-side.glass', { class: `${inside ? 'inside' : ''}${more ? ' open' : ''}`, 'data-key': 'side' }, inside ? [] : floorButtons(),
        inside ? [] : [button('more', 'Вид', { on: more, cls: 'hud-more' }),
        button('top', 'Сверху', { on: look.top, cls: 'extra' }), button('low', 'Стены', { on: !look.low, cls: 'extra', label: 'Высокие стены' })], button('labels', 'Метки', { on: look.labels, cls: 'extra', label: 'Подписи комнат' }),
        inside ? [] : button('heat', 'Тепло', { on: look.heat, cls: 'extra', label: 'Температура комнат цветом' }),
        button('envbox', 'Погода', { on: envOpen, cls: 'extra', label: 'Время суток, погода и фон' })), environment());
      parts.push(h('div.hud-dock.glass', { 'data-key': 'dock' }, MODES.map(([id, title, ic, short]) => button('mode:' + id, title, { on: inside ? view.only === id : look.mode === id, ic, short })),
        button('walk', 'Прогулка', { ic: 'premium_stairs' }), button('clean', 'Чистый вид', { ic: 'premium_tree', short: 'Чисто' }), button('close', 'Дашборд', { ic: 'ic_grid' })));
    }
    hud = morph(hud, h('div.hud', { class: small ? 'small' : '' }, parts));
  }

  const doing = {
    floor: (i) => { floor = Number(i); start = { mode: look.mode }; render(); },
    mode: (id) => {
      if (view?.room >= 0 && !view.walking) { view.set({ only: id }); return; } // внутри комнаты кнопки выбирают подписи, а не выходят наружу
      look.mode = id; view?.set({ mode: id, home: true });
      if (id === 'openings' && view && !view.motors) view.tell('На этом этаже нет штор и моторов. Остальные двери и окна открываются касанием', 4000);
    },
    walk: () => { envOpen = more = false; view?.walk(); },
    clean: () => { look.clean = !look.clean; envOpen = more = false; view?.set({ clean: look.clean }); },
    close: () => api.close(),
    top: () => { look.top = !look.top; view?.set({ top: look.top }); },
    low: () => { look.low = !look.low; view?.set({ low: look.low }); },
    labels: () => { look.labels = !look.labels; save(); view?.set({ labels: look.labels }); },
    heat: () => {
      look.heat = !look.heat; more = false;
      if (look.heat) look.mode = 'over'; // подписи ламп и приборов закрыли бы цвет
      view?.set({ heat: look.heat, mode: look.mode });
      if (look.heat && view && !view.warmth) view.tell('На этом этаже нет датчиков температуры', 4000);
    },
    envbox: () => { envOpen = !envOpen; },
    env: (key, value) => { env[key] = value; save(); view?.set({}); },
    more: () => { more = !more; if (!more) envOpen = false; },
    alloff: () => api.allOff(),
  };
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-hud]');
    if (!b) return;
    const [does, ...rest] = b.dataset.hud.split(':');
    doing[does](...rest);
    paint();
  });

  return {
    get available() { return floors().some((f) => f.rooms.length); },
    setPlan(next) { plan = next; },
    /** Есть ли комната на плане: тогда её можно осмотреть в 3D. */
    has: (areaId) => floors().some((f) => f.rooms.some((r) => r.area_id === areaId)),
    /** Влететь в комнату, даже если она на другом этаже. */
    open(areaId, device) {
      const at = floors().findIndex((f) => f.rooms.some((r) => r.area_id === areaId));
      if (at < 0) return;
      const room = floors()[at].rooms.findIndex((r) => r.area_id === areaId);
      look.clean = false;
      // дом строится заново при каждом входе на страницу, поэтому комнату помним
      wanted = [room, device]; floor = at;
    },
    /** Вышли из полного экрана: чистый вид не должен остаться без кнопок. */
    reset() { look.clean = false; envOpen = more = false; view?.set({ clean: false }); },
    /** Вызывается после каждой отрисовки: slot есть только на главной. */
    attach(slot) {
      if (!slot || !this.available) { if (view || token) { if (view) keepFrame(); dispose(); } return; }
      if (el.parentNode !== slot) slot.replaceChildren(el);
      mount();
      paint();
    },
  };
}
