// Страница «3D дом»: только показывает дом, нарисованный монтажником в Home
// Assistant, и включает/выключает приборы. Настроек и редактирования здесь нет.

import { h } from './dom.js';

// Из 3D только простое вкл./выкл.: ворота, шторы и краны — из комнаты, там их
// защищает удержание кнопки.
const TOGGLE_FROM_3D = new Set(['light', 'switch', 'fan', 'media_player', 'climate', 'input_boolean']);

/** Имя и роль каждого устройства, которое планшету вообще разрешено показывать. */
function deviceIndex(rooms) {
  const index = new Map();
  for (const room of rooms) {
    for (const d of room.lights ?? []) index.set(d.id, { name: d.name, role: 'light' });
    for (const d of room.climates ?? []) index.set(d.id, { name: d.name, role: d.kind === 'AC' ? 'ac' : 'radiator' });
    for (const d of room.covers ?? []) index.set(d.id, { name: d.name, role: 'cover' });
    for (const d of room.toggles ?? []) index.set(d.id, { name: d.name, role: d.kind === 'TV' ? 'tv' : d.kind === 'MEDIA' ? 'media' : 'other' });
    for (const [field, role, name] of [['airTempId', 'sensor_air_temp', 'Воздух'], ['floorTempId', 'sensor_floor_temp', 'Пол'], ['humidityId', 'sensor_humidity', 'Влажность']]) {
      const id = room.sensors?.[field];
      if (id) index.set(id, { name, role });
    }
  }
  return index;
}

export function createHome3D({ rooms, states, call, render, onRoom }) {
  const el = document.createElement('div');
  el.className = 'home3d';
  let plan = null;
  let floor = null;
  let view = null;
  let token = null;
  let shown = '';

  const dispose = () => { token = null; shown = ''; view?.dispose(); view = null; };

  const floors = () => plan?.floors ?? [];
  const current = () => floor ?? Math.max(0, floors().findIndex((f) => f.name !== 'Подвал'));

  async function mount() {
    const index = deviceIndex(rooms());
    // Перестраиваем, только если сменился план, этаж или набор устройств.
    const key = JSON.stringify([plan, current(), [...index.keys()]]);
    if (key === shown) return;
    dispose();
    shown = key;
    const mine = (token = {});
    const host = document.createElement('div');
    host.className = 'home3d-view';
    el.replaceChildren(
      ...(floors().length > 1 ? [h('div.home3d-floors', floors().map((f, i) => {
        const b = h('button', { type: 'button', class: i === current() ? 'on' : '' }, f.name);
        b.onclick = () => { floor = i; render(); };
        return b;
      }))] : []),
      host);
    // только разрешённые планшету устройства: скрытое монтажником не показываем
    const source = floors()[current()];
    const devices = Object.fromEntries(Object.entries(source.devices).filter(([id]) => index.has(id)));
    const safe = { floors: floors().map((f) => (f === source ? { ...f, devices } : f)) };
    try {
      const { mount3D } = await import('../plan3d/plan3d.js');
      if (mine !== token) return;
      const mounted = await mount3D(host, safe, current(), {
        hass: () => ({
          states: Object.fromEntries(states()),
          callService: (domain, service, data) => { if (TOGGLE_FROM_3D.has(domain)) call(domain, service, data); },
        }),
        name: (id) => index.get(id)?.name ?? id,
        role: (id) => index.get(id)?.role ?? 'other',
        roomName: (r) => rooms().find((x) => x.id === r.area_id)?.name ?? r.name ?? '',
        onRoom,
      });
      if (mine !== token) mounted.dispose(); else view = mounted;
    } catch (error) {
      console.warn('[bms] 3D', error);
      if (mine === token) host.replaceChildren(h('div.empty', '3D-вид не загрузился.'));
    }
  }

  return {
    get available() { return floors().some((f) => f.rooms.length); },
    setPlan(next) { plan = next; },
    /** Вызывается после каждой отрисовки: slot есть только на странице «3D дом». */
    attach(slot) {
      if (!slot || !this.available) { if (view || token) dispose(); return; }
      if (el.parentNode !== slot) slot.replaceChildren(el);
      mount();
    },
  };
}
