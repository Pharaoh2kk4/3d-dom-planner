// Что умеет лампа кроме «вкл/выкл»: яркость, оттенок белого, цвет, цвет по щелчку.
// Чего лампа не умеет, того в интерфейсе нет вовсе.

/** Оттенки ламп, которые меняют цвет щелчком выключателя. Буквы те же, что в tones.py интеграции. */
export const TONE = Object.freeze({
  w: Object.freeze({ title: 'Тёплый', kelvin: 2700 }),
  n: Object.freeze({ title: 'Нейтральный', kelvin: 4200 }),
  c: Object.freeze({ title: 'Холодный', kelvin: 6500 }),
});

/** Готовые цвета. Первый - обычный тёплый белый: из цветного света надо легко вернуться. */
export const SWATCHES = Object.freeze([
  ['Тёплый белый', [255, 197, 143]], ['Белый', [255, 255, 255]], ['Красный', [255, 60, 40]], ['Оранжевый', [255, 140, 26]], ['Жёлтый', [255, 210, 40]],
  ['Зелёный', [60, 220, 90]], ['Голубой', [60, 200, 255]], ['Синий', [50, 90, 255]], ['Фиолетовый', [160, 70, 255]], ['Розовый', [255, 90, 190]],
]);

const COLOR = ['hs', 'rgb', 'rgbw', 'rgbww', 'xy'];
const finite = (v, spare) => (Number.isFinite(v) ? v : spare);

/** null - лампа только включается и выключается. */
export function lightTuning(attributes, tones = null, tone = null) {
  const a = attributes ?? {};
  const modes = Array.isArray(a.supported_color_modes) ? a.supported_color_modes : [];
  const color = modes.some((m) => COLOR.includes(m));
  const white = modes.includes('color_temp');
  const dim = color || white || modes.includes('brightness') || modes.includes('white');
  const order = typeof tones === 'string' ? [...tones].filter((t) => TONE[t]) : [];
  if (!dim && order.length < 2) return null;
  const min = finite(a.min_color_temp_kelvin, 2200); const max = Math.max(min + 100, finite(a.max_color_temp_kelvin, 6500));
  return {
    dim,
    white: white ? { min, max, now: a.color_mode === 'color_temp' && Number.isFinite(a.color_temp_kelvin) ? a.color_temp_kelvin : null } : null,
    color: color ? { now: COLOR.includes(a.color_mode) && Array.isArray(a.rgb_color) ? a.rgb_color : null } : null,
    tones: order.length > 1 ? { order, now: order.includes(tone) ? tone : order[0] } : null,
  };
}

/** Готовый цвет, ближайший к нынешнему; -1 - ни на один не похож. */
export function nearestSwatch(rgb) {
  if (!rgb) return -1;
  const far = SWATCHES.map(([, c]) => Math.hypot(c[0] - rgb[0], c[1] - rgb[1], c[2] - rgb[2]));
  const best = far.indexOf(Math.min(...far));
  return far[best] < 60 ? best : -1;
}

/** Ползунок в процентах ↔ температура света; шаг 100 К. */
export const kelvinAt = ({ min, max }, percent) => Math.min(max, Math.max(min, Math.round((min + ((max - min) * percent) / 100) / 100) * 100));
export const percentOf = ({ min, max }, kelvin) => Math.round(((Math.min(max, Math.max(min, kelvin)) - min) / (max - min)) * 100);
