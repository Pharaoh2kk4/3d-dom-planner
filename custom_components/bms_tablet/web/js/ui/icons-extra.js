// Значки, которых нет в наборе Android-приложения (icons.js создаётся скриптом).
const draw = (body) => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const cloud = (dy) => `<path transform="translate(0 ${dy})" d="M7 17.500h9.500a3.800 3.800 0 0 0 .500-7.600 5.200 5.200 0 0 0-10-1A4.400 4.400 0 0 0 7 17.500z"/>`;

export const EXTRA_ICONS = {
  calendar: draw('<path d="M5 5.500h14a1.500 1.500 0 0 1 1.500 1.500v11.500A1.500 1.500 0 0 1 19 20H5a1.500 1.500 0 0 1-1.500-1.500V7A1.500 1.500 0 0 1 5 5.500zM3.500 10h17M8 3.500v4M16 3.500v4"/>'),
  report: draw('<path d="M4 4v16h16M7.500 15.500l3.500-4.500 3 2.500 4.500-6"/>'),
  drop: draw('<path d="M12 3.600C15.900 8 18 10.900 18 13.400a6 6 0 0 1-12 0C6 10.900 8.100 8 12 3.600z"/>'),
  smoke: draw('<path d="M4 17.500h13a3 3 0 0 0 0-6M4 13.500h8a3 3 0 1 0-3-3M4 21h9"/>'),
  ok: draw('<path stroke-width="2.200" d="M5 12.500l4.500 4.500L19 7.500"/>'),
  warn: draw('<path d="M12 4.500L21 19.500H3zM12 10v4.500M12 17.200v.01"/>'),
  scene: draw('<path d="M12 3.500l2 5.500 5.500 2-5.500 2-2 5.500-2-5.500-5.500-2 5.500-2zM19 16.500v4M17 18.500h4"/>'),
  tune: draw('<path d="M4 7.500h9M17 7.500h3M4 16.500h3M11 16.500h9M15 5.300a2.200 2.200 0 1 1 0 4.400 2.200 2.200 0 0 1 0-4.400M9 14.300a2.200 2.200 0 1 1 0 4.400 2.200 2.200 0 0 1 0-4.400"/>'),
  dots: draw('<path stroke-width="3.200" d="M5 12h.01M12 12h.01M19 12h.01"/>'),
  moon: draw('<path d="M19 14.500A7.500 7.500 0 0 1 9.500 5a7.500 7.500 0 1 0 9.500 9.500z"/>'),
  cloud: draw(cloud(0)),
  rain: draw(`${cloud(-3)}<path d="M8.500 17.500l-1 3M12.500 17.500l-1 3M16.500 17.500l-1 3"/>`),
  snow: draw(`${cloud(-3)}<path stroke-width="2.400" d="M8 18.500h.01M12 20.500h.01M16 18.500h.01"/>`),
};

/** Значок погоды по состоянию weather.*; ночью вместо солнца луна. */
export function weatherIcon(condition, night) {
  const c = String(condition ?? '');
  if (/snow/.test(c)) return 'snow';
  if (/rain|pour|hail|light/.test(c)) return 'rain';
  if (/^cloudy|fog/.test(c)) return 'cloud';
  return night || c === 'clear-night' ? 'moon' : 'ic_sun';
}
