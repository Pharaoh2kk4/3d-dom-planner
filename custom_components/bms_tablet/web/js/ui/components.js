// Кирпичики экрана — те же, что в ui/premium/PremiumComponents.kt.
// Действия не вешаются на узлы: кнопка несёт data-act (и данные), а app.js
// ловит нажатия одним обработчиком на корне. Так morph() может свободно
// переиспользовать узлы.

import { h, icon } from './dom.js';
import { ICONS } from './icons.js';

/** Кнопка-поверхность (Pressable). act — JSON действия или имя команды интерфейса. */
export function press(cls, { act, nav, on = false, enabled = true, label, key, card = false, hold = false } = {}, ...children) {
  return h('button.press' + (cls ? '.' + cls : ''), {
    type: 'button',
    class: [on && 'on', card && 'card-shape', hold && 'hold'].filter(Boolean).join(' '),
    'data-act': act ? JSON.stringify(act) : null,
    'data-nav': nav ?? null,
    'data-hold': hold ? '1' : null,
    'aria-label': label ?? null,
    'aria-pressed': on ? 'true' : null,
    'data-key': key ?? null,
    disabled: !enabled,
  }, ...children);
}

export function sectionTitle(text, key) {
  return h('h2.section-title', { 'data-key': key ?? 't:' + text }, text);
}

export function emptySection() {
  return h('div.empty', 'В этом разделе пока нет устройств');
}

/** Сетка карточек страницы: cols колонок, full — во всю ширину. */
export function grid(cols, items, key) {
  return h('div.grid', { style: `--cols:${cols}`, 'data-key': key ?? null }, items);
}

export function fullCell(el, full) {
  if (full) el.classList.add('full');
  return el;
}

/** Карточка с заголовком и, при желании, кнопкой справа (Group). */
export function group(title, { action, key, full, cls = '' } = {}, ...content) {
  return h('section.card', { class: `${full ? 'full ' : ''}${cls}`.trim(), 'data-key': key ?? null },
    h('div.card-head', h('div.title', title), action ?? null),
    ...content);
}

export function tiles(perRow, items) {
  return h('div.tiles', { style: `--per-row:${perRow}` }, items);
}

/** Значок света с «горящим» контуром поверх (LightSymbol). */
export function lamp(name, glow) {
  const lit = litIcon(name);
  return h('span.lamp', { class: glow ? 'glow' : '' }, icon(name), lit ? icon(lit, 'lit') : null);
}

const LIT = {
  premium_chandelier: 'premium_chandelier_lit',
  premium_sconce: 'premium_sconce_lit',
  premium_spots: 'premium_spots_lit',
  premium_strip: 'premium_strip_lit',
  ic_light: 'ic_light_lit',
};

/** Плитка устройства: значок, имя, «Вкл./Выкл./Недоступно» (Tile). */
export function tile({ title, iconName, on, available, act, light = false, key, live = true, percent = null, tune = null, hold = false }) {
  const state = !available ? 'Недоступно' : on ? (percent != null && percent < 100 ? `${percent}%` : 'Вкл.') : 'Выкл.';
  const face = press('tile', {
    act, on: on && available, enabled: available && live, label: hold ? `${title}: ${state} Держите, чтобы выключить` : `${title}: ${state}`, key, hold,
  },
  hold ? h('i.fill') : null,
  light ? lamp(iconName, on && available) : icon(iconName),
  h('span.name', title),
  h('span.state', hold ? 'Вкл. · держите' : state));
  // яркость и цвет открываются своей кнопкой: само нажатие на плитку, как и раньше, включает и выключает
  return tune ? h('div.tile-wrap', { 'data-key': 'tw:' + key }, face, press('tune-btn', { act: { ui: 'tune', id: tune }, enabled: available && live, label: `Настроить свет: ${title}` }, icon('tune'))) : face;
}

export function actionButton(title, { iconName, act, on = false, enabled = true, key, cls = '' } = {}) {
  return press('action' + (cls ? '.' + cls : ''), { act, on, enabled, key, label: title },
    iconName ? icon(iconName) : null, h('span', title));
}

/**
 * Держать секунду (HoldButton): случайное касание не гасит весь дом.
 * Заливка идёт CSS-переходом, пока на кнопке класс holding (см. app.js).
 */
export function holdButton(title, { iconName, act, enabled = true, key, label } = {}) {
  return press('action', { act, enabled, key, hold: true, label: label ?? title, card: true },
    h('i.fill'), h('span', iconName ? icon(iconName) : null, title));
}

/** «Включить все / Выключить все» раздела (BulkPair). Пустая пара — кнопка погашена. */
export function bulkPair(what, onTitle, offTitle, onIcon, offIcon, onActs, offActs, key) {
  return h('div.bulk', { 'data-key': key ?? null },
    holdButton(onTitle, { iconName: onIcon, act: onActs.length ? { batch: onActs } : null, enabled: onActs.length > 0, label: what ? `${onTitle} · ${what}` : onTitle }),
    holdButton(offTitle, { iconName: offIcon, act: offActs.length ? { batch: offActs } : null, enabled: offActs.length > 0, label: what ? `${offTitle} · ${what}` : offTitle }));
}

/** Плитка перехода в раздел (NavigationTile). */
export function navTile(title, iconName, nav, key, arrow = true) {
  return press('nav-tile', { nav, card: true, label: title, key }, icon(iconName), h('span.label', title), arrow ? icon('premium_next', 'next') : null);
}

// Вид лампы, который монтажник задал на чертеже: сущность -> вид
let planned = new Map();
const LAMP_ICON = { spots: 'light_spot', track: 'light_track', strip: 'light_strip', linear: 'light_linear', lightbox: 'light_panel', sconce: 'light_sconce', floorlamp: 'light_floor', flood: 'light_flood', stairlight: 'light_stairs' };

/** Запомнить виды ламп из чертежа. */
export function lampsFromPlan(plan) {
  planned = new Map(); vital = new Set();
  for (const f of plan?.floors ?? []) {
    for (const x of [...(f.items ?? []), ...(f.fixtures ?? [])]) if (x.entity && VITAL_TYPE.has(x.type)) vital.add(x.entity);
    for (const [id, d] of Object.entries(f.devices ?? {})) if (VITAL_TYPE.has(d.model)) vital.add(id);
    for (const x of f.fixtures ?? []) if (x.entity && (LAMP_ICON[x.type] || x.type === 'lamp') && !planned.has(x.entity)) planned.set(x.entity, x.type);
    for (const [id, d] of Object.entries(f.devices ?? {})) if (d.model && id.startsWith('light.') && !planned.has(id)) planned.set(id, d.model);
  }
}

/** Холодильник, бойлер, котёл, роутер: случайное касание их не гасит, выключение только удержанием. */
const VITAL_TYPE = new Set(['fridge', 'boiler', 'furnace']);
const VITAL_NAME = /холодил|морозил|fridge|freezer|бойлер|водонагр|boiler|кот[её]л(?!ьн)|роутер|router|модем|сервер/i;
let vital = new Set();
export const isVital = (id, name) => !id.startsWith('light.') && (vital.has(id) || VITAL_NAME.test(name ?? ''));

/** Значок светильника: каким он стоит на чертеже, а если там не сказано, по названию. */
export function lightIcon(name, id) {
  const n = String(name ?? '').toLowerCase(), kind = planned.get(id);
  const hanging = /люстр|chandelier/.test(n) ? 'light_chandelier' : /подвес|pendant/.test(n) ? 'light_pendant' : null;
  if (LAMP_ICON[kind]) return LAMP_ICON[kind];
  if (kind === 'lamp') return hanging ?? 'light_chandelier';
  if (hanging) return hanging;
  if (/прожектор|фонар|фасад|двор|улиц|улич|террас|крыльц|flood|yard|outdoor/.test(n)) return 'light_flood';
  if (/лестн|ступен|stair/.test(n)) return 'light_stairs';
  if (/трек|рельс|track/.test(n)) return 'light_track';
  if (/лайтбокс|панел|panel/.test(n)) return 'light_panel';
  if (/подсвет|лент|зеркал|led|strip/.test(n)) return 'light_strip';
  if (/(^|[^а-яё])бра([^а-яё]|$)|настен|sconce/.test(n)) return 'light_sconce';
  if (/торшер|ночник|настольн|floor lamp/.test(n)) return 'light_floor';
  if (/спот|точечн|spot|downlight/.test(n)) return 'light_spot';
  return 'ic_light';
}

/** Залитый вариант значка: так рисуется горящая лампа. */
export const litIcon = (name) => LIT[name] ?? (name.startsWith('light_') ? name + '_lit' : null);

/** Значок прочей техники (equipmentIcon). */
export function equipmentIcon(device) {
  const n = device.name.toLowerCase();
  if (n.includes('мотор') || n.includes('насос')) return 'premium_motor';
  if (n.includes('гидромассаж')) return 'premium_hydromassage';
  if (n.includes('гейзер') || n.includes('фонтан')) return 'premium_geyser';
  if (device.kind === 'TV') return 'ic_tv';
  if (device.kind === 'MEDIA') return 'ic_music';
  return 'ic_power';
}

/** Значок, выбранный монтажником в интеграции, иначе — по типу. */
export function configured(id, fallback) {
  return id && Object.prototype.hasOwnProperty.call(ICONS, id) ? id : fallback;
}
