// Данные, которых нет в обычных состояниях: история датчиков за сутки, расход
// энергии, прогноз погоды и планы на день. Запрашиваются, только когда их
// показывают; ответ приходит позже, тогда onChange перерисует страницу.

import { dayRows } from './model/energy.js';

const HOUR = 3_600_000;
const FRESH = { history: 5 * 60_000, energy: 10 * 60_000, forecast: 30 * 60_000, agenda: 60_000, tariff: 6 * HOUR };
const RETRY_MS = 60_000;
const SLOTS = 48;

/** Записи истории → 49 точек через полчаса; пропуски держат прежнее значение. */
export function daySeries(rows, end, attribute = null) {
  const start = end - 24 * HOUR;
  const list = (rows ?? []).map((r) => [(r.lu ?? r.lc ?? 0) * 1000, Number.parseFloat(attribute ? r.a?.[attribute] : r.s)]).filter(([, v]) => Number.isFinite(v)).sort((a, b) => a[0] - b[0]);
  const out = [];
  let i = 0; let last = null;
  for (let n = 0; n <= SLOTS; n++) {
    const at = start + (n * 24 * HOUR) / SLOTS;
    while (i < list.length && list[i][0] <= at) last = list[i++][1];
    out.push([at, last]);
  }
  return out.filter(([, v]) => v !== null);
}

/** Что измеряет панель «Энергия» Home Assistant: ввод в дом и отдельные приборы. */
export function energyIds(prefs) {
  const grid = (prefs?.energy_sources ?? []).filter((s) => s.type === 'grid')
    .flatMap((s) => [...(s.flow_from ?? []).map((f) => f.stat_energy_from), s.stat_energy_from]).filter(Boolean);
  const devices = (prefs?.device_consumption ?? []).filter((d) => d.stat_consumption).map((d) => ({ id: d.stat_consumption, name: d.name || null }));
  return { grid: [...new Set(grid)], devices };
}

const dayStart = (back = 0) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - back); return d; };

export function createHouseData({ send, states, onChange }) {
  const box = {}; // ключ → {value, at, busy, failed}

  /** Вернуть, что есть, и обновить в фоне, если устарело. */
  function ask(key, fresh, load) {
    const slot = (box[key] ??= { value: undefined, at: 0, busy: false, failed: false });
    if (!slot.busy && Date.now() - slot.at > (slot.failed ? RETRY_MS : fresh)) {
      slot.busy = true;
      Promise.resolve().then(load).then((value) => { slot.value = value; slot.failed = false; }, () => { slot.failed = true; })
        .then(() => { slot.busy = false; slot.at = Date.now(); onChange(); });
    }
    return slot;
  }

  return {
    /** {points: [[время, значение]…], loading} датчика за последние сутки. */
    history(id, attribute = null) {
      const slot = ask('h:' + id + (attribute ?? ''), FRESH.history, async () => {
        const end = Date.now();
        const r = await send({ type: 'history/history_during_period', start_time: new Date(end - 24 * HOUR).toISOString(), end_time: new Date(end).toISOString(),
          entity_ids: [id], minimal_response: !attribute, no_attributes: !attribute, significant_changes_only: false });
        return daySeries(r?.[id], end, attribute);
      });
      return { points: slot.value ?? [], loading: slot.value === undefined && !slot.failed };
    },

    /** Расход по панели «Энергия»; null, если её в Home Assistant не настроили. */
    energy() {
      return ask('energy', FRESH.energy, async () => {
        const { grid, devices } = energyIds(await send({ type: 'energy/get_prefs' }));
        const ids = [...new Set([...grid, ...devices.map((d) => d.id)])];
        if (!ids.length) return null;
        // с первого числа месяца: цена зависит от того, сколько уже набежало
        const first = dayStart(6); first.setDate(1);
        const r = await send({ type: 'recorder/statistics_during_period', start_time: first.toISOString(), statistic_ids: ids, period: 'day', types: ['change'], units: { energy: 'kWh' } });
        const of = (id, from) => (r?.[id] ?? []).filter((x) => +new Date(x.start) >= +from && +new Date(x.start) < +from + 25 * HOUR && new Date(x.start).getDate() === from.getDate()).reduce((s, x) => s + (x.change || 0), 0);
        const whole = grid.length ? grid : devices.map((d) => d.id);
        const all = Array.from({ length: Math.round((dayStart() - first) / (24 * HOUR)) + 1 }, (_, i) => { const day = new Date(first); day.setDate(1 + i); return { day, kwh: whole.reduce((s, id) => s + of(id, day), 0) }; });
        const days = all.slice(-7);
        return { all, days, today: days[6].kwh, devices: devices.map((d) => ({ name: d.name || states().get(d.id)?.attributes?.friendly_name || d.id, kwh: of(d.id, dayStart()) })).sort((a, b) => b.kwh - a.kwh) };
      }).value ?? null;
    },

    /** Расход по дням за год с лишним: {rows, names, grid}. Просим, только когда открыт отчёт. */
    energyPast() {
      const slot = ask('energyPast', FRESH.energy, async () => {
        const { grid, devices } = energyIds(await send({ type: 'energy/get_prefs' }));
        const ids = devices.map((d) => d.id); const whole = grid.length ? grid : ids;
        if (!whole.length) return null;
        const today = dayStart(); const first = new Date(today.getFullYear(), today.getMonth() - 23, 1); // с первого числа: цена зависит от того, сколько набежало за месяц
        const r = await send({ type: 'recorder/statistics_during_period', start_time: first.toISOString(), statistic_ids: [...new Set([...whole, ...ids])], period: 'day', types: ['change'], units: { energy: 'kWh' } });
        return { rows: dayRows(r, whole, ids, first, today), grid: grid.length > 0, names: devices.map((d) => d.name || states().get(d.id)?.attributes?.friendly_name || d.id) };
      });
      return { value: slot.value ?? null, loading: slot.value === undefined && !slot.failed };
    },

    /** Цены het.uz ступенями [[граница, сум]…]; null - не настроены или ещё не получены. */
    tariff() {
      return ask('tariff', FRESH.tariff, async () => {
        const r = await send({ type: 'bms_tablet/tariff' });
        return r?.tiers?.length ? { tiers: r.tiers, updated: new Date(r.updated) } : null;
      }).value ?? null;
    },

    /** Прогноз по часам: [{at, condition, temperature}]. */
    forecast() {
      const id = [...states().keys()].find((k) => k.startsWith('weather.'));
      if (!id) return [];
      return ask('forecast', FRESH.forecast, async () => {
        const r = await send({ type: 'call_service', domain: 'weather', service: 'get_forecasts', service_data: { type: 'hourly' }, target: { entity_id: id }, return_response: true });
        return (r?.response?.[id]?.forecast ?? []).map((f) => ({ at: new Date(f.datetime), condition: f.condition, temperature: f.temperature }));
      }).value ?? [];
    },

    /** Планы на день: общий список дома, лежит в Home Assistant. */
    agenda() {
      const slot = ask('agenda', FRESH.agenda, async () => (await send({ type: 'bms_tablet/agenda' }))?.plans ?? []);
      return { plans: slot.value ?? [], failed: slot.failed };
    },
    async changeAgenda(action) {
      const r = await send({ type: 'bms_tablet/agenda/change', ...action });
      box.agenda = { value: r?.plans ?? [], at: Date.now(), busy: false, failed: false };
      onChange();
    },
  };
}
